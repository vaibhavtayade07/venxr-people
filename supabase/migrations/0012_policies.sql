-- HR policy text for the policy bot (ask-policy Edge Function). Loaded from supabase/seed/policies/ by
-- `npm run policies` with the service role. Everyone signed in reads; the app never writes.
create table policies (
  slug       text primary key,
  title      text not null check (length(trim(title)) > 0),
  body       text not null check (length(trim(body)) > 0),
  updated_at timestamptz not null default now()
);

alter table policies enable row level security;
create policy policies_select on policies for select to authenticated using (my_role() is not null);
