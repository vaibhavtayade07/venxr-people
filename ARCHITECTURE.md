# Venxr People — architecture

One page on how the app is built, why, and where it stops. The full spec is [docs/PRD.md](docs/PRD.md).

## Overview

```
┌──────────────────────────────┐   HTTPS (supabase-js, user JWT)   ┌──────────────────────────────────────┐
│ Expo app (Android / iOS)     │ ────────────────────────────────▶ │ Supabase                             │
│  Expo Router screens         │  sign in: email code / password / │  Auth: users, JWT, Google link       │
│  TanStack Query cache        │           Google                  │  Postgres                            │
│  expo-location (check-in)    │  select / insert (RLS enforced)   │   - tables, RLS on every one         │
│  geofence + location task    │  rpc('check_in' | 'report_...')   │   - security definer RPC functions   │
│  (auto check-out only)       │  storage upload (photos, receipts)│   - triggers: notify, audit, push    │
│  expo-notifications          │  functions.invoke('ask-policy')   │  Storage: avatars, receipts, PDFs    │
└──────────────────────────────┘                                   │  Edge Functions: ask-policy,         │
          ▲                                                        │   admin-set-password                 │
          │ push                                                   └───────┬──────────────────┬───────────┘
          │                                                                │ pg_net           │ HTTPS
   ┌──────┴────────────┐                                                   ▼                  ▼
   │ Expo push service │ ◀──────────────────────────────────────── new notification row    OpenAI API
   └───────────────────┘                                                                (policy bot only)
```

There is no app server of our own. The business rules live in Postgres, next to the data.

## Trust model

- **The app is untrusted.** It only sends inputs: coordinates, dates, a reason, a file.
- **Postgres decides** who the caller is (`auth.uid()`), their role, whether they may approve, whether they are inside the office area, and the time (`now()`, never the phone's clock).
- **Row Level Security is on for every table.** Employees see their own rows; managers see their reporting chain (`is_in_chain()`); HR and super admins see everyone.
- **Sensitive writes go through RPC functions only.** Attendance, request status, leave balances and approvals cannot be inserted or updated directly. Each RPC is `security definer`, sets `search_path = public`, checks the caller first, and raises a short message the app shows as-is.
- **Secrets never reach the app.** The app has only the public URL and anon key. The service role key is used by the seed scripts on the admin's machine and by Edge Functions inside Supabase. The OpenAI key is an Edge Function secret.
- **Sign-ups are off.** Only people HR has seeded can sign in, and Google sign-in links only to an existing company account (0023).

## Main flows

### Check-in and check-out
1. The first check-in shows a location consent screen; `accept_location_consent` records it.
2. The app reads one GPS fix and calls `check_in(lat, lng, accuracy_m, mocked)`.
3. Postgres rejects mocked locations, finds an approved WFH day (then any place is fine) or the nearest office square, allows a small accuracy margin (capped at 50 m), and inserts the session with server time.
4. `check_out` works from anywhere. A day can hold many sessions, one open at a time (0027); the day's time is their sum.
5. Sessions left open close at 19:00 IST through `auto_close_open_attendance()`, run lazily at the start of attendance RPCs, so no cron job is needed.

### Auto check-out (M1.2)
- Only while an office session is open, and only after a second consent for background location.
- The phone registers an OS geofence: the circle inside the office square. Inside it no GPS runs.
- On leaving it, a background task sends a fix every minute to `report_location`. Postgres checks the real square and keeps `outside_since`.
- After 5 minutes outside (per-employee delay, 0028), `close_left_office()` closes the session at the time the person left, and a trigger tells HR (0029).

### Requests and approvals
- `create_request` validates dates, overlaps, weekends, holidays, monthly WFH limits and leave balance, then picks the approver (the manager, or HR at the top of the org).
- `decide_request` checks the approver is in the requester's chain, updates the balance, and notifies the requester. Long leave needs a second approval (0022).
- Expenses and advances follow the same pattern, approved by the claimant's manager line (0008, 0009, 0021).

### Notifications
`notify()` inserts a row in `notifications`. A trigger sends it through `pg_net` to Expo's push service after the transaction commits, so a rolled-back action sends nothing (0015).

### Policy bot (Pipo)
The `ask-policy` Edge Function checks the caller's JWT and question limits (counted in Postgres, 0014), puts the company policy text in the prompt, and asks OpenAI to answer only from it. The policy set is small, so there is no vector search.

## Data model in short

| Area | Main tables |
|---|---|
| People | `employees` (role, manager, office), `employee_private`, `consents`, `offices`, `push_tokens` |
| Attendance | `attendance` (one row per session, server timestamps, `geo_closed`, `auto_closed`) |
| Requests | `requests` (leave / WFH), `leave_types`, `leave_pools`, `leave_balances`, `holidays`, `regularisations` |
| Money | `expenses` (claims and advances), receipts in Storage |
| Policies | `policies`, `policy_versions`, `policy_reads`, `policy_questions`, PDFs in a private bucket |
| Growth | badges, goals, check-ins, appraisal cycles, reviews, calibration |
| System | `notifications`, `audit_log`, `profile_changes` |

Migrations `supabase/migrations/0001`–`0029` are the source of truth: apply them in order. `supabase/tests/rpc.sql` exercises the RPCs inside a transaction that is rolled back.

## App structure

- `app/src/app/` — Expo Router file routes. `(tabs)/` is the bottom bar: Home, Requests, Team, Approve, Me. Team and Approve show only for managers and HR; the server enforces this anyway.
- `app/src/lib/` — `supabase.ts` (client, session in AsyncStorage), `queries.ts` (TanStack Query hooks), `geo.ts` (permission and one fix), `autoCheckout.ts` (geofence and background task), `push.ts`, `saveCsv.ts`.
- `app/src/theme.ts` — colour, font and spacing tokens. Screens use tokens, not hard-coded colours.

## Delivery

- **APK:** EAS Build `preview` profile, attached to each GitHub release.
- **Over-the-air fixes:** EAS Update on the `preview` channel. Updates reach only builds with the same runtime version (the app version), so a native change needs a new APK.
- **iOS:** the same code builds with `eas build -p ios`; it needs an Apple Developer account and has not been shipped.

## Decisions

| Choice | Why | Not chosen |
|---|---|---|
| Expo + React Native | One codebase for Android and iOS; APK from the cloud without a local Android SDK | Flutter, PWA |
| Supabase | Postgres, Auth, Storage and RLS with nothing to host | Own Node API |
| Rules in Postgres RPCs | The client cannot skip a check; one place to test | Edge Functions for everything |
| Square office area | The PM asked for it; easy to reason about on a map | Circle radius |
| Lazy auto-close | No scheduler to run or monitor | pg_cron |
| Whole policy set in the prompt | Small text; prompt caching makes repeats cheap | Vector search (RAG) |

## Known limits

- Fake GPS detection relies on Android's `mocked` flag; a rooted phone can get around it.
- Indoor GPS can be off by 20–100 m; the accuracy margin trades strictness for usability.
- Check-in and check-out need internet; there is no offline queue.
- Auto check-out needs "Allow all the time" location. Android geofence exits can arrive 2–5 minutes late, and some battery savers stop the task, so the 19:00 close stays as the fallback. A lunch outside for more than 5 minutes closes the session; the person checks in again on return.
- One time zone: Asia/Kolkata.
- Supabase free tier: 500 MB database, pause after a week without activity, email rate limits without custom SMTP.
