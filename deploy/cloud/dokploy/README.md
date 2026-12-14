# Deploying Huriro Cloud on Dokploy

This directory deploys the full Huriro Cloud stack on Dokploy using a split architecture:

1. **Cloud Core (Compose stack)** — `huriro` (`--role=all`, `HURIRO_MODE=cloud`, serving API, worker, realtime `/ws` + `/collab`, and `apps/platform` UI on port `3001`) + `postgres` (`huriro-postgres` 19 + `pgvector` + `pgBackRest`).
2. **Four independent Dokploy Applications** — `marketing` (`huriro.xyz`), `docs` (`docs.huriro.xyz`), `admin` (`admin.huriro.xyz`), and `get` (`get.huriro.xyz`). Keeping these as standalone Applications means marketing/docs/admin edits never restart the Cloud core.

> **Security baseline (§19.3):** Never expose Dokploy's panel port (`3000`) publicly — access it via Tailscale, Cloudflare Tunnel, or VPN only, enable 2FA on Dokploy, and keep host firewall rules Docker-aware.

---

## 1. DNS Records

Point these A/CNAME records at your Dokploy server (or Cloudflare proxy):

| Subdomain        | Target service             | Port |
| ---------------- | -------------------------- | ---- |
| `huriro.xyz`     | Dokploy App: `marketing`   | 8080 |
| `app.huriro.xyz` | Dokploy Compose: `huriro`  | 3001 |
| `admin.huriro.xyz` | Dokploy App: `admin`     | 8080 |
| `docs.huriro.xyz` | Dokploy App: `docs`       | 8080 |
| `get.huriro.xyz` | Dokploy App: `get`         | 8080 |

---

## 2. Deploy Huriro Cloud Core (Compose)

1. In Dokploy, create a **Project** (e.g. `huriro-cloud`) → **Create Service → Compose**.
2. Choose **GitHub / Git** pointing to `jeandedieuH/huriro` (`main` branch) and set Compose Path to:
   `deploy/cloud/dokploy/docker-compose.yml`
3. Copy values from `deploy/cloud/dokploy/.env.example` into Dokploy's **Environment** tab:
   - Generate `POSTGRES_PASSWORD` with `openssl rand -hex 24` (URL-safe) and `HURIRO_SECRET_KEY` with `openssl rand -base64 32`.
   - Configure `S3_*` (Cloudflare R2 / S3 bucket) or set `BLOB_STORE=fs` to store files on the `huriro_files` volume.
   - Configure `EMAILIT_API_KEY`, `POLAR_*`, `FLUTTERWAVE_*`, `STREAM_*`, `VERCEL_AI_GATEWAY_API_KEY`, and OAuth credentials as needed.
