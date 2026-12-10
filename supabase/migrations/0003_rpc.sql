-- Venxr People — server-side logic (PRD §8).
-- All RPCs are security definer, read auth.uid(), and raise short user-readable messages the app shows as-is.
-- Parameters use a p_ prefix to avoid clashing with column names.

-- ---------- helpers ----------

-- Great-circle distance in metres (haversine).
create function distance_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable set search_path = public as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ))
$$;

-- Today's work date in Pune.
create function ist_today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- Caller's employee id; raises if not signed in or not an active employee.
create function require_employee() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or my_role() is null then
    raise exception 'This account is not registered with Venxr People. Contact HR.';
  end if;
  return auth.uid();
end $$;

create function notify(p_to uuid, p_title text, p_body text, p_link text) returns void
language sql security definer set search_path = public as $$
  insert into notifications (employee_id, title, body, link) values (p_to, p_title, p_body, p_link)
$$;

-- "12 Dec" or "12 Dec – 14 Dec"
create function date_label(p_start date, p_end date) returns text language sql immutable as $$
  select to_char(p_start, 'FMDD Mon') ||
         case when p_end > p_start then ' – ' || to_char(p_end, 'FMDD Mon') else '' end
$$;

-- Close yesterday's (and older) open check-ins at 19:00 IST, flagged as missed punch.
create function auto_close_open_attendance() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update attendance
     set check_out_at = greatest(check_in_at, (work_date + time '19:00') at time zone 'Asia/Kolkata'),
         auto_closed = true
   where check_out_at is null and work_date < ist_today();
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- M1 attendance ----------

create function accept_location_consent() returns consents
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_employee(); c consents;
begin
  insert into consents (employee_id, location_v1) values (uid, now())
  on conflict (employee_id) do update set location_v1 = coalesce(consents.location_v1, excluded.location_v1)
  returning * into c;
  return c;
end $$;

create function check_in(p_lat float8, p_lng float8, p_accuracy_m float8 default null, p_mocked boolean default false)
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

  -- Nearest office, preferring ones the caller is inside.
  select o.id, o.name, o.radius_m, distance_m(p_lat, p_lng, o.lat, o.lng) as d
    into near
    from offices o
   order by (distance_m(p_lat, p_lng, o.lat, o.lng) <= o.radius_m + allowance) desc,
            distance_m(p_lat, p_lng, o.lat, o.lng)
   limit 1;

  if near.id is null then
    raise exception 'No office is set up yet. Contact HR.';
  end if;
  if near.d > near.radius_m + allowance then
    raise exception 'You are % m from % office', round(near.d), near.name;
  end if;

  insert into attendance (employee_id, work_date, mode, office_id, check_in_at, check_in_lat, check_in_lng, check_in_acc_m, check_in_mocked)
  values (uid, today, 'office', near.id, now(), p_lat, p_lng, p_accuracy_m, false)
  returning * into att;
  return att;
exception
  when unique_violation then raise exception 'Already checked in today';
end $$;

create function check_out(p_lat float8 default null, p_lng float8 default null) returns attendance
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_employee(); att attendance;
begin
  update attendance
     set check_out_at = now(), check_out_lat = p_lat, check_out_lng = p_lng
   where employee_id = uid and work_date = ist_today() and check_out_at is null
  returning * into att;
  if att.id is null then
    raise exception 'No open check-in for today';
  end if;
  return att;
end $$;

-- ---------- M2 / M3 requests ----------

create function create_request(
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

create function decide_request(p_request_id uuid, p_approve boolean, p_note text default null) returns requests
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  req requests;
  what text;
begin
  select * into req from requests where id = p_request_id for update;
  if req.id is null then raise exception 'Request not found'; end if;
  if req.employee_id = uid then raise exception 'You cannot approve your own request'; end if;
  if not (is_admin() or is_in_chain(req.employee_id, uid)) then raise exception 'Not allowed'; end if;
  if req.status <> 'pending' then raise exception 'Already decided'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then
    raise exception 'Please add a comment when rejecting';
  end if;

  update requests
     set status = case when p_approve then 'approved'::req_status_t else 'rejected'::req_status_t end,
         decided_by = uid, decided_at = now(), decision_note = nullif(trim(p_note), '')
   where id = req.id
  returning * into req;

  if p_approve and req.kind = 'leave' then
    insert into leave_balances (employee_id, leave_type_id, year, used)
    values (req.employee_id, req.leave_type_id, extract(year from req.start_date), req.days)
    on conflict (employee_id, leave_type_id, year) do update set used = leave_balances.used + excluded.used;
  end if;

  what := case when req.kind = 'wfh' then 'WFH' else 'leave' end;
  perform notify(req.employee_id,
                 'Request ' || req.status,
                 'Your ' || what || ' on ' || date_label(req.start_date, req.end_date) || ' was ' || req.status,
                 '/request/' || req.id);
  return req;
end $$;

create function cancel_request(p_request_id uuid) returns requests
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  req requests;
  was_approved boolean;
  who text;
begin
  select * into req from requests where id = p_request_id for update;
  if req.id is null or req.employee_id <> uid then raise exception 'Request not found'; end if;
  if not (req.status = 'pending' or (req.status = 'approved' and req.start_date > ist_today())) then
    raise exception 'This request can no longer be cancelled';
  end if;
  was_approved := req.status = 'approved';

  update requests set status = 'cancelled' where id = req.id returning * into req;

  if was_approved and req.kind = 'leave' then
    update leave_balances set used = greatest(used - req.days, 0)
     where employee_id = uid and leave_type_id = req.leave_type_id and year = extract(year from req.start_date);
  end if;

  select full_name into who from employees where id = uid;
  if coalesce(req.decided_by, req.approver_id) is not null then
    perform notify(coalesce(req.decided_by, req.approver_id), 'Request cancelled',
                   who || ' cancelled ' || case when req.kind = 'wfh' then 'WFH' else 'leave' end ||
                   ' on ' || date_label(req.start_date, req.end_date), '/request/' || req.id);
  end if;
  return req;
end $$;

-- ---------- manager views ----------

create function team_attendance(p_day date default null)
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
           when a.id is not null and a.check_out_at is not null then 'checked_out'
           when a.mode = 'office' then 'in_office'
           when a.mode = 'wfh' then 'wfh'
           when exists (select 1 from requests r where r.employee_id = e.id and r.kind = 'leave'
                         and r.status = 'approved' and d between r.start_date and r.end_date) then 'on_leave'
           else 'absent'
         end,
         a.mode, a.check_in_at, a.check_out_at,
         case when a.id is null then null
              else floor(extract(epoch from (coalesce(a.check_out_at, now()) - a.check_in_at)) / 60)::integer end,
         coalesce(a.auto_closed, false)
    from employees e
    left join attendance a on a.employee_id = e.id and a.work_date = d
   where e.is_active
     and (is_admin() or e.id in (select my_reports()))
   order by e.department nulls last, e.full_name;
end $$;

-- ---------- grants ----------
-- Supabase grants EXECUTE to anon by default; lock everything down, then open only what the app calls.
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  my_role(), is_admin(), is_in_chain(uuid, uuid), my_reports(),      -- used inside RLS policies
  distance_m(float8, float8, float8, float8), ist_today(),
  accept_location_consent(),
  check_in(float8, float8, float8, boolean),
  check_out(float8, float8),
  create_request(req_kind_t, date, date, day_part_t, uuid, text),
  decide_request(uuid, boolean, text),
  cancel_request(uuid),
  team_attendance(date)
to authenticated;
