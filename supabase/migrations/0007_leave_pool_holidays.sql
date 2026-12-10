-- Venxr People — leave rules from the refreshed designs (10 Dec 2026):
-- one 24-day "regular" pool shared by Casual, Sick and Earned; private Mental health leave (2 a year,
-- outside the pool, no reason shared); company holidays that are not counted as leave or WFH days.

create table leave_pools (
  name         text primary key,
  yearly_quota numeric(4,1) not null check (yearly_quota >= 0)
);
insert into leave_pools (name, yearly_quota) values ('regular', 24) on conflict do nothing;

alter table leave_types
  add column pool       text references leave_pools(name),   -- null = own quota (yearly_quota)
  add column is_private boolean not null default false;       -- reason never stored; manager sees the type only

create table holidays (
  day  date primary key,
  name text not null check (length(trim(name)) > 0)
);

alter table leave_pools enable row level security;
alter table holidays enable row level security;
create policy leave_pools_select on leave_pools for select to authenticated using (my_role() is not null);
create policy leave_pools_write on leave_pools for all to authenticated using (is_admin()) with check (is_admin());
create policy holidays_select on holidays for select to authenticated using (my_role() is not null);
create policy holidays_write on holidays for all to authenticated using (is_admin()) with check (is_admin());

-- Weekdays in a range that are not company holidays.
create function working_days(p_start date, p_end date) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer
    from generate_series(p_start, p_end, interval '1 day') d
   where extract(isodow from d) < 6 and not exists (select 1 from holidays h where h.day = d::date)
$$;

-- Days left for an employee in a leave type's bucket (its pool, or the type itself) for a year,
-- after approved (leave_balances) and pending requests.
create function leave_left(p_emp uuid, p_type uuid, p_year integer) returns numeric
language sql stable security definer set search_path = public as $$
  with t as (select * from leave_types where id = p_type),
       bucket as (select lt.id from leave_types lt, t where lt.id = t.id or (t.pool is not null and lt.pool = t.pool))
  select coalesce((select p.yearly_quota from leave_pools p, t where p.name = t.pool), (select yearly_quota from t))
       - coalesce((select sum(used) from leave_balances b where b.employee_id = p_emp and b.year = p_year
                    and b.leave_type_id in (select id from bucket)), 0)
       - coalesce((select sum(days) from requests r where r.employee_id = p_emp and r.kind = 'leave' and r.status = 'pending'
                    and extract(year from r.start_date) = p_year and r.leave_type_id in (select id from bucket)), 0)
$$;

-- create_request from 0004, plus holidays, the regular pool and private leave types (marked "new in 0007").
create or replace function create_request(
  p_kind req_kind_t, p_start date, p_end date, p_day_part day_part_t default 'full',
  p_leave_type_id uuid default null, p_reason text default null
) returns requests
language plpgsql security definer set search_path = public as $$
declare
  uid  uuid := require_employee();
  me   employees;
  lt   leave_types;
  n_days numeric(4,1);
  left_days numeric;
  req  requests;
  label text;
  m    record;
