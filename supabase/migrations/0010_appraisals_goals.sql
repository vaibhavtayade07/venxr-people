-- Venxr People — M8 appraisal management and M9 performance (goals), must-haves only (10 Dec 2026).
-- M8: HR creates a cycle (period, participants, rating scale) → employee self-review → manager review and rating
--     → HR closes. Each person sees only their own appraisal; the manager line sees their reports; HR sees all.
-- M9: employee and manager agree goals with weights (≤ 100 in total); the employee posts progress; agreed goals
--     show on the appraisal form. Not built (stretch): skip-level, 360°, calibration, 1:1 notes, feedback, dashboards.

-- The caller manages this person: anyone above them, or HR for someone with no manager. Never yourself.
create function manages(p_employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_employee <> auth.uid() and (
    is_in_chain(p_employee, auth.uid())
    or (is_admin() and exists (select 1 from employees where id = p_employee and manager_id is null)))
$$;

-- ---------- M8 appraisals ----------
create table appraisal_cycles (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(trim(name)) > 0),
  period_start date not null,
  period_end   date not null check (period_end >= period_start),
  scale_max    int not null default 5 check (scale_max between 3 and 10),
  status       text not null default 'open' check (status in ('open', 'closed')),
  created_by   uuid references employees(id),
  created_at   timestamptz not null default now(),
  closed_at    timestamptz
);

create table appraisals (
  id             uuid primary key default gen_random_uuid(),
  cycle_id       uuid not null references appraisal_cycles(id) on delete cascade,
  employee_id    uuid not null references employees(id),
  self_review    text,
  manager_review text,
  rating         int,
  reviewed_by    uuid references employees(id),
  status         text not null default 'self_review'
                   check (status in ('self_review', 'manager_review', 'reviewed', 'closed')),
  self_at        timestamptz,
  reviewed_at    timestamptz,
  unique (cycle_id, employee_id)
);
create index appraisals_employee on appraisals(employee_id);

alter table appraisal_cycles enable row level security;
alter table appraisals enable row level security;
create policy appraisal_cycles_select on appraisal_cycles for select to authenticated using (my_role() is not null);
create policy appraisals_select on appraisals for select to authenticated
  using (employee_id = auth.uid() or manages(employee_id) or is_admin());

create function create_cycle(p_name text, p_start date, p_end date, p_scale int default 5, p_participants uuid[] default null)
returns appraisal_cycles
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  c appraisal_cycles;
begin
  if not is_admin() then raise exception 'Only HR can create an appraisal cycle'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Please name the cycle'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Period end must be on or after its start'; end if;
  if p_scale is null or p_scale not between 3 and 10 then raise exception 'Rating scale must be 1 to 3 … 1 to 10'; end if;

  insert into appraisal_cycles (name, period_start, period_end, scale_max, created_by)
  values (trim(p_name), p_start, p_end, p_scale, uid) returning * into c;
  -- null participants = every active employee
  insert into appraisals (cycle_id, employee_id)
  select c.id, e.id from employees e
   where e.is_active and (p_participants is null or e.id = any(p_participants));
  if not found then raise exception 'Please choose at least one participant'; end if;

  perform notify(a.employee_id, 'Appraisal: self-review open', c.name || ' · write your self-review', '/appraisal/' || a.id)
     from appraisals a where a.cycle_id = c.id;
  return c;
end $$;

create function submit_self_review(p_id uuid, p_text text) returns appraisals
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  a appraisals;
  me employees;
begin
  if coalesce(trim(p_text), '') = '' then raise exception 'Please write your self-review'; end if;
  update appraisals set self_review = trim(p_text), self_at = now(), status = 'manager_review'
   where id = p_id and employee_id = uid and status = 'self_review'
     and (select status from appraisal_cycles where id = cycle_id) = 'open'
  returning * into a;
  if a.id is null then raise exception 'This self-review is not open'; end if;

  select * into me from employees where id = uid;
  if me.manager_id is not null then
    perform notify(me.manager_id, 'Appraisal to review', me.full_name || ' sent a self-review', '/appraisal/' || a.id);
  else
    perform notify(x.id, 'Appraisal to review', me.full_name || ' sent a self-review', '/appraisal/' || a.id)
       from employees x where x.role in ('admin','super_admin') and x.is_active and x.id <> uid;
  end if;
  return a;
end $$;

create function submit_manager_review(p_id uuid, p_text text, p_rating int) returns appraisals
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  a appraisals;
  c appraisal_cycles;
begin
  select * into a from appraisals where id = p_id for update;
  if a.id is null then raise exception 'Appraisal not found'; end if;
  if a.employee_id = uid then raise exception 'You cannot review your own appraisal'; end if;
  if not manages(a.employee_id) then raise exception 'Not allowed'; end if;
  select * into c from appraisal_cycles where id = a.cycle_id;
  if c.status <> 'open' then raise exception 'This cycle is closed'; end if;
  if a.status <> 'manager_review' then raise exception 'Waiting for the self-review first'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'Please write your review'; end if;
  if p_rating is null or p_rating not between 1 and c.scale_max then
    raise exception 'Rating must be between 1 and %', c.scale_max;
  end if;

  update appraisals set manager_review = trim(p_text), rating = p_rating, reviewed_by = uid, reviewed_at = now(), status = 'reviewed'
   where id = a.id returning * into a;
  perform notify(a.employee_id, 'Appraisal reviewed', c.name || ' · your manager has reviewed you', '/appraisal/' || a.id);
  return a;
end $$;

