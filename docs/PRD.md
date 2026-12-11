# Venxr People — Product Requirements & Build Spec

> Single source of truth for building the Venxr People HR app.
> Any Claude Code session (or human) should be able to read this file and continue the work.
> Source brief: `Venxr_Internship_Assignment_HR_App.pdf` (Campus 2026 internship evaluation).

| Field | Value |
|---|---|
| Product | Venxr People — HR app for Venxr (AI-powered media planning, Pune) |
| Team | 2 people: Product Manager (PM) and Product Engineer (PE, owner of this repo) |
| Platform | Native mobile app, **one codebase for Android + iOS**. Evaluation is on **Android only** (APK). |
| Stack | Expo (React Native, TypeScript) + Supabase (Postgres, Auth, Storage) |
| Go-live | **Friday, 2:00 PM IST** — installed and used by real Venxr employees |
| Status | PRD v1 — nothing built yet |

---

## Table of contents

1. Problem and goals
2. Definition of done (Friday go-live)
3. Users, roles and permissions
4. Scope and priorities (P0 / P1 / P2)
5. Technical decisions
6. Architecture
7. Data model (SQL)
8. Server-side functions (RPC contracts)
9. Module specs — P0 (M0–M3) with user stories and acceptance criteria
10. Module specs — P1 (M4–M7)
11. Module specs — P2 (M8–M9, design only)
12. Screens and navigation
13. Design system (Venxr theme)
14. Security, privacy and consent
15. Edge cases
16. Setup: accounts, keys and environment
17. Build plan and milestones
18. Testing and UAT script
19. Deployment (APK)
20. Known limits
21. Success metrics (first month)
22. Open questions
23. Grading criteria (what the PE is judged on)

---

## 1. Problem and goals

### Problem
Venxr runs HR on spreadsheets, WhatsApp messages and memory. Attendance is not tracked reliably, leave and WFH requests get lost in chats, and nobody has one view of who reports to whom.

### Goal
One app that every Venxr employee opens every day to:
- mark attendance (GPS check-in inside the office),
- ask for leave or WFH and get it approved by their manager,
- (later) claim expenses, read policies, see the org chart, receive badges and run appraisals.

### Guiding principle (from the brief)
> "A small app that works beats a large app that does not."

Prioritisation is graded. We ship M0–M3 working end to end on real phones before touching anything else.

---

## 2. Definition of done (Friday 2:00 PM IST)

All four must be true:

| # | Criterion | How we prove it |
|---|---|---|
| 1 | **Installed** — app on phones of **≥ 10 Venxr employees across ≥ 2 teams** | APK install link; list of installed users in admin view |
| 2 | **Used** — those employees **checked in with GPS**, and **≥ 1 leave or WFH request raised and approved end to end** | `attendance` rows with in-office coordinates; one `requests` row with `status = 'approved'` |
| 3 | **Real data** — real Venxr office location and real reporting structure, not demo data | `offices` row with real lat/lng; `employees.manager_id` matching the real org |
| 4 | **Supported** — one-page "how to start" guide exists; someone on the team available to fix issues | `docs/HOW_TO_START.md` (PM writes; PE reviews install steps) |

Missing 2:00 PM is not an automatic fail but weighs heavily. If it slips: tell the mentor early and cut scope (see Section 4 cut order).

---

## 3. Users, roles and permissions

### Roles
Stored as `employees.role` — one of `super_admin`, `admin`, `manager`, `employee`.

- **Super-admin** — configures the company: offices (geofences), roles. Usually 1–2 people.
- **Admin (HR)** — manages employees, reporting lines, leave types, policies, appraisal cycles.
- **Manager** — anyone who has at least one direct report. Approves requests from direct and indirect reports. Managers can sit at several levels (Team Lead → Department Head → Business Head).
- **Employee** — everyone. Marks attendance, applies for leave/WFH, claims expenses.

> Note: "manager" is both a role value and a fact derived from the org chart (`exists employee where manager_id = me`). Approval rights come from the **reporting line**, not only the role label. Every role is also an employee (can check in, apply for leave).

### Permission matrix

| Capability | Super-admin | Admin (HR) | Manager | Employee |
|---|---|---|---|---|
| Configure company, office geofences, roles | ✓ | — | — | — |
| Add / edit employees and reporting lines | ✓ | ✓ | — | — |
| Publish policy documents | ✓ | ✓ | — | — |
| Approve leave / WFH / expenses of direct & indirect reports | ✓ | ✓ | ✓ (own reporting chain) | — |
| View team attendance and reports | ✓ (all) | ✓ (all) | Own team (direct + indirect) | Own only |
| Award badges | ✓ | ✓ | ✓ | Nominate |
| Run appraisal cycle (create, open, close) | ✓ | ✓ | — | — |
| Rate reports in appraisal | — | — | ✓ | — |
| Mark attendance, apply leave / WFH, claim expenses, self-review | ✓ | ✓ | ✓ | ✓ |

**Rules that must be enforced on the server (Postgres RLS + RPC), never only in the UI:**
- Nobody can approve their own request.
- A manager can approve only requests from people in their reporting chain (direct or indirect).
- Admin and super-admin can approve any request (fallback when the manager is unavailable).
- An employee can read only their own attendance and requests.
- Only super-admin can change `offices` and `employees.role`.

---

## 4. Scope and priorities

Labels: **P0** = must ship Friday · **P1** = should ship if time · **P2** = design only, build if time allows.
Each module has **Must have** (counts toward done) and **Stretch** (optional).

| Module | Priority | Reason |
|---|---|---|
| M0 Roles, login & employee profiles | **P0** | Everything depends on knowing who the user is and who they report to |
| M1 GPS attendance counter | **P0** | Core of the app; required by definition of done |
| M2 Leave marking & approval | **P0** | Required by definition of done (leave **or** WFH) |
| M3 WFH marking & approval | **P0** | Same flow as leave; unlocks remote check-in in M1 |
| M7 Organisation hierarchy (data) | **P0 (data only)** | `manager_id` is needed for approvals. The visual org chart is P1. |
| M4 Badges | P1 | Small, visible, good for adoption |
| M6 Policy document centre | P1 | Simple upload + list + viewer |
| M7 Org chart (visual) | P1 | List/tree view of `manager_id` |
| M5 Expense claims | P1 | Needs Storage + two-step approval; largest P1 |
| M8 Appraisal management | P2 | Design only |
| M9 Performance management | P2 | Design only |

### Inside P0, build order
1. M0 login + roles + seed of real employees.
2. M1 check-in / check-out with server geofence.
3. M3 WFH request + approval (simplest request type; satisfies "one request approved"; unlocks remote check-in).
4. M2 leave request + balances + approval.
5. Manager views: team attendance today, team requests, CSV export.
6. In-app notifications.

### Cut order if time runs out (cut from the top first)
1. All P1 / P2 modules
2. CSV export
3. Team leave calendar (keep a plain list)
4. Half-day leave
5. Leave balances (keep request + approve)
6. Notifications screen (status is still visible on the request)

