# Venxr People — working notes for Claude Code

Read `docs/PRD.md` before any work. It is the full spec: scope, data model, RPC contracts, screens, theme, setup, build plan.

## Context
- The user is the **Product Engineer**. A separate PM owns designs and the PRD's product decisions.
- Native mobile app, one codebase for Android + iOS. Evaluation is on Android via an **APK** (EAS Build `preview` profile).
- Stack: Expo (React Native, TypeScript, Expo Router) + Supabase (Postgres, Auth email OTP, Storage).
- Deadline: Friday 2:00 PM IST go-live with 10+ real employees (PRD §2).

## Rules
- Build P0 first (M0 login/roles, M1 GPS attendance, M3 WFH, M2 leave). No P1/P2 work until the P0 UAT (PRD §18) passes.
- Every permission, geofence and timestamp check runs in Postgres (RLS + `security definer` RPC). The app is untrusted.
- Never put `SUPABASE_SERVICE_ROLE_KEY` in the app, in `EXPO_PUBLIC_*` vars, or in git. Never commit `.env` files or the real `employees.csv`.
- Location is read at check-in and check-out, after the consent screen. Background location only for auto check-out (M1.2, migration 0026, `app/src/lib/autoCheckout.ts`): while an office check-in is open, after consent v2. The server decides; the app only reports fixes.
- Use theme tokens from `app/src/theme.ts` (PRD §13); no hard-coded colours.
- Small commits with Conventional Commit messages; the commit history is graded.

## Progress
Update this list as milestones (PRD §17) complete.
- [x] 1 Repo + Expo scaffold + theme
- [x] 2 Schema + RLS + RPC migrations — pushed to project `nerlomylmnjjwanpxtcf`; `supabase/tests/rpc.sql` runs there without error (rolled back)
- [ ] 3 Seed script — run on the project with 4 sample accounts + PE test account; real office coordinates set; real employee list still to come
- [ ] 4 Email OTP login + profile — code done, untested on a phone
- [ ] 5 First APK via EAS
- [ ] 6 Consent + check-in/out + counter — code done, untested on a phone
- [ ] 7 WFH request + approval — code done, untested on a phone
- [ ] 8 Leave + balances + approval — code done, untested on a phone
- [ ] 9 Team views + CSV + notifications — code done, untested on a phone
- [ ] 10 UAT + final APK
- [ ] 11 Onboard 10+ employees
- [ ] 12 README + ARCHITECTURE.md