begin
  select * into me from employees where id = uid;
  p_day_part := coalesce(p_day_part, 'full');

  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'End date must be on or after start date';
  end if;
  if p_start < ist_today() - 7 then
    raise exception 'Requests can be back-dated by at most 7 days';
  end if;
  if p_day_part <> 'full' and p_start <> p_end then
    raise exception 'Half day is only allowed for a single date';
  end if;

  if p_kind = 'wfh' then
    p_leave_type_id := null;
  else
    select * into lt from leave_types where id = p_leave_type_id;
    if lt.id is null then raise exception 'Please choose a leave type'; end if;
  end if;

  -- new in 0007: private leave never stores a reason.
  if lt.is_private then
    p_reason := 'Not shared';
  elsif coalesce(trim(p_reason), '') = '' then
    raise exception 'Please add a reason';
  end if;

  if exists (select 1 from requests
              where employee_id = uid and status in ('pending','approved')
                and start_date <= p_end and end_date >= p_start) then
    raise exception 'You already have a request on these dates';
  end if;

  n_days := working_days(p_start, p_end);  -- new in 0007: holidays not counted
  if n_days = 0 then
    raise exception 'Selected dates are only weekends or holidays';
  end if;
  if p_day_part <> 'full' then n_days := 0.5; end if;

  -- 0004: monthly WFH limit, checked per calendar month the range touches.
  if p_kind = 'wfh' then
    for m in
      select date_trunc('month', d)::date as month,
             case when p_day_part = 'full' then count(*) else 0.5 end as days
        from generate_series(p_start, p_end, interval '1 day') d
       where extract(isodow from d) < 6 and not exists (select 1 from holidays h where h.day = d::date)
       group by 1
    loop
      if wfh_days_in_month(uid, m.month, false) + m.days > wfh_monthly_limit() then
        raise exception 'WFH limit reached for %: % days per month (% already used or pending)',
          trim(to_char(m.month, 'Month')), wfh_monthly_limit(), wfh_days_in_month(uid, m.month, false);
      end if;
    end loop;
  end if;

  if p_kind = 'leave' then
    -- shortcut: a range crossing 31 Dec is charged to the start year; split by year if HR needs it.
    left_days := leave_left(uid, lt.id, extract(year from p_start)::integer);
    if left_days < n_days then
      raise exception 'Not enough % leave: only % left', coalesce(lt.pool, lt.name), trim_scale(left_days);
    end if;
  end if;

  insert into requests (employee_id, kind, leave_type_id, start_date, end_date, day_part, days, reason, approver_id)
  values (uid, p_kind, p_leave_type_id, p_start, p_end, p_day_part, n_days, trim(p_reason), me.manager_id)
  returning * into req;

  label := me.full_name || ' requested ' ||
           case when p_kind = 'wfh' then 'WFH' else lt.name || ' leave' end ||
           ' on ' || date_label(p_start, p_end);
  if me.manager_id is not null then
    perform notify(me.manager_id, 'New request', label, '/request/' || req.id);
  else
    -- Top of the org: any admin approves.
    perform notify(e.id, 'New request', label, '/request/' || req.id)
       from employees e where e.role in ('admin','super_admin') and e.is_active and e.id <> uid;
  end if;
  return req;
end $$;

-- request_menstrual_wfh from 0004, plus "not on a holiday" (new in 0007).
create or replace function request_menstrual_wfh(p_date date) returns requests
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  me  employees;
  req requests;
begin
  select * into me from employees where id = uid;
  if not exists (select 1 from employee_private where employee_id = uid and gender = 'female') then
    raise exception 'Menstrual WFH is only available to female employees. Contact HR if your profile is wrong.';
  end if;
  if p_date is null or extract(isodow from p_date) >= 6 then
    raise exception 'Please pick a working day';
  end if;
  if exists (select 1 from holidays where day = p_date) then
    raise exception 'That day is a holiday';
  end if;
  if p_date < ist_today() - 7 then
    raise exception 'Requests can be back-dated by at most 7 days';
  end if;
  if exists (select 1 from requests
              where employee_id = uid and status in ('pending','approved')
                and start_date <= p_date and end_date >= p_date) then
    raise exception 'You already have a request on this date';
  end if;
  if wfh_days_in_month(uid, p_date, true) + 1 > menstrual_wfh_monthly_limit() then
    raise exception 'Menstrual WFH limit reached for %: % days per month',
      trim(to_char(p_date, 'Month')), menstrual_wfh_monthly_limit();
  end if;

  insert into requests (employee_id, kind, start_date, end_date, day_part, days, reason, status, approver_id, decided_at)
  values (uid, 'wfh', p_date, p_date, 'full', 1, 'Personal', 'approved', me.manager_id, now())
  returning * into req;
  insert into menstrual_wfh (request_id, employee_id) values (req.id, uid);
  return req;
end $$;

revoke execute on function working_days(date, date), leave_left(uuid, uuid, integer) from public, anon;
revoke all on leave_pools, holidays from anon;