**Never cut:** server-side role checks, server-side geofence check, location consent screen, real office + real org data.

### Out of scope for Friday
Payroll, push notifications (in-app only), holiday calendar, multi-level approval, leave encashment/carry-forward, iOS build/TestFlight. (Auto check-out on leaving the office was added later as M1.2, see M1-9.)

---

## 5. Technical decisions

| Decision | Choice | Why | Rejected alternative |
|---|---|---|---|
| App framework | **Expo SDK (latest) + React Native + TypeScript + Expo Router** | One codebase for Android and iOS; fast dev with Expo Go; EAS builds an APK without a local Android SDK | Flutter (team less familiar), PWA (brief requires native APK), bare RN (slower setup) |
| Backend | **Supabase** (free tier) | Postgres + Auth + Storage + Row Level Security, no server to host or keep alive during demo | Custom Node/Express API (more code, hosting, uptime risk) |
| Server logic | **Postgres functions (`security definer`) called via `supabase.rpc()`** | Geofence, timestamps and approval checks run inside the DB; the client cannot bypass them | Edge Functions (extra deploy surface; use only if a function needs external APIs) |
| Auth | **Supabase email OTP (6-digit code)** restricted to Venxr email domain and to emails present in `employees` | Works in Expo Go without native config; brief allows "OTP or Google sign-in" | Google sign-in (needs dev build + SHA-1 + OAuth client; slower) |
| Email delivery | **Custom SMTP (Resend free tier) in Supabase** | Supabase's built-in mailer sends only a few emails/hour — too few for 10+ logins on Friday | Built-in SMTP |
| Location | **`expo-location`; background permission opt-in for auto check-out only (M1.2, app 1.3.0)** | One fix at check-in/out; Android exposes `mocked` flag for fake-GPS detection. While an office check-in is open, a geofence circle inside the square wakes GPS when the person leaves it | Always-on tracking (more battery, feels like surveillance) |
| Distribution | **EAS Build, `preview` profile → `.apk` download link** | Install from a link, no Play Store review | Play Store internal testing (review delay, account cost) |
| State / data fetching | **`@tanstack/react-query`** + `supabase-js` | Caching, refetch on focus, loading/error states with little code | Redux (overkill) |
| Styling | **React Native `StyleSheet` + a `theme.ts` token file** | No extra dependency; tokens from the Venxr theme | NativeWind (fine, but one more moving part) |
| Fonts | `@expo-google-fonts/plus-jakarta-sans`, `@expo-google-fonts/poppins` | Brand fonts from Appendix A | — |
| Icons | `lucide-react-native` (outlined, 2px stroke) | Matches "outlined, thin, rounded" icon rule | Filled icon sets |
| Time zone | All timestamps stored as `timestamptz` (UTC); "work date" computed in **Asia/Kolkata** | Venxr is in Pune; avoids day-boundary bugs | Storing local time strings |

---

## 6. Architecture

```
┌────────────────────────┐        HTTPS (supabase-js)        ┌──────────────────────────────┐
│  Expo app (Android/iOS)│  ───────────────────────────────▶ │ Supabase                     │
│  - Expo Router screens │   auth (email OTP)                │  - Auth (users, JWT)         │
│  - expo-location       │   select/insert (RLS enforced)    │  - Postgres + RLS policies   │
│  - react-query         │   rpc('check_in', {...})          │  - RPC functions (security   │
│                        │   storage upload (receipts, PDFs) │    definer): check_in, ...   │
└────────────────────────┘                                   │  - Storage buckets           │
                                                             └──────────────────────────────┘
```

### Trust model
- The app is **untrusted**. It only sends inputs (coordinates, dates, reason).
- The database decides: who the caller is (`auth.uid()`), their role, whether they are inside the geofence, the timestamp (`now()`), whether they may approve.
- Direct `insert/update` on sensitive tables (`attendance`, `requests.status`, `leave_balances`) is **blocked by RLS**; changes go through RPC functions only.

### Repository layout (target)

```
Venxr/
├── CLAUDE.md                      # pointer to this PRD + working rules
├── README.md                      # setup, env, seed, run, build
├── docs/
│   ├── PRD.md                     # this file
│   ├── ARCHITECTURE.md            # one-page architecture note (deliverable)
│   └── HOW_TO_START.md            # one-page employee guide (PM owns)
├── supabase/
│   ├── migrations/
│   │   ├── 0001_schema.sql        # tables, enums, indexes
│   │   ├── 0002_rls.sql           # RLS policies + helper functions
│   │   └── 0003_rpc.sql           # check_in, check_out, create_request, decide_request, ...
│   └── seed/
│       ├── employees.csv          # real Venxr employees (NOT committed if it has personal data — see §14)
│       ├── employees.example.csv  # committed sample format
│       └── seed.ts                # reads CSV, creates auth users + employees rows, offices, leave types
└── app/                           # Expo project
    ├── app.json / app.config.ts   # permissions, package name com.venxr.people
    ├── eas.json                   # preview profile → apk
    ├── .env.example               # EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY
    └── src/
        ├── app/                   # Expo Router routes (see §12)
        ├── lib/supabase.ts        # client with AsyncStorage session
        ├── lib/queries.ts         # react-query hooks
        ├── lib/geo.ts             # permission + getCurrentPosition helper
        ├── theme.ts               # colours, spacing, fonts
        └── components/            # Button, Card, StatusChip, Screen, Empty, ...
```

---

## 7. Data model (SQL)

File: `supabase/migrations/0001_schema.sql`. Postgres 15 (Supabase).

