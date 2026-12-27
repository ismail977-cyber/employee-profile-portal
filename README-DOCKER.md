# Hosting the portal on Docker

The portal is a Next.js 15 app. It talks to three outside services, all
reached over HTTPS from the server — nothing else needs to move:

- **Apps Script bridge** (`API_BASE_URL` + `API_KEY`) — Google Sheets
  access (leads, roster, KPI) and sign-in role checks.
- **Supabase** (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`) — portal
  database and employee photo storage.
- **Google OAuth** (`GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`) —
  "Sign in with Google".

## Steps

1. Clone the repository and enter the folder.
2. Create the environment file and fill in the real values (Ismail shares
   them privately — never commit `.env`):
   ```bash
   cp .env.example .env
   ```
   Set `NEXTAUTH_URL` to the public https address of this deployment
   (no trailing slash) and generate a fresh `NEXTAUTH_SECRET`:
   `openssl rand -base64 32`
3. Build and start:
   ```bash
   docker compose up -d --build
   ```
   The app listens on port 3000.
4. Put HTTPS in front. Easiest is Caddy (automatic certificates):
   ```
   portal.example.com {
       reverse_proxy localhost:3000
   }
   ```
   Nginx/Apache with a Let's Encrypt certificate works too.
5. **Google sign-in:** the new domain must be added to the OAuth client's
   Authorized redirect URIs, otherwise sign-in fails with
   `redirect_uri_mismatch`:
   ```
   https://portal.example.com/api/auth/callback/google
   ```
   Ismail adds this in Google Cloud Console (or a separate OAuth client
   is created for this server).
6. Test before switching the team over:
   - Sign in with Google (Team Leader account) — directory shows advisors.
   - Open Potential Leads, Activity Live, Sales, KPI Overview.
   - Edit the TE999 Test Advisor profile and upload a photo, then remove it.
   - Sign in as an advisor (personal Gmail) — only own leads visible.
7. Only after the tests pass: share the new link with the team and keep
   the old Vercel deployment untouched as a fallback until the new host
   has run cleanly for a few days.

## Deployments

GitHub Actions builds each `main` commit. The server-side
`employee-profile-portal-deploy.timer` checks every two minutes for a
successful build of the latest `main` commit, then fast-forwards this checkout
and runs `docker compose -f docker-compose.yml -f docker-compose.server.yml
up -d --build`. This deploy path does not require public SSH access from
GitHub-hosted runners.

For a manual update, run `git pull` followed by
`docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build`.

## Notes

- Logs: `docker compose logs -f portal`
- The container needs outbound HTTPS to script.google.com,
  *.supabase.co and Google OAuth. No inbound ports besides the proxy.
- Treat `.env` like a password file: it contains full database access.
