-- Venxr People — RPC and RLS tests (PRD §18).
-- Run in the Supabase SQL editor or with psql. Everything runs in one transaction and is rolled back,
-- so it is safe against the real project. Any failed check raises and aborts with its message.

begin;

-- Act as a signed-in user (what supabase-js does via the JWT).
create or replace function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', uid::text, true)
$$;

-- Fixture: CEO (super_admin) -> Lead (manager) -> Dev (employee); Other (employee) outside the chain.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 't-ceo@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 't-lead@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', 't-dev@test.local'),
  ('00000000-0000-0000-0000-0000000000a4', 't-other@test.local');
insert into employees (id, email, full_name, role, department) values
  ('00000000-0000-0000-0000-0000000000a1', 't-ceo@test.local',   'T Ceo',   'super_admin', 'Leadership'),
  ('00000000-0000-0000-0000-0000000000a2', 't-lead@test.local',  'T Lead',  'manager',     'Eng'),
  ('00000000-0000-0000-0000-0000000000a3', 't-dev@test.local',   'T Dev',   'employee',    'Eng'),
  ('00000000-0000-0000-0000-0000000000a4', 't-other@test.local', 'T Other', 'employee',    'Sales');
update employees set manager_id = '00000000-0000-0000-0000-0000000000a1' where id = '00000000-0000-0000-0000-0000000000a2';
update employees set manager_id = '00000000-0000-0000-0000-0000000000a2' where id = '00000000-0000-0000-0000-0000000000a3';
update employees set manager_id = '00000000-0000-0000-0000-0000000000a1' where id = '00000000-0000-0000-0000-0000000000a4';
insert into offices (name, lat, lng, radius_m) values ('T Office', 18.5204, 73.8567, 150);
insert into leave_types (name, yearly_quota) values ('T Casual', 2);

do $$
declare
  ceo   uuid := '00000000-0000-0000-0000-0000000000a1';
  lead  uuid := '00000000-0000-0000-0000-0000000000a2';
  dev   uuid := '00000000-0000-0000-0000-0000000000a3';
  other uuid := '00000000-0000-0000-0000-0000000000a4';
  qn    bigint;
  qid   uuid;
  yr    int;
  before numeric;
  adv   uuid;
  c1    uuid;
  c2    uuid;
  ltl   uuid;
  s6    date;
  lt    uuid := (select id from leave_types where name = 'T Casual');
  nextmon date := ist_today() + (8 - extract(isodow from ist_today())::int);  -- next Monday
  r requests;
  a attendance;
  failed boolean;
  msg text;
  -- first Monday of next March: a month no other test touches
  d1 date := make_date(extract(year from ist_today())::int + 1, 3, 1)
             + ((8 - extract(isodow from make_date(extract(year from ist_today())::int + 1, 3, 1))::int) % 7);
  b json;
  bdg uuid;
  aw badge_awards;
  g regularisations;
  far date := ist_today() + (8 - extract(isodow from ist_today())::int) + 21;  -- a Monday 3 weeks after next
  sick uuid;
  earned uuid;
  mental uuid;
  ex expenses;
  ex2 expenses;
  rpath text := '00000000-0000-0000-0000-0000000000a3/t-receipt.jpg';
  cyc appraisal_cycles;
  ap appraisals;
  gl goals;
  pf peer_feedback;
  oo one_on_ones;
  po policies;
  pr policy_reads;
  tq record;