```sql
create type role_t        as enum ('super_admin','admin','manager','employee');
create type req_kind_t    as enum ('leave','wfh');
create type req_status_t  as enum ('pending','approved','rejected','cancelled');
create type day_part_t    as enum ('full','first_half','second_half');
create type att_mode_t    as enum ('office','wfh');

-- Employees (one row per person; id = auth.users.id)
create table employees (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text not null unique,
  full_name     text not null,
  photo_url     text,
  designation   text,
  department    text,
  manager_id    uuid references employees(id),          -- reporting line (M7)
  role          role_t not null default 'employee',
  joined_on     date,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  constraint no_self_manager check (manager_id is null or manager_id <> id)
);
create index on employees(manager_id);

-- Offices / geofences (M1)
create table offices (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  lat        double precision not null,
  lng        double precision not null,
  radius_m   integer not null default 150 check (radius_m between 20 and 2000),
  created_at timestamptz not null default now()
);

-- Attendance: one row per employee per work date (M1)
create table attendance (
  id               uuid primary key default gen_random_uuid(),
  employee_id      uuid not null references employees(id),
  work_date        date not null,                     -- Asia/Kolkata date of check-in
  mode             att_mode_t not null,
  office_id        uuid references offices(id),        -- null when mode = 'wfh'
  check_in_at      timestamptz not null,
  check_in_lat     double precision not null,
  check_in_lng     double precision not null,
  check_in_acc_m   real,                              -- GPS accuracy reported by device
  check_in_mocked  boolean not null default false,
  check_out_at     timestamptz,
  check_out_lat    double precision,
  check_out_lng    double precision,
  auto_closed      boolean not null default false,     -- closed by system, not by user
  -- 0027: many sessions per day; unique (employee_id, work_date) where check_out_at is null (one open at a time)
);
-- minutes worked are computed, not stored:
--   extract(epoch from (coalesce(check_out_at, now()) - check_in_at)) / 60

-- Leave types and yearly balances (M2)
create table leave_types (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,                  -- Casual, Sick, Earned
  yearly_quota  numeric(4,1) not null check (yearly_quota >= 0)
);
create table leave_balances (
  employee_id   uuid not null references employees(id),
  leave_type_id uuid not null references leave_types(id),
  year          integer not null,
  used          numeric(4,1) not null default 0,       -- supports half days (0.5)
  primary key (employee_id, leave_type_id, year)
);

-- Leave and WFH requests share one table (M2, M3)
create table requests (
  id             uuid primary key default gen_random_uuid(),
  employee_id    uuid not null references employees(id),
  kind           req_kind_t not null,
  leave_type_id  uuid references leave_types(id),      -- required when kind = 'leave'
  start_date     date not null,
  end_date       date not null,
  day_part       day_part_t not null default 'full',   -- half day only when start_date = end_date
  days           numeric(4,1) not null,                -- computed by create_request
  reason         text not null check (length(trim(reason)) > 0),
  status         req_status_t not null default 'pending',
  approver_id    uuid references employees(id),        -- who is expected to act (direct manager)
  decided_by     uuid references employees(id),
  decided_at     timestamptz,
  decision_note  text,
  created_at     timestamptz not null default now(),
  check (end_date >= start_date),
  check (kind <> 'leave' or leave_type_id is not null),
  check (day_part = 'full' or start_date = end_date)
);
create index on requests(employee_id, start_date);
create index on requests(approver_id, status);

-- In-app notifications (M2, M3)
create table notifications (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references employees(id),
  title        text not null,
  body         text,
  link         text,                                    -- e.g. '/requests/<id>'
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index on notifications(employee_id, created_at desc);

-- Location consent (M1, privacy)
create table consents (
  employee_id  uuid primary key references employees(id),
  location_v1  timestamptz                               -- when the user accepted consent text v1
);

-- ---------- P1 tables (create now or later; not needed for Friday) ----------
create table badges (
  id uuid primary key default gen_random_uuid(),
  name text not null, icon text not null, description text
);
create table badge_awards (
  id uuid primary key default gen_random_uuid(),
  badge_id uuid not null references badges(id),
  employee_id uuid not null references employees(id),
  awarded_by uuid not null references employees(id),
  citation text not null,
  status text not null default 'awarded' check (status in ('nominated','awarded','rejected')),
  created_at timestamptz not null default now()
);
create table policies (
  id uuid primary key default gen_random_uuid(),
  title text not null, category text not null, created_at timestamptz not null default now()
);
create table policy_versions (
  id uuid primary key default gen_random_uuid(),
  policy_id uuid not null references policies(id),
  version int not null, file_path text not null,        -- Supabase Storage path
  effective_date date not null, uploaded_by uuid references employees(id),
  created_at timestamptz not null default now(),
  unique (policy_id, version)
);
create table expenses (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  category text not null, amount numeric(10,2) not null check (amount > 0),
  spent_on date not null, description text, receipt_path text,
  status text not null default 'submitted' check (status in ('submitted','approved','paid','rejected')),
  approver_id uuid references employees(id), decided_by uuid references employees(id),
  reject_reason text, paid_at timestamptz, created_at timestamptz not null default now()
);
```

### Helper functions (in `0002_rls.sql`)

```sql
-- role of the caller
create function my_role() returns role_t language sql stable security definer set search_path = public as
$$ select role from employees where id = auth.uid() $$;

-- true if :emp reports (directly or indirectly) to :mgr
create function is_in_chain(emp uuid, mgr uuid) returns boolean language sql stable security definer set search_path = public as $$
  with recursive up as (
    select manager_id from employees where id = emp
    union all
    select e.manager_id from employees e join up on e.id = up.manager_id
    where up.manager_id is not null
  )
  select exists (select 1 from up where manager_id = mgr)
$$;

-- all reports (direct + indirect) of the caller
create function my_reports() returns setof uuid language sql stable security definer set search_path = public as $$
  with recursive down as (
    select id from employees where manager_id = auth.uid()
    union all
    select e.id from employees e join down d on e.manager_id = d.id
  )
  select id from down
$$;

create function is_admin() returns boolean language sql stable as
$$ select my_role() in ('admin','super_admin') $$;
```

> Cycle guard: the `no_self_manager` check stops direct loops only. The seed script and any "edit reporting line" action must reject a change that makes someone their own indirect manager (check `is_in_chain(new_manager, emp)` before saving).

### RLS policies (summary — write them in `0002_rls.sql`)

Enable RLS on **every** table. Then:

| Table | SELECT | INSERT / UPDATE / DELETE |
|---|---|---|
| `employees` | any signed-in active employee (directory + org chart need it) | admin/super_admin only; `role` column changes super_admin only (enforce in an RPC `set_role`) |
| `offices` | any signed-in employee | super_admin only |
| `attendance` | own rows; rows of `my_reports()`; admin all | **none** — only via `check_in` / `check_out` RPC |
| `leave_types` | any signed-in employee | admin only |
| `leave_balances` | own; `my_reports()`; admin all | **none** — only via `decide_request` RPC / admin RPC |
| `requests` | own; where `employee_id in my_reports()`; admin all | **none** — only via `create_request`, `cancel_request`, `decide_request` |
| `notifications` | own | update `read_at` on own rows only; inserts only from RPCs |
| `consents` | own | own (insert/update) |

---

## 8. Server-side functions (RPC contracts)

File: `supabase/migrations/0003_rpc.sql`. All are `security definer`, `set search_path = public`, and start by reading `auth.uid()`. They `raise exception` with a short, user-readable message (the app shows it as-is). Grant `execute` to `authenticated` only.

### Distance helper
```sql
create function distance_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ))
$$;
```
Self-check to include in the migration or a test SQL file:
`select round(distance_m(18.5204, 73.8567, 18.5304, 73.8567));` → about **1112** metres (0.01° latitude).

