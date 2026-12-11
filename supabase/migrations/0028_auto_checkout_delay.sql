-- Per-employee auto check-out delay (M1.2 testing). Default stays 5 minutes outside the square; a
-- tester's account can be set lower (0 = checked out on the first fix outside) and set back to 300
-- after the walk-out test. Capped at 300 so nobody can be given a longer grace than the policy.

alter table employees
  add column auto_checkout_delay_s integer not null default 300 check (auto_checkout_delay_s between 0 and 300);

create or replace function close_left_office() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update attendance a
     set check_out_at = greatest(a.check_in_at, a.outside_since), geo_closed = true
    from employees e
   where e.id = a.employee_id
     and a.check_out_at is null and a.mode = 'office'
     and a.outside_since <= now() - make_interval(secs => e.auto_checkout_delay_s);
  get diagnostics n = row_count;
  return n;
end $$;

-- Same as 0026 except the 5-minute grace now comes from employees.auto_checkout_delay_s.
create or replace function report_location(p_lat float8, p_lng float8, p_accuracy_m float8 default null, p_mocked boolean default false)
returns text
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  allowance float8 := least(greatest(coalesce(p_accuracy_m, 0), 0), 50);  -- same capped GPS allowance as check_in
  grace interval := make_interval(secs => (select auto_checkout_delay_s from employees where id = uid));
  att attendance;
  o   offices;
  d   float8;
begin
  select * into att from attendance
   where employee_id = uid and work_date = ist_today() and check_out_at is null and mode = 'office'
   for update;
  if att.id is null then
    return 'none';
  end if;
  if not exists (select 1 from consents where employee_id = uid and location_bg_v1 is not null) then
    raise exception 'Please accept auto check-out consent first';
  end if;
  if coalesce(p_mocked, false) or p_lat is null or p_lng is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    return 'ignored';
  end if;

  select * into o from offices where id = att.office_id;
  if o.id is null then
    return 'none';  -- office deleted mid-day: nothing to measure against
  end if;
  d := office_outside_m(p_lat, p_lng, o.lat, o.lng, o.radius_m);

  if d <= allowance then
    update attendance set outside_since = null where id = att.id;
    return 'inside';
  end if;

  if att.outside_since is null then
    att.outside_since := now();
    update attendance set outside_since = att.outside_since where id = att.id;
  end if;
  if att.outside_since > now() - grace then
    return 'outside';
  end if;

  update attendance
     set check_out_at = greatest(check_in_at, outside_since), check_out_lat = p_lat, check_out_lng = p_lng,
         geo_closed = true
   where id = att.id;
  return 'checked_out';
end $$;
