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

  -- 5. outside radius (≈ 500 m away) refused with distance
  begin
    perform check_in(18.5249, 73.8567, 10, false);
    raise exception 'FAIL: outside geofence accepted';
  exception when others then
    assert sqlerrm like 'You are 5__ m from T Office office', sqlerrm;
  end;

  -- 6. inside radius + capped accuracy allowance: 180 m away, accuracy 100 → allowance 50 → 200 m limit
  select * into a from check_in(18.52202, 73.8567, 100, false);
  assert a.mode = 'office' and a.check_out_at is null, 'check-in inside';

  -- 7. second check-in same day refused
  begin
    perform check_in(18.5204, 73.8567, 10, false);
    raise exception 'FAIL: double check-in';
  exception when others then
    assert sqlerrm = 'Already checked in today', sqlerrm;
  end;

  -- 8. check-out anywhere
  select * into a from check_out(19.0, 72.8);
  assert a.check_out_at is not null, 'check-out';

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
    assert sqlerrm = 'Not enough T Casual balance', sqlerrm;
  end;

  -- 12. weekend-only and Mon–Fri spanning a weekend
  begin
    perform create_request('wfh', nextmon - 2, nextmon - 1, 'full', null, 'weekend');
    raise exception 'FAIL: weekend only';
  exception when others then
    assert sqlerrm = 'Selected dates are only weekends', sqlerrm;
  end;
  select * into r from create_request('wfh', nextmon + 4, nextmon + 7, 'full', null, 'fri to mon');
  assert r.days = 2, 'Fri..Mon counts 2 days, got ' || r.days;

  -- 13. cancel approved future leave restores balance
  perform pg_temp.login(dev);
  perform cancel_request((select id from requests where employee_id = dev and kind = 'leave' and status = 'approved'));
  assert (select used from leave_balances where employee_id = dev and leave_type_id = lt) = 0, 'balance restored';

  -- 14. team_attendance scope: lead sees dev only; dev sees nobody; ceo (admin) sees all
  perform pg_temp.login(lead);
  assert (select count(*) from team_attendance(null)) = 1, 'lead sees 1 report';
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
  assert (select count(*) from badge_awards where status = 'awarded') = 2, 'feed shows awarded';
  assert (select count(*) from badge_awards where status = 'nominated') = 0, 'open nominations hidden';
  begin
    insert into badge_awards (badge_id, employee_id, awarded_by, citation, status)
    values (bdg, other, dev, 'forged', 'awarded');
    raise exception 'FAIL: direct insert allowed';
  exception when others then
    assert sqlerrm like '%row-level security%' or sqlerrm like '%permission denied%', sqlerrm;
  end;
  reset role;

  raise notice 'ALL TESTS PASSED';
end $$;

rollback;