### `check_in(lat, lng, accuracy_m, mocked) → attendance`
1. Require consent: `consents.location_v1 is not null`, else `raise 'Please accept location consent first'`.
2. `work_date := (now() at time zone 'Asia/Kolkata')::date`.
3. If an open session exists for (`auth.uid()`, `work_date`) → `raise 'You are already checked in'` (0027: checking in again after a check-out starts a new session).
4. If `mocked = true` → `raise 'Mock location detected. Turn off fake GPS apps.'`
5. Find an approved WFH request covering `work_date` for the caller →
   - if found: `mode = 'wfh'`, no geofence check.
   - else: find nearest office where `distance_m(...) <= radius_m + least(coalesce(accuracy_m, 0), 50)` (small accuracy allowance, capped at 50 m). None → `raise 'You are outside the office area (Xm away)'`. Found → `mode = 'office'`, `office_id`.
6. If an approved **full-day** leave covers `work_date` → `raise 'You are on leave today'`.
7. Insert row with `check_in_at = now()` (server time). Return it.

### `check_out(lat, lng) → attendance`
1. Find today's row for the caller where `check_out_at is null`, else `raise 'No open check-in for today'`.
2. Set `check_out_at = now()`, store coordinates (no geofence check — check-out allowed anywhere).
3. Return the row.

### `create_request(kind, start_date, end_date, day_part, leave_type_id, reason) → requests`
1. Validate: `end_date >= start_date`; `start_date >= today - 7 days` (allow small back-dating for sick leave; tune with PM); half day only for single date.
2. Reject overlap with the caller's own `pending` or `approved` requests (any kind) → `raise 'You already have a request on these dates'`.
3. `days` = count of dates in range excluding Saturday and Sunday; `0.5` for half day. Zero days → `raise 'Selected dates are only weekends'`.
4. For leave: check `quota - used - pending_days >= days` for the current year, else `raise 'Not enough <type> balance'`.
5. `approver_id` = caller's `manager_id`. If null (top of org) → any admin approves; set `approver_id = null`.
6. Insert, then insert a notification for the approver ("<name> requested WFH on 12 Dec"). Return row.

### `decide_request(request_id, approve boolean, note text) → requests`
1. Load request; must be `pending`, else `raise 'Already decided'`.
2. Caller must not be the requester → `raise 'You cannot approve your own request'`.
3. Caller allowed if `is_admin()` **or** `is_in_chain(request.employee_id, auth.uid())`. Else `raise 'Not allowed'`.
4. Reject requires a non-empty `note`.
5. Update `status`, `decided_by`, `decided_at = now()`, `decision_note`.
6. If approved leave → upsert `leave_balances.used += days` for the year of `start_date`.
7. Notify the requester ("Your leave on 12 Dec was approved").

### `cancel_request(request_id) → requests`
Requester only; allowed when `pending`, or when `approved` and `start_date > today` (then give back balance). Notify approver.

### `team_attendance(day date) → table(...)`
Returns one row per person in scope (admin: all active employees; manager: `my_reports()`): name, department, status (`in_office` / `wfh` / `on_leave` / `absent` / `checked_out`), check-in time, check-out time, minutes worked. Used by the manager screen and CSV export.

### `auto_close_open_attendance()`
Closes rows from previous days where `check_out_at is null`: set `check_out_at` to `work_date 19:00 Asia/Kolkata` (configurable), `auto_closed = true`. Run with `pg_cron` daily at 23:59 IST, **or** lazily at the start of `check_in`. Shown in the UI as "Auto checked-out — missed punch".

---

## 9. Module specs — P0

### M0 — Roles, login & employee profiles (P0)

**User stories & acceptance criteria**

| ID | Story | Acceptance criteria |
|---|---|---|
| M0-1 | As an employee, I log in with my Venxr email so only staff can use the app | Login screen asks for email → 6-digit code sent → code entered → signed in. Email not in `employees` or not on the Venxr domain → "This email is not registered with Venxr People. Contact HR." Session persists across app restarts. Wrong code shows an error; resend allowed after 60 s. |
| M0-2 | As any user, the app knows my role and shows only what I may use | After login, app loads `employees` row for `auth.uid()`. Tabs/actions hidden for roles that lack them. Calling a restricted RPC directly still fails (server check). |
| M0-3 | As an employee, I see my profile | Profile shows photo (or initials), name, designation, department, manager name (tap → manager profile), joining date, role. |
| M0-4 | As HR, employees are added in bulk | `seed.ts` reads `employees.csv` (columns below), creates the auth user (`auth.admin.createUser` with `email_confirm: true`) and the `employees` row, then sets `manager_id` by manager email in a second pass. Re-running the script updates, never duplicates. |
| M0-5 | As any user, I can sign out | Profile → Sign out → returns to login; session cleared. |

**CSV format** (`supabase/seed/employees.example.csv`):
```
email,full_name,designation,department,manager_email,role,joined_on
ceo@venxr.com,Asha Rao,CEO,Leadership,,super_admin,2021-04-01
hr@venxr.com,Neha Patil,HR Manager,People,ceo@venxr.com,admin,2022-01-10
lead@venxr.com,Rohan Shah,Team Lead,Engineering,ceo@venxr.com,manager,2022-06-01
dev1@venxr.com,Kiran Joshi,Engineer,Engineering,lead@venxr.com,employee,2023-07-15
```
Seed also inserts: offices (from env or a small `offices.json`), leave types (Casual 12, Sick 8, Earned 15 — confirm with HR), empty balances.

**Stretch:** profile edit requests approved by HR; audit log of admin actions.

---

### M1 — GPS attendance counter (P0)

**User stories & acceptance criteria**

| ID | Story | Acceptance criteria |
|---|---|---|
| M1-1 | As super-admin, I set office location(s) and radius | Admin screen: name, lat, lng (button "Use my current location"), radius (m). Saved only if role = super_admin (RLS). For Friday, setting it via seed is acceptable. |
| M1-2 | As an employee, I see a clear consent screen before location is used | First time on Attendance: screen explains *what* is collected (coordinates at check-in and check-out only), *why* (verify office presence), *who sees it* (you, your managers, HR), *retention*. "I agree" records `consents.location_v1`. Then the OS permission prompt. Declining shows a screen explaining check-in needs location, with "Open settings". |
| M1-3 | As an employee in the office, I check in | Big "Check in" button. App gets one high-accuracy fix (timeout 15 s), calls `check_in`. Success → button becomes "Check out", counter starts. Outside geofence → error with distance ("You are 420 m from Venxr Pune office"). |
| M1-4 | As an employee, I see minutes worked live | Counter shows `H:MM` (e.g. `3:07`) computed from server `check_in_at`, updating every 30 s. After check-out, shows final total. Uses server timestamps, so changing the phone clock does not change the result. |
| M1-5 | As an employee, I check out from anywhere | "Check out" → confirmation → `check_out` RPC. Total minutes shown. |
| M1-6 | As an employee with approved WFH today, I check in from home | Same button; label shows "Working from home today". Server allows check-in without geofence. |
| M1-7 | As a manager, I see team attendance for any day | Date picker (default today) → list from `team_attendance(day)` with status chip and times. |
| M1-8 | As a manager/admin, I export attendance to CSV | "Export CSV" builds CSV from the same data and opens the share sheet (`expo-sharing`, `expo-file-system`). Columns: date, name, email, department, mode, check-in, check-out, minutes, auto_closed. |
| M1-9 | Location captured only at check-in/out, plus background auto check-out (M1.2) | Background location only while an office check-in is open, only after consent v2 and "Allow all the time"; never on WFH days or after check-out. The server (`report_location`, 0026) checks each fix against the square and closes the day after 5 minutes outside, with check-out time = when they left. HR (admins) get an "Auto checked out" notification and phone push naming the person, office and time (0029). Without the permission, check-in works and auto check-out is off. |

