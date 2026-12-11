-- Google sign-in only for company emails of active employees.
-- Sign-ups are disabled, so Google can only link to an existing auth user (every employee has one,
-- see employees.id -> auth.users). Linking inserts a row in auth.identities; this trigger rejects it
-- unless the email is @venxr.tech and belongs to an active employee. The app check is only a hint.
-- require_employee() already blocks RPCs for anyone without an active employee row; this stops the session itself.

create function google_login_allowed(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(p_email) like '%@venxr.tech'
     and exists (select 1 from employees where lower(email) = lower(p_email) and is_active)
$$;
revoke execute on function google_login_allowed(text) from public, anon, authenticated;

create function guard_google_identity() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_email text := coalesce(new.identity_data->>'email', new.email);
begin
  if new.provider = 'google' and not google_login_allowed(v_email) then
    raise exception 'Google sign-in is only for active Venxr employees with an @venxr.tech email.';
  end if;
  return new;
end $$;
revoke execute on function guard_google_identity() from public, anon, authenticated;

create trigger guard_google_identity before insert or update of identity_data on auth.identities
  for each row execute function guard_google_identity();
