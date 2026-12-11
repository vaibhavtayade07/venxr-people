-- Venxr People — policy chat limit (11 Dec 2026): each person may ask policy_question_limit() questions per rolling hour.
-- ask-policy calls take_policy_question() with the user's own session before calling the AI, and
-- return_policy_question() if the AI call fails, so a failed answer does not use up a question.

create function policy_question_limit() returns int language sql immutable as $$ select 5 $$;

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

-- Uses one question, or refuses with the time the oldest one in the hour expires.
create function take_policy_question()
returns table (allowed boolean, question_id bigint, remaining int, retry_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
  n int;
  oldest timestamptz;
  qid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('policy_question:' || uid::text));  -- two taps at once cannot both pass
  select count(*), min(asked_at) into n, oldest
    from policy_questions where employee_id = uid and asked_at > now() - interval '1 hour';
  if n >= policy_question_limit() then
    return query select false, null::bigint, 0, oldest + interval '1 hour';
    return;
  end if;
  insert into policy_questions (employee_id) values (uid) returning id into qid;
  return query select true, qid, policy_question_limit() - n - 1, null::timestamptz;
end $$;

-- Gives a question back when the AI call failed. Own, recent questions only.
create function return_policy_question(p_id bigint) returns void
language sql security definer set search_path = public as $$
  delete from policy_questions where id = p_id and employee_id = auth.uid() and asked_at > now() - interval '10 minutes'
$$;

revoke execute on function take_policy_question(), return_policy_question(bigint) from public, anon;
grant execute on function take_policy_question(), return_policy_question(bigint) to authenticated;
revoke all on policy_questions from anon;
