-- Venxr People — M5 expense claims (PRD §10, refreshed designs pages 10–14), 10 Dec 2026.
-- Flow: submitted → (manager chain or HR) approved / rejected → (HR as Finance) paid, or sent back.
-- Receipts live in the private Storage bucket `receipts` at <employee_id>/<uuid>.jpg.
-- Not built: advances, receipt OCR, payout-run dates.

create table expense_categories (
  name      text primary key,
  limit_inr numeric(10,2),             -- soft limit: over-limit claims are flagged, not refused; null = no limit
  sort      int not null default 0
);
insert into expense_categories (name, limit_inr, sort) values
  ('Travel', 5000, 1), ('Client meeting', 2500, 2), ('Small purchase', 1000, 3), ('Other', null, 4)
on conflict do nothing;

create type expense_status_t as enum ('submitted', 'approved', 'rejected', 'paid', 'withdrawn');

create table expenses (
  id           uuid primary key default gen_random_uuid(),
  ref          bigint generated always as identity (start with 1001) unique,   -- shown as EXP-1001
  employee_id  uuid not null references employees(id),
  category     text not null references expense_categories(name),
  amount       numeric(10,2) not null check (amount > 0 and amount <= 200000),
  spent_on     date not null,
  description  text not null check (length(trim(description)) > 0),
  receipt_path text,
  status       expense_status_t not null default 'submitted',
  approver_id  uuid references employees(id),
  decided_by   uuid references employees(id),
  decided_at   timestamptz,
  reject_reason text,
  paid_by      uuid references employees(id),
  paid_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index expenses_employee on expenses(employee_id, created_at desc);
create index expenses_status on expenses(status, spent_on);

alter table expense_categories enable row level security;
alter table expenses enable row level security;
create policy expense_categories_select on expense_categories for select to authenticated using (my_role() is not null);
create policy expense_categories_write on expense_categories for all to authenticated using (is_admin()) with check (is_admin());
-- Same chain rule as requests; HR (Finance) sees everyone. No write policy: RPCs only.
create policy expenses_select on expenses for select to authenticated
  using (employee_id = auth.uid() or is_admin() or is_in_chain(employee_id, auth.uid()));

-- ---------- storage: private receipts bucket ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- Upload only into your own folder; read your own, your reports' (chain) and, for HR, everyone's.
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text);
create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (
    (storage.foldername(name))[1] = auth.uid()::text or is_admin()
    or is_in_chain(((storage.foldername(name))[1])::uuid, auth.uid())));

-- ---------- RPCs ----------
create function create_claim(p_category text, p_amount numeric, p_spent_on date, p_description text, p_receipt_path text default null)
returns expenses
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  me  employees;
  e   expenses;
  label text;
begin
  select * into me from employees where id = uid;
  if not exists (select 1 from expense_categories where name = p_category) then raise exception 'Please choose a category'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Please enter the amount'; end if;
  if p_amount > 200000 then raise exception 'Amount looks too high. Contact Finance for large claims'; end if;
  if p_spent_on is null or p_spent_on > ist_today() then raise exception 'Date spent cannot be in the future'; end if;
  if p_spent_on < ist_today() - 90 then raise exception 'Claims must be made within 90 days of spending'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'Please add a description'; end if;
  if p_receipt_path is not null and (
       split_part(p_receipt_path, '/', 1) <> uid::text
       or not exists (select 1 from storage.objects where bucket_id = 'receipts' and name = p_receipt_path)) then
    raise exception 'Receipt upload not found. Please add the photo again';
  end if;

  insert into expenses (employee_id, category, amount, spent_on, description, receipt_path, approver_id)
  values (uid, p_category, round(p_amount, 2), p_spent_on, trim(p_description), p_receipt_path, me.manager_id)
  returning * into e;

  label := me.full_name || ' claimed ₹' || trim(to_char(e.amount, 'FM99,99,999.00')) || ' for ' || lower(p_category);
  if me.manager_id is not null then
    perform notify(me.manager_id, 'Expense claim', label, '/approve');
  else
    perform notify(a.id, 'Expense claim', label, '/approve')
       from employees a where a.role in ('admin','super_admin') and a.is_active and a.id <> uid;
  end if;
  return e;
