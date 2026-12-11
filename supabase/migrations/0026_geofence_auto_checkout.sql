-- Auto check-out when an employee stays outside their office square for 5 minutes (M1.2).
-- The phone only reports fixes (background location, opt-in via consent v2); the server decides:
-- it checks each fix against the same square as check_in, keeps the "outside since" time, and closes
-- the day once the employee has been outside for 5 minutes. check_out_at = the moment they left,
-- so the extra minutes outside are not counted. WFH days are never auto-closed.

alter table consents add column location_bg_v1 timestamptz;  -- accepted consent v2 (background, auto check-out)

alter table attendance
  add column outside_since timestamptz,                         -- first fix outside the square, cleared on return
  add column geo_closed    boolean not null default false;      -- closed by auto check-out (left the office)

-- Consent v2: the old no-argument version stays for 1.2.0 installs.
create function accept_location_consent(p_background boolean) returns consents
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_employee(); c consents;
begin
  insert into consents (employee_id, location_v1, location_bg_v1)
  values (uid, now(), case when p_background then now() end)
  on conflict (employee_id) do update
    set location_v1    = coalesce(consents.location_v1, excluded.location_v1),
        location_bg_v1 = coalesce(consents.location_bg_v1, excluded.location_bg_v1)
  returning * into c;
  return c;
end $$;

-- Closes office days whose employee has been outside the square for 5+ minutes. Returns rows closed.
create function close_left_office() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update attendance
     set check_out_at = greatest(check_in_at, outside_since), geo_closed = true
   where check_out_at is null and mode = 'office' and outside_since <= now() - interval '5 minutes';
  get diagnostics n = row_count;
  return n;
end $$;

-- Existing callers (check_in, team views, regularisation) also close left-office days, so a phone that
-- died after leaving still gets checked out the next time anyone touches attendance.
create or replace function auto_close_open_attendance() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; m integer;
begin
  n := close_left_office();
  update attendance
     set check_out_at = greatest(check_in_at, (work_date + time '19:00') at time zone 'Asia/Kolkata'),
         auto_closed = true
   where check_out_at is null and work_date < ist_today();
  get diagnostics m = row_count;
  return n + m;
end $$;

-- One background fix from the phone. Returns what the app should do next:
--   'none'        no open office check-in today: stop tracking
--   'inside'      inside the square (timer reset)
--   'outside'     outside, under 5 minutes so far
--   'checked_out' outside for 5+ minutes: the day is closed, stop tracking
--   'ignored'     fix not trusted (mocked or invalid), nothing changed
create function report_location(p_lat float8, p_lng float8, p_accuracy_m float8 default null, p_mocked boolean default false)
returns text
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  allowance float8 := least(greatest(coalesce(p_accuracy_m, 0), 0), 50);  -- same capped GPS allowance as check_in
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
    update attendance set outside_since = now() where id = att.id;
    return 'outside';
  end if;
  if att.outside_since > now() - interval '5 minutes' then
    return 'outside';
  end if;

  update attendance
     set check_out_at = greatest(check_in_at, outside_since), check_out_lat = p_lat, check_out_lng = p_lng,
         geo_closed = true
   where id = att.id;
  return 'checked_out';
end $$;

revoke execute on function accept_location_consent(boolean), close_left_office(),
  report_location(float8, float8, float8, boolean) from public, anon, authenticated;
grant execute on function accept_location_consent(boolean), report_location(float8, float8, float8, boolean)
  to authenticated;
