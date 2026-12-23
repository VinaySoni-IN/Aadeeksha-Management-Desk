# Aadeeksha Coaching Classes — Institution Management Desk

**Proprietary Institution Management System** of **Aadeeksha Coaching Classes**: the teacher's
attendance, fees & accounts, student management, Hub links & resources and invoices & reports — on one
phone — plus the read-only **Students-Hub** the class installs from a personal link.

An offline-first, installable PWA built for a phone, not a dashboard. One teacher, one hand, 40 students,
a 3G connection and a laptop that is never opened. Everything a class needs works with the screen locked
in a pocket: the data lives on the device, with emergency snapshots and manual cloud backup.

This is proprietary software written for Aadeeksha Coaching Classes. It is **not open source**: the
source is not licensed for copying, redistribution or reuse — see [LICENSE](LICENSE) and the
*Licence* section below.

[![CI](https://github.com/VinaySoni-IN/Aadeeksha-Management-Desk/actions/workflows/ci.yml/badge.svg)](https://github.com/VinaySoni-IN/Aadeeksha-Management-Desk/actions/workflows/ci.yml)
[![Installable PWA](https://img.shields.io/badge/PWA-installable-e8b84a.svg)](public/manifest.webmanifest)
[![Licence: proprietary](https://img.shields.io/badge/licence-proprietary-0f2a55.svg)](LICENSE)
<div><a href="https://aadeeksha-management-desk-code-with-vinay1.vercel.app/"><img src="docs/apps/open-app.png" alt="Open Aadeeksha" height="53"></a></div>

## Two apps, one class

<img src="docs/apps/banner.png" alt="Aadeeksha Coaching Classes banner: attendance management, fees and accounts, student management, hub links and resources, invoices and reports" width="100%">

This product installs **two separate Home Screen apps** — the teacher's private app and the student's
read-only **Students-Hub**. Separate installs, the same Aadeeksha icon, and one workspace behind them.

| <img src="docs/apps/teacher-app-icon.png" width="24" alt="Aadeeksha teacher app icon"> **Aadeeksha** (teacher) | <img src="docs/apps/student-hub-icon.png" width="24" alt="Aadeeksha Students-Hub icon"> **Students-Hub** |
| --- | --- |
| The teacher's app: batches, swipe attendance, fees, receipts, invoices, reports, Hub links and note uploads. Installed from [the app](https://aadeeksha-management-desk-code-with-vinay1.vercel.app/) | The student's portal: today's class with a countdown, the upcoming class, and the notes shared for that one batch. Installed from a personal magic link — [see it live](https://aadeeksha-management-desk-code-with-vinay1.vercel.app/students-hub/) |

```mermaid
flowchart LR
    T(["Teacher's phone<br/>Aadeeksha"])
    H(["Student's phone<br/>Students-Hub"])

    T -->|"attendance · fees · invoices<br/>live in localStorage"| L[("This device")]
    T -->|"publishes class + notes"| DB[("Supabase")]
    T -->|"one magic link per student"| H
    DB -->|"read-only, that batch only"| H
    T -->|"invoice or reminder"| WA(["WhatsApp to parent"])
```

The teacher's phone is the database; the cloud exists only to publish a class, share notes and keep a
backup, and a student only ever sees the batch their own link was issued for. Icons, the flow and the
install steps for both apps are in [`docs/apps.md`](docs/apps.md) and its [`docs/apps/`](docs/apps/)
folder.

## Project layout

```
src/
  App.tsx            shell, routing between pages, all the confirm/toast orchestration
  components/        screens, bottom sheets, BackupMenu and StudentHubManager
  lib/
    store.ts         persisted state + useAttendance hook
    studentHub.ts    meeting duration, batch folders and notes helpers for the Teacher App
    sanitize.ts      trim/control-strip/escaping for all Teacher App text inputs
    ledger.ts        fee steps, marks, derivation/sanitising of saved state
    accounts.ts      statements, outstanding, ageing
    payments.ts      receipts, allocation, discounts, charges, reversals
    report.ts        invoice/report rendering + xlsx export
    wa.ts            WhatsApp templates and link building
    auth.ts          Supabase teacher accounts and sessions
    cloud.ts         lazy Supabase client + friendly error messages
    cloudBackup.ts   verified manual upload / fetch / local overwrite
    launch.ts        home-screen shortcuts, protocol links, opened backups, share sheet
    money.ts, phone.ts, email.ts, backup.ts, photo.ts, …
public/              manifest, app icons + favicon, install screenshots, service worker
student-hub/         source for both Students-Hub routes: index.html, styles.css, portal.js, sanitize.js,
                     config.json, vendor/supabase.js
supabase/            SQL migrations: tables, the notes view, storage policies, RLS; the push edge function
tests/               Vitest suites (unit + component + E2E-style flows)
docs/                screenshots, security audit, manifest audit notes (pwa.md), apps.md, Students-Hub notes
android/             Capacitor shell that packages the same dist/ build as an APK
```

## Deployment

| Piece | Where | Notes |
| --- | --- | --- |
| Teacher app | <https://aadeeksha-management-desk-code-with-vinay1.vercel.app/> | Vercel project `aadeeksha-management-desk` (team *Code With Vinay*), framework `vite`, `npm ci` + `npm run build` → `dist/`, headers/rewrites from `vercel.json`; every push to `main` is production |
| Students-Hub | <https://aadeeksha-management-desk-code-with-vinay1.vercel.app/students-hub/> | Copied into both `dist/students-hub/` and the legacy `dist/student-hub/` by `vite.config.ts`; its own CSP in `vercel.json` |
| Database + Auth + Storage | Supabase project `aadeeksha-management-desk` (`yzbheoweheumtovnnmju`, `ap-south-1`) | Schema = every file in `supabase/migrations/` applied in order; `student_notes` storage bucket is private with a MIME allowlist |
| Compatibility | `/student-hub/` remains active for existing magic links, notes, installed apps and scoped notifications; no forced redirect | The approved launcher icon is locked in [`docs/icon-lock.md`](docs/icon-lock.md) |
| Web Push fan-out | Edge function `notify-students` on the same project | Own VAPID key pair (public half in `student-hub/config.json`, private half + subject as function secrets) |
| Build-time env | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` on the Vercel project | Both **public** values; identical to `student-hub/config.json`, which stays the fallback so any static host works |
| Android APK | GitHub Releases of this repository (`.github/workflows/android.yml`) | Built from `main` / `v*` tags; see [docs/android.md](docs/android.md) |

Security model: 11 RLS-enabled tables, 44 policies, 7 triggers, `anon` holds no table privileges, and
every portal read goes through a device-token-checked `security definer` RPC. The full threat model is
in [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md).

## Screenshots

Every shot is the real app at phone width (390 × 844 @2x) in the Aadeeksha theme, signed in with
a **sample workspace** — 21 students across **NEET Biology**, **JEE Maths** and **Class 10 Science**. The screenshots predate the latest green status colours and multicolour action buttons.

|  |  |  |
| --- | --- | --- |
| <img src="docs/screenshots/01-attendance.png" width="200" alt="Attendance deck with batch chips and swipe actions"> | <img src="docs/screenshots/02-marked.png" width="200" alt="Day fully marked, 7 present and 1 absent, ready to lock"> | <img src="docs/screenshots/03-fees.png" width="200" alt="Monthly fees with collected percentage, WhatsApp reminders and per-student invoice actions"> |
| **Swipe attendance** | **Day marked, ready to lock** | **Fees ledger** |
| <img src="docs/screenshots/04-students.png" width="200" alt="Student list with batch filter, search and WhatsApp actions"> | <img src="docs/screenshots/07-student-profile.png" width="200" alt="Student profile: attendance percentage, fee due, call and WhatsApp actions"> | <img src="docs/screenshots/05-hub.png" width="200" alt="Students-Hub Manager: one magic link per student, device linked, unused link, no link yet"> |
| **Students** | **Student profile** | **Hub links, one per student** |
| <img src="docs/screenshots/06-student-hub.png" width="200" alt="Student Portal: live class countdown, upcoming class and class alerts"> | <img src="docs/screenshots/09-invoice.png" width="200" alt="Invoice preview for one student for one month, with balances and a download button"> | <img src="docs/screenshots/08-settings.png" width="200" alt="Account and settings: teacher name, centre, default fee, backup and restore, change password"> |
| **Student Portal** | **Invoice** | **Account &amp; settings** |

### About the sample data

The shots use the app's own **sample workspace** — the *Start with sample students* checkbox on the
sign-up screen (21 students across three batches, three weeks of attendance, a month of fee receipts).
It is generated on the device and included when you manually upload a cloud backup. No demo roster exists in
Supabase, and **no demo login is published here** — creating an account takes a minute, and it is yours.

## Features

- **Swipe attendance** — swipe a student card left for **present**, right for **absent**
  (`src/components/SwipeDeck.tsx`). A calendar sheet opens any past day; a day can be locked once it's
  done so marks can't change by accident.
- **Students & batches** — add/edit students and batches, roll numbers, join dates, optional profile
  details (DOB, parent name and phone, profile photo resized in the browser before saving).
- **Fees ledger** — monthly fee per batch with fee history, per-student discounts and extra charges,
  partial and back-dated payments, receipts with sequential numbers, FIFO or month-first allocation,
  reversals that never delete history, and derived outstanding/advance balances (`src/lib/ledger.ts`,
  `src/lib/accounts.ts`, `src/lib/payments.ts`).
- **Reminders & messages** — templated WhatsApp messages for presence, absence and fee reminders,
  opened through `wa.me` links (`src/lib/wa.ts`).
- **Reports** — printable invoices/statements and `.xlsx` export via SheetJS (`src/lib/report.ts`).
- **Manual cloud Backup & Restore** — the cloud button beside `+` opens exactly two actions:
  *Upload Backup (Sync to Cloud)* and *Download &amp; Overwrite (Restore Data)*. Upload replaces the
  cloud copy with this device's snapshot and verifies it; restore asks for confirmation before replacing
  local data. This manual copy is separate from emergency snapshots. Each backup is
  tied to the signed-in teacher and guarded by row-level security
  (`src/lib/cloudBackup.ts`, `src/components/BackupMenu.tsx`, `supabase/migrations/`).
- **Emergency snapshots** — at startup a five-second circular countdown offers a red **Stop backup**
  button. After both copies are verified, the completion animation closes automatically; warnings remain visible.
  The app compares recoverable data and settings before using a new slot; unchanged snapshots
  do not rotate the six-slot history. A verified cloud copy and a device copy are kept separately from
  manual backup. Failed cloud copies are reported and retried on a later startup unless stopped. Empty
  workspaces are skipped to protect existing backups. Use **Backup & Cloud → Emergency recovery** to
  choose a snapshot and confirm before replacing current device data. **Recovery never starts automatically.**
  Apply both emergency snapshot migrations, including
  `supabase/migrations/20261211050000_emergency_snapshot_changes.sql`, before deploying this client.
- **File backup & restore** — JSON export/import of a teacher's whole dataset (`src/lib/backup.ts`).
- **Teacher accounts** — Supabase Auth handles email + password, session restore, password reset and
  the profile name. Each teacher's workspace lives under their own `coachdesk:data:<userId>` key; no
  background sync or merge runs (`src/lib/auth.ts`). Deleting the account requires typing `DELETE` and
  erases the profile, workspace, legacy rows and cloud backup from the device and Supabase.
- **Students-Hub Manager** — the first (far-left) Teacher App icon controls the live class topic/URL,
  **meeting duration (30/45/60 quick buttons + custom minutes → `duration_minutes` / `expires_at`)**,
  switches the class ON/OFF, and organises files/PDFs, links and text notes into **batch-tagged
  folders**. It also copies the `./students-hub/` link, and issues **one single-use link per student**
  (`src/components/StudentHubManager.tsx`, `src/lib/studentHub.ts`).
- **Student Portal** — `student-hub/index.html` is a standalone, read-only, single-page portal: one-time
  name + batch onboarding saved in `localStorage`, a teacher picker and top-bar **Switch Teacher**
  control, a live card with a duration badge and countdown that hides the class at `expires_at`, notes
  grouped by folder for exactly the selected batch and teacher, and optional push alerts. Relative
  assets, anonymous SELECT-only client.
- **Installable PWA** — standalone display, transparent-corner app icons at every size, maskable icon,
  Apple touch icons, an offline-first service worker and an install sheet that shows the six screens above
  (`public/screenshots/`, `sw.js`).
  The install surfaces are wired, not decorative: **shortcuts** open Attendance / Fees / Students / Hub,
  a `web+aadeeksha:` link does the same, opening a `.json` backup with the app goes straight to the
  restore confirmation, and the Android **share sheet** fills "Add student" from a shared contact.
  Every manifest member, including the four we deliberately leave out, is explained in
  [`docs/pwa.md`](docs/pwa.md) and pinned by `tests/pwa.test.ts`.

## Install as an app

Aadeeksha installs two ways: from the browser as a PWA, or as an Android APK for a phone where
"Install app" is buried three menus deep. Same bundle, same promise — own icon, own splash, no address
bar, and it opens with no connection at all.

| Platform | How |
| --- | --- |
| **Android — APK** | **[Download `Aadeeksha.apk`](https://github.com/VinaySoni-IN/Aadeeksha-Management-Desk/releases/latest)** — about 9 MB, Android 6.0+ · build notes in [`docs/android.md`](docs/android.md) |
| **Android (Chrome / Edge / Samsung Internet)** | Open [the app](https://aadeeksha-management-desk-code-with-vinay1.vercel.app/) → ⋮ → **Install app** / **Add to Home screen** |
| **iPhone / iPad (Safari)** | Open [the app](https://aadeeksha-management-desk-code-with-vinay1.vercel.app/) → **Share** → **Add to Home Screen** |
| **Desktop (Chrome / Edge)** | Open [the app](https://aadeeksha-management-desk-code-with-vinay1.vercel.app/) → install icon in the address bar → **Install** |
| **Students-Hub** | A student installs their own portal from the personal link their teacher sends — [how the links work](docs/apps.md) |

What is in place behind those five rows:

- **Manifest** — name and short name, a stable `id`, `start_url` + `scope`, standalone display with a
  `minimal-ui` fallback, portrait orientation, `en-IN`, theme and background `#071533` (the Aadeeksha
  navy), and three icons (192, 512, maskable 512).
- **Icons** — 192 px and 512 px for every surface, plus a **maskable** 512 so Android can crop the mark to
  a circle or squircle without clipping the artwork, and Apple touch icons for iOS.
- **Install sheet** — six labelled phone screenshots (`public/screenshots/install-*.png`), so Android and
  Chrome show a real preview of the app instead of an empty card.
- **Shortcuts** — long-press the installed icon for **Attendance**, **Fees**, **Students** or **Hub**;
  `web+aadeeksha:` links do the same, opening a `.json` backup goes straight to the restore confirmation,
  and the Android share sheet fills "Add student" from a shared contact.
- **Offline** — the service worker (`aadeeksha-v53`) precaches the app shell and serves it in
  aeroplane mode: navigations network-first, assets stale-while-revalidate, Supabase responses never cached,
  and old caches deleted on activate so nobody is pinned to the first version they loaded.
- **Updates** — a deploy lands on the next launch with nothing reloading under a half-marked day.
- **Android APK** — a Capacitor 7 shell around the same `dist/` build. `INTERNET` is the only permission,
  `allowBackup` is off, and the bundle travels inside the package, so it works offline from the first
  launch with no `assetlinks.json` dance. Installing a newer build upgrades in place.
- **Storage** — the APK and the browser keep **separate** `localStorage`. Move a class across with the
  app's own Backup & Restore, not by re-typing it.

## Getting started

For the owner's own machine (the deployed product needs nothing from here):

```bash
npm ci             # exact, reproducible install
npm run dev        # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Type-check (`tsc -b`) and build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Vitest suite (happy-dom) |
| `npm run lint` | ESLint (0 errors; React Compiler advisories surface as warnings) |

No keys are required to run it locally. Without the Supabase project's URL and anon key, everything
works except accounts, cloud backup and the Students-Hub — those say so plainly instead of failing silently.

## Operations (owner only)

- **Web** — the Vercel project `aadeeksha-management-desk` builds `npm run build` → `dist/` on every
  push to `main`, with `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` set on the project. `vercel.json`
  carries the CSP, the icon cache rules and the `/student-hub` rewrite.
- **Cloud** — Supabase project `aadeeksha-management-desk`. Schema changes are new files in
  `supabase/migrations/` applied in order (they create the tables, the `notes` view, the storage buckets
  and every row-level-security policy); the edge function lives in `supabase/functions/notify-students/`.
- **Keys** — the **public** project URL and anon key sit in `student-hub/config.json` (both apps read that
  one file) and are overridden at build time by the two `VITE_*` variables. Writes are authorised by RLS,
  never by the anon key, so that key stays public by design. The service-role key is a function secret
  and never ships.
- **Android** — `.github/workflows/android.yml` builds the APK on every pull request and refreshes the
  rolling *latest* release from `main`; a `v*` tag publishes a versioned release.

## Privacy and security

- The workspace is **local-first**: attendance, fees and student details never leave the phone unless the
  app starts, the teacher taps *Upload Backup*, or downloads a JSON file.
- Student access is decided by **row-level security** in Supabase, not by a hidden button. The Student
  Portal reads only the batch its own link belongs to.
- Magic links are single-use, expire after 7 days if unopened, are revocable, and removing a student revokes their links and device access.
- `docs/SECURITY_AUDIT.md` holds the threat model and the checklist the project is verified against.
  A test (`tests/security.test.ts`) fails the build if a login ever appears in the docs.
- Found something? Report it privately — see [`SECURITY.md`](SECURITY.md). Never paste a login, a magic
  link or a student's data anywhere public.

## Notes

- Money is handled in **paise** (integers) everywhere; `src/lib/money.ts` formats to ₹.
- Storage keys are prefixed `coachdesk:` — accounts, session, and one data blob per teacher. The prefix
  is an internal identifier and deliberately unchanged, so existing installs keep their data.
- `xlsx` is installed from the npm registry (`^0.18.5`) rather than the SheetJS CDN tarball so
  `npm ci` works in environments that can't reach `cdn.sheetjs.com`.
- All asset URLs are relative (`base: './'`) and the service worker caches with relative paths, so the
  build works from a domain root *or* a sub-path without changes. The Student Portal uses only relative
  paths too, and the service worker deliberately leaves both `/students-hub/` and the legacy `/student-hub/` to the network.
- CI (`.github/workflows/ci.yml`) runs lint + tests + build on every push to `main` and every PR.
- Dependabot proposes dependency updates weekly and GitHub Actions updates monthly.

## License

**Proprietary.** © 2026 Aadeeksha Coaching Classes (Vinay Sanjay Soni). All rights reserved — see
[LICENSE](LICENSE). Third-party libraries keep their own licences.