end $$;

create function decide_claim(p_id uuid, p_approve boolean, p_note text default null) returns expenses
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  e expenses;
begin
  select * into e from expenses where id = p_id for update;
  if e.id is null then raise exception 'Claim not found'; end if;
  if e.employee_id = uid then raise exception 'You cannot approve your own claim'; end if;
  if not (is_admin() or is_in_chain(e.employee_id, uid)) then raise exception 'Not allowed'; end if;
  if e.status <> 'submitted' then raise exception 'Already decided'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Please add a reason when rejecting'; end if;

  update expenses
     set status = case when p_approve then 'approved'::expense_status_t else 'rejected'::expense_status_t end,
         decided_by = uid, decided_at = now(), reject_reason = case when p_approve then null else trim(p_note) end
   where id = e.id returning * into e;
  perform notify(e.employee_id, case when p_approve then 'Expense approved' else 'Expense rejected' end,
                 'EXP-' || e.ref || ' · ₹' || trim(to_char(e.amount, 'FM99,99,999.00')) ||
                 case when p_approve then ' · Finance pays it next' else ': ' || e.reject_reason end,
                 '/expense/' || e.id);
  return e;
end $$;

-- Finance (HR) marks approved claims paid. Nobody marks their own claim paid.
create function pay_claims(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  e expenses;
  n integer := 0;
begin
  if not is_admin() then raise exception 'Only Finance (HR) can mark claims paid'; end if;
  if exists (select 1 from expenses where id = any(p_ids) and employee_id = uid) then
    raise exception 'You cannot mark your own claim paid';
  end if;
  for e in
    update expenses set status = 'paid', paid_by = uid, paid_at = now()
     where id = any(p_ids) and status = 'approved' returning *
  loop
    n := n + 1;
    perform notify(e.employee_id, 'Expense paid',
                   'EXP-' || e.ref || ' · ₹' || trim(to_char(e.amount, 'FM99,99,999.00')) || ' paid to your salary account',
                   '/expense/' || e.id);
  end loop;
  return n;
end $$;

-- Finance sends an approved claim back (e.g. receipt does not match); it ends as rejected with the reason.
create function send_back_claim(p_id uuid, p_note text) returns expenses
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  e expenses;
begin
  if not is_admin() then raise exception 'Only Finance (HR) can send a claim back'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Please add a reason'; end if;
  update expenses set status = 'rejected', reject_reason = trim(p_note), decided_by = uid, decided_at = now()
   where id = p_id and status = 'approved' and employee_id <> uid returning * into e;
  if e.id is null then raise exception 'Only approved claims of other people can be sent back'; end if;
  perform notify(e.employee_id, 'Expense sent back', 'EXP-' || e.ref || ': ' || e.reject_reason, '/expense/' || e.id);
  return e;
end $$;

create function withdraw_claim(p_id uuid) returns expenses
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  e expenses;
begin
  update expenses set status = 'withdrawn' where id = p_id and employee_id = uid and status = 'submitted' returning * into e;
  if e.id is null then raise exception 'Only your own claims waiting for approval can be withdrawn'; end if;
  return e;
end $$;

-- ---------- grants ----------
revoke execute on function
  create_claim(text, numeric, date, text, text), decide_claim(uuid, boolean, text), pay_claims(uuid[]),
  send_back_claim(uuid, text), withdraw_claim(uuid)
from public, anon;
grant execute on function
  create_claim(text, numeric, date, text, text), decide_claim(uuid, boolean, text), pay_claims(uuid[]),
  send_back_claim(uuid, text), withdraw_claim(uuid)
to authenticated;
revoke all on expenses, expense_categories from anon;
