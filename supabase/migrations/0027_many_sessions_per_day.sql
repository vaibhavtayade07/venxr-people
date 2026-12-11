-- Check in again after a check-out (PM update, 11 Dec 2026). A day can have many attendance rows
-- ("sessions"), but only one open at a time. Leaving the office square for 5 minutes closes the open
-- session (0026); coming back, the employee taps Check in again. The day's time is the sum of its
-- sessions; only the day's first check-in can be late.

alter table attendance drop constraint attendance_employee_id_work_date_key;
create unique index attendance_one_open on attendance (employee_id, work_date) where check_out_at is null;
create index attendance_employee_day on attendance (employee_id, work_date);

-- Only the day's first check-in can be late (the trigger runs before insert, so earlier sessions exist).
create or replace function attendance_set_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare o offices := office_rules(new.office_id);
begin
  if exists (select 1 from attendance where employee_id = new.employee_id and work_date = new.work_date) then
    new.late_minutes := 0;
    return new;
  end if;
  new.late_minutes := greatest(0, floor(extract(epoch from
    ((new.check_in_at at time zone 'Asia/Kolkata')::time - coalesce(o.late_after, time '10:00'))) / 60))::integer;
  return new;
end $$;

-- As 0025, but refuses only while a session is open, not once per day.
create or replace function check_in(p_lat float8, p_lng float8, p_accuracy_m float8 default null, p_mocked boolean default false)
returns attendance
language plpgsql security definer set search_path = public as $$
declare
  uid   uuid := require_employee();
  today date := ist_today();
  allowance float8 := least(greatest(coalesce(p_accuracy_m, 0), 0), 50);  -- capped GPS accuracy allowance
  near  record;
  att   attendance;
begin
  perform auto_close_open_attendance();  -- also closes a session whose phone died after leaving (0026)

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid location. Please try again.';
  end if;
  if not exists (select 1 from consents where employee_id = uid and location_v1 is not null) then
    raise exception 'Please accept location consent first';
  end if;
  if exists (select 1 from attendance where employee_id = uid and work_date = today and check_out_at is null) then
    raise exception 'You are already checked in';
  end if;
  if coalesce(p_mocked, false) then
    raise exception 'Mock location detected. Turn off fake GPS apps.';
  end if;
  if exists (select 1 from requests
              where employee_id = uid and kind = 'leave' and status = 'approved' and day_part = 'full'
                and today between start_date and end_date) then
    raise exception 'You are on leave today';
  end if;

  if exists (select 1 from requests
              where employee_id = uid and kind = 'wfh' and status = 'approved'
                and today between start_date and end_date) then
    insert into attendance (employee_id, work_date, mode, check_in_at, check_in_lat, check_in_lng, check_in_acc_m, check_in_mocked)
    values (uid, today, 'wfh', now(), p_lat, p_lng, p_accuracy_m, false)
    returning * into att;
    return att;
  end if;

  -- The office whose square the caller is nearest to (0 m = inside it).
  select o.id, o.name, office_outside_m(p_lat, p_lng, o.lat, o.lng, o.radius_m) as d
    into near
    from offices o
   order by 3
   limit 1;

  if near.id is null then
    raise exception 'No office is set up yet. Contact HR.';
  end if;
  if near.d > allowance then
    raise exception 'You are % m outside the % office area', round(near.d), near.name;
  end if;

  insert into attendance (employee_id, work_date, mode, office_id, check_in_at, check_in_lat, check_in_lng, check_in_acc_m, check_in_mocked)
  values (uid, today, 'office', near.id, now(), p_lat, p_lng, p_accuracy_m, false)
  returning * into att;
  return att;
exception
  when unique_violation then raise exception 'You are already checked in';  -- double tap
end $$;

-- One row per person per day, as before: first check-in, last check-out, minutes summed over sessions.
create or replace function team_attendance(p_day date default null)
returns table (
  employee_id uuid, full_name text, email text, department text,
  status text, mode att_mode_t, check_in_at timestamptz, check_out_at timestamptz,
  minutes integer, auto_closed boolean
)
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_employee(); d date := coalesce(p_day, ist_today());
begin
  perform auto_close_open_attendance();
  return query
  select e.id, e.full_name, e.email, e.department,
         case
           when a.n > 0 and a.last_out is not null then 'checked_out'
           when a.last_mode = 'office' then 'in_office'
           when a.last_mode = 'wfh' then 'wfh'
           when exists (select 1 from requests r where r.employee_id = e.id and r.kind = 'leave'
                         and r.status = 'approved' and d between r.start_date and r.end_date) then 'on_leave'
           else 'absent'
         end,
         a.last_mode, a.first_in, a.last_out,
         case when a.n = 0 then null else a.mins end,
         coalesce(a.closed, false)
    from employees e
    cross join lateral (
      select count(*)::integer as n,
             min(x.check_in_at) as first_in,
             (array_agg(x.check_out_at order by x.check_in_at desc))[1] as last_out,
             (array_agg(x.mode order by x.check_in_at desc))[1] as last_mode,
             sum(floor(extract(epoch from (coalesce(x.check_out_at, now()) - x.check_in_at)) / 60))::integer as mins,
             bool_or(x.auto_closed) as closed
        from attendance x
       where x.employee_id = e.id and x.work_date = d
    ) a
   where e.is_active
     and (is_admin() or e.id in (select my_reports()))
   order by e.department nulls last, e.full_name;
end $$;

-- As 0006, but picks the day's auto-closed session (only the last session of a day can be one).
create or replace function request_regularisation(p_work_date date, p_out time, p_reason text) returns regularisations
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
  select * into a from attendance where employee_id = uid and work_date = p_work_date
   order by auto_closed desc, check_in_at desc limit 1;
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
