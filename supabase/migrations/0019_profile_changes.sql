-- Venxr People — self-serve profile edits with HR approval (M0.5, 11 Dec 2026).
-- An employee asks to change their name, job title, department or birthday; HR approves or declines.
-- Approval writes the employees row (audited by 0018). One pending change per detail: asking again replaces it.

create table profile_changes (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  field       text not null check (field in ('full_name', 'designation', 'department', 'birthday')),
  old_value   text,
  new_value   text,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  created_at  timestamptz not null default now(),
  decided_by  uuid references employees(id) on delete set null,
  decided_at  timestamptz
);
create unique index profile_changes_one_pending on profile_changes (employee_id, field) where status = 'pending';
alter table profile_changes enable row level security;
create policy profile_changes_select on profile_changes for select to authenticated using (employee_id = auth.uid() or is_admin());
-- No write policy: the functions below write.

create function request_profile_change(p_field text, p_value text) returns profile_changes
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  v text := nullif(trim(p_value), '');
  cur text;
  r profile_changes;
begin
  if p_field is null or p_field not in ('full_name', 'designation', 'department', 'birthday') then
    raise exception 'This detail cannot be changed here';
  end if;
  if p_field = 'full_name' and v is null then raise exception 'Name cannot be empty'; end if;
  if p_field = 'birthday' and v !~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then raise exception 'Birthday must be MM-DD'; end if;
  if length(v) > 100 then raise exception 'Keep it under 100 characters'; end if;
  execute format('select %I::text from employees where id = $1', p_field) into cur using uid;
  if cur is not distinct from v then raise exception 'That is already your current value'; end if;

  update profile_changes set status = 'cancelled', decided_at = now()
   where employee_id = uid and field = p_field and status = 'pending';
  insert into profile_changes (employee_id, field, old_value, new_value) values (uid, p_field, cur, v) returning * into r;
  perform notify(e.id, 'Profile change to review',
                 (select full_name from employees where id = uid) || ' asked to change their ' || replace(p_field, '_', ' ') || '.',
                 '/profile-changes')
     from employees e where e.is_active and e.role in ('admin', 'super_admin') and e.id <> uid;
  return r;
end $$;

create function decide_profile_change(p_id uuid, p_approve boolean) returns profile_changes
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  r profile_changes;
begin
  if not is_admin() then raise exception 'Only HR can review profile changes'; end if;
  select * into r from profile_changes where id = p_id for update;
  if r.id is null or r.status <> 'pending' then raise exception 'This change is no longer pending'; end if;
  if r.employee_id = uid then raise exception 'Another HR person must review your own change'; end if;
  if p_approve then
    execute format('update employees set %I = $1 where id = $2', r.field) using r.new_value, r.employee_id;
  end if;
  update profile_changes set status = case when p_approve then 'approved' else 'rejected' end, decided_by = uid, decided_at = now()
   where id = p_id returning * into r;
  perform notify(r.employee_id, case when p_approve then 'Profile change approved' else 'Profile change declined' end,
                 'HR ' || case when p_approve then 'approved' else 'declined' end || ' your ' || replace(r.field, '_', ' ') || ' change.',
                 '/profile-changes');
  return r;
end $$;

revoke all on function request_profile_change(text, text), decide_profile_change(uuid, boolean) from public, anon;
grant execute on function request_profile_change(text, text), decide_profile_change(uuid, boolean) to authenticated;
revoke all on profile_changes from anon;
