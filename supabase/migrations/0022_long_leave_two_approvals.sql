-- Venxr People — two approvals for long leave (M2.6, 11 Dec 2026).
-- Leave of more than long_leave_days() working days needs a second approval: when a manager who is not HR approves
-- first, the request stays pending until someone above that manager, or HR, approves too. HR's approval is final
-- on its own. Either level can reject. WFH and short leave are unchanged (0003).

create function long_leave_days() returns numeric language sql immutable as $$ select 5::numeric $$;

alter table requests
  add column first_approved_by uuid references employees(id),
  add column first_approved_at timestamptz;

create or replace function decide_request(p_request_id uuid, p_approve boolean, p_note text default null) returns requests
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  req requests;
  what text;
  nxt uuid;
  me_name text;
begin
  select * into req from requests where id = p_request_id for update;
  if req.id is null then raise exception 'Request not found'; end if;
  if req.employee_id = uid then raise exception 'You cannot approve your own request'; end if;
  if not (is_admin() or is_in_chain(req.employee_id, uid)) then raise exception 'Not allowed'; end if;
  if req.status <> 'pending' then raise exception 'Already decided'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then
    raise exception 'Please add a comment when rejecting';
  end if;
  -- new in 0022: the second decision comes from above the first approver, or HR
  if req.first_approved_by is not null then
    if uid = req.first_approved_by then raise exception 'You already approved this. It needs a second approval'; end if;
    if not (is_admin() or is_in_chain(req.first_approved_by, uid)) then raise exception 'Not allowed'; end if;
  end if;

  -- new in 0022: first of two approvals for long leave
  if p_approve and req.kind = 'leave' and req.days > long_leave_days() and req.first_approved_by is null and not is_admin() then
    update requests set first_approved_by = uid, first_approved_at = now(), decision_note = nullif(trim(p_note), '')
     where id = req.id returning * into req;
    select manager_id, full_name into nxt, me_name from employees where id = uid;
    if nxt is not null then
      perform notify(nxt, 'Second approval needed',
                     me_name || ' approved ' || (select full_name from employees where id = req.employee_id) || '''s ' || req.days
                     || '-day leave on ' || date_label(req.start_date, req.end_date) || '. It needs your approval too.', '/approve');
    else
      perform notify(a.id, 'Second approval needed',
                     me_name || ' approved a ' || req.days || '-day leave on ' || date_label(req.start_date, req.end_date)
                     || '. It needs HR approval too.', '/approve')
         from employees a where a.role in ('admin', 'super_admin') and a.is_active and a.id not in (uid, req.employee_id);
    end if;
    perform notify(req.employee_id, 'First approval done',
                   me_name || ' approved your leave on ' || date_label(req.start_date, req.end_date)
                   || '. Leave over ' || long_leave_days() || ' days needs one more approval.', '/request/' || req.id);
    return req;
  end if;

  update requests
     set status = case when p_approve then 'approved'::req_status_t else 'rejected'::req_status_t end,
         decided_by = uid, decided_at = now(), decision_note = coalesce(nullif(trim(p_note), ''), decision_note)
   where id = req.id
  returning * into req;

  if p_approve and req.kind = 'leave' then
    insert into leave_balances (employee_id, leave_type_id, year, used)
    values (req.employee_id, req.leave_type_id, extract(year from req.start_date), req.days)
    on conflict (employee_id, leave_type_id, year) do update set used = leave_balances.used + excluded.used;
  end if;

  what := case when req.kind = 'wfh' then 'WFH' else 'leave' end;
  perform notify(req.employee_id,
                 'Request ' || req.status,
                 'Your ' || what || ' on ' || date_label(req.start_date, req.end_date) || ' was ' || req.status,
                 '/request/' || req.id);
  return req;
end $$;

revoke all on function long_leave_days() from public, anon;
grant execute on function long_leave_days() to authenticated;
