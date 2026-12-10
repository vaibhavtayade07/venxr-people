-- Venxr People — M8/M9 stretch items (10 Dec 2026).
-- M8: skip-level review, 360° peer feedback, HR calibration. M9: monthly 1:1 check-ins, continuous feedback.
-- (The team goal dashboard is read-only and uses the goals table as it is.)

-- ---------- M8 skip-level review ----------
-- Anyone above the person's direct manager may add a skip-level note once the manager has reviewed.
alter table appraisals
  add column skip_review text,
  add column skip_by uuid references employees(id),
  add column skip_at timestamptz,
  add column calibrated_rating int,
  add column calibration_note text,
  add column calibrated_by uuid references employees(id);

create function submit_skip_review(p_id uuid, p_text text) returns appraisals
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  a appraisals;
  direct uuid;
begin
  select * into a from appraisals where id = p_id for update;
  if a.id is null then raise exception 'Appraisal not found'; end if;
  select manager_id into direct from employees where id = a.employee_id;
  if a.employee_id = uid or direct is null or direct = uid or not is_in_chain(a.employee_id, uid) then
    raise exception 'Only a skip-level manager can add this';
  end if;
  if (select status from appraisal_cycles where id = a.cycle_id) <> 'open' then raise exception 'This cycle is closed'; end if;
  if a.status <> 'reviewed' then raise exception 'Waiting for the manager review first'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'Please write your note'; end if;
  update appraisals set skip_review = trim(p_text), skip_by = uid, skip_at = now() where id = a.id returning * into a;
  return a;
end $$;

-- ---------- M8 calibration (HR) ----------
-- HR may adjust a reviewed rating with a reason; the manager's original rating is kept.
create function calibrate_rating(p_id uuid, p_rating int, p_note text) returns appraisals
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  a appraisals;
  c appraisal_cycles;
begin
  if not is_admin() then raise exception 'Only HR can calibrate ratings'; end if;
  select * into a from appraisals where id = p_id for update;
  if a.id is null then raise exception 'Appraisal not found'; end if;
  if a.employee_id = uid then raise exception 'You cannot calibrate your own rating'; end if;
  select * into c from appraisal_cycles where id = a.cycle_id;
  if c.status <> 'open' then raise exception 'This cycle is closed'; end if;
  if a.status <> 'reviewed' then raise exception 'Only reviewed appraisals can be calibrated'; end if;
  if p_rating is null or p_rating not between 1 and c.scale_max then raise exception 'Rating must be between 1 and %', c.scale_max; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Please add a reason for the change'; end if;
  update appraisals set calibrated_rating = p_rating, calibration_note = trim(p_note), calibrated_by = uid
   where id = a.id returning * into a;
  return a;
end $$;

-- ---------- M8 360° peer feedback ----------
create table peer_feedback (
  id           uuid primary key default gen_random_uuid(),
  appraisal_id uuid not null references appraisals(id) on delete cascade,
  peer_id      uuid not null references employees(id),
  requested_by uuid not null references employees(id),
  text         text,
  status       text not null default 'pending' check (status in ('pending', 'given')),
  created_at   timestamptz not null default now(),
  given_at     timestamptz,
  unique (appraisal_id, peer_id)
);
alter table peer_feedback enable row level security;
-- The peer sees their own request; the manager line and HR see who said what.
-- The person being appraised reads it only through peer_feedback_for(), without names.
create policy peer_feedback_select on peer_feedback for select to authenticated
  using (peer_id = auth.uid() or is_admin()
         or exists (select 1 from appraisals a where a.id = appraisal_id and manages(a.employee_id)));

create function request_peer_feedback(p_appraisal uuid, p_peer uuid) returns peer_feedback
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  a appraisals;
  f peer_feedback;
  who text;
begin
  select * into a from appraisals where id = p_appraisal;
  if a.id is null or not (a.employee_id = uid or manages(a.employee_id)) then raise exception 'Not allowed'; end if;
  if (select status from appraisal_cycles where id = a.cycle_id) <> 'open' then raise exception 'This cycle is closed'; end if;
  if p_peer = a.employee_id then raise exception 'Pick someone other than the person being reviewed'; end if;
  if not exists (select 1 from employees where id = p_peer and is_active) then raise exception 'Colleague not found'; end if;
  if (select count(*) from peer_feedback where appraisal_id = a.id) >= 8 then raise exception 'At most 8 peers per appraisal'; end if;
  insert into peer_feedback (appraisal_id, peer_id, requested_by) values (a.id, p_peer, uid)
  on conflict (appraisal_id, peer_id) do nothing returning * into f;
  if f.id is null then raise exception 'Already asked this colleague'; end if;
  select full_name into who from employees where id = a.employee_id;
  perform notify(p_peer, 'Feedback requested', 'Share feedback on ' || who || ' for their appraisal', '/appraisals');
  return f;
end $$;

create function give_peer_feedback(p_id uuid, p_text text) returns peer_feedback
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  f peer_feedback;
begin
  if coalesce(trim(p_text), '') = '' then raise exception 'Please write your feedback'; end if;
  update peer_feedback pf set text = trim(p_text), status = 'given', given_at = now()
   where pf.id = p_id and pf.peer_id = uid and pf.status = 'pending'
     and (select c.status from appraisals a join appraisal_cycles c on c.id = a.cycle_id where a.id = pf.appraisal_id) = 'open'
  returning * into f;
  if f.id is null then raise exception 'This feedback request is not open'; end if;
  return f;