create function close_cycle(p_id uuid) returns appraisal_cycles
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  c appraisal_cycles;
begin
  if not is_admin() then raise exception 'Only HR can close a cycle'; end if;
  update appraisal_cycles set status = 'closed', closed_at = now() where id = p_id and status = 'open' returning * into c;
  if c.id is null then raise exception 'Cycle not found or already closed'; end if;
  update appraisals set status = 'closed' where cycle_id = c.id;
  return c;
end $$;

-- ---------- M9 goals ----------
create table goals (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references employees(id),
  title        text not null check (length(trim(title)) > 0),
  description  text,
  weight       int not null check (weight between 1 and 100),
  status       text not null default 'proposed' check (status in ('proposed', 'agreed', 'dropped')),
  progress_pct int not null default 0 check (progress_pct between 0 and 100),
  created_by   uuid not null references employees(id),
  agreed_by    uuid references employees(id),
  agreed_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index goals_employee on goals(employee_id);

create table goal_updates (
  id           uuid primary key default gen_random_uuid(),
  goal_id      uuid not null references goals(id) on delete cascade,
  progress_pct int not null check (progress_pct between 0 and 100),
  note         text,
  created_by   uuid not null references employees(id),
  created_at   timestamptz not null default now()
);

alter table goals enable row level security;
alter table goal_updates enable row level security;
create policy goals_select on goals for select to authenticated
  using (employee_id = auth.uid() or manages(employee_id) or is_admin());
create policy goal_updates_select on goal_updates for select to authenticated
  using (exists (select 1 from goals g where g.id = goal_id and (g.employee_id = auth.uid() or manages(g.employee_id) or is_admin())));

-- Either side proposes; the other side agrees. Open goals (proposed + agreed) may weigh at most 100 in total.
create function propose_goal(p_employee uuid, p_title text, p_weight int, p_description text default null) returns goals
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  emp uuid := coalesce(p_employee, uid);
  g goals;
  used int;
  me employees;
  who employees;
begin
  if not (emp = uid or manages(emp)) then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Please add a goal title'; end if;
  if p_weight is null or p_weight not between 1 and 100 then raise exception 'Weight must be 1 to 100'; end if;
  select coalesce(sum(weight), 0) into used from goals where employee_id = emp and status in ('proposed', 'agreed');
  if used + p_weight > 100 then raise exception 'Weights add up to more than 100 (% already used)', used; end if;

  insert into goals (employee_id, title, description, weight, created_by)
  values (emp, trim(p_title), nullif(trim(p_description), ''), p_weight, uid) returning * into g;

  select * into me from employees where id = uid;
  select * into who from employees where id = emp;
  if emp = uid then
    if who.manager_id is not null then
      perform notify(who.manager_id, 'Goal to agree', me.full_name || ' proposed "' || g.title || '"', '/goals?employee=' || emp);
    end if;
  else
    perform notify(emp, 'Goal to agree', me.full_name || ' proposed "' || g.title || '"', '/goals');
  end if;
  return g;
end $$;

create function agree_goal(p_id uuid) returns goals
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  g goals;
begin
  select * into g from goals where id = p_id for update;
  if g.id is null then raise exception 'Goal not found'; end if;
  if g.status <> 'proposed' then raise exception 'Goal is not waiting for agreement'; end if;
  if g.created_by = uid then raise exception 'The other side must agree this goal'; end if;
  -- employee proposed → manager line agrees; manager proposed → the employee agrees
  if not ((g.created_by = g.employee_id and manages(g.employee_id)) or (g.created_by <> g.employee_id and g.employee_id = uid)) then
    raise exception 'Not allowed';
  end if;
  update goals set status = 'agreed', agreed_by = uid, agreed_at = now() where id = g.id returning * into g;
  perform notify(case when uid = g.employee_id then g.created_by else g.employee_id end,
                 'Goal agreed', '"' || g.title || '" is agreed', '/goals?employee=' || g.employee_id);
  return g;
end $$;

-- Either side can drop a goal that is not finished.
create function drop_goal(p_id uuid) returns goals
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  g goals;
begin
  select * into g from goals where id = p_id;
  if g.id is null or not (g.employee_id = uid or manages(g.employee_id)) then raise exception 'Not allowed'; end if;
  update goals set status = 'dropped' where id = g.id and status <> 'dropped' returning * into g;
  return g;
end $$;

-- The employee posts progress on an agreed goal.
create function update_goal_progress(p_id uuid, p_pct int, p_note text default null) returns goals
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  g goals;
begin
  if p_pct is null or p_pct not between 0 and 100 then raise exception 'Progress must be 0 to 100%%'; end if;
  update goals set progress_pct = p_pct where id = p_id and employee_id = uid and status = 'agreed' returning * into g;
  if g.id is null then raise exception 'Only your own agreed goals can be updated'; end if;
  insert into goal_updates (goal_id, progress_pct, note, created_by) values (g.id, p_pct, nullif(trim(p_note), ''), uid);
  return g;
end $$;

-- ---------- grants ----------
revoke execute on function
  manages(uuid), create_cycle(text, date, date, int, uuid[]), submit_self_review(uuid, text),
  submit_manager_review(uuid, text, int), close_cycle(uuid), propose_goal(uuid, text, int, text), agree_goal(uuid),
  drop_goal(uuid), update_goal_progress(uuid, int, text)
from public, anon;
grant execute on function
  manages(uuid), create_cycle(text, date, date, int, uuid[]), submit_self_review(uuid, text),
  submit_manager_review(uuid, text, int), close_cycle(uuid), propose_goal(uuid, text, int, text), agree_goal(uuid),
  drop_goal(uuid), update_goal_progress(uuid, int, text)
to authenticated;
revoke all on appraisal_cycles, appraisals, goals, goal_updates from anon;
