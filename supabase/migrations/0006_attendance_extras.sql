-- Venxr People — attendance extras from the refreshed designs (10 Dec 2026):
-- late check-in, missed check-out regularisation, "needs attention" for managers, nudges,
-- a manager's view of a report's regular WFH count, and optional birthdays.

-- ---------- late check-in ----------
-- Design: "In at 10:22 · 22 min past grace", "no check-in by 10:30". Admin can change per office.
alter table offices
  add column late_after   time not null default '10:00',
  add column absent_after time not null default '10:30';

alter table attendance
  add column late_minutes integer not null default 0 check (late_minutes >= 0),
  add column regularised  boolean not null default false;  -- check-out fixed through an approved regularisation

-- Office rules used for WFH check-ins too (no office row): the first office.
create function office_rules(p_office uuid) returns offices
language sql stable security definer set search_path = public as $$
  select * from offices where id = p_office
  union all
  select * from (select * from offices order by created_at limit 1) f where p_office is null
  limit 1
$$;

-- Set on insert from the server's check-in time; check_in() needs no change.
create function attendance_set_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare o offices := office_rules(new.office_id);
begin
  new.late_minutes := greatest(0, floor(extract(epoch from
    ((new.check_in_at at time zone 'Asia/Kolkata')::time - coalesce(o.late_after, time '10:00'))) / 60))::integer;
  return new;
end $$;
create trigger attendance_late before insert on attendance for each row execute function attendance_set_late();

-- ---------- regularise a missed check-out ----------
create table regularisations (
  id            uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references attendance(id) on delete cascade,
  employee_id   uuid not null references employees(id),
  check_out_at  timestamptz not null,                     -- the out time the employee says is right
  reason        text not null check (length(trim(reason)) > 0),
  status        req_status_t not null default 'pending',
  approver_id   uuid references employees(id),
  decided_by    uuid references employees(id),
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz not null default now()
);
create unique index regularisations_one_open on regularisations(attendance_id) where status = 'pending';
alter table regularisations enable row level security;
create policy regularisations_select on regularisations for select to authenticated
  using (employee_id = auth.uid() or employee_id in (select my_reports()) or is_admin());
-- No write policy: request_regularisation / decide_regularisation write.

create function request_regularisation(p_work_date date, p_out time, p_reason text) returns regularisations
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  me  employees;
  a   attendance;
  out_at timestamptz;
  g   regularisations;
begin
  perform auto_close_open_attendance();
  select * into me from employees where id = uid;
  select * into a from attendance where employee_id = uid and work_date = p_work_date;
  if a.id is null then raise exception 'No check-in on that day'; end if;
  if not a.auto_closed then raise exception 'That day already has a check-out'; end if;
  if p_work_date < ist_today() - 30 then raise exception 'Only the last 30 days can be regularised'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please add a reason'; end if;
  out_at := (p_work_date + p_out) at time zone 'Asia/Kolkata';
  if p_out is null or out_at <= a.check_in_at then raise exception 'Out time must be after your check-in'; end if;
  if exists (select 1 from regularisations where attendance_id = a.id and status = 'pending') then
    raise exception 'A fix for this day is already waiting for approval';
  end if;

  insert into regularisations (attendance_id, employee_id, check_out_at, reason, approver_id)
  values (a.id, uid, out_at, trim(p_reason), me.manager_id)
  returning * into g;

  if me.manager_id is not null then
    perform notify(me.manager_id, 'Check-out fix', me.full_name || ' added a missed check-out for ' || date_label(p_work_date, p_work_date), '/approve');
  else
    perform notify(e.id, 'Check-out fix', me.full_name || ' added a missed check-out for ' || date_label(p_work_date, p_work_date), '/approve')
       from employees e where e.role in ('admin','super_admin') and e.is_active and e.id <> uid;
  end if;
  return g;
end $$;

create function decide_regularisation(p_id uuid, p_approve boolean, p_note text default null) returns regularisations
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  g   regularisations;
  d   date;
