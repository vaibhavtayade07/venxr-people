-- Venxr People — expense claims are handled by the claimant's manager line, not by HR (10 Dec 2026, PE decision).
-- Approve, pay and send back: the claimant's manager or anyone above them (is_in_chain).
-- HR (admin) steps in only for someone with no manager. Nobody handles their own claim.

create function can_handle_claim(p_employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_employee <> auth.uid() and (
    is_in_chain(p_employee, auth.uid())
    or (is_admin() and exists (select 1 from employees where id = p_employee and manager_id is null)))
$$;

drop policy expenses_select on expenses;
create policy expenses_select on expenses for select to authenticated
  using (employee_id = auth.uid() or can_handle_claim(employee_id));

drop policy receipts_select on storage.objects;
create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or can_handle_claim(((storage.foldername(name))[1])::uuid)));

create or replace function decide_claim(p_id uuid, p_approve boolean, p_note text default null) returns expenses
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  e expenses;
begin
  select * into e from expenses where id = p_id for update;
  if e.id is null then raise exception 'Claim not found'; end if;
  if e.employee_id = uid then raise exception 'You cannot approve your own claim'; end if;
  if not can_handle_claim(e.employee_id) then raise exception 'Not allowed'; end if;
  if e.status <> 'submitted' then raise exception 'Already decided'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Please add a reason when rejecting'; end if;

  update expenses
     set status = case when p_approve then 'approved'::expense_status_t else 'rejected'::expense_status_t end,
         decided_by = uid, decided_at = now(), reject_reason = case when p_approve then null else trim(p_note) end
   where id = e.id returning * into e;
  perform notify(e.employee_id, case when p_approve then 'Expense approved' else 'Expense rejected' end,
                 'EXP-' || e.ref || ' · ₹' || trim(to_char(e.amount, 'FM99,99,999.00')) ||
                 case when p_approve then ' · your manager pays it next' else ': ' || e.reject_reason end,
                 '/expense/' || e.id);
  return e;
end $$;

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
     where id = any(p_ids) and status = 'approved' returning *
  loop
    n := n + 1;
    perform notify(e.employee_id, 'Expense paid',
                   'EXP-' || e.ref || ' · ₹' || trim(to_char(e.amount, 'FM99,99,999.00')) || ' marked paid',
                   '/expense/' || e.id);
  end loop;
  return n;
end $$;

create or replace function send_back_claim(p_id uuid, p_note text) returns expenses
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  e expenses;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'Please add a reason'; end if;
  select * into e from expenses where id = p_id;
  if e.id is null or not can_handle_claim(e.employee_id) then raise exception 'Not allowed'; end if;
  update expenses set status = 'rejected', reject_reason = trim(p_note), decided_by = uid, decided_at = now()
   where id = p_id and status = 'approved' returning * into e;
  if e.id is null then raise exception 'Only approved claims can be sent back'; end if;
  perform notify(e.employee_id, 'Expense sent back', 'EXP-' || e.ref || ': ' || e.reject_reason, '/expense/' || e.id);
  return e;
end $$;

revoke execute on function can_handle_claim(uuid) from public, anon;
grant execute on function can_handle_claim(uuid) to authenticated;   -- used inside RLS policies