**Minutes calculation (single definition, used everywhere):**
`minutes = floor((coalesce(check_out_at, now()) - check_in_at) in seconds / 60)`. Display `floor(m/60)` + `:` + `m%60` padded to 2 digits.

**Android permissions** (`app.json`): `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` only. No `ACCESS_BACKGROUND_LOCATION`.

**Stretch:** auto check-out at a set time (partly covered by `auto_close_open_attendance`); mock GPS detection (covered by `mocked` flag on Android); regularisation request for a missed punch; monthly summary and late-arrival flags.

---

### M2 — Leave marking & approval (P0)

| ID | Story | Acceptance criteria |
|---|---|---|
| M2-1 | As admin, I set leave types with yearly balances | Seeded for Friday. Admin edit screen is P1. |
| M2-2 | As an employee, I see my balances | Leave screen shows each type: quota, used, pending, available. |
| M2-3 | As an employee, I apply for full or half day with a reason | Form: type, start date, end date, full / first half / second half (only for one date), reason (required). Shows computed days before submit. Errors from server shown inline. |
| M2-4 | Approval goes to the direct manager | Request appears in manager's "Approvals" list. Manager opens it, sees employee, dates, days, type, reason, current balance; taps Approve or Reject (reject needs a comment). |
| M2-5 | Balance updates on approval | After approve, `used` increases by `days`; employee balance screen reflects it. |
| M2-6 | Employee sees status and history | "My requests" list with status chips: Pending (amber), Approved (emerald), Rejected (coral), Cancelled (grey). Tap for decision note. |
| M2-7 | Manager sees a team leave calendar | For Friday: list of approved/pending team leave for the next 30 days grouped by date. Month grid is stretch. |
| M2-8 | In-app notification on every status change | Request created → approver notified. Approved/rejected/cancelled → other party notified. Bell icon with unread count; tapping marks read and opens the request. |

**Stretch:** multi-level approval for long leaves; holiday calendar (exclude holidays from `days`); encashment/carry-forward.

---

### M3 — WFH marking & approval (P0)

| ID | Story | Acceptance criteria |
|---|---|---|
| M3-1 | As an employee, I request WFH for one or more dates with a reason | Same form as leave with kind = WFH (no type, no balance). |
| M3-2 | Manager approves / rejects | Same approval screen and rules as M2. |
| M3-3 | Approved WFH unlocks remote check-in in M1 | `check_in` finds approved WFH for today → no geofence. Verified by UAT step 6. |
| M3-4 | Team view of who is in office vs WFH today | Manager home card: counts + list — In office, WFH, On leave, Not checked in. Uses `team_attendance(today)` + approved requests. |
| M3-5 | As an employee, I can WFH at most **2 days per calendar month** | `create_request` refuses WFH that would exceed `wfh_monthly_limit()` (= 2) in any month the range touches, counting pending + approved; half day = 0.5. Requests tab shows "WFH left this month". |
| M3-6 | As a female employee, I get **2 extra menstrual WFH days per month**, privately | `request_menstrual_wfh(date)`: one weekday at a time, auto-approved, unlocks remote check-in, does not use the normal WFH limit, limit `menstrual_wfh_monthly_limit()` (= 2). Managers and team views see only "WFH" with reason "Personal"; only the employee and HR can read `menstrual_wfh`. Eligibility = `employee_private.gender = 'female'` (gender is set by HR via the CSV `gender` column and is readable only by the employee and HR). |

Decided 10 Dec 2026 (PE with HR input): limits are constants in `0004_wfh_limits.sql`; changing them is a one-line migration.

**Stretch:** recurring WFH (e.g. every Friday); HR screen to change the limits without a migration.

---

## 10. Module specs — P1 (build only after P0 passes UAT)

### M4 — Badges
- Admin defines badges (name, icon from a fixed outlined icon set, description).
- Manager/Admin awards a badge to an employee with a citation (required).
- Employee can **nominate** (status `nominated`); the nominee's manager approves → `awarded`.
- Badges show on the profile and in a company-wide feed (newest first). Lilac `#B8A9FE` for badge UI.

**Built (0005_badges.sql, 10 Dec 2026):**
| ID | Acceptance criteria |
|---|---|
| M4-1 | HR opens Badges → Manage badges, adds name + one of 8 outlined icons + description. Duplicate names refused. Only admins can write `badges` (RLS). Seed inserts 4 starter badges. |
| M4-2 | Badges tab → + → pick colleague (search), badge, citation (required). `award_badge`: managers (role `manager` or anyone with reports) and HR award directly; everyone else creates a nomination. Self-awards refused. Recipient is notified. |
| M4-3 | Nominations notify the nominee's manager (HR if none). Only HR or the nominee's manager chain can approve/decline (`decide_nomination`); nominator and nominee cannot. Both sides notified. |
| M4-4 | Awarded badges are visible to everyone (feed + profile card). Open or declined nominations are visible only to the nominator, HR and the nominee's chain. No direct table writes. |

### M5 — Expense claims
- Submit: category, amount (INR), date, description, receipt photo (`expo-image-picker` → Storage bucket `receipts`, private; path `receipts/<employee_id>/<uuid>.jpg`).
- Flow: Submitted → (manager) Approved / Rejected with reason → (admin) Paid.
- Admin list filterable by month and status, export CSV.
- RLS: same chain rules as requests; storage policy allows owner upload and chain/admin read.

**Built (0008_expenses.sql, 10 Dec 2026), following the refreshed designs (pages 10–14):**
| ID | Acceptance criteria |
|---|---|
| M5-1 | Home → Expense (or Requests → Expenses → +): receipt photo (camera or gallery, optional but flagged when missing), category (Travel ₹5,000, Client meeting ₹2,500, Small purchase ₹1,000, Other: soft limits, over-limit is flagged not refused), amount, date (last 90 days, not future), description. The receipt must be an object the claimant uploaded to their own folder. |
| M5-2 | Manager chain or HR approves or rejects (reason required) in Approve → Claims; nobody decides their own claim. Over-limit cards say "Approve anyway". |
| M5-3 | HR (acting as Finance, answers open question 7) uses Me → Finance desk: to pay, with managers, paid and rejected by month; Mark paid / Mark all paid; Send back with a reason; CSV of the month. Nobody marks their own claim paid. |
| M5-4 | RLS: claims and receipts visible to the owner, their chain and HR only; no direct table writes. Tests 33–39 in `supabase/tests/rpc.sql`. |
| Not built | Advances, receipt OCR ("we read the amount and date"), payout-run dates, editing a claim, reminders to the approver. |

