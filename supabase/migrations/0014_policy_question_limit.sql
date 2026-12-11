-- Venxr People — policy chat limits (11 Dec 2026): each person may ask policy_question_limit() questions per rolling hour,
-- and the whole company policy_question_total_limit() questions in all (keeps the OpenAI credit safe).
-- ask-policy calls take_policy_question() with the user's own session before calling the AI, and
-- return_policy_question() if the AI call fails, so a failed answer does not use up a question.

create function policy_question_limit() returns int language sql immutable as $$ select 5 $$;
-- Change here + db push to allow more.
create function policy_question_total_limit() returns int language sql immutable as $$ select 50 $$;

create table policy_questions (
  id          bigint generated always as identity primary key,
  employee_id uuid not null references employees(id) on delete cascade,
  asked_at    timestamptz not null default now()
);
create index policy_questions_recent on policy_questions (employee_id, asked_at desc);
alter table policy_questions enable row level security;
create policy policy_questions_select on policy_questions for select to authenticated
  using (employee_id = auth.uid() or is_admin());
-- No write policy: the functions below write.

-- Uses one question, or refuses: reason 'total' (company cap reached) or 'hourly' (with the time the oldest one expires).
-- remaining = questions this person can still ask now (the smaller of the hourly and company allowances).
create function take_policy_question()
returns table (allowed boolean, question_id bigint, remaining int, retry_at timestamptz, reason text)
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  n int;
  total int;
  oldest timestamptz;
  qid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('policy_question_total'));  -- one at a time, so neither cap is overshot
  select count(*) into total from policy_questions;
  if total >= policy_question_total_limit() then
    return query select false, null::bigint, 0, null::timestamptz, 'total';
    return;
  end if;
  select count(*), min(asked_at) into n, oldest
    from policy_questions where employee_id = uid and asked_at > now() - interval '1 hour';
  if n >= policy_question_limit() then
    return query select false, null::bigint, 0, oldest + interval '1 hour', 'hourly';
    return;
  end if;
  insert into policy_questions (employee_id) values (uid) returning id into qid;
  return query select true, qid, least(policy_question_limit() - n, policy_question_total_limit() - total) - 1, null::timestamptz, null::text;
end $$;

-- Gives a question back when the AI call failed. Own, recent questions only.
create function return_policy_question(p_id bigint) returns void
language sql security definer set search_path = public as $$
  delete from policy_questions where id = p_id and employee_id = auth.uid() and asked_at > now() - interval '10 minutes'
$$;

revoke execute on function take_policy_question(), return_policy_question(bigint) from public, anon;
grant execute on function take_policy_question(), return_policy_question(bigint) to authenticated;
revoke all on policy_questions from anon;
