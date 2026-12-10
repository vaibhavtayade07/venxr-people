-- Venxr People — M4 Badges (PRD §10).
-- HR defines badges. Managers and HR award them with a citation; employees nominate, and the
-- nominee's manager chain (or HR) approves. Awarded badges are public: profile + company feed.

create table badges (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(trim(name)) > 0),
  -- fixed outlined icon set (lucide), so the app never renders an unknown icon
  icon        text not null check (icon in ('award','star','rocket','heart','zap','trophy','users','lightbulb')),
  description text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table badge_awards (
  id          uuid primary key default gen_random_uuid(),
  badge_id    uuid not null references badges(id),
  employee_id uuid not null references employees(id) on delete cascade,  -- who receives it
  awarded_by  uuid not null references employees(id) on delete cascade,  -- who awarded or nominated
  citation    text not null check (length(trim(citation)) > 0),
  status      text not null check (status in ('nominated','awarded','rejected')),
  decided_by  uuid references employees(id),
  decided_at  timestamptz,
  decision_note text,
  created_at  timestamptz not null default now(),
  check (employee_id <> awarded_by)
);
create index on badge_awards(employee_id, status);
create index on badge_awards(status, created_at desc);

alter table badges enable row level security;
alter table badge_awards enable row level security;

create policy badges_select on badges for select to authenticated using (my_role() is not null);
create policy badges_write on badges for all to authenticated using (is_admin()) with check (is_admin());

-- Awarded = public. Nominations: the nominator, HR, and the nominee's manager chain.
create policy badge_awards_select on badge_awards for select to authenticated
  using (my_role() is not null and (
    status = 'awarded' or awarded_by = auth.uid() or is_admin() or is_in_chain(employee_id, auth.uid())
  ));
-- No write policy: award_badge() / decide_nomination() write.

-- Managers (role or anyone with reports) and HR award directly; everyone else nominates.
create function can_award() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('manager','admin','super_admin'), false)
      or exists (select 1 from employees where manager_id = auth.uid() and is_active)
$$;

create function award_badge(p_badge_id uuid, p_employee_id uuid, p_citation text) returns badge_awards
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  b   badges;
  who employees;
  me  employees;
  a   badge_awards;
begin
  select * into b from badges where id = p_badge_id and is_active;
  if b.id is null then raise exception 'Please choose a badge'; end if;
  select * into who from employees where id = p_employee_id and is_active;
  if who.id is null then raise exception 'Please choose a colleague'; end if;
  if who.id = uid then raise exception 'You cannot give a badge to yourself'; end if;
  if coalesce(trim(p_citation), '') = '' then raise exception 'Please write why they earned it'; end if;
  select * into me from employees where id = uid;

  insert into badge_awards (badge_id, employee_id, awarded_by, citation, status, decided_by, decided_at)
  values (b.id, who.id, uid, trim(p_citation),
          case when can_award() then 'awarded' else 'nominated' end,
          case when can_award() then uid end,
          case when can_award() then now() end)
  returning * into a;

  if a.status = 'awarded' then
    perform notify(who.id, 'You received a badge', me.full_name || ' gave you "' || b.name || '"', '/badges');
  elsif who.manager_id is not null and who.manager_id <> uid then
    perform notify(who.manager_id, 'Badge nomination',
                   me.full_name || ' nominated ' || who.full_name || ' for "' || b.name || '"', '/badges');
  else
    perform notify(e.id, 'Badge nomination',
                   me.full_name || ' nominated ' || who.full_name || ' for "' || b.name || '"', '/badges')
       from employees e where e.role in ('admin','super_admin') and e.is_active and e.id not in (uid, who.id);
  end if;
  return a;
end $$;

create function decide_nomination(p_award_id uuid, p_approve boolean, p_note text default null) returns badge_awards
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  a   badge_awards;
  b   badges;
  who employees;
begin
  select * into a from badge_awards where id = p_award_id for update;
  if a.id is null then raise exception 'Nomination not found'; end if;
  if a.status <> 'nominated' then raise exception 'Already decided'; end if;
  if uid in (a.employee_id, a.awarded_by) then raise exception 'You cannot decide this nomination'; end if;
  if not (is_admin() or is_in_chain(a.employee_id, uid)) then raise exception 'Not allowed'; end if;

  update badge_awards
     set status = case when p_approve then 'awarded' else 'rejected' end,
         decided_by = uid, decided_at = now(), decision_note = nullif(trim(p_note), '')
   where id = a.id
  returning * into a;

  select * into b from badges where id = a.badge_id;
  select * into who from employees where id = a.employee_id;
  if p_approve then
    perform notify(a.employee_id, 'You received a badge', 'You were awarded "' || b.name || '"', '/badges');
    perform notify(a.awarded_by, 'Nomination approved', who.full_name || ' got "' || b.name || '"', '/badges');
  else
    perform notify(a.awarded_by, 'Nomination not approved',
                   who.full_name || ' for "' || b.name || '"' || coalesce(': ' || a.decision_note, ''), '/badges');
  end if;
  return a;
end $$;

revoke execute on function can_award(), award_badge(uuid, uuid, text), decide_nomination(uuid, boolean, text)
  from public, anon;
grant execute on function can_award(), award_badge(uuid, uuid, text), decide_nomination(uuid, boolean, text)
  to authenticated;
revoke all on badges, badge_awards from anon;