begin
  select * into g from regularisations where id = p_id for update;
  if g.id is null then raise exception 'Request not found'; end if;
  if g.employee_id = uid then raise exception 'You cannot approve your own request'; end if;
  if not (is_admin() or is_in_chain(g.employee_id, uid)) then raise exception 'Not allowed'; end if;
  if g.status <> 'pending' then raise exception 'Already decided'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Please add a comment when rejecting'; end if;

  update regularisations
     set status = case when p_approve then 'approved'::req_status_t else 'rejected'::req_status_t end,
         decided_by = uid, decided_at = now(), decision_note = nullif(trim(p_note), '')
   where id = g.id returning * into g;

  select work_date into d from attendance where id = g.attendance_id;
  if p_approve then
    update attendance set check_out_at = g.check_out_at, auto_closed = false, regularised = true where id = g.attendance_id;
  end if;
  perform notify(g.employee_id, 'Check-out fix ' || g.status,
                 'Your check-out for ' || date_label(d, d) || ' was ' || g.status ||
                 coalesce(': ' || g.decision_note, ''), '/');
  return g;
end $$;

-- ---------- manager: needs attention + nudge ----------
-- Rows for the caller's reports (admins: everyone) that need a look today.
create function team_attention()
returns table (employee_id uuid, full_name text, kind text, work_date date, check_in_at timestamptz, late_minutes integer)
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  today date := ist_today();
  o offices := office_rules(null);
  now_ist time := (now() at time zone 'Asia/Kolkata')::time;
begin
  perform auto_close_open_attendance();
  return query
  with team as (
    select e.id, e.full_name from employees e
     where e.is_active and e.id <> uid and (is_admin() or e.id in (select my_reports()))
  )
  -- no check-in yet after absent_after on a weekday, not on leave
  select t.id, t.full_name, 'missed_check_in', today, null::timestamptz, null::integer
    from team t
   where extract(isodow from today) < 6 and now_ist > o.absent_after
     and not exists (select 1 from attendance a where a.employee_id = t.id and a.work_date = today)
     and not exists (select 1 from requests r where r.employee_id = t.id and r.kind = 'leave' and r.status = 'approved'
                      and today between r.start_date and r.end_date)
  union all
  -- auto-closed in the last 7 days and not fixed or waiting
  select t.id, t.full_name, 'missed_check_out', a.work_date, a.check_in_at, null::integer
    from team t join attendance a on a.employee_id = t.id
   where a.auto_closed and a.work_date >= today - 7
     and not exists (select 1 from regularisations g where g.attendance_id = a.id and g.status = 'pending')
  union all
  select t.id, t.full_name, 'late', today, a.check_in_at, a.late_minutes
    from team t join attendance a on a.employee_id = t.id and a.work_date = today
   where a.late_minutes > 0
  order by 3, 2;
end $$;

-- A reminder from a manager to one report. One per person, kind and day.
create function nudge(p_employee_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  me employees;
  v_title text;
begin
  if p_kind not in ('missed_check_in','missed_check_out','late') then raise exception 'Unknown reminder'; end if;
  if p_employee_id = uid or not (is_admin() or is_in_chain(p_employee_id, uid)) then raise exception 'Not allowed'; end if;
  select * into me from employees where id = uid;
  v_title := case p_kind when 'missed_check_in' then 'Please check in'
                       when 'missed_check_out' then 'Please add your missed check-out'
                       else 'Late check-in today' end;
  if exists (select 1 from notifications where employee_id = p_employee_id and notifications.title = v_title
              and (created_at at time zone 'Asia/Kolkata')::date = ist_today()) then
    return;  -- already reminded today
  end if;
  perform notify(p_employee_id, v_title, 'Reminder from ' || me.full_name, '/');
end $$;

-- Regular (not menstrual) WFH days of a report this month, for the approval card. Menstrual days stay private.
create function wfh_used_for(p_employee_id uuid, p_month date default null) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := require_employee();
begin
  if not (p_employee_id = uid or is_admin() or is_in_chain(p_employee_id, uid)) then raise exception 'Not allowed'; end if;
  return wfh_days_in_month(p_employee_id, coalesce(p_month, ist_today()), false);
end $$;

-- ---------- birthdays (optional, day and month only; filled from the HR CSV) ----------
alter table employees add column birthday text check (birthday ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');  -- 'MM-DD'

-- ---------- grants ----------
revoke execute on function
  office_rules(uuid), attendance_set_late(),
  request_regularisation(date, time, text), decide_regularisation(uuid, boolean, text),
  team_attention(), nudge(uuid, text), wfh_used_for(uuid, date)
from public, anon;
grant execute on function
  request_regularisation(date, time, text), decide_regularisation(uuid, boolean, text),
  team_attention(), nudge(uuid, text), wfh_used_for(uuid, date)
to authenticated;
revoke all on regularisations from anon;
