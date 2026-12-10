-- Venxr People — monthly WFH limit + menstrual WFH (M3).
-- Normal WFH: at most wfh_monthly_limit() days per calendar month, manager approves as before.
-- Menstrual WFH: female employees get menstrual_wfh_monthly_limit() extra days per month,
-- auto-approved. Health data stays private: managers see an ordinary WFH request; only the
-- employee and HR can read which requests are menstrual (table menstrual_wfh).

-- Limits live in one place; change here + db push if HR changes the policy.
create function wfh_monthly_limit() returns integer language sql immutable as $$ select 2 $$;
create function menstrual_wfh_monthly_limit() returns integer language sql immutable as $$ select 2 $$;

-- Gender is personal data: kept out of the employees table, which every employee can read.
create table employee_private (
  employee_id uuid primary key references employees(id) on delete cascade,
  gender      text check (gender in ('female','male','other'))
);
alter table employee_private enable row level security;
create policy employee_private_select on employee_private for select to authenticated
  using (employee_id = auth.uid() or is_admin());
create policy employee_private_write on employee_private for all to authenticated
  using (is_admin()) with check (is_admin());

-- Which WFH requests are menstrual. Own + HR only; managers cannot read it.
create table menstrual_wfh (
  request_id  uuid primary key references requests(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade
);
alter table menstrual_wfh enable row level security;
create policy menstrual_wfh_select on menstrual_wfh for select to authenticated
  using (employee_id = auth.uid() or is_admin());
-- No write policy: request_menstrual_wfh() writes it.

-- WFH days an employee has pending/approved in the month of p_month (half day = 0.5, weekends skipped).
create function wfh_days_in_month(p_emp uuid, p_month date, p_menstrual boolean) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when r.day_part = 'full' then 1 else 0.5 end), 0)
    from requests r
    cross join lateral generate_series(r.start_date, r.end_date, interval '1 day') d
   where r.employee_id = p_emp and r.kind = 'wfh' and r.status in ('pending','approved')
     and exists (select 1 from menstrual_wfh m where m.request_id = r.id) = p_menstrual
     and date_trunc('month', d) = date_trunc('month', p_month)
     and extract(isodow from d) < 6
$$;

-- create_request from 0003, plus the monthly WFH limit (marked "new in 0004").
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
  used_days numeric;
  pending_days numeric;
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
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Please add a reason';
  end if;

  if p_kind = 'wfh' then
    p_leave_type_id := null;
  else
    select * into lt from leave_types where id = p_leave_type_id;
    if lt.id is null then raise exception 'Please choose a leave type'; end if;
  end if;

  if exists (select 1 from requests
              where employee_id = uid and status in ('pending','approved')
                and start_date <= p_end and end_date >= p_start) then
    raise exception 'You already have a request on these dates';
  end if;

  select count(*) into n_days
    from generate_series(p_start, p_end, interval '1 day') d
   where extract(isodow from d) < 6;  -- Sat/Sun not counted (PRD open question 5)
  if n_days = 0 then
    raise exception 'Selected dates are only weekends';
  end if;
  if p_day_part <> 'full' then n_days := 0.5; end if;

  -- new in 0004: monthly WFH limit, checked per calendar month the range touches.
  if p_kind = 'wfh' then
    for m in
      select date_trunc('month', d)::date as month,
             case when p_day_part = 'full' then count(*) else 0.5 end as days
        from generate_series(p_start, p_end, interval '1 day') d
       where extract(isodow from d) < 6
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
    select coalesce(sum(used), 0) into used_days from leave_balances
     where employee_id = uid and leave_type_id = lt.id and year = extract(year from p_start);
    select coalesce(sum(days), 0) into pending_days from requests
     where employee_id = uid and kind = 'leave' and leave_type_id = lt.id and status = 'pending'
       and extract(year from start_date) = extract(year from p_start);
    if lt.yearly_quota - used_days - pending_days < n_days then
      raise exception 'Not enough % balance', lt.name;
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

-- One menstrual WFH day, auto-approved. Shown to managers as plain WFH with reason "Personal".
create function request_menstrual_wfh(p_date date) returns requests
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

-- Caller's WFH usage for the month of p_month (default this month). menstrual_* are null when not eligible.
create function wfh_balance(p_month date default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  d   date := coalesce(p_month, ist_today());
  eligible boolean := exists (select 1 from employee_private where employee_id = uid and gender = 'female');
begin
  return json_build_object(
    'month', to_char(d, 'YYYY-MM'),
    'wfh_used', wfh_days_in_month(uid, d, false),
    'wfh_limit', wfh_monthly_limit(),
    'menstrual_used', case when eligible then wfh_days_in_month(uid, d, true) end,
    'menstrual_limit', case when eligible then menstrual_wfh_monthly_limit() end
  );
end $$;

-- Same lockdown as 0003: new functions are not callable by anon; open only what the app calls.
revoke execute on function
  wfh_monthly_limit(), menstrual_wfh_monthly_limit(),
  wfh_days_in_month(uuid, date, boolean),
  request_menstrual_wfh(date), wfh_balance(date)
from public, anon;
grant execute on function request_menstrual_wfh(date), wfh_balance(date) to authenticated;
revoke all on employee_private, menstrual_wfh from anon;
