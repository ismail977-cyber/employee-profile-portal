# Digital Team Employee Portal — 10 Minute School

Internal operations portal for the Customer Experience Digital Team at
10 Minute School: employee profiles, potential lead management, activity
tracking, team roster and shift swaps, KPI performance, and sales
performance — one login for the whole team.

_Last updated: 20 December 2026._

- Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS 3
- `@ui-sdk/react` components for the portal's shared controls and interactions
- Supabase (Postgres + Storage) for portal data
- Google Apps Script bridge for the Google Sheets that still feed the
  portal (roster, KPI, sales) and the daily backup export
- Google sign-in (next-auth); roles enforced server-side on every request

## Modules

- **Employee Profile** — advisor directory and profile pages. Profiles
  live in Supabase; the Team Leader creates/edits them in the portal and
  uploads photos (Supabase Storage). Deactivated (Inactive) employees
  cannot sign in. The old Employee Database sheet is a frozen backup.
- **Potential Lead Management** — lead list with follow-up validity
  (5-day window), detail drawer, follow-up history, Submit New Lead,
  Not Interested trash bin (Team Leader only), and Lead Analytics.
  Leads live entirely in Supabase (reads and writes); Google Form
  responses are pushed into Supabase by a trigger, and the old lead
  sheet is a frozen historical copy the portal never touches. Lead
  numbers (LEAD-<n>) are assigned by Supabase and never renumber, even
  after permanent deletes.
- **Activity Tracker** — advisor timer for extra tasks (1-hour daily
  budget), manual time entry, Live Team Dashboard, time-correction
  requests with Team Leader reconciliation, reports with CSV export.
- **Team Roster & Swap** — monthly roster from the roster sheet,
  individual roster, shift-swap requests with partner confirmation and
  Team Leader approval; approved swaps write back to the roster sheet.
- **KPI Performance** — monthly KPI scores from the Digital Productivity
  Report sheet, plus Performance Overview (daily Raw Data exactly as
  reported, synced to Supabase every 15 minutes).
- **Sales Performance** — transaction sales from the Raw Sales sheet,
  synced to Supabase; unit target = 70% of the average of the top 3
  advisors, Safe/Red zone by units.
- **Notifications** — in-portal bell for swap and time-correction events.

## Roles

Sign-in is Google only. The role is re-derived server-side on every
request (never trusted from the client):

- **Team Leader** — full access, including profile create/edit, trash-bin
  delete, swap approval, time reconciliation, performance sync.
- **Advisor** — own leads, own activity, own KPI/performance, roster and
  swaps. Transaction Sales is visible full-team.
- **QA / Trainer / Assistant Manager** — read-only reviewers: they read
  everything the Team Leader reads, but cannot change anything.
- **Viewer** — any other company Google account: Lead Analytics only.

Advisor identity (email → employee, I-help ID) comes from the Supabase
`employees` table via the Apps Script `auth` action, with the frozen
Employee Database sheet as an emergency fallback.

## Data sources

| Module | Source of truth | Notes |
| --- | --- | --- |
| Employee Profile | Supabase `employees` + Storage bucket `employee-photos` | Sheet is backup only |
| Potential Leads | Supabase `leads` + `follow_up_history` | Form intake pushed to Supabase by trigger; old sheet frozen, never read or written |
| Activity Tracker | Supabase | Roster shift context from the roster sheet |
| Team Roster / Swap | Roster Google Sheet | Swaps stored in Supabase, approved swaps write the sheet |
| KPI / Performance Overview | Digital Productivity Report sheet | Performance Raw Data synced to Supabase |
| Sales Performance | Raw Sales sheet | Synced to Supabase |

## Environment variables

Copy `.env.example` to `.env` (Docker) or `.env.local` (local dev) and
fill in the real values. Never commit real values.

| Variable | Purpose |
| --- | --- |
| `API_BASE_URL` | Apps Script Web App `/exec` URL |
| `API_KEY` | Apps Script API key (server-side only) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in OAuth client |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Supabase database + storage (server-side only) |
| `NEXTAUTH_URL` | Public https address of this deployment |
| `NEXTAUTH_SECRET` | Session secret, unique per server |

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in real values
npm run dev                  # http://localhost:3000
```

## Backup

Supabase's Free plan includes no daily backups, so an Apps Script job
exports the core tables (`leads`, `follow_up_history`, `employees`) to
a dated spreadsheet in the Drive folder **Portal Backups** every day at
03:00 Asia/Dhaka, keeping the last 14 days. It is a one-way copy for
manual restore; the portal never reads it.

## Production

Currently hosted on Vercel; **Docker self-hosting is the chosen final
plan** (files ready in this repo).

- **Docker (self-hosting):** see [README-DOCKER.md](README-DOCKER.md) —
  `docker compose up -d --build`, HTTPS reverse proxy in front, and the
  domain added to the Google OAuth redirect URIs.
- **Vercel:** import the repository, set the environment variables above
  for Production, deploy. Pushes to `main` redeploy automatically.

## Repository structure

```
app/          Pages and API routes (App Router)
components/   UI components (directory, forms, drawers, sidebar, charts)
lib/          Server logic: auth/roles, Supabase data layers, Apps Script client
supabase/     Database migrations
types/        Shared TypeScript types
public/       Static assets (logo)
```

## Security notes

- The Supabase service-role key and the Apps Script API key are used
  server-side only (Route Handlers / server components) and never reach
  the browser. Supabase tables have RLS enabled with no public policies.
- Employee data APIs require a signed-in session; signed-out visitors
  see only the Welcome Page.
- Secrets are shared privately between maintainers, never in git, chat
  groups, or email.