### M6 — Policy document centre
- Admin uploads PDF (`expo-document-picker`) with title, category, effective date → Storage bucket `policies`.
- New upload for the same policy creates `version + 1`; old versions kept and listed.
- Employees browse by category, search by title, open the PDF in-app (`react-native-webview` with a signed URL, or open via `expo-web-browser`).

**Built (0012 + 0013, 11 Dec 2026), from the Figma "Policy centre" and "Policy reader" frames:**
| ID | Acceptance criteria |
|---|---|
| M6-1 | Home → Policies (or Me → Policies): search by title, chips All / Time off / Money / Conduct, each policy marked New until the person opens its current version, and a "to read" banner. |
| M6-2 | The reader shows the text, effective date, "Updated" from v2 on, version history, and a link to the policy chat. |
| M6-3 | HR edits a policy file and runs `npm run policies`: a changed text becomes the next version, old versions are kept, and everyone sees it as New again. |
| Not built | PDF upload from the phone (needs a new native module and APK) and download. HR loads text files instead. |
| Tests | 52–53 in `supabase/tests/rpc.sql`. |

### M7 — Organisation hierarchy (visual)
- Data already exists (`manager_id`).
- Screen: searchable list; tapping a person shows their manager (up) and direct reports (down) — a "drill-down" org chart. Tapping a name opens the profile.
- Admin can change a person's manager (with cycle check).

---

## 11. Module specs — P2 (design only for Friday)

### M8 — Appraisal management
Admin creates a cycle (period, participants, rating scale 1–5) → employee self-review → manager review and rating → admin closes. Each person sees only their own appraisal; managers see their reports.
Tables (future): `appraisal_cycles`, `appraisals(cycle_id, employee_id, self_review, manager_review, rating, status)`.

### M9 — Performance management
Goals/KRAs with weightage agreed by employee and manager; progress updates; goals carried into the M8 form.
Tables (future): `goals(employee_id, title, weight, status)`, `goal_updates(goal_id, progress_pct, note)`.

**Built (0010_appraisals_goals.sql, 10 Dec 2026), must-haves only; approvals follow the manager line (like expenses after 0009):**
| ID | Acceptance criteria |
|---|---|
| M8-1 | HR opens Me → Goals & appraisals → New appraisal cycle: name, period, rating scale (1–3/4/5/10), everyone or chosen people. Each participant is notified. Only HR creates or closes cycles. |
| M8-2 | Employee writes a self-review → their manager line (HR only for someone with no manager) writes the review and a rating within the scale → HR closes the cycle; nothing changes after closing. Nobody reviews themself. |
| M8-3 | Each person sees only their own appraisal; managers see their reports'; HR sees all (RLS). |
| M9-1 | Employee or manager proposes a goal/KRA with a weight; the other side agrees it. Open goals weigh at most 100. Either side can drop a goal. |
| M9-2 | The employee posts progress (0–100 % + note) on agreed goals; updates are kept. |
| M9-3 | The appraisal form shows the person's agreed goals with weight, progress and weighted progress. |
| Tests | 41–46 in `supabase/tests/rpc.sql`. |

**Stretch, built (0011_performance_stretch.sql, 10 Dec 2026):**
| ID | Acceptance criteria |
|---|---|
| M8-S1 | Skip-level: after the manager review, anyone above the direct manager adds a skip-level note. The direct manager and people outside the chain cannot. |
| M8-S2 | 360°: the person or their manager line asks up to 8 colleagues; each answers from Goals & appraisals. The person reads the answers without names; the manager line and HR see names. |
| M8-S3 | Calibration: HR sees each cycle's rating spread, averages by department and by reviewer, and can set a calibrated rating with a reason. The manager's rating is kept. |
| M9-S1 | 1:1 check-ins: one record per person per month; the employee and the manager line each write their own notes and read the other's. No future months. |
| M9-S2 | Continuous feedback: anyone gives praise or a suggestion to a colleague (not themself). The giver, receiver, the receiver's manager line and HR see it; the receiver is notified. |
| M9-S3 | Team goals: managers and HR see weighted goal completion per person and per department. |
| Tests | 47–51 in `supabase/tests/rpc.sql`. |

---

## 12. Screens and navigation

Expo Router, file-based. Bottom tabs after login.

```
src/app/
├── _layout.tsx                 # providers (QueryClient, fonts, auth gate)
├── (auth)/
│   ├── login.tsx               # email input
│   └── verify.tsx              # 6-digit code
├── (tabs)/
│   ├── _layout.tsx             # bottom tabs: Home, Requests, Team*, Profile   (*manager/admin only)
│   ├── index.tsx               # Home: today card (check-in/out + counter), quick actions, notifications bell
│   ├── requests/
│   │   ├── index.tsx           # My requests + balances
│   │   └── new.tsx             # Leave / WFH form
│   ├── team/
│   │   ├── index.tsx           # Today: in office / WFH / leave / absent
│   │   ├── approvals.tsx       # pending requests to decide
│   │   ├── attendance.tsx      # any day + CSV export
│   │   └── calendar.tsx        # team leave list
│   └── profile/
│       ├── index.tsx           # my profile, sign out
│       └── [id].tsx            # someone else's profile
├── consent.tsx                 # location consent (modal)
├── notifications.tsx
├── request/[id].tsx            # request detail + approve/reject (if allowed)
└── admin/
    ├── offices.tsx             # super_admin
    └── employees.tsx           # admin (P1: edit; Friday: read-only list)
```

**Daily action in ≤ 2 taps:** open app → Home → "Check in". Applying WFH: Requests → New → pick dates → Submit.

---

> **Added 10 Dec 2026 (from the refreshed designs):** tabs are Home, Requests, Team, Approve, Me (Team and Approve for managers and HR); Badges opens from Home. New behaviour, all enforced in Postgres (migrations 0006, 0007, tests 25–32):
> - **Late and missed punches:** each office has `late_after` (10:00) and `absent_after` (10:30); check-ins after `late_after` store `late_minutes`. Home shows "on time" or "N min late", the Mon–Fri week strip and an on-time streak.
> - **Missed check-out fix:** for an auto-closed day in the last 30 days the employee sends an out time and reason; the manager chain approves it in Approve → Fixes, which corrects the attendance row.
> - **Needs attention:** Team lists missed check-ins, missed check-outs and late arrivals; Nudge sends one reminder per person, kind and day.
> - **Leave pool:** Casual, Sick and Earned share one 24-day "regular" pool a year. Mental health leave is 2 days a year, outside the pool, and stores no reason; managers see only the type.
> - **Holidays:** HR adds company holidays; they are not counted as leave or WFH days.
> - **Approve cards** show the regular pool left after approval or the report's regular WFH days that month (never menstrual WFH). Notifications have All / Attendance / Requests filters, Mark all read and a Needs action group. Profile shows this month's stats, a leave and WFH summary, and the manager view (reporting line, team today).
> - **Birthdays:** optional `birthday` (MM-DD) column in the CSV; colleagues see a banner on the day.
> - **Not built:** distance from the office centre on Home (by decision). Expenses (M5) were added afterwards; they need APK 1.1.0 (camera module).

