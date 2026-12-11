-- Tell HR when someone is auto checked out for leaving the office area (M1.2).
-- A trigger, so both close paths are covered: report_location() from the phone and close_left_office()
-- from auto_close_open_attendance(). notify() writes the in-app row; the 0015 trigger also sends the phone push.
-- HR = active admin / super_admin, as in the other notify() calls. The person themself is left out.

create function notify_hr_geo_closed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  who  text;
  body text;
begin
  select e.full_name into who from employees e where e.id = new.employee_id;
  body := coalesce(who, 'Someone') || ' left '
       || coalesce((select o.name from offices o where o.id = new.office_id), 'the office')
       || ' at ' || to_char(new.check_out_at at time zone 'Asia/Kolkata', 'FMHH12:MI AM')
       || ' and was checked out automatically.';
  perform notify(a.id, 'Auto checked out', body, '/team/attendance')
     from employees a
    where a.role in ('admin', 'super_admin') and a.is_active and a.id <> new.employee_id;
  return new;
exception when others then
  return new;  -- a notification problem must never undo the check-out
end $$;

create trigger attendance_geo_closed_notify after update of geo_closed on attendance
for each row when (new.geo_closed and not old.geo_closed)
execute function notify_hr_geo_closed();

revoke all on function notify_hr_geo_closed() from public, anon, authenticated;