begin
  -- 1. distance self-check: 0.01° latitude ≈ 1112 m
  assert round(distance_m(18.5204, 73.8567, 18.5304, 73.8567)) = 1112, 'distance_m self-check';

  -- 2. cycle guard
  begin
    update employees set manager_id = dev where id = lead;
    raise exception 'FAIL: cycle allowed';
  exception when others then
    assert sqlerrm like '%cycle%', 'cycle guard: ' || sqlerrm;
  end;

  -- 3. check-in requires consent
  perform pg_temp.login(dev);
  begin
    perform check_in(18.5204, 73.8567, 10, false);
    raise exception 'FAIL: check-in without consent';
  exception when others then
    assert sqlerrm = 'Please accept location consent first', sqlerrm;
  end;
  perform accept_location_consent();

  -- 4. mocked location refused
  begin
    perform check_in(18.5204, 73.8567, 10, true);
    raise exception 'FAIL: mocked accepted';
  exception when others then
    assert sqlerrm like 'Mock location%', sqlerrm;
  end;

  -- 5. outside the square (≈ 500 m north, half-side 150) refused with the distance past its edge
  begin
    perform check_in(18.5249, 73.8567, 10, false);
    raise exception 'FAIL: outside geofence accepted';
  exception when others then
    assert sqlerrm like 'You are 3__ m outside the T Office office area', sqlerrm;
  end;

  -- 6. a square, not a circle: 140 m north and 140 m east (≈ 198 m away, outside a 150 m circle) is inside
  select * into a from check_in(18.521659, 73.858028, 10, false);
  assert a.mode = 'office' and a.check_out_at is null, 'check-in inside';

  -- 7. second check-in refused while a session is open (0027)
  begin
    perform check_in(18.5204, 73.8567, 10, false);
    raise exception 'FAIL: double check-in';
  exception when others then
    assert sqlerrm = 'You are already checked in', sqlerrm;
  end;

  -- 7b. auto check-out (0026): needs consent v2; inside resets the timer; 5 min outside closes the day
  begin
    perform report_location(18.5249, 73.8567, 10, false);
    raise exception 'FAIL: report_location without background consent';
  exception when others then
    assert sqlerrm = 'Please accept auto check-out consent first', sqlerrm;
  end;
  perform accept_location_consent(true);
  assert report_location(18.521659, 73.858028, 10, false) = 'inside', 'corner of square is inside';
  assert report_location(18.5249, 73.8567, 10, false) = 'outside', 'first fix outside';
  assert report_location(18.5249, 73.8567, 10, true) = 'ignored', 'mocked fix ignored';
  assert report_location(18.5204, 73.8567, 10, false) = 'inside', 'back inside';
  assert (select outside_since from attendance where employee_id = dev) is null, 'return clears timer';
  assert report_location(18.5249, 73.8567, 10, false) = 'outside', 'outside again';
  update attendance set check_in_at = now() - interval '2 hours', outside_since = now() - interval '6 minutes'
   where employee_id = dev;  -- now() is fixed inside a transaction, so fake the 6 minutes
  assert report_location(18.5249, 73.8567, 10, false) = 'checked_out', '5 min outside closes';
  select * into a from attendance where employee_id = dev;
  assert a.geo_closed and a.check_out_at = now() - interval '6 minutes', 'closed at the moment they left';
  -- HR is told (0029); the manager and the person are not
  assert (select count(*) from notifications where employee_id = ceo and title = 'Auto checked out'
           and body like 'T Dev left T Office at %' and link = '/team/attendance') = 1, 'HR notified of auto check-out';
  assert not exists (select 1 from notifications where employee_id in (dev, lead) and title = 'Auto checked out'),
         'only HR notified of auto check-out';
  assert report_location(18.5249, 73.8567, 10, false) = 'none', 'nothing open after close';
  -- a dead phone is still closed by auto_close_open_attendance
  update attendance set check_out_at = null, geo_closed = false, outside_since = now() - interval '6 minutes'
   where employee_id = dev;
  perform auto_close_open_attendance();
  assert (select geo_closed from attendance where employee_id = dev), 'auto_close closes left-office day';
  assert (select count(*) from notifications where employee_id = ceo and title = 'Auto checked out') = 2,
         'HR notified when auto_close closes it too';
  update attendance set check_out_at = null, geo_closed = false, outside_since = null where employee_id = dev;

  -- 8. check-out anywhere
  select * into a from check_out(19.0, 72.8);
  assert a.check_out_at is not null, 'check-out';

  -- 8b. check in again after a check-out (0027): a new session, never late, one open at a time
  select * into a from check_in(18.5204, 73.8567, 10, false);
  assert a.check_out_at is null and a.late_minutes = 0, 'second session open and not late';
  assert (select count(*) from attendance where employee_id = dev and work_date = ist_today()) = 2, 'two sessions today';
  begin
    perform check_in(18.5204, 73.8567, 10, false);
    raise exception 'FAIL: two open sessions';
  exception when others then
    assert sqlerrm = 'You are already checked in', sqlerrm;
  end;
  select * into a from check_out(18.5204, 73.8567);
  assert a.check_out_at is not null, 'second check-out';

  -- 9. dev cannot write attendance directly (RLS, no write policy)
  set local role authenticated;
  update attendance set check_in_at = now() - interval '10 hours' where employee_id = dev;
  get diagnostics failed = row_count;
  assert failed::int = 0, 'direct attendance update must touch 0 rows';
  -- other employee's data invisible to dev
  assert (select count(*) from attendance where employee_id <> dev) = 0, 'dev sees only own attendance';
  reset role;

  -- 10. leave request -> self-approval blocked -> non-chain blocked -> chain manager approves -> balance up
  perform pg_temp.login(dev);
  select * into r from create_request('leave', nextmon, nextmon, 'full', lt, 'family function');
  assert r.status = 'pending' and r.days = 1 and r.approver_id = lead, 'create leave';
  begin
    perform decide_request(r.id, true, null);
    raise exception 'FAIL: self-approval';
  exception when others then
    assert sqlerrm = 'You cannot approve your own request', sqlerrm;
  end;

  perform pg_temp.login(other);
  begin
    perform decide_request(r.id, true, null);
    raise exception 'FAIL: non-chain approval';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;

  perform pg_temp.login(lead);
  begin
    perform decide_request(r.id, false, '  ');
    raise exception 'FAIL: reject without note';
  exception when others then
    assert sqlerrm like 'Please add a comment%', sqlerrm;
  end;
  perform decide_request(r.id, true, null);
  assert (select used from leave_balances where employee_id = dev and leave_type_id = lt) = 1, 'balance +1';
  assert exists (select 1 from notifications where employee_id = dev and title = 'Request approved'), 'notify requester';

  -- 11. overlap + balance checks
  perform pg_temp.login(dev);
  begin
    perform create_request('wfh', nextmon, nextmon, 'full', null, 'overlap');
    raise exception 'FAIL: overlap allowed';
  exception when others then
    assert sqlerrm = 'You already have a request on these dates', sqlerrm;
  end;
  begin
    perform create_request('leave', nextmon + 1, nextmon + 2, 'full', lt, 'too much');  -- 2 days, only 1 left
    raise exception 'FAIL: over balance';
  exception when others then
    assert sqlerrm = 'Not enough T Casual leave: only 1 left', sqlerrm;
  end;

  -- 12. weekend-only and Mon–Fri spanning a weekend
  begin
    perform create_request('wfh', nextmon - 2, nextmon - 1, 'full', null, 'weekend');
    raise exception 'FAIL: weekend only';
  exception when others then
    assert sqlerrm = 'Selected dates are only weekends or holidays', sqlerrm;
  end;
  select * into r from create_request('wfh', nextmon + 4, nextmon + 7, 'full', null, 'fri to mon');
  assert r.days = 2, 'Fri..Mon counts 2 days, got ' || r.days;

  -- 13. cancel approved future leave restores balance
  perform pg_temp.login(dev);
  perform cancel_request((select id from requests where employee_id = dev and kind = 'leave' and status = 'approved'));
  assert (select used from leave_balances where employee_id = dev and leave_type_id = lt) = 0, 'balance restored';

  -- 14. team_attendance scope: lead sees dev only; dev sees nobody; ceo (admin) sees all
  perform pg_temp.login(lead);
  assert (select count(*) from team_attendance(null)) = 1, 'lead sees 1 report (two sessions, one row)';
  assert (select status from team_attendance(null)) = 'checked_out', 'dev checked out';
  perform pg_temp.login(dev);
  assert (select count(*) from team_attendance(null)) = 0, 'employee sees no team';

  -- 15. only super_admin changes roles
  perform pg_temp.login(lead);
  begin
    update employees set role = 'admin' where id = dev;
    raise exception 'FAIL: role change by non-super-admin';
  exception when others then
    assert sqlerrm like 'Only a super-admin%', sqlerrm;
  end;

  -- 16. WFH approved today unlocks remote check-in (new user, today)
  perform pg_temp.login(other);
  perform accept_location_consent();
  if extract(isodow from ist_today()) < 6 then
    select * into r from create_request('wfh', ist_today(), ist_today(), 'full', null, 'plumber');
    perform pg_temp.login(ceo);
    perform decide_request(r.id, true, null);
    perform pg_temp.login(other);
    select * into a from check_in(19.0760, 72.8777, 20, false);  -- Mumbai, far from office
    assert a.mode = 'wfh', 'WFH check-in';
  end if;

  -- 17. monthly WFH limit (2) — 0004
  perform pg_temp.login(dev);
  perform create_request('wfh', d1, d1 + 1, 'full', null, 'two days');
  begin
    perform create_request('wfh', d1 + 2, d1 + 2, 'full', null, 'third');
    raise exception 'FAIL: WFH over monthly limit';
  exception when others then
    assert sqlerrm like 'WFH limit reached for March%', sqlerrm;
  end;

  -- 18. menstrual WFH: only for female employees
  begin
    perform request_menstrual_wfh(d1 + 2);
    raise exception 'FAIL: menstrual WFH without eligibility';
  exception when others then
    assert sqlerrm like 'Menstrual WFH is only available%', sqlerrm;
  end;
  insert into employee_private (employee_id, gender) values (dev, 'female');

  -- 19. two auto-approved menstrual days, third refused; they do not use the normal WFH limit
  select * into r from request_menstrual_wfh(d1 + 2);
  assert r.status = 'approved' and r.kind = 'wfh' and r.reason = 'Personal', 'menstrual auto-approved as WFH';
  perform request_menstrual_wfh(d1 + 3);
  begin
    perform request_menstrual_wfh(d1 + 4);
    raise exception 'FAIL: menstrual over limit';
  exception when others then
    assert sqlerrm like 'Menstrual WFH limit reached%', sqlerrm;
  end;
  begin
    perform create_request('wfh', d1 + 7, d1 + 7, 'full', null, 'normal again');
    raise exception 'FAIL: normal WFH limit ignored menstrual split';
  exception when others then
    assert sqlerrm like 'WFH limit reached for March%(2 already%', sqlerrm;
  end;
  b := wfh_balance(d1);
  assert (b->>'wfh_used')::numeric = 2 and (b->>'menstrual_used')::numeric = 2
     and (b->>'menstrual_limit')::int = 2, 'wfh_balance: ' || b::text;

  -- 20. privacy: manager sees the WFH but not that it is menstrual, nor anyone's gender
  perform pg_temp.login(lead);
  set local role authenticated;
  assert (select count(*) from requests where employee_id = dev and start_date = d1 + 2) = 1, 'lead sees WFH row';
  assert (select count(*) from menstrual_wfh) = 0, 'lead cannot see menstrual flag';
  assert (select count(*) from employee_private) = 0, 'lead cannot see gender';
  reset role;
  perform pg_temp.login(dev);
  set local role authenticated;
  assert (select count(*) from menstrual_wfh) = 2, 'employee sees own menstrual rows';
  reset role;
  perform pg_temp.login(lead);
  assert wfh_balance(d1)->>'menstrual_limit' is null, 'not eligible -> null limit';

  -- ---------- M4 badges (0005) ----------
  insert into badges (name, icon, description) values ('T Star', 'star', 'test') returning id into bdg;

  -- 21. an employee's badge is only a nomination; it notifies the nominee's manager
  perform pg_temp.login(dev);
  select * into aw from award_badge(bdg, other, 'helped me ship');
  assert aw.status = 'nominated', 'employee nominates';
  assert exists (select 1 from notifications where employee_id = ceo and title = 'Badge nomination'), 'manager told';

  -- 22. nominator, nominee and managers outside the chain cannot decide; the chain can
  begin
    perform decide_nomination(aw.id, true);
    raise exception 'FAIL: nominator decided';
  exception when others then
    assert sqlerrm = 'You cannot decide this nomination', sqlerrm;
  end;
  perform pg_temp.login(lead);
  begin
    perform decide_nomination(aw.id, true);
    raise exception 'FAIL: off-chain manager decided';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;
  perform pg_temp.login(ceo);
  select * into aw from decide_nomination(aw.id, true);
  assert aw.status = 'awarded' and aw.decided_by = ceo, 'chain approves nomination';
  assert exists (select 1 from notifications where employee_id = other and title = 'You received a badge'), 'nominee told';

  -- 23. a manager awards directly; nobody awards themself
  perform pg_temp.login(lead);
  select * into aw from award_badge(bdg, dev, 'great sprint');
  assert aw.status = 'awarded', 'manager awards directly';
  begin
    perform award_badge(bdg, lead, 'me');
    raise exception 'FAIL: self badge';
  exception when others then
    assert sqlerrm = 'You cannot give a badge to yourself', sqlerrm;
  end;

  -- 24. visibility: everyone sees awarded badges, but not other people's open nominations; no direct writes
  perform pg_temp.login(dev);
  perform award_badge(bdg, lead, 'nominating my lead');
  perform pg_temp.login(other);
  set local role authenticated;
  assert (select count(*) from badge_awards where status = 'awarded' and badge_id = bdg) = 2, 'feed shows awarded';
  assert (select count(*) from badge_awards where status = 'nominated' and badge_id = bdg) = 0, 'open nominations hidden';
  begin
    insert into badge_awards (badge_id, employee_id, awarded_by, citation, status)
    values (bdg, other, dev, 'forged', 'awarded');
    raise exception 'FAIL: direct insert allowed';
  exception when others then
    assert sqlerrm like '%row-level security%' or sqlerrm like '%permission denied%', sqlerrm;
  end;
  reset role;

  -- ---------- 0006 attendance extras ----------
  -- 25. late minutes are set from the check-in time against the office's late_after (10:00)
  insert into attendance (employee_id, work_date, mode, office_id, check_in_at, check_in_lat, check_in_lng)
  values (other, ist_today() - 20, 'office', (select id from offices where name = 'T Office'),
          ((ist_today() - 20) + time '10:22') at time zone 'Asia/Kolkata', 18.52, 73.85)
  returning * into a;
  assert a.late_minutes = 22, 'late 22, got ' || a.late_minutes;
  insert into attendance (employee_id, work_date, mode, check_in_at, check_in_lat, check_in_lng)
  values (other, ist_today() - 21, 'wfh', ((ist_today() - 21) + time '09:40') at time zone 'Asia/Kolkata', 19.0, 72.8)
  returning * into a;
  assert a.late_minutes = 0, 'on time WFH';

  -- 26. regularise a missed check-out: only auto-closed days; the chain approves; attendance is fixed
  insert into attendance (employee_id, work_date, mode, check_in_at, check_in_lat, check_in_lng)
  values (dev, ist_today() - 3, 'wfh', ((ist_today() - 3) + time '09:30') at time zone 'Asia/Kolkata', 19.0, 72.8);
  perform pg_temp.login(dev);
  begin
    perform request_regularisation(ist_today(), time '18:00', 'forgot');
    raise exception 'FAIL: regularised a closed day';
  exception when others then
    assert sqlerrm = 'That day already has a check-out', sqlerrm;
  end;
  begin
    perform request_regularisation(ist_today() - 3, time '09:00', 'before in');
    raise exception 'FAIL: out before in';
  exception when others then
    assert sqlerrm = 'Out time must be after your check-in', sqlerrm;
  end;
  select * into g from request_regularisation(ist_today() - 3, time '18:30', 'phone died');
  assert g.status = 'pending' and g.approver_id = lead, 'regularisation pending with lead';

  -- 27. team_attention: the open missed check-out is no longer listed once a fix is pending; a second auto-closed day is
  insert into attendance (employee_id, work_date, mode, check_in_at, check_in_lat, check_in_lng)
  values (dev, ist_today() - 4, 'wfh', ((ist_today() - 4) + time '09:30') at time zone 'Asia/Kolkata', 19.0, 72.8);
  perform pg_temp.login(lead);
  assert exists (select 1 from team_attention() where employee_id = dev and kind = 'missed_check_out' and work_date = ist_today() - 4),
    'lead sees missed check-out';
  assert not exists (select 1 from team_attention() where kind = 'missed_check_out' and work_date = ist_today() - 3),
    'pending fix hidden';
  perform pg_temp.login(dev);
  assert not exists (select 1 from team_attention()), 'employee sees no team attention';

  perform pg_temp.login(other);
  begin
    perform decide_regularisation(g.id, true);
    raise exception 'FAIL: off-chain decided regularisation';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;
  perform pg_temp.login(lead);
  select * into g from decide_regularisation(g.id, true);
  select * into a from attendance where id = g.attendance_id;
  assert not a.auto_closed and a.regularised
     and (a.check_out_at at time zone 'Asia/Kolkata')::time = time '18:30', 'attendance fixed';

  -- 28. nudge: chain only, once per person, kind and day
  perform nudge(dev, 'missed_check_out');
  perform nudge(dev, 'missed_check_out');
  assert (select count(*) from notifications where employee_id = dev and title = 'Please add your missed check-out') = 1, 'one nudge';
  perform pg_temp.login(other);
  begin
    perform nudge(dev, 'late');
    raise exception 'FAIL: off-chain nudge';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;

  -- 29. wfh_used_for: chain sees a report's regular WFH count; others cannot
  begin
    perform wfh_used_for(dev, null);
    raise exception 'FAIL: off-chain WFH count';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;
  perform pg_temp.login(lead);
  assert wfh_used_for(dev, d1) = wfh_days_in_month(dev, d1, false) and wfh_days_in_month(dev, d1, true) > 0,
    'only regular WFH counted';

  -- ---------- 0007 leave pool, private leave, holidays ----------
  -- 30. Casual-like types share one 24-day pool
  insert into leave_types (name, yearly_quota, pool) values ('T Sick', 24, 'regular') returning id into sick;
  insert into leave_types (name, yearly_quota, pool) values ('T Earned', 24, 'regular') returning id into earned;
  insert into leave_balances (employee_id, leave_type_id, year, used) values (dev, sick, extract(year from far), 23);
  perform pg_temp.login(dev);
  begin
    perform create_request('leave', far, far + 1, 'full', earned, 'trip');
    raise exception 'FAIL: pool over-spent';
  exception when others then
    assert sqlerrm = 'Not enough regular leave: only 1 left', sqlerrm;
  end;
  select * into r from create_request('leave', far, far, 'full', earned, 'trip');
  assert r.days = 1, 'pool day';

  -- 31. private leave: reason never stored, manager sees only the type
  insert into leave_types (name, yearly_quota, is_private) values ('T Mental', 2, true) returning id into mental;
  select * into r from create_request('leave', far + 1, far + 1, 'full', mental, 'my secret');
  assert r.reason = 'Not shared', 'private reason not stored';
  select * into r from create_request('leave', far + 2, far + 2, 'full', mental, null);
  assert r.status = 'pending', 'private leave without reason';

  -- 32. holidays are not counted
  insert into holidays (day, name) values (far + 7, 'T Holiday');
  begin
    perform create_request('leave', far + 7, far + 7, 'full', lt, 'holiday');
    raise exception 'FAIL: holiday-only leave';
  exception when others then
    assert sqlerrm = 'Selected dates are only weekends or holidays', sqlerrm;
  end;
  select * into r from create_request('wfh', far + 7, far + 8, 'full', null, 'around holiday');
  assert r.days = 1, 'holiday skipped, got ' || r.days;
  begin
    perform request_menstrual_wfh(far + 7);
    raise exception 'FAIL: menstrual on holiday';
  exception when others then
    assert sqlerrm = 'That day is a holiday', sqlerrm;
  end;

  -- ---------- 0008 expenses ----------
  -- 33. claim goes to the manager; refs start at EXP-1001; manager is notified
  perform pg_temp.login(dev);
  select * into ex from create_claim('Client meeting', 1850, ist_today() - 2, 'Lunch with client', null);
  assert ex.status = 'submitted' and ex.approver_id = lead and ex.ref >= 1001, 'claim submitted to lead';
  assert exists (select 1 from notifications where employee_id = lead and title = 'Expense claim'), 'lead notified of claim';
  begin
    perform create_claim('Travel', 500, ist_today() + 1, 'future', null);
    raise exception 'FAIL: future claim';
  exception when others then
    assert sqlerrm = 'Date spent cannot be in the future', sqlerrm;
  end;

  -- 34. receipt must be an uploaded object in the claimant's own folder
  begin
    perform create_claim('Travel', 500, ist_today(), 'cab', rpath);
    raise exception 'FAIL: missing receipt accepted';
  exception when others then
    assert sqlerrm like 'Receipt upload not found%', sqlerrm;
  end;
  reset role;
  insert into storage.objects (bucket_id, name, owner) values ('receipts', rpath, dev);
  insert into storage.objects (bucket_id, name, owner) values ('receipts', '00000000-0000-0000-0000-0000000000a4/x.jpg', other);
  perform pg_temp.login(dev);
  begin
    perform create_claim('Travel', 500, ist_today(), 'cab', '00000000-0000-0000-0000-0000000000a4/x.jpg');
    raise exception 'FAIL: someone else''s receipt accepted';
  exception when others then
    assert sqlerrm like 'Receipt upload not found%', sqlerrm;
  end;
  select * into ex2 from create_claim('Travel', 6800, ist_today() - 1, 'Flight for pitch', rpath);
  assert ex2.receipt_path = rpath, 'receipt attached';

  -- 35. storage RLS: own folder only for uploads; chain and HR can read a report's receipt, others cannot
  perform pg_temp.login(other);
  set local role authenticated;
  assert (select count(*) from storage.objects where name = rpath) = 0, 'other cannot read dev receipt';
  begin
    insert into storage.objects (bucket_id, name) values ('receipts', '00000000-0000-0000-0000-0000000000a3/evil.jpg');
    raise exception 'FAIL: upload into another folder';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform pg_temp.login(lead);
  set local role authenticated;
  assert (select count(*) from storage.objects where name = rpath) = 1, 'lead reads report receipt';
  reset role;

  -- 36. approval: not your own, chain only, reason needed to reject
  perform pg_temp.login(dev);
  begin
    perform decide_claim(ex.id, true);
    raise exception 'FAIL: self-approved claim';
  exception when others then
    assert sqlerrm = 'You cannot approve your own claim', sqlerrm;
  end;
  perform pg_temp.login(other);
  begin
    perform decide_claim(ex.id, true);
    raise exception 'FAIL: off-chain claim decision';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;
  perform pg_temp.login(lead);
  begin
    perform decide_claim(ex.id, false, ' ');
    raise exception 'FAIL: reject without reason';
  exception when others then
    assert sqlerrm = 'Please add a reason when rejecting', sqlerrm;
  end;
  select * into ex from decide_claim(ex.id, true);
  select * into ex2 from decide_claim(ex2.id, true);
  assert ex.status = 'approved' and ex.decided_by = lead, 'lead approved';

  -- 37. the claimant's manager line pays (0009); others cannot; nobody pays their own claim
  perform pg_temp.login(other);
  begin
    perform pay_claims(array[ex.id]);
    raise exception 'FAIL: off-chain paid';
  exception when others then
    assert sqlerrm like 'Only the claimant''s manager%', sqlerrm;
  end;
  perform pg_temp.login(lead);
  assert pay_claims(array[ex.id]) = 1, 'one claim paid';
  assert (select status from expenses where id = ex.id) = 'paid', 'status paid';
  assert exists (select 1 from notifications where employee_id = dev and title = 'Expense paid'), 'dev told it is paid';
  perform pg_temp.login(ceo);
  select * into ex from create_claim('Small purchase', 300, ist_today(), 'ink', null);
  update expenses set status = 'approved' where id = ex.id;  -- fixture: the CEO has no manager to approve it
  begin
    perform pay_claims(array[ex.id]);
    raise exception 'FAIL: paid own claim';
  exception when others then
    assert sqlerrm = 'You cannot mark your own claim paid', sqlerrm;
  end;

  -- 38. the manager line sends an approved claim back; it ends rejected with the reason
  select * into ex2 from send_back_claim(ex2.id, 'Receipt amount does not match');
  assert ex2.status = 'rejected' and ex2.reject_reason = 'Receipt amount does not match', 'sent back';

  -- 39. visibility and withdraw: off-chain colleagues see nothing; only the owner withdraws a waiting claim
  perform pg_temp.login(dev);
  select * into ex from create_claim('Other', 120, ist_today(), 'parking', null);
  perform pg_temp.login(other);
  set local role authenticated;
  assert (select count(*) from expenses where employee_id = dev) = 0, 'other sees no dev claims';
  reset role;
  begin
    perform withdraw_claim(ex.id);
    raise exception 'FAIL: other withdrew';
  exception when others then
    assert sqlerrm like 'Only your own claims%', sqlerrm;
  end;
  perform pg_temp.login(dev);
  assert (select status from withdraw_claim(ex.id)) = 'withdrawn', 'withdrawn';

  -- 40. HR outside the manager line can neither see nor handle a claim (0009)
  perform pg_temp.login(ceo);
  update employees set role = 'admin' where id = other;
  perform pg_temp.login(dev);
  select * into ex from create_claim('Travel', 900, ist_today(), 'cab', null);
  perform pg_temp.login(other);
  begin
    perform decide_claim(ex.id, true);
    raise exception 'FAIL: HR outside the chain approved';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;
  set local role authenticated;
  assert (select count(*) from expenses where employee_id = dev) = 0, 'HR outside the chain sees no claims';
  reset role;

  -- ---------- 0010 appraisals (M8) and goals (M9) ----------
  -- 41. only HR creates a cycle; participants are notified
  perform pg_temp.login(lead);
  begin
    perform create_cycle('T H2', ist_today() - 180, ist_today(), 5, array[dev]);
    raise exception 'FAIL: manager created cycle';
  exception when others then
    assert sqlerrm = 'Only HR can create an appraisal cycle', sqlerrm;
  end;
  perform pg_temp.login(ceo);
  select * into cyc from create_cycle('T H2', ist_today() - 180, ist_today(), 5, array[dev, lead]);
  assert (select count(*) from appraisals where cycle_id = cyc.id) = 2, 'two participants';
  assert exists (select 1 from notifications where employee_id = dev and title = 'Appraisal: self-review open'), 'dev told';

  -- 42. self-review, then only the manager line reviews, within the scale
  select * into ap from appraisals where cycle_id = cyc.id and employee_id = dev;
  perform pg_temp.login(dev);
  begin
    perform submit_manager_review(ap.id, 'great', 5);
    raise exception 'FAIL: self-rated';
  exception when others then
    assert sqlerrm = 'You cannot review your own appraisal', sqlerrm;
  end;
  select * into ap from submit_self_review(ap.id, 'I shipped the app');
  assert ap.status = 'manager_review', 'self-review sent';
  perform pg_temp.login(other);   -- HR (test 40) but not in dev's line
  begin
    perform submit_manager_review(ap.id, 'ok', 3);
    raise exception 'FAIL: HR outside the line reviewed';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;
  perform pg_temp.login(lead);
  begin
    perform submit_manager_review(ap.id, 'great', 6);
    raise exception 'FAIL: rating above scale';
  exception when others then
    assert sqlerrm = 'Rating must be between 1 and 5', sqlerrm;
  end;
  select * into ap from submit_manager_review(ap.id, 'Strong half', 4);
  assert ap.status = 'reviewed' and ap.rating = 4 and ap.reviewed_by = lead, 'reviewed';

  -- 43. each person sees only their own appraisal; managers see their reports
  perform pg_temp.login(dev);
  set local role authenticated;
  assert (select count(*) from appraisals where cycle_id = cyc.id) = 1, 'dev sees only own appraisal';
  reset role;
  perform pg_temp.login(lead);
  set local role authenticated;
  assert (select count(*) from appraisals where cycle_id = cyc.id) = 2, 'lead sees own + report';
  reset role;

  -- 44. goals: weights up to 100; the other side agrees; only the employee posts progress
  perform pg_temp.login(dev);
  select * into gl from propose_goal(null, 'Ship M9', 60);
  begin
    perform propose_goal(null, 'Too heavy', 50);
    raise exception 'FAIL: weights over 100';
  exception when others then
    assert sqlerrm like 'Weights add up to more than 100%', sqlerrm;
  end;
  begin
    perform agree_goal(gl.id);
    raise exception 'FAIL: agreed own proposal';
  exception when others then
    assert sqlerrm = 'The other side must agree this goal', sqlerrm;
  end;
  perform pg_temp.login(other);
  begin
    perform agree_goal(gl.id);
    raise exception 'FAIL: outsider agreed';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;
  perform pg_temp.login(lead);
  select * into gl from agree_goal(gl.id);
  assert gl.status = 'agreed' and gl.agreed_by = lead, 'lead agreed';
  begin
    perform update_goal_progress(gl.id, 50, 'manager edit');
    raise exception 'FAIL: manager posted progress';
  exception when others then
    assert sqlerrm = 'Only your own agreed goals can be updated', sqlerrm;
  end;
  perform pg_temp.login(dev);
  select * into gl from update_goal_progress(gl.id, 40, 'API done');
  assert gl.progress_pct = 40 and (select count(*) from goal_updates where goal_id = gl.id) = 1, 'progress logged';

  -- 45. a manager proposes a goal for a report; the report agrees
  perform pg_temp.login(lead);
  select * into gl from propose_goal(dev, 'Mentor an intern', 30);
  perform pg_temp.login(dev);
  assert (select status from agree_goal(gl.id)) = 'agreed', 'dev agreed manager goal';

  -- 46. only HR closes; nothing can be submitted after closing
  perform pg_temp.login(lead);
  begin
    perform close_cycle(cyc.id);
    raise exception 'FAIL: manager closed cycle';
  exception when others then
    assert sqlerrm = 'Only HR can close a cycle', sqlerrm;
  end;
  perform pg_temp.login(ceo);
  perform close_cycle(cyc.id);
  perform pg_temp.login(lead);
  begin
    perform submit_self_review((select id from appraisals where cycle_id = cyc.id and employee_id = lead), 'late');
    raise exception 'FAIL: self-review after close';
  exception when others then
    assert sqlerrm = 'This self-review is not open', sqlerrm;
  end;

  -- ---------- 0011 performance stretch ----------
  -- 47. skip-level: only above the direct manager, after the manager review
  perform pg_temp.login(ceo);
  select * into cyc from create_cycle('T stretch', ist_today() - 90, ist_today(), 5, array[dev]);
  select * into ap from appraisals where cycle_id = cyc.id and employee_id = dev;
  begin
    perform submit_skip_review(ap.id, 'early');
    raise exception 'FAIL: skip before manager review';
  exception when others then
    assert sqlerrm = 'Waiting for the manager review first', sqlerrm;
  end;
  perform pg_temp.login(dev);
  perform submit_self_review(ap.id, 'did well');
  perform pg_temp.login(lead);
  perform submit_manager_review(ap.id, 'agreed', 3);
  begin
    perform submit_skip_review(ap.id, 'me again');
    raise exception 'FAIL: direct manager added skip-level';
  exception when others then
    assert sqlerrm = 'Only a skip-level manager can add this', sqlerrm;
  end;
  perform pg_temp.login(other);
  begin
    perform submit_skip_review(ap.id, 'outsider');
    raise exception 'FAIL: outsider added skip-level';
  exception when others then
    assert sqlerrm = 'Only a skip-level manager can add this', sqlerrm;
  end;
  perform pg_temp.login(ceo);
  select * into ap from submit_skip_review(ap.id, 'Ready for more scope');
  assert ap.skip_by = ceo, 'skip-level saved';

  -- 48. calibration: HR only, reason required, original rating kept
  perform pg_temp.login(lead);
  begin
    perform calibrate_rating(ap.id, 4, 'bump');
    raise exception 'FAIL: manager calibrated';
  exception when others then
    assert sqlerrm = 'Only HR can calibrate ratings', sqlerrm;
  end;
  perform pg_temp.login(other);
  begin
    perform calibrate_rating(ap.id, 4, ' ');
    raise exception 'FAIL: calibration without reason';
  exception when others then
    assert sqlerrm = 'Please add a reason for the change', sqlerrm;
  end;
  select * into ap from calibrate_rating(ap.id, 4, 'In line with Eng peers');
  assert ap.calibrated_rating = 4 and ap.rating = 3, 'calibrated, original kept';

  -- 49. 360 feedback: the reviewed person reads it without names; the manager line sees names
  perform pg_temp.login(dev);
  begin
    perform request_peer_feedback(ap.id, dev);
    raise exception 'FAIL: asked self';
  exception when others then
    assert sqlerrm = 'Pick someone other than the person being reviewed', sqlerrm;
  end;
  select * into pf from request_peer_feedback(ap.id, other);
  perform pg_temp.login(other);
  assert (select count(*) from my_peer_requests()) = 1, 'peer sees request';
  perform give_peer_feedback(pf.id, 'Helpful in reviews');
  perform pg_temp.login(dev);
  assert (select peer_name from peer_feedback_for(ap.id)) is null, 'anonymous to the reviewed person';
  assert (select text from peer_feedback_for(ap.id)) = 'Helpful in reviews', 'text visible';
  set local role authenticated;
  assert (select count(*) from peer_feedback) = 0, 'no direct table read for the reviewed person';
  reset role;
  perform pg_temp.login(lead);
  assert (select peer_name from peer_feedback_for(ap.id)) = 'T Other', 'manager sees names';

  -- 50. 1:1 check-ins: each side writes its own notes; outsiders cannot; no future months
  select * into oo from save_one_on_one(dev, ist_today(), 'Discussed growth');
  perform pg_temp.login(dev);
  select * into oo from save_one_on_one(dev, ist_today(), 'Want to lead a project');
  assert oo.manager_notes = 'Discussed growth' and oo.employee_notes = 'Want to lead a project', 'both sides kept';
  begin
    perform save_one_on_one(dev, ist_today() + 40, 'future');
    raise exception 'FAIL: future month';
  exception when others then
    assert sqlerrm = 'Pick this month or an earlier one', sqlerrm;
  end;
  perform pg_temp.login(other);
  begin
    perform save_one_on_one(dev, ist_today(), 'outsider');
    raise exception 'FAIL: outsider wrote 1:1';
  exception when others then
    assert sqlerrm = 'Not allowed', sqlerrm;
  end;

  -- 51. continuous feedback: not to yourself; seen by giver, receiver and the receiver's manager line
  perform pg_temp.login(dev);
  begin
    perform give_feedback(dev, 'praise', 'me');
    raise exception 'FAIL: feedback to self';
  exception when others then
    assert sqlerrm = 'Pick a colleague, not yourself', sqlerrm;
  end;
  perform give_feedback(other, 'praise', 'Great demo');
  assert exists (select 1 from notifications where employee_id = other and title = 'You got praise'), 'receiver told';
  perform pg_temp.login(lead);
  set local role authenticated;
  assert (select count(*) from feedback where to_id = other) = 0, 'lead outside other''s line sees nothing';
  reset role;

  -- ---------- 0013 policy centre ----------
  -- 52. a changed body is a new version; the old one is kept; a title-only change is not
  insert into policies (slug, title, body, category, effective_date) values ('t-pol', 'T policy', 'one', 'time_off', '2026-01-01')
  returning * into po;
  assert po.version = 1, 'first version';
  update policies set body = 'two' where slug = 't-pol' returning * into po;
  assert po.version = 2 and po.effective_date = ist_today(), 'body change: v2 effective today';
  update policies set title = 'T policy renamed' where slug = 't-pol' returning * into po;
  assert po.version = 2, 'title change keeps the version';
  assert (select count(*) from policy_versions where slug = 't-pol') = 2, 'both versions kept';
  assert (select body from policy_versions where slug = 't-pol' and version = 1) = 'one', 'v1 text kept';

  -- 53. read status: per person, per version; own rows only
  perform pg_temp.login(dev);
  select * into pr from mark_policy_read('t-pol');
  assert pr.version = 2, 'read v2';
  begin
    perform mark_policy_read('no-such-policy');
    raise exception 'FAIL: read unknown policy';
  exception when others then
    assert sqlerrm = 'Policy not found', sqlerrm;
  end;
  reset role;
  update policies set body = 'three' where slug = 't-pol';
  assert (select version from policy_reads where employee_id = dev and slug = 't-pol') = 2, 'v3 is unread';
  perform pg_temp.login(lead);
  set local role authenticated;
  assert (select count(*) from policy_reads where employee_id = dev) = 0, 'others'' reads hidden';
  assert (select count(*) from policy_versions where slug = 't-pol') = 3, 'history readable';
  reset role;

  -- ---------- 0014 policy chat limit ----------
  -- 54. five questions an hour per person; a failed answer gives the question back; others cannot
  perform pg_temp.login(dev);
  for i in 1..5 loop
    select * into tq from take_policy_question();
    assert tq.allowed and tq.remaining = 5 - i, 'question ' || i || ' allowed';
  end loop;
  select * into tq from take_policy_question();
  assert not tq.allowed and tq.retry_at > now(), '6th question refused with a retry time';
  perform pg_temp.login(lead);
  perform return_policy_question((select max(id) from policy_questions where employee_id = dev));
  assert (select count(*) from policy_questions where employee_id = dev) = 5, 'others cannot give back';
  select * into tq from take_policy_question();
  assert tq.allowed and tq.remaining = 4, 'limit is per person';
  perform pg_temp.login(dev);
  perform return_policy_question((select max(id) from policy_questions where employee_id = dev));
  select * into tq from take_policy_question();
  assert tq.allowed and tq.remaining = 0, 'returned question can be asked again';

  -- 55. company-wide cap: once policy_question_total_limit() questions exist, nobody can ask
  reset role;
  insert into policy_questions (employee_id, asked_at)
  select other, now() - interval '2 hours' from generate_series(1, policy_question_total_limit() - (select count(*) from policy_questions)::int);
  perform pg_temp.login(other);
  select * into tq from take_policy_question();
  assert not tq.allowed and tq.reason = 'total', 'company cap reached';
  delete from policy_questions where employee_id = other;

  -- 56. push tokens (0015): bad tokens refused; a token moves to whoever signed in last; only the owner can forget it;
  -- a notification queues one push request (pg_net sends nothing because this transaction rolls back)
  perform pg_temp.login(dev);
  begin
    perform save_push_token('not-a-token');
    raise exception 'FAIL: bad push token saved';
  exception when others then
    assert sqlerrm = 'Invalid push token', 'bad push token: ' || sqlerrm;
  end;
  perform save_push_token('ExponentPushToken[test-dev-phone]');
  perform pg_temp.login(lead);
  perform forget_push_token('ExponentPushToken[test-dev-phone]');
  assert (select employee_id from push_tokens where token = 'ExponentPushToken[test-dev-phone]') = dev, 'only the owner forgets a token';
  perform save_push_token('ExponentPushToken[test-dev-phone]');
  assert (select employee_id from push_tokens where token = 'ExponentPushToken[test-dev-phone]') = lead, 'token moves to the new sign-in';
  reset role;
  qn := (select count(*) from net.http_request_queue);
  perform notify(lead, 'Test push', 'Hello', '/notifications');
  assert (select count(*) from net.http_request_queue) = qn + 1, 'notification queued a push';
  perform notify(dev, 'Test push', 'No phone', null);
  assert (select count(*) from net.http_request_queue) = qn + 1, 'no push for a person without a phone';

  -- 57. profile photos (0016): only a file in your own folder that exists can become your photo
  insert into storage.objects (bucket_id, name) values ('avatars', dev::text || '/me.jpg'), ('avatars', lead::text || '/lead.jpg');
  perform pg_temp.login(dev);
  begin
    perform set_my_photo(lead::text || '/lead.jpg');
    raise exception 'FAIL: used another person''s photo';
  exception when others then
    assert sqlerrm = 'Photo not found', 'others'' photo: ' || sqlerrm;
  end;
  begin
    perform set_my_photo(dev::text || '/missing.jpg');
    raise exception 'FAIL: saved a missing photo';
  exception when others then
    assert sqlerrm = 'Photo not found', 'missing photo: ' || sqlerrm;
  end;
  perform set_my_photo(dev::text || '/me.jpg');
  assert (select photo_url from employees where id = dev) = dev::text || '/me.jpg', 'own photo saved';
  perform set_my_photo(null);
  assert (select photo_url from employees where id = dev) is null, 'photo removed';
  reset role;

  -- 58. policy PDFs (0017): only HR publishes; a new PDF makes a new version with its own file
  insert into storage.objects (bucket_id, name) values ('policies', 't-a.pdf'), ('policies', 't-b.pdf');
  perform pg_temp.login(dev);
  begin
    perform save_policy(null, 'T Travel', 'money', null, 'Book trains.', 't-a.pdf');
    raise exception 'FAIL: employee published a policy';
  exception when others then
    assert sqlerrm = 'Only HR can publish policies', 'employee publish: ' || sqlerrm;
  end;
  perform pg_temp.login(ceo);
  begin
    perform save_policy(null, 'T Travel', 'money', null, 'Book trains.', 't-missing.pdf');
    raise exception 'FAIL: saved a missing PDF';
  exception when others then
    assert sqlerrm = 'PDF not found', 'missing pdf: ' || sqlerrm;
  end;
  assert save_policy(null, 'T Travel!', 'money', null, 'Book trains.', 't-a.pdf') = 't-travel', 'slug from title';
  assert save_policy(null, 'T Travel', 'money', null, 'Other.', null) = 't-travel-2', 'slug made unique';
  perform save_policy('t-travel', 'T Travel', 'money', null, 'Book trains.', 't-b.pdf');
  assert (select version from policies where slug = 't-travel') = 2, 'new pdf bumps version';
  assert (select pdf_path from policy_versions where slug = 't-travel' and version = 1) = 't-a.pdf', 'v1 keeps its pdf';
  assert (select pdf_path from policy_versions where slug = 't-travel' and version = 2) = 't-b.pdf', 'v2 has new pdf';
  reset role;

  -- 59. audit log (0018): an admin change is recorded with who made it; only HR reads the log
  perform pg_temp.login(ceo);
  update offices set radius_m = radius_m + 1 where id = (select id from offices order by name limit 1);
  assert exists (select 1 from audit_log where table_name = 'offices' and action = 'update' and actor_id = ceo
                 and changes ? 'radius_m' and not changes ? 'name'), 'office change logged with only the changed column';
  perform pg_temp.login(dev);
  set local role authenticated;
  assert not exists (select 1 from audit_log), 'employee cannot read the audit log';
  reset role;

  -- 60. profile change requests (0019): the employee asks, HR is notified and decides, approval updates the row
  perform pg_temp.login(dev);
  begin
    perform request_profile_change('birthday', '31-12');
    raise exception 'FAIL: bad birthday accepted';
  exception when others then
    assert sqlerrm = 'Birthday must be MM-DD', 'bad birthday: ' || sqlerrm;
  end;
  begin
    perform request_profile_change('role', 'super_admin');
    raise exception 'FAIL: role change requested';
  exception when others then
    assert sqlerrm = 'This detail cannot be changed here', 'role change: ' || sqlerrm;
  end;
  perform request_profile_change('designation', 'T First Title');
  qid := (request_profile_change('designation', 'T Senior Dev')).id; -- replaces the first
  assert (select count(*) from profile_changes where employee_id = dev and status = 'pending') = 1, 'one pending per detail';
  assert exists (select 1 from notifications where employee_id = ceo and link = '/profile-changes'), 'HR notified';
  begin
    perform decide_profile_change(qid, true);
    raise exception 'FAIL: employee approved own change';
  exception when others then
    assert sqlerrm = 'Only HR can review profile changes', 'employee decide: ' || sqlerrm;
  end;
  perform pg_temp.login(ceo);
  perform decide_profile_change(qid, true);
  assert (select designation from employees where id = dev) = 'T Senior Dev', 'approval updates the profile';
  assert exists (select 1 from notifications where employee_id = dev and title = 'Profile change approved'), 'employee told';
  begin
    perform decide_profile_change(qid, false);
    raise exception 'FAIL: decided twice';
  exception when others then
    assert sqlerrm = 'This change is no longer pending', 'decided twice: ' || sqlerrm;
  end;
  reset role;

  -- 61. carry-forward (0020): HR carries unused days, capped by carry_max, and they add to next year's balance
  update leave_types set carry_max = 1 where id = lt;
  yr := extract(year from ist_today())::int;
  perform pg_temp.login(dev);
  begin
    perform carry_forward_leave(yr);
    raise exception 'FAIL: employee carried leave forward';
  exception when others then
    assert sqlerrm = 'Only HR can carry leave forward', 'employee carry: ' || sqlerrm;
  end;
  perform pg_temp.login(ceo);
  before := leave_left(other, lt, yr + 1);
  perform carry_forward_leave(yr);
  perform carry_forward_leave(yr); -- running again gives the same numbers
  assert (select days from leave_carry where employee_id = other and bucket = lt::text and year = yr + 1)
       = least(1, greatest(0, 2 - coalesce((select sum(used) from leave_balances where employee_id = other and leave_type_id = lt and year = yr), 0))),
         'unused days carried, capped at carry_max';
  assert leave_left(other, lt, yr + 1) = before + (select days from leave_carry where employee_id = other and bucket = lt::text and year = yr + 1),
         'carried days add to next year';
  reset role;

  -- 62. advances (0021): ask, approve, pay; claims go against it; settling pays them and records the balance
  update expenses set settled_at = now() where employee_id = dev and kind = 'advance'; -- no open advance from earlier tests
  perform pg_temp.login(dev);
  adv := (request_advance('Travel', 3000, 'T client trip')).id;
  begin
    perform request_advance('Travel', 100, 'T second');
    raise exception 'FAIL: second open advance';
  exception when others then
    assert sqlerrm = 'Settle your open advance before asking for another', 'second advance: ' || sqlerrm;
  end;
  perform pg_temp.login(lead);
  perform decide_claim(adv, true);
  assert pay_claims(array[adv]) = 1, 'advance paid';
  perform pg_temp.login(dev);
  c1 := (create_claim('Travel', 1000, ist_today(), 'T train')).id;
  c2 := (create_claim('Travel', 500, ist_today(), 'T taxi')).id;
  perform set_claim_advance(c1, adv);
  perform set_claim_advance(c2, adv);
  perform pg_temp.login(lead);
  perform decide_claim(c1, true);
  assert pay_claims(array[c1]) = 0, 'claims against an advance are not paid on their own';
  begin
    perform settle_advance(adv);
    raise exception 'FAIL: settled with an undecided claim';
  exception when others then
    assert sqlerrm = 'Decide the claims against this advance first', 'undecided claim: ' || sqlerrm;
  end;
  perform decide_claim(c2, true);
  perform pg_temp.login(dev);
  begin
    perform settle_advance(adv);
    raise exception 'FAIL: employee settled own advance';
  exception when others then
    assert sqlerrm = 'Only the claimant''s manager can settle it', 'own settle: ' || sqlerrm;
  end;
  perform pg_temp.login(lead);
  assert (settle_advance(adv)).settle_balance = 1500, 'balance = advance - claims';
  assert (select count(*) from expenses where advance_id = adv and status = 'paid') = 2, 'claims settled as paid';
  assert exists (select 1 from notifications where employee_id = dev and title = 'Advance settled'), 'employee told';
  reset role;

  -- 63. long leave (0022): over 5 days a manager's approval is the first of two; the next level makes it final
  insert into leave_types (name, yearly_quota) values ('T Long', 20) returning id into ltl;
  s6 := make_date(yr + 1, 6, 1) + ((8 - extract(isodow from make_date(yr + 1, 6, 1))::int) % 7); -- first Monday of next June
  perform pg_temp.login(dev);
  r := create_request('leave', s6, s6 + 7, 'full', ltl, 'T long trip'); -- Mon to next Mon: 6 working days
  assert r.days = 6, 'six working days: ' || r.days;
  perform pg_temp.login(lead);
  r := decide_request(r.id, true);
  assert r.status = 'pending' and r.first_approved_by = lead, 'manager approval is the first of two';
  assert exists (select 1 from notifications where employee_id = ceo and title = 'Second approval needed'), 'next level asked';
  begin
    perform decide_request(r.id, true);
    raise exception 'FAIL: same manager approved twice';
  exception when others then
    assert sqlerrm = 'You already approved this. It needs a second approval', 'twice: ' || sqlerrm;
  end;
  perform pg_temp.login(ceo);
  r := decide_request(r.id, true);
  assert r.status = 'approved', 'second approval makes it final';
  assert (select used from leave_balances where employee_id = dev and leave_type_id = ltl and year = yr + 1) = 6, 'balance used once';
  reset role;

  -- 0023: Google sign-in only for active @venxr.tech employees.
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a9', 't-g@venxr.tech');
  insert into employees (id, email, full_name) values ('00000000-0000-0000-0000-0000000000a9', 't-g@venxr.tech', 'T Google');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values ('g-ok', '00000000-0000-0000-0000-0000000000a9', '{"email":"t-g@venxr.tech","sub":"g-ok"}', 'google', now(), now(), now());
  begin
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values ('g-bad', dev, '{"email":"t-dev@test.local","sub":"g-bad"}', 'google', now(), now(), now());
    raise exception 'google identity for a non-company email was allowed';
  exception when raise_exception then
    assert sqlerrm like 'Google sign-in is only%', 'wrong error: ' || sqlerrm;
  end;
  update employees set is_active = false where id = '00000000-0000-0000-0000-0000000000a9';
  begin
    update auth.identities set identity_data = identity_data || '{"x":1}' where provider_id = 'g-ok';
    raise exception 'google login for an inactive employee was allowed';
  exception when raise_exception then
    assert sqlerrm like 'Google sign-in is only%', 'wrong error: ' || sqlerrm;
  end;

  -- 0024: a temporary password's flag clears only when the password really changes.
  update employees set must_change_password = true where id = dev;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = dev;
  assert (select must_change_password from employees where id = dev), 'other updates keep the flag';
  update auth.users set encrypted_password = 'x-new-hash' where id = dev;
  assert not (select must_change_password from employees where id = dev), 'new password clears the flag';

  raise notice 'ALL TESTS PASSED';
end $$;

rollback;