## 13. Design system (Venxr theme — Appendix A)

> **Updated 10 Dec 2026:** the app now follows the PM's refreshed screen designs ("Venxr People app screens — refreshed"). `app/src/theme.ts` is the source of truth: navy `#06064A`, background `#F6F7FC`, ink `#0E0E3D`, Plus Jakarta Sans 700/800 for titles and buttons, Poppins 400/500/600 for text, plus soft status tints (`tints.success/warning/danger/info/leave/rose/neutral`: pastel background with dark text of the same hue). Tab screens open with a navy band (rounded bottom); inner screens use a navy header. The values below are the original Appendix A and are kept for reference.

`app/src/theme.ts`:

```ts
export const colors = {
  navy: '#050545',      // primary text, primary buttons, top bars, icons
  bg: '#F8F9FD',        // app background (Arctic White)
  sky: '#83C2F8',       // accents, text on dark backgrounds — never on white
  graphite: '#1A1A1A',  // body text
  lavender: '#DFE6FF',  // cards, chips
  periwinkle: '#B7D2FF',// selected states
  emerald: '#04CA95',   // approved, checked-in, success
  coral: '#FF7D85',     // rejected, errors, late
  amber: '#FEC530',     // pending, warnings
  lilac: '#B8A9FE',     // badges and recognition
  white: '#FFFFFF',
};
export const space = { xs: 8, sm: 16, md: 24, lg: 32, xl: 40, xxl: 56, xxxl: 72 };
export const fonts = {
  heading: 'PlusJakartaSans_700Bold',
  subheading: 'PlusJakartaSans_500Medium',
  body: 'Poppins_400Regular',
  button: 'Poppins_700Bold',
};
export const radius = { pill: 999, card: 16 };
```

Rules:
- Buttons are fully rounded pills. Primary = navy fill + white label. Secondary = white fill + thin coloured border.
- Icons: outlined, ~2px stroke, navy, rounded corners (lucide). No filled or emoji icons.
- Contrast ≥ 4.5:1. Navy/graphite text on light; white/sky text on dark. No text on gradients.
- Status chips: text in navy/graphite on a tinted background of the status colour (do not put white text on amber/emerald — fails contrast).
- Logo: navy on light, white on dark (mentor shares files → `app/assets/`).
- Spacing only from `space`.

---

## 14. Security, privacy and consent

- **Roles enforced in Postgres** (RLS + RPC checks). The UI hiding is cosmetic only.
- **Keys:**
  - App uses only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (public by design; safe only because RLS is on for every table).
  - `SUPABASE_SERVICE_ROLE_KEY` is used **only** by `seed.ts` on the PE's machine. It bypasses RLS. Never put it in the app, in `EXPO_PUBLIC_*` vars, or in git.
  - `.env`, `.env.local`, `supabase/seed/employees.csv` are in `.gitignore`.
- **Sign-up disabled** in Supabase Auth settings (only seeded employees can log in). Additionally a `before user created` check / RPC guard that rejects emails not in `employees`.
- **Location:** collected only at check-in and check-out, with a consent screen first. Stored coordinates are visible to the employee, their management chain, and HR. No background tracking.
- **Data stays inside Venxr:** Supabase project region `ap-south-1` (Mumbai). Do not share exports outside Venxr. Real employee CSV is not committed.
- **Storage buckets** (P1) are private; access through signed URLs.

---

## 15. Edge cases (PE must handle; PM confirms behaviour)

| Case | Behaviour |
|---|---|
| Check-in twice in one day | Allowed after a check-out (new session, never late); blocked while a session is open → "You are already checked in" (0027) |
| Forgot to check out | Auto-closed at 19:00 IST that day, flagged `auto_closed`; shown as "Missed punch" |
| Check-in after midnight shift | `work_date` is the IST date of check-in; out of scope to split across days |
| GPS accuracy poor (indoors) | Accuracy allowance up to 50 m added to radius; if accuracy > 200 m, app asks to retry near a window |
| Location permission denied | Explain why, button to open settings; no check-in possible |
| Location services off | Prompt to turn on (`Location.enableNetworkProviderAsync` on Android) |
| Fake GPS app | Android `mocked = true` → rejected server-side |
| Phone clock changed | Server `now()` used for all timestamps |
| No internet | Show error and retry; no offline queue for Friday |
| Half-day leave | `day_part` first/second half, `days = 0.5`; still allowed to check in that day |
| Full-day leave today | Check-in blocked with message |
| Leave and WFH on same date | Overlap check rejects second request |
| Request spanning a weekend | Weekends not counted in `days` |
| Insufficient balance | Rejected at create time, counting pending requests too |
| Manager on leave | Any person higher in the chain, or any admin, can approve (`is_in_chain` + `is_admin`) |
| Employee with no manager (CEO) | `approver_id` null → admins see it in Approvals |
| Approving own request | Blocked server-side |
| Cancel approved future leave | Allowed; balance restored |
| Employee deactivated | `is_active = false` → login refused, hidden from lists, history kept |
| Multiple offices | Nearest office within radius used |
| Reporting-line cycle | Rejected on save |

---

## 16. Setup: accounts, keys and environment

**Accounts the PE must create (cannot be automated):**
1. **Supabase** project — region Mumbai (`ap-south-1`). Copy Project URL, anon key, service-role key.
2. **Resend** (or any SMTP) — add as custom SMTP in Supabase → Auth → SMTP. Verify a sending domain or use the test domain for internal users.
3. **Expo** account (expo.dev) — for EAS Build.
4. **GitHub** repo — commit history is graded.

**Supabase dashboard settings:**
- Auth → Providers → Email: enable, **OTP length 6**, disable "Confirm email" link flow (we use code), **disable sign-ups**.
- Auth → Email templates → "Magic Link" template: include `{{ .Token }}` so the email shows the 6-digit code.
- Database → Extensions: enable `pg_cron` (optional, for auto close).

**Environment files:**
```
# app/.env  (public values only)
EXPO_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key>

# supabase/seed/.env  (NEVER commit)
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service role key>
OFFICE_NAME=Venxr Pune
OFFICE_LAT=<real latitude>
OFFICE_LNG=<real longitude>
OFFICE_RADIUS_M=150
```

**Data needed from PM / HR:**
- Real office coordinates (stand at the entrance, read lat/lng from Google Maps) and radius.
- Employee list in the CSV format above, with manager emails.
- Leave types and yearly quotas.
- Email domain (e.g. `@venxr.com`).

**Local tools:** Node 20+ (installed: 24), npm, git, Expo Go on an Android phone, Supabase CLI (`npx supabase`) for migrations.

