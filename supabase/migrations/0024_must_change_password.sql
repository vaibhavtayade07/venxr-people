-- First-login password change. HR can give people a temporary password; employees.must_change_password
-- makes the app show only the "set your new password" screen until they pick their own.
-- The flag clears itself in Postgres when the person's password actually changes, so the app cannot
-- skip it by just flipping a value: only HR can update employees rows (employees_update, 0002).

alter table employees add column must_change_password boolean not null default false;

create function clear_must_change_password() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    update employees set must_change_password = false where id = new.id and must_change_password;
  end if;
  return new;
end $$;
revoke execute on function clear_must_change_password() from public, anon, authenticated;

create trigger clear_must_change_password after update of encrypted_password on auth.users
  for each row execute function clear_must_change_password();
