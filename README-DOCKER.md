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
2. Create the runtime files:
   ```bash
   cp .env.example .env
   ```
   Fill `.env` with the production values. Keep `.env` and
   `cloudflared/credentials.json` out of Git. The tracked
   `cloudflared/config.yml` routes `digital.indiehive.xyz` through the
   tunnel to the `portal` service.
3. Build and start the production stack:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build
   ```
   Cloudflared connects to Cloudflare, and the app port is not published on
   the host.
4. **Google sign-in:** the domain must be added to the OAuth client's
   Authorized redirect URIs, otherwise sign-in fails with
   `redirect_uri_mismatch`:
   ```
   https://digital.indiehive.xyz/api/auth/callback/google
   ```
5. Test sign-in and the main portal workflows:
   - Sign in with Google (Team Leader account) — directory shows advisors.
   - Open Potential Leads, Activity Live, Sales, KPI Overview.
   - Edit the TE999 Test Advisor profile and upload a photo, then remove it.
   - Sign in as an advisor (personal Gmail) — only own leads visible.
## Deployments

GitHub Actions builds each push to `main`, then connects over SSH and runs
`git pull --ff-only` and `docker compose up -d --build` on ThinkPad. The
repository secrets `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`,
`DEPLOY_SSH_KEY`, and `DEPLOY_KNOWN_HOSTS` provide the SSH target and key.
The workflow checks that the SSH host is ThinkPad before deploying.

For a manual update, run `git pull --ff-only` followed by
`docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build`.

## Notes

- Logs: `docker compose -f docker-compose.yml -f docker-compose.server.yml logs -f portal cloudflared`
- The containers need outbound HTTPS to Cloudflare, script.google.com,
  *.supabase.co and Google OAuth. No inbound host ports are published.
- Treat `.env` like a password file: it contains full database access.