---

## 17. Build plan and milestones

Each step ends with a commit (Conventional Commits, e.g. `feat(attendance): server-side geofence check-in`).

| # | Milestone | Done when |
|---|---|---|
| 1 | Repo + Expo scaffold + theme + fonts | App runs in Expo Go with Venxr colours; first commit pushed |
| 2 | Supabase schema + RLS + RPC migrations | `supabase db push` succeeds; distance self-check passes |
| 3 | Seed script | Real (or sample) employees, manager links, office, leave types exist; re-run is idempotent |
| 4 | Login (email OTP) + auth gate + profile | Seeded user logs in on a phone; unknown email refused |
| 5 | **First APK via EAS** | APK installs on an Android phone (do this early — queue can take 10–30+ min) |
| 6 | Consent + check-in/out + live counter | Check-in works at office, refused 500 m away, counter correct |
| 7 | WFH request + approval + remote check-in | End-to-end on two phones (employee + manager) |
| 8 | Leave request + balances + approval | Balance changes after approval |
| 9 | Manager team views + CSV export + notifications | Manager sees today's team; CSV opens in Sheets |
| 10 | UAT on team phones, fix bugs, final APK | UAT script (§18) passes |
| 11 | Onboard ≥ 10 employees across ≥ 2 teams | Definition of done (§2) met |
| 12 | Docs: README, ARCHITECTURE.md | Deliverables ready |
| 13 | P1 modules if time | — |

Suggested timeline from the brief: Day 1 → data model + login working. Friday morning → M0–M3 built, deployed, first installs. By 2 PM → onboarding + live support.

---

## 18. Testing and UAT script

**Automated (minimum):**
- SQL test file `supabase/tests/rpc.sql` (run in SQL editor or `pgTAP`): distance self-check; `check_in` outside radius raises; second `check_in` same day raises; `decide_request` by non-chain user raises; self-approval raises; approved leave increments balance.
- `npx tsc --noEmit` in `app/` passes.

**Manual UAT (run Friday morning on real phones, PM leads):**
1. Install APK from link on Android phone A (employee) and B (manager).
2. Log in on A with a seeded email; enter OTP; land on Home.
3. Accept consent; grant location permission.
4. Inside office: Check in → counter starts at `0:00`, after a few minutes shows correct minutes.
5. Walk/test 500 m away on another account → Check in refused with distance.
6. On A: request WFH for tomorrow (and for today to test) → B gets notification → B approves → A sees Approved → A can check in away from office.
7. On A: apply 1 day casual leave → B rejects with comment → A sees reason; apply again → B approves → balance drops by 1.
8. On A: try to approve own request via manager account of self — not possible.
9. B: Team → Today shows A as in office / WFH; Attendance → Export CSV opens share sheet.
10. Check out on A → final minutes shown; reopen app → state persists.
11. Kill app and reopen with no internet → clear error, no crash.

Record results and employee feedback in `docs/UAT_RESULTS.md` (PM).

---

## 19. Deployment (APK)

`app/eas.json`:
```json
{
  "cli": { "appVersionSource": "remote" },
  "build": {
    "preview": {
      "distribution": "internal",
      "android": { "buildType": "apk" },
      "env": {
        "EXPO_PUBLIC_SUPABASE_URL": "https://<project>.supabase.co",
        "EXPO_PUBLIC_SUPABASE_ANON_KEY": "<anon key>"
      }
    },
    "production": { "android": { "buildType": "app-bundle" } }
  }
}
```

Commands (run from `app/`):
```
npm install -g eas-cli
eas login
eas build:configure
eas build -p android --profile preview
```
EAS prints a URL/QR for the `.apk`. Share it with employees (they must allow "Install unknown apps" for the browser).

**JS-only fixes on Friday:** use `eas update --branch preview` (EAS Update / OTA) so installed apps get fixes without reinstalling. Set this up with the first build (`expo-updates` + `runtimeVersion` in `app.json`).

**iOS:** same code. Building needs an Apple Developer account ($99/yr) → `eas build -p ios`. Not required for evaluation; note as "iOS-ready" in ARCHITECTURE.md.

**Backend uptime:** Supabase free projects pause after 7 days of inactivity — open the dashboard the day before the demo to confirm it is active.

---

## 20. Known limits (write these in ARCHITECTURE.md)

- Fake GPS detection relies on Android's `mocked` flag; rooted devices can bypass it. iOS has no equivalent before iOS 15 APIs (not used).
- GPS indoors can be off by 20–100 m; radius + capped accuracy allowance trades strictness for usability.
- No offline check-in; requires internet at check-in/out.
- No push notifications (in-app only).
- Single time zone (Asia/Kolkata).
- Supabase free tier limits (500 MB DB, pausing after inactivity, email rate limits without custom SMTP).
- Auto check-out on leaving the office (M1.2) needs "Allow all the time" location; Android geofence exits can arrive 2–5 min late and some phones' battery savers stop the task, so the 19:00 time-based close stays as the fallback. Leaving for more than 5 minutes (e.g. lunch outside) closes the session; the employee checks in again on return (0027) and the day's time is the sum of its sessions.

---

## 21. Success metrics (first month)

| Metric | Target |
|---|---|
| Weekly active employees / total employees | ≥ 80% |
| Working days with a check-in per active employee | ≥ 90% |
| Leave/WFH requests made in app vs WhatsApp | ≥ 90% in app |
| Median time from request to decision | < 24 h |
| Auto-closed (missed) check-outs | < 10% of attendance rows |
| Check-in failures due to GPS (false "outside office") | < 5% of attempts |
| Crash-free sessions | ≥ 99% |

---

## 22. Open questions (resolve with PM / mentor / HR)

1. Venxr email domain, and do all employees have a working inbox on their phone (for OTP)?
2. Exact office coordinates and radius; are there other offices?
3. Leave types and yearly quotas; can leave be back-dated (sick leave)?
4. Auto check-out time (19:00 IST assumed).
5. Weekend days (Sat + Sun assumed) and holiday list.
6. Who are the super-admins and HR admins?
7. Does Finance (for M5 "mark paid") map to Admin role?
8. Logo files (mentor to share).

---

## 23. Grading criteria — Product Engineer

| Criterion | Weight | What it means for this repo |
|---|---|---|
| Working software | 30% | P0 flows run end to end on real phones without hand-holding |
| Architecture & data model | 20% | Clean schema (§7), roles enforced on the server (§7 RLS, §8 RPC) |
| GPS & attendance accuracy | 15% | Geofence works, minutes correct (§9 M1), consent screen |
| Code quality | 15% | Readable, structured, commit history that tells the story |
| Deployment & reliability | 20% | APK installed on time, backend up during demo, fast fixes (EAS Update) |

Both: collaboration, ownership in Q&A (each person is asked about the other's area), honest retrospective. AI tools are allowed but every line must be explainable — note AI usage in README.
