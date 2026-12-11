-- Venxr People — expense advances and settlement (M5.7, 11 Dec 2026).
-- An advance is an expenses row with kind 'advance': asked for up front, approved and paid like a claim (0009).
-- Later claims can be filed against it. Settling the advance marks those approved claims paid (they were covered
-- by the advance, so pay_claims skips them) and records the balance: above 0 the employee returns it,
-- below 0 the company owes it.

alter table expenses
  add column kind           text not null default 'claim' check (kind in ('claim', 'advance')),
  add column advance_id     uuid references expenses(id),
  add column settled_at     timestamptz,
  add column settled_by     uuid references employees(id),
  add column settle_balance numeric(10,2); -- advance − claims against it, at settlement

create function request_advance(p_category text, p_amount numeric, p_description text) returns expenses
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
  if p_amount > 200000 then raise exception 'Amount looks too high. Contact Finance for large advances'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'Please say what the advance is for'; end if;
  if exists (select 1 from expenses where employee_id = uid and kind = 'advance' and settled_at is null
             and status in ('submitted', 'approved', 'paid')) then
    raise exception 'Settle your open advance before asking for another';
  end if;

  insert into expenses (employee_id, kind, category, amount, spent_on, description, approver_id)
  values (uid, 'advance', p_category, round(p_amount, 2), ist_today(), trim(p_description), me.manager_id)
  returning * into e;
  label := me.full_name || ' asked for a ₹' || trim(to_char(e.amount, 'FM99,99,999.00')) || ' advance for ' || lower(p_category);
  if me.manager_id is not null then
    perform notify(me.manager_id, 'Advance request', label, '/approve');
  else
    perform notify(a.id, 'Advance request', label, '/approve')
       from employees a where a.role in ('admin', 'super_admin') and a.is_active and a.id <> uid;
  end if;
  return e;
end $$;

-- The claimant files a claim (create_claim) and then puts it against their open advance.
create function set_claim_advance(p_claim uuid, p_advance uuid) returns expenses
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  e expenses;
begin
  if not exists (select 1 from expenses where id = p_advance and employee_id = uid and kind = 'advance'
                 and status in ('approved', 'paid') and settled_at is null) then
    raise exception 'Advance not found or already settled';
  end if;
  update expenses set advance_id = p_advance
   where id = p_claim and employee_id = uid and kind = 'claim' and status = 'submitted' and advance_id is null
  returning * into e;
  if e.id is null then raise exception 'Only your own new claims can go against an advance'; end if;
  return e;
end $$;

-- 0009's pay_claims, skipping claims filed against an advance: settle_advance() covers those.
create or replace function pay_claims(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  e expenses;
  n integer := 0;
begin
  if exists (select 1 from expenses where id = any(p_ids) and employee_id = uid) then
    raise exception 'You cannot mark your own claim paid';
  end if;
  if exists (select 1 from expenses where id = any(p_ids) and not can_handle_claim(employee_id)) then
    raise exception 'Only the claimant''s manager can mark it paid';
  end if;
  for e in
    update expenses set status = 'paid', paid_by = uid, paid_at = now()
     where id = any(p_ids) and status = 'approved' and advance_id is null returning *
  loop
    n := n + 1;
    perform notify(e.employee_id, case when e.kind = 'advance' then 'Advance paid' else 'Expense paid' end,
                   'EXP-' || e.ref || ' · ₹' || trim(to_char(e.amount, 'FM99,99,999.00')) || ' marked paid',
                   '/expense/' || e.id);
  end loop;
  return n;
end $$;

create function settle_advance(p_id uuid) returns expenses
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  a expenses;
  total numeric(10,2);
  msg text;
begin
  select * into a from expenses where id = p_id and kind = 'advance' for update;
  if a.id is null then raise exception 'Advance not found'; end if;
  if not can_handle_claim(a.employee_id) then raise exception 'Only the claimant''s manager can settle it'; end if;
  if a.status <> 'paid' then raise exception 'Mark the advance paid before settling it'; end if;
  if a.settled_at is not null then raise exception 'Already settled'; end if;
  if exists (select 1 from expenses where advance_id = a.id and status = 'submitted') then
    raise exception 'Decide the claims against this advance first';
  end if;

  select coalesce(sum(amount), 0) into total from expenses where advance_id = a.id and status in ('approved', 'paid');
  update expenses set status = 'paid', paid_by = uid, paid_at = now() where advance_id = a.id and status = 'approved';
  update expenses set settled_at = now(), settled_by = uid, settle_balance = a.amount - total where id = a.id returning * into a;

  msg := case when a.settle_balance > 0 then 'Please return ₹' || trim(to_char(a.settle_balance, 'FM99,99,999.00')) || ' to Finance'
              when a.settle_balance < 0 then '₹' || trim(to_char(-a.settle_balance, 'FM99,99,999.00')) || ' more is due to you'
              else 'Fully used' end;
  perform notify(a.employee_id, 'Advance settled', 'EXP-' || a.ref || ' · ' || msg, '/expense/' || a.id);
  return a;
end $$;

revoke all on function request_advance(text, numeric, text), set_claim_advance(uuid, uuid), settle_advance(uuid) from public, anon;
grant execute on function request_advance(text, numeric, text), set_claim_advance(uuid, uuid), settle_advance(uuid) to authenticated;
