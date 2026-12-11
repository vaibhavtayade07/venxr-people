-- Office check-in area is a square, not a circle (PM request, 11 Dec 2026).
-- offices.radius_m now means half the square's side: the square is centred on the office pin, its
-- edges run north-south and east-west, and the super-admin edits its side length in the app
-- (40-4000 m, stored halved so the existing 20-2000 check still holds). The GPS accuracy allowance
-- (capped at 50 m) still applies, measured outward from the square's edge.

-- Metres from a point to the office square (0 when inside). Equirectangular projection around the
-- office: error is far below GPS accuracy at these distances.
create function office_outside_m(p_lat float8, p_lng float8, o_lat float8, o_lng float8, half_m float8)
returns float8 language sql immutable set search_path = public as $$
  select sqrt(
    power(greatest(abs(radians(p_lng - o_lng) * cos(radians(o_lat)) * 6371000) - half_m, 0), 2) +
    power(greatest(abs(radians(p_lat - o_lat) * 6371000) - half_m, 0), 2)
  )
$$;
revoke execute on function office_outside_m(float8, float8, float8, float8, float8) from public, anon, authenticated;

comment on column offices.radius_m is 'Half the side of the square check-in area, in metres (0025).';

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
  perform auto_close_open_attendance();

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid location. Please try again.';
  end if;
  if not exists (select 1 from consents where employee_id = uid and location_v1 is not null) then
    raise exception 'Please accept location consent first';
  end if;
  if exists (select 1 from attendance where employee_id = uid and work_date = today) then
    raise exception 'Already checked in today';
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
  when unique_violation then raise exception 'Already checked in today';
end $$;
