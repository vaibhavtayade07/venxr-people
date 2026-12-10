-- Venxr People — P0 schema (PRD §7).
-- P1/P2 tables (badges, policies, expenses, appraisals) are added in later migrations, after P0 UAT.

create type role_t       as enum ('super_admin','admin','manager','employee');
create type req_kind_t   as enum ('leave','wfh');
create type req_status_t as enum ('pending','approved','rejected','cancelled');
create type day_part_t   as enum ('full','first_half','second_half');
create type att_mode_t   as enum ('office','wfh');

-- Employees: one row per person; id = auth.users.id
create table employees (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text not null unique,
  full_name    text not null,
  photo_url    text,
  designation  text,
  department   text,
  manager_id   uuid references employees(id),          -- reporting line (M7)
  role         role_t not null default 'employee',
  joined_on    date,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  constraint no_self_manager check (manager_id is null or manager_id <> id)
);
create index on employees(manager_id);

-- Offices / geofences (M1)
create table offices (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  radius_m   integer not null default 150 check (radius_m between 20 and 2000),
  created_at timestamptz not null default now()
);

-- Attendance: one row per employee per work date (M1)
create table attendance (
  id               uuid primary key default gen_random_uuid(),
  employee_id      uuid not null references employees(id),
  work_date        date not null,                        -- Asia/Kolkata date of check-in
  mode             att_mode_t not null,
  office_id        uuid references offices(id),          -- null when mode = 'wfh'
  check_in_at      timestamptz not null,
  check_in_lat     double precision not null,
  check_in_lng     double precision not null,
  check_in_acc_m   real,                                 -- GPS accuracy reported by device
  check_in_mocked  boolean not null default false,
  check_out_at     timestamptz,
  check_out_lat    double precision,
  check_out_lng    double precision,
  auto_closed      boolean not null default false,       -- closed by system, not by user
  unique (employee_id, work_date),
  check (mode = 'wfh' or office_id is not null),
  check (check_out_at is null or check_out_at >= check_in_at)
);
-- Minutes worked are computed, not stored:
--   floor(extract(epoch from (coalesce(check_out_at, now()) - check_in_at)) / 60)

-- Leave types and yearly balances (M2)
create table leave_types (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique,                     -- Casual, Sick, Earned
  yearly_quota numeric(4,1) not null check (yearly_quota >= 0)
);

create table leave_balances (
  employee_id   uuid not null references employees(id),
  leave_type_id uuid not null references leave_types(id),
  year          integer not null,
  used          numeric(4,1) not null default 0 check (used >= 0),  -- supports half days (0.5)
  primary key (employee_id, leave_type_id, year)
);

-- Leave and WFH requests share one table (M2, M3)
create table requests (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references employees(id),
  kind          req_kind_t not null,
  leave_type_id uuid references leave_types(id),         -- required when kind = 'leave'
  start_date    date not null,
  end_date      date not null,
  day_part      day_part_t not null default 'full',      -- half day only when start_date = end_date
  days          numeric(4,1) not null check (days > 0),  -- computed by create_request
  reason        text not null check (length(trim(reason)) > 0),
  status        req_status_t not null default 'pending',
  approver_id   uuid references employees(id),           -- expected approver (direct manager); null = any admin
  decided_by    uuid references employees(id),
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz not null default now(),
  check (end_date >= start_date),
  check ((kind = 'leave') = (leave_type_id is not null)),
  check (day_part = 'full' or start_date = end_date)
);
create index on requests(employee_id, start_date);
create index on requests(approver_id, status);

-- In-app notifications (M2, M3)
create table notifications (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  title       text not null,
  body        text,
  link        text,                                      -- e.g. '/request/<id>'
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index on notifications(employee_id, created_at desc);

-- Location consent (M1, privacy)
create table consents (
  employee_id uuid primary key references employees(id),
  location_v1 timestamptz                                -- when the user accepted consent text v1
);
