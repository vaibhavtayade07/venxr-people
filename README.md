# Venxr People

HR app for Venxr: GPS attendance, work from home, leave, expenses, policies and appraisals.
One Expo (React Native) codebase for Android and iOS, with a Supabase (Postgres) backend.

[![Download APK](https://img.shields.io/badge/Download-Android%20APK%20v1.3.0-06064A?style=for-the-badge&logo=android&logoColor=white)](https://github.com/vaibhavtayade07/venxr-people/releases/latest/download/venxr-people.apk)

## Promo video

[![Watch the Venxr People promo video](docs/media/venxr-promo-poster.jpg)](docs/media/venxr-promo.mp4)

Click the picture to play the video (2 min, 1080p). You can also download it from the
[latest release](https://github.com/vaibhavtayade07/venxr-people/releases/latest).

## Install on Android

1. On your phone, open the **Download APK** link above.
2. Open the file. If Android asks, allow **Install unknown apps** for your browser, then tap **Install**.
3. Sign in with your Venxr company email. Only employees that HR has added can sign in.

Already have an older version? Install over it. You stay signed in and keep your data.
The employee guide is in [docs/HOW-TO-START.md](docs/HOW-TO-START.md).

## What it does

| Module | What employees and managers get |
|---|---|
| Login and roles | Email code, password or Google sign-in, company emails only. Roles: employee, manager, HR, super admin |
| GPS attendance | Check in inside the office square, check out anywhere, many sessions per day, live time counter, auto check-out after 5 minutes outside the office |
| Work from home | Request, manager approval, monthly limit; check in from anywhere on an approved WFH day |
| Leave | Shared leave pool and separate types, half days, holidays, carry-forward, two approvals for long leave |
| Team | Who is in office, on WFH or on leave today; attendance by day; CSV export |
| Expenses | Claims with receipt photos, advances and settlement, approval by the manager line |
| Policies | Policy centre with PDFs, and **Pipo**, a chat bot that answers only from company policies |
| People | Profiles with photos, org chart, badges, goals, 1:1s, appraisal cycles with calibration |
| Notifications | In-app and phone push notifications for every approval and decision |
| Audit | Log of admin changes to settings and people records |

## Tech stack

- **App:** Expo SDK 58, React Native, TypeScript, Expo Router, TanStack Query, `expo-location`, `expo-task-manager`
- **Backend:** Supabase: Postgres with Row Level Security, `security definer` RPC functions, Auth, Storage, Edge Functions
- **Builds and updates:** EAS Build (`preview` profile gives an APK) and EAS Update (over-the-air JavaScript fixes)

How it fits together: [ARCHITECTURE.md](ARCHITECTURE.md). Full product spec: [docs/PRD.md](docs/PRD.md).

## Repository layout

```
app/                   Expo app
  src/app/             screens (Expo Router file routes; (tabs)/ is the bottom tab bar)
  src/components/      shared UI
  src/lib/             Supabase client, queries, location, auto check-out, push
  src/theme.ts         colours, fonts and spacing tokens
  eas.json             build profiles
supabase/
  migrations/          0001–0029: schema, RLS policies, RPC functions, in order
  functions/           Edge Functions: ask-policy (Pipo bot), admin-set-password
  seed/                seed.ts loads employees, offices and leave types; policies.ts loads policy text
  tests/rpc.sql        SQL checks for the RPC functions (runs inside a rolled-back transaction)
design/screens/        HTML design references from the PM
docs/                  PRD, employee guide, promo media
```

## Run it yourself

You need Node 20+, a Supabase project, and an Expo account for builds.

### 1. Backend

```bash
npm install -g supabase
supabase link --project-ref <your-project-ref>
supabase db push                     # applies supabase/migrations in order
supabase functions deploy ask-policy
supabase functions deploy admin-set-password
supabase secrets set OPENAI_API_KEY=<key>   # only for the Pipo policy bot
```

In the Supabase dashboard, turn off sign-ups (Auth settings) and set up custom SMTP so login emails are not rate limited.

### 2. Seed data

```bash
cd supabase/seed
cp .env.example .env                 # Supabase URL, service role key, email domain, office location
cp employees.example.csv employees.csv   # then add your real people
npm install
npm run seed
```

`.env` and `employees.csv` are in `.gitignore`. The service role key bypasses all security: keep it on your machine only, never in the app.

### 3. App

```bash
cd app
cp .env.example .env                 # EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY
npm install
npm start                            # then open in a development build
npm run typecheck
```

### 4. Build an APK

```bash
cd app
npx eas-cli build -p android --profile preview
```

For JavaScript-only fixes, publish an over-the-air update instead of a new APK:

```bash
npx eas-cli update --branch preview --message "fix: ..."
```

Push notifications on Android need a Firebase `google-services.json`. It is not in git: EAS builds read it from the `GOOGLE_SERVICES_JSON` file variable, and local builds read `app/google-services.json`.

## Security in short

- The app is untrusted. Postgres decides who you are, your role, whether you are inside the office area, and the time.
- Every table has Row Level Security on. Attendance, request status and leave balances change only through RPC functions.
- The app holds only the public Supabase URL and anon key. Secrets (service role key, OpenAI key) live in Supabase or on the admin's machine.
- Location is read at check-in and check-out after a consent screen. Background location is used only for auto check-out, only while an office check-in is open, and only after a second consent.

More detail, and the known limits, in [ARCHITECTURE.md](ARCHITECTURE.md).