end $$;

-- Feedback on one appraisal. The person being reviewed gets the text without names.
create function peer_feedback_for(p_appraisal uuid)
returns table (id uuid, peer_name text, text text, status text, given_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  a appraisals;
  is_owner boolean;
begin
  select * into a from appraisals ap where ap.id = p_appraisal;
  if a.id is null or not (a.employee_id = uid or manages(a.employee_id) or is_admin()) then raise exception 'Not allowed'; end if;
  is_owner := a.employee_id = uid;
  return query
    select f.id, case when is_owner then null else e.full_name end, f.text, f.status, f.given_at
      from peer_feedback f join employees e on e.id = f.peer_id
     where f.appraisal_id = a.id
     order by f.given_at nulls last;
end $$;

-- Requests waiting for the caller, with who they are about.
create function my_peer_requests()
returns table (id uuid, appraisal_id uuid, about text, cycle text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select f.id, f.appraisal_id, e.full_name, c.name, f.created_at
    from peer_feedback f
    join appraisals a on a.id = f.appraisal_id
    join appraisal_cycles c on c.id = a.cycle_id
    join employees e on e.id = a.employee_id
   where f.peer_id = auth.uid() and f.status = 'pending' and c.status = 'open'
   order by f.created_at
$$;

-- ---------- M9 monthly 1:1 check-ins ----------
create table one_on_ones (
  id             uuid primary key default gen_random_uuid(),
  employee_id    uuid not null references employees(id),
  month          date not null check (extract(day from month) = 1),
  manager_notes  text,
  employee_notes text,
  manager_by     uuid references employees(id),
  updated_at     timestamptz not null default now(),
  unique (employee_id, month)
);
alter table one_on_ones enable row level security;
create policy one_on_ones_select on one_on_ones for select to authenticated
  using (employee_id = auth.uid() or manages(employee_id) or is_admin());

-- The employee writes their side; the manager line writes theirs. Current or past months only.
create function save_one_on_one(p_employee uuid, p_month date, p_notes text) returns one_on_ones
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  m date := date_trunc('month', p_month)::date;
  r one_on_ones;
begin
  if p_month is null or m > date_trunc('month', ist_today())::date then raise exception 'Pick this month or an earlier one'; end if;
  if coalesce(trim(p_notes), '') = '' then raise exception 'Please write your notes'; end if;
  if p_employee = uid then
    insert into one_on_ones (employee_id, month, employee_notes) values (uid, m, trim(p_notes))
    on conflict (employee_id, month) do update set employee_notes = excluded.employee_notes, updated_at = now()
    returning * into r;
  elsif manages(p_employee) then
    insert into one_on_ones (employee_id, month, manager_notes, manager_by) values (p_employee, m, trim(p_notes), uid)
    on conflict (employee_id, month) do update set manager_notes = excluded.manager_notes, manager_by = uid, updated_at = now()
    returning * into r;
  else
    raise exception 'Not allowed';
  end if;
  return r;
end $$;

-- ---------- M9 continuous feedback ----------
create table feedback (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid not null references employees(id),
  to_id      uuid not null references employees(id),
  kind       text not null check (kind in ('praise', 'suggestion')),
  text       text not null check (length(trim(text)) > 0),
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
create index feedback_to on feedback(to_id, created_at desc);
alter table feedback enable row level security;
-- Giver, receiver, the receiver's manager line and HR.
create policy feedback_select on feedback for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid() or manages(to_id) or is_admin());

create function give_feedback(p_to uuid, p_kind text, p_text text) returns feedback
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  f feedback;
  me text;
begin
  if p_to = uid then raise exception 'Pick a colleague, not yourself'; end if;
  if not exists (select 1 from employees where id = p_to and is_active) then raise exception 'Colleague not found'; end if;
  if p_kind not in ('praise', 'suggestion') then raise exception 'Choose praise or suggestion'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'Please write your feedback'; end if;
  insert into feedback (from_id, to_id, kind, text) values (uid, p_to, p_kind, trim(p_text)) returning * into f;
  select full_name into me from employees where id = uid;
  perform notify(p_to, case when p_kind = 'praise' then 'You got praise' else 'You got a suggestion' end,
                 me || ': ' || left(f.text, 80), '/feedback');
  return f;
end $$;

-- ---------- grants ----------
revoke execute on function
  submit_skip_review(uuid, text), calibrate_rating(uuid, int, text), request_peer_feedback(uuid, uuid),
  give_peer_feedback(uuid, text), peer_feedback_for(uuid), my_peer_requests(), save_one_on_one(uuid, date, text),
  give_feedback(uuid, text, text)
from public, anon;
grant execute on function
  submit_skip_review(uuid, text), calibrate_rating(uuid, int, text), request_peer_feedback(uuid, uuid),
  give_peer_feedback(uuid, text), peer_feedback_for(uuid), my_peer_requests(), save_one_on_one(uuid, date, text),
  give_feedback(uuid, text, text)
to authenticated;
revoke all on peer_feedback, one_on_ones, feedback from anon;
