-- Venxr People — leave carry-forward (M2.8, 11 Dec 2026).
-- HR sets how many unused days of a bucket (a shared pool, or a type with its own quota) roll into next year,
-- then runs carry_forward_leave(year) after 31 Dec. Carried days add to next year's quota in leave_left().
-- Running it again recomputes the same numbers, so a late approval can be picked up.

alter table leave_pools add column carry_max numeric(4,1) not null default 0 check (carry_max >= 0);
alter table leave_types add column carry_max numeric(4,1) not null default 0 check (carry_max >= 0); -- pooled types use the pool's

create table leave_carry (
  employee_id uuid not null references employees(id) on delete cascade,
  bucket      text not null, -- leave_pools.name, or the leave type id for a type outside any pool
  year        int  not null, -- the year the days can be used in
  days        numeric(4,1) not null check (days >= 0),
  primary key (employee_id, bucket, year)
);
alter table leave_carry enable row level security;
create policy leave_carry_select on leave_carry for select to authenticated
  using (employee_id = auth.uid() or employee_id in (select my_reports()) or is_admin());
-- No write policy: carry_forward_leave() writes.

-- 0007's leave_left() plus carried days.
create or replace function leave_left(p_emp uuid, p_type uuid, p_year integer) returns numeric
language sql stable security definer set search_path = public as $$
  with t as (select * from leave_types where id = p_type),
       bucket as (select lt.id from leave_types lt, t where lt.id = t.id or (t.pool is not null and lt.pool = t.pool))
  select coalesce((select p.yearly_quota from leave_pools p, t where p.name = t.pool), (select yearly_quota from t))
       + coalesce((select c.days from leave_carry c, t where c.employee_id = p_emp and c.year = p_year
                    and c.bucket = coalesce(t.pool, t.id::text)), 0)
       - coalesce((select sum(used) from leave_balances b where b.employee_id = p_emp and b.year = p_year
                    and b.leave_type_id in (select id from bucket)), 0)
       - coalesce((select sum(days) from requests r where r.employee_id = p_emp and r.kind = 'leave' and r.status = 'pending'
                    and extract(year from r.start_date) = p_year and r.leave_type_id in (select id from bucket)), 0)
$$;

-- HR: unused days of p_year (quota + days carried into it − approved leave), capped by carry_max, into p_year + 1.
-- Returns how many employee buckets got days.
create function carry_forward_leave(p_year int) returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  perform require_employee();
  if not is_admin() then raise exception 'Only HR can carry leave forward'; end if;
  if p_year is null or p_year < 2026 or p_year > extract(year from ist_today())::int then raise exception 'Choose this year or an earlier one'; end if;

  with buckets as (
         select p.name as bucket, p.yearly_quota as quota, p.carry_max, array_agg(lt.id) as types
           from leave_pools p join leave_types lt on lt.pool = p.name
          where p.carry_max > 0 group by p.name, p.yearly_quota, p.carry_max
         union all
         select lt.id::text, lt.yearly_quota, lt.carry_max, array[lt.id]
           from leave_types lt where lt.pool is null and lt.carry_max > 0),
       calc as (
         select e.id as employee_id, b.bucket,
                least(b.carry_max, greatest(0,
                  b.quota
                  + coalesce((select c.days from leave_carry c where c.employee_id = e.id and c.bucket = b.bucket and c.year = p_year), 0)
                  - coalesce((select sum(lb.used) from leave_balances lb where lb.employee_id = e.id and lb.year = p_year
                               and lb.leave_type_id = any(b.types)), 0))) as days
           from employees e cross join buckets b where e.is_active)
  insert into leave_carry (employee_id, bucket, year, days)
  select employee_id, bucket, p_year + 1, days from calc
  on conflict (employee_id, bucket, year) do update set days = excluded.days;

  select count(*) into n from leave_carry where year = p_year + 1 and days > 0;
  return n;
end $$;

revoke all on function carry_forward_leave(int) from public, anon;
grant execute on function carry_forward_leave(int) to authenticated;
revoke all on leave_carry from anon;
