-- Venxr People — helper functions + Row Level Security (PRD §7).
-- The app is untrusted: every table has RLS on, and sensitive writes go through RPCs (0003_rpc.sql).

-- Role of the caller; null when the caller is not an active employee.
create function my_role() returns role_t
language sql stable security definer set search_path = public as $$
  select role from employees where id = auth.uid() and is_active
$$;

create function is_admin() returns boolean
language sql stable set search_path = public as $$
  select coalesce(my_role() in ('admin','super_admin'), false)
$$;

-- True if emp reports (directly or indirectly) to mgr. UNION (not UNION ALL) so a bad cycle cannot loop forever.
create function is_in_chain(emp uuid, mgr uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select manager_id from employees where id = emp
    union
    select e.manager_id from employees e join up on e.id = up.manager_id
  )
  select exists (select 1 from up where manager_id = mgr)
$$;

-- All reports (direct + indirect) of the caller.
create function my_reports() returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive down as (
    select id from employees where manager_id = auth.uid()
    union
    select e.id from employees e join down d on e.manager_id = d.id
  )
  select id from down
$$;

-- Guard on employees: only super_admin changes roles; no reporting-line cycles.
-- auth.uid() is null for the service role (seed script) and the SQL editor; RLS keeps anon out entirely.
create function employees_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and tg_op = 'UPDATE' and new.role is distinct from old.role
     and my_role() is distinct from 'super_admin' then
    raise exception 'Only a super-admin can change roles';
  end if;
  if new.manager_id is not null and is_in_chain(new.manager_id, new.id) then
    raise exception 'Reporting line would create a cycle';
  end if;
  return new;
end $$;

create trigger employees_guard before insert or update on employees
for each row execute function employees_guard();

-- ---------- RLS ----------
alter table employees      enable row level security;
alter table offices        enable row level security;
alter table attendance     enable row level security;
alter table leave_types    enable row level security;
alter table leave_balances enable row level security;
alter table requests       enable row level security;
alter table notifications  enable row level security;
alter table consents       enable row level security;

-- employees: directory readable by any active employee; admins edit (role changes guarded above).
create policy employees_select on employees for select to authenticated
  using (my_role() is not null);
create policy employees_update on employees for update to authenticated
  using (is_admin()) with check (is_admin());

-- offices: readable by employees; super_admin only writes.
create policy offices_select on offices for select to authenticated
  using (my_role() is not null);
create policy offices_write on offices for all to authenticated
  using (my_role() = 'super_admin') with check (my_role() = 'super_admin');

-- attendance: own, reports, or admin. No write policy: only check_in / check_out RPCs write.
create policy attendance_select on attendance for select to authenticated
  using (employee_id = auth.uid() or employee_id in (select my_reports()) or is_admin());

-- leave_types: readable by employees; admin writes.
create policy leave_types_select on leave_types for select to authenticated
  using (my_role() is not null);
create policy leave_types_write on leave_types for all to authenticated
  using (is_admin()) with check (is_admin());

-- leave_balances: own, reports, or admin. No write policy: RPCs only.
create policy leave_balances_select on leave_balances for select to authenticated
  using (employee_id = auth.uid() or employee_id in (select my_reports()) or is_admin());

-- requests: own, reports, or admin. No write policy: create/cancel/decide RPCs only.
create policy requests_select on requests for select to authenticated
  using (employee_id = auth.uid() or employee_id in (select my_reports()) or is_admin());

-- notifications: own; may only mark read (column grant below). Inserts come from RPCs.
create policy notifications_select on notifications for select to authenticated
  using (employee_id = auth.uid());
create policy notifications_update on notifications for update to authenticated
  using (employee_id = auth.uid()) with check (employee_id = auth.uid());
revoke update on notifications from authenticated;
grant update (read_at) on notifications to authenticated;

-- consents: own read. Written by accept_location_consent() so the timestamp is server time.
create policy consents_select on consents for select to authenticated
  using (employee_id = auth.uid());

-- Anonymous callers get nothing.
revoke all on all tables in schema public from anon;
