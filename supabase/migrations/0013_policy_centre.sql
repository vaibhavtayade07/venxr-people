-- Venxr People — M6 policy centre (11 Dec 2026). Builds on 0012 (policies table, loaded by `npm run policies`).
-- Adds category, version and effective date, keeps every version, and tracks who read which version.
-- Design: "16 - Policy centre" (category chips, New/Read, "1 to read" banner), "17 - Policy reader" (version history).

alter table policies
  add column category       text not null default 'conduct' check (category in ('time_off', 'money', 'conduct')),
  add column version        int  not null default 1,
  add column effective_date date not null default ist_today();

-- Every version of every policy; the current one is also in policies.
create table policy_versions (
  slug           text not null references policies(slug) on delete cascade on update cascade,
  version        int  not null,
  title          text not null,
  body           text not null,
  effective_date date not null,
  created_at     timestamptz not null default now(),
  primary key (slug, version)
);
alter table policy_versions enable row level security;
create policy policy_versions_select on policy_versions for select to authenticated using (my_role() is not null);

-- The loader only upserts slug/title/body/category/effective_date: a changed body bumps the version here,
-- and a changed body without a new effective date takes today's.
create function policies_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.version := old.version;
    if new.body is distinct from old.body then
      new.version := old.version + 1;
      new.updated_at := now();
      if new.effective_date is not distinct from old.effective_date then new.effective_date := ist_today(); end if;
    end if;
  end if;
  return new;
end $$;
create trigger policies_version before insert or update on policies for each row execute function policies_version();

create function policies_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into policy_versions (slug, version, title, body, effective_date)
  values (new.slug, new.version, new.title, new.body, new.effective_date)
  on conflict (slug, version) do update set title = excluded.title, effective_date = excluded.effective_date;
  return null;
end $$;
create trigger policies_history after insert or update on policies for each row execute function policies_history();

-- Versions already loaded by 0012.
insert into policy_versions (slug, version, title, body, effective_date)
select slug, version, title, body, effective_date from policies on conflict do nothing;

-- Which version each employee last opened. A policy is "New" until its current version is read.
create table policy_reads (
  employee_id uuid not null references employees(id) on delete cascade,
  slug        text not null references policies(slug) on delete cascade on update cascade,
  version     int  not null,
  read_at     timestamptz not null default now(),
  primary key (employee_id, slug)
);
alter table policy_reads enable row level security;
create policy policy_reads_select on policy_reads for select to authenticated using (employee_id = auth.uid() or is_admin());
-- No write policy: mark_policy_read() writes.

create function mark_policy_read(p_slug text) returns policy_reads
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  v int;
  r policy_reads;
begin
  select version into v from policies where slug = p_slug;
  if v is null then raise exception 'Policy not found'; end if;
  insert into policy_reads (employee_id, slug, version) values (uid, p_slug, v)
  on conflict (employee_id, slug) do update set version = excluded.version, read_at = now()
  returning * into r;
  return r;
end $$;

revoke execute on function mark_policy_read(text), policies_version(), policies_history() from public, anon;
grant execute on function mark_policy_read(text) to authenticated;
revoke all on policy_versions, policy_reads from anon;