4. Under **Domains** in Dokploy:
   - Attach **`app.huriro.xyz`** → Service: `huriro` → Container Port: `3001` → HTTPS: On (Let's Encrypt).
5. Click **Deploy**.
   - On first boot, `huriro` auto-provisions `huriro_app` (`NOBYPASSRLS`) and `huriro_auth` roles, runs advisory-locked migrations, and hashes `HURIRO_SETUP_TOKEN` (if supplied) without ever printing plaintext tokens into container logs.
   - Verify: `curl -fsS https://app.huriro.xyz/readyz`
6. **Configure auto-deploy on `main` (zero race conditions)**:
   - **Recommended — Dokploy API (keeps Git Auto Deploy OFF on Cloud Core)**:
     - Keep **Auto Deploy** turned **off** on the Cloud Core Compose stack so GitHub App pushes don't race GHCR image builds.
     - Generate an API key in Dokploy (**Profile / Settings → API/CLI**), copy your Dokploy base URL (e.g. `https://dokploy.example.com`), and grab the Compose stack's `composeId` from the Dokploy URL (`/dashboard/project/.../services/compose/<composeId>`).
     - Add these three GitHub repository secrets: `DOKPLOY_URL`, `DOKPLOY_API_KEY`, and `DOKPLOY_CLOUD_COMPOSE_ID`.
     - On every push to `main`, [release-images.yml](../../../.github/workflows/release-images.yml) builds and pushes `:edge` first, then calls `POST /api/compose.deploy` cleanly.
   - **Alternative — Compose Webhook URL (`DOKPLOY_CLOUD_WEBHOOK_URL`)**:
     - Dokploy's `/api/deploy/compose/<refreshToken>` endpoint rejects requests with HTTP `400` (`Automatic deployments are disabled for this compose`) if **Auto Deploy** is off, and requires GitHub push headers/payload (`X-GitHub-Event: push` + `ref`).
     - Only use `DOKPLOY_CLOUD_WEBHOOK_URL` if your Compose stack uses a plain Git URL (without a GitHub App webhook) and has **Auto Deploy** turned **on**.
   - *(Keep Dokploy **Auto Deploy** turned **on** for the 4 separate Dockerfile apps below, since Dokploy builds those directly from Git.)*

---

## 3. Deploy the 4 Web Apps as Separate Dokploy Applications

Create four **Application** services in the same Dokploy project, each using **Build Type: Dockerfile**, Context: `.` (monorepo root), Branch: `main`:

### A. Marketing (`huriro.xyz`)
- **Dockerfile**: `apps/marketing/Dockerfile`
- **Build Args** (Dokploy → Environment → Build-time):
  ```env
  VITE_SITE_URL=https://huriro.xyz
  VITE_PLATFORM_URL=https://app.huriro.xyz
  VITE_DOCS_URL=https://docs.huriro.xyz
  VITE_GET_URL=https://get.huriro.xyz
  VITE_REPO_URL=https://github.com/jeandedieuH/huriro
  VITE_CONTACT_EMAIL=support@huriro.xyz
  ```
- **Domain**: `huriro.xyz` → Port `8080` → HTTPS On. (Optionally add a redirect from `www.huriro.xyz` → `huriro.xyz`.)

### B. Documentation (`docs.huriro.xyz`)
- **Dockerfile**: `apps/docs/Dockerfile`
- **Build Args**:
  ```env
  VITE_SITE_URL=https://docs.huriro.xyz
  VITE_MARKETING_URL=https://huriro.xyz
  VITE_PLATFORM_URL=https://app.huriro.xyz
  VITE_REPO_URL=https://github.com/jeandedieuH/huriro
  ```
- **Domain**: `docs.huriro.xyz` → Port `8080` → HTTPS On.

### C. Internal Admin Console (`admin.huriro.xyz`)
`apps/admin` embeds a Caddy reverse proxy for `/api/*` so Better Auth `SameSite=Lax` cookies and WebAuthn passkeys remain strictly same-origin on `admin.huriro.xyz`.

- **Dockerfile**: `apps/admin/Dockerfile`
- **Build Args**:
  ```env
  VITE_ADMIN_ENV_LABEL=HURIRO CLOUD ADMIN
  ```
- **Runtime Environment**:
  ```env
  # Option 1 (same Dokploy host / dokploy-network): use the internal huriro container service name,
  # e.g. http://<dokploy-compose-service-name>:3001 (check `docker network inspect dokploy-network`)
  # Option 2 (always works even across hosts):
  HURIRO_API_UPSTREAM=https://app.huriro.xyz
  ```
- **Domain**: `admin.huriro.xyz` → Port `8080` → HTTPS On.
- **Edge Protection (Mandatory per ADR-0041)**: Gate `admin.huriro.xyz` before public traffic. Our implementation uses the **Dokploy Traefik IP allowlist** below; [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) (email OTP at the edge) or Tailscale/private DNS are valid alternatives if the team lacks static IPs.

#### Traefik IP allowlist setup

1. **DNS must be direct, not proxied.** `ipAllowList` matches the TCP connection's source IP, so the `admin.huriro.xyz` record must point straight at the Dokploy server (if the zone is on Cloudflare, the record must be **DNS-only / grey cloud** — a proxied record makes every connection arrive from Cloudflare edge IPs and the allowlist either blocks everyone or becomes meaningless). Dokploy's standard Traefik install publishes ports in host mode, so real client IPs reach Traefik with no extra config.
2. **Collect staff exit IPs.** Each admin runs `curl -4 ifconfig.me` (and `curl -6 ifconfig.me` if the server has an AAAA record) from the network they'll work on. Static office IPs or a VPN exit-node IP are ideal — consumer ISPs rotate dynamic IPs, which means re-editing the list when yours changes.
3. **Create the middleware file** on the Dokploy host at `/etc/dokploy/traefik/dynamic/admin-allowlist.yml`, using [traefik/admin-allowlist.yml](traefik/admin-allowlist.yml) from this repo as the template (replace the placeholder with the real IPs). Either SSH in, or use Dokploy UI → **Settings → Traefik File System** → `dynamic/` → add file. Traefik's file provider hot-reloads it — no restart.
4. **Attach the middleware to the admin domain**:
   - **Dokploy ≥ v0.29.0**: open the `admin` Application → **Domains** → edit the `admin.huriro.xyz` domain → add `admin-ip-allowlist` to the middlewares field → save. This is stored in Dokploy's database, so it survives redeploys.
   - **Older versions**: upgrade Dokploy first. Hand-editing the app's generated router file (Advanced → Traefik File System) is not durable across redeploys on old versions.
5. **Verify**:
   - From an allowlisted network: `https://admin.huriro.xyz` loads the sign-in page.
   - From a non-allowlisted network (e.g. phone hotspot): `curl -I https://admin.huriro.xyz` returns `403 Forbidden` and the SPA never loads. (A disallowed plain-HTTP request may first receive the redirect to HTTPS — that leaks nothing, since the HTTPS router is where the allowlist bites.)
   - If allowlisted IPs *also* get 403, the source IP isn't what you expect — check the real client IP in Traefik's access log (`docker logs dokploy-traefik` or the log file if configured) before widening the ranges.
6. **Maintenance**: adding/removing staff access = editing `sourceRange` in the same file (hot-reloaded, no restart). Keep the git copy in sync so the list is reviewable. Note this layer gates by network, not identity — the `platform_admins` table + MFA + step-up remain the identity enforcement, so a stale IP entry is an availability issue, not a privilege-escalation path.

### D. Self-Host Installer Assets (`get.huriro.xyz`)
- **Dockerfile**: `deploy/get/Dockerfile`
- **Domain**: `get.huriro.xyz` → Port `8080` → HTTPS On.
- Test: `curl -fsSL https://get.huriro.xyz/install.sh | head -n 10`

---

## 4. First-Run Setup & Admin Bootstrap

1. Either set `HURIRO_SETUP_TOKEN` (≥32 random chars, e.g. `openssl rand -base64 32`) or `HURIRO_SETUP_TOKEN_HASH` before deploy, **or** issue a one-time token interactively (never written to container logs):
   ```bash
   docker compose exec -it huriro bun src/index.ts setup-token
   ```
2. Open `https://app.huriro.xyz/setup` and paste the one-time setup token (remove `HURIRO_SETUP_TOKEN` from Environment after setup completes).
3. Promote your staff account to `super_admin` and ensure MFA/passkey is enabled on that user (ADR-0041 requires active MFA/passkey on every `/api/v1/admin/*` call):
   ```bash
   docker compose exec huriro bun src/index.ts create-admin \
     --email you@huriro.xyz \
     --name "Your Name" \
     --role super_admin
   ```
4. Sign in at `https://admin.huriro.xyz`.

---

## 5. Backups & Disaster Recovery (Important!)

> **Do NOT use Dokploy's raw volume backup feature on `pgdata` while Postgres is running.** Raw filesystem copies of a live Postgres directory are not crash-consistent (§19.3).

Instead, use **both** layers:

1. **Continuous WAL archiving (recommended)**: Set `PGBACKREST_S3_*` variables in Dokploy Environment on a dedicated S3/R2 backup bucket, redeploy, and schedule a daily Dokploy/host cron:
   ```bash
   docker exec <postgres-container> /usr/local/bin/huriro-pg-backup.sh diff
   ```
2. **Verified logical backups (zero-config baseline)**: Schedule a daily Dokploy cron / host timer running:
   ```bash
   docker exec <huriro-container> bun src/index.ts backup --out /var/lib/huriro/files/backups --verify
   ```
   `--verify` restores the dump into a temporary scratch database and checks row counts automatically.
