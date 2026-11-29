# Employee Profile — 10 Minute School Employee Portal

Employee Profile module (only) for the Customer Experience Digital Team at
10 Minute School. Live employee data comes from Google Sheets via a Google
Apps Script API. Other modules (Dashboard, KPI Performance, Sales
Performance, Potential Lead Management, Settings) are shown as **Coming Soon**
in the navigation and are added one at a time.

- Next.js 14 (App Router) + React 18 + TypeScript + Tailwind CSS 3
- No passwords stored; no KPI/sales numbers are invented — Performance
  Overview is marked Coming Soon on the detail page.
- The API key never reaches the browser: frontend calls only `/api/...`
  Route Handlers, which add the key server-side.

## Data source

Google Apps Script Web App (one endpoint, `action=`):

- `?action=employees&page=1&pageSize=50&search=&designation=&status=&team=&sort=name_asc&refresh=1`
- `?action=employee&id=TE225`
- `?action=meta`
- `?action=health`

Photo URLs are Google Drive thumbnail URLs (or empty); an initials avatar
is shown when the photo is empty or fails to load.

## Run locally

```bash
npm install
cp .env.example .env.local
# Edit .env.local and set your real values:
#   API_BASE_URL=https://script.google.com/macros/s/<deployment-id>/exec
#   API_KEY=<your Apps Script API_KEY>
npm run dev
# Open http://localhost:3000
```

## Build

```bash
npm run build
npm start
```

## Deploy on Vercel from GitHub

1. Push this folder to a GitHub repository (do **not** commit `.env.local`
   — it is git-ignored).
2. In Vercel: **Add New → Project → Import** the GitHub repository.
3. In **Project Settings → Environment Variables**, add for Production
   (and Preview, if used):
   - `API_BASE_URL` = your Apps Script `/exec` URL
   - `API_KEY` = the same API_KEY set in Apps Script Script Properties
4. Click **Deploy**. Vercel redeploys automatically on every push to the
   connected branch.
5. Verify: open the deployed site, check all employees load, open one
   detail page, and check `/api/health` returns `ok: true`.

## Features

- Directory card grid, search by name/ID, designation / status / team
  filters, sort by name, ID, or joining date
- Detail page `/employee/[id]` with Personal + Employment information
- Auto-refresh every 5 minutes, manual Refresh (bypasses the 60-second
  server cache with `refresh=1`), last-synced timestamp, sync-error banner
- Responsive, light mode, clean professional design
