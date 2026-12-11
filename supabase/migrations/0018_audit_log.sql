-- Venxr People — audit log of admin actions (M0.6, 11 Dec 2026).
-- Triggers record who changed company settings and people records (employees, offices, leave rules, holidays,
-- policies, badges, expense categories, appraisal cycles) and every decision on a request, expense,
-- regularisation or badge nomination. HR reads it; nobody writes or deletes it except these triggers.

create table audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor_id   uuid references employees(id) on delete set null, -- null: the system (seed script, scheduled jobs)
  action     text not null check (action in ('insert', 'update', 'delete')),
  table_name text not null,
  row_id     text,
  changes    jsonb not null -- insert/delete: the row; update: {column: {from, to}} for changed columns only
);
create index audit_log_at on audit_log (at desc);
alter table audit_log enable row level security;
create policy audit_log_select on audit_log for select to authenticated using (is_admin());

create function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  o jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  r jsonb := coalesce(n, o);
  diff jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k.key, jsonb_build_object('from', o -> k.key, 'to', k.value)) into diff
      from jsonb_each(n) k where k.value is distinct from o -> k.key;
    if diff is null then return null; end if; -- nothing changed
  end if;
  insert into audit_log (actor_id, action, table_name, row_id, changes)
  values ((select id from employees where id = auth.uid()), lower(tg_op), tg_table_name,
          coalesce(r ->> 'id', r ->> 'slug', r ->> 'day', r ->> 'employee_id'), coalesce(diff, r));
  return null;
end $$;
revoke all on function audit_row() from public, anon, authenticated;

-- Settings and people records: every change.
create trigger audit after insert or update or delete on employees          for each row execute function audit_row();
create trigger audit after insert or update or delete on employee_private   for each row execute function audit_row();
create trigger audit after insert or update or delete on offices            for each row execute function audit_row();
create trigger audit after insert or update or delete on leave_types        for each row execute function audit_row();
create trigger audit after insert or update or delete on leave_pools        for each row execute function audit_row();
create trigger audit after insert or update or delete on holidays           for each row execute function audit_row();
create trigger audit after insert or update or delete on policies           for each row execute function audit_row();
create trigger audit after insert or update or delete on badges             for each row execute function audit_row();
create trigger audit after insert or update or delete on expense_categories for each row execute function audit_row();
create trigger audit after insert or update or delete on appraisal_cycles   for each row execute function audit_row();

-- Decisions: status changes only.
create trigger audit after update of status on requests       for each row when (old.status is distinct from new.status) execute function audit_row();
create trigger audit after update of status on expenses       for each row when (old.status is distinct from new.status) execute function audit_row();
create trigger audit after update of status on regularisations for each row when (old.status is distinct from new.status) execute function audit_row();
create trigger audit after update of status on badge_awards   for each row when (old.status is distinct from new.status) execute function audit_row();

revoke all on audit_log from anon;
