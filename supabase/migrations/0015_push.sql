-- Venxr People — phone pop-up notifications (11 Dec 2026).
-- The app saves each phone's Expo push token. Every new row in `notifications` (written by notify()) is also sent
-- to the person's phones through Expo's push service, so it shows even when the app is closed.
-- pg_net sends the request after the transaction commits; a rolled-back transaction sends nothing.

create extension if not exists pg_net with schema extensions;

create table push_tokens (
  token       text primary key,                       -- one phone; moves to whoever signed in last
  employee_id uuid not null references employees(id) on delete cascade,
  updated_at  timestamptz not null default now()
);
create index push_tokens_employee on push_tokens (employee_id);
alter table push_tokens enable row level security;
create policy push_tokens_select on push_tokens for select to authenticated using (employee_id = auth.uid());
-- No write policy: the functions below write.

create function save_push_token(p_token text) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
begin
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$' then
    raise exception 'Invalid push token';
  end if;
  insert into push_tokens (token, employee_id) values (p_token, uid)
  on conflict (token) do update set employee_id = excluded.employee_id, updated_at = now();
end $$;

-- On sign-out, so the next person on the phone does not get these pop-ups. Own tokens only.
create function forget_push_token(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from push_tokens where token = p_token and employee_id = auth.uid()
$$;

create function push_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  msgs jsonb;
begin
  select jsonb_agg(jsonb_build_object(
           'to', token, 'title', new.title, 'body', new.body, 'sound', 'default',
           'channelId', 'default', 'priority', 'high', 'data', jsonb_build_object('link', new.link)))
    into msgs
    from push_tokens where employee_id = new.employee_id;
  if msgs is not null then
    perform net.http_post(
      url     := 'https://exp.host/--/api/v2/push/send',
      body    := msgs,
      headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb);
  end if;
  return new;
exception when others then
  return new;  -- a push problem must never block the in-app notification
end $$;

create trigger notifications_push after insert on notifications
for each row execute function push_notification();

revoke all on function save_push_token(text), forget_push_token(text), push_notification() from public, anon;
grant execute on function save_push_token(text), forget_push_token(text) to authenticated;
revoke all on push_tokens from anon;
