# Self-Hosting Huriro Guide

Deploy and operate a single-node or multi-replica Huriro workspace instance under your own domain.

Huriro ships as one unified container image (`ghcr.io/jeandedieuh/huriro`) that bundles the web UI (`apps/platform` static SPA), REST/MCP API, background worker, and realtime WebSocket/Hocuspocus server (`--role=all` serves everything on port `3001`), paired with `ghcr.io/jeandedieuh/huriro-postgres` (PostgreSQL 18 + `pgvector` + `pgBackRest`).

## Deployment Options

Ready-to-run templates live under [`deploy/`](../../deploy):

| Target | Path | Notes |
| --- | --- | --- |
| **Generic Compose + Caddy** | [`deploy/compose/compose.yml`](../../deploy/compose/compose.yml) | Auto-HTTPS via Caddy, `./secrets/*` via `huriro init`, optional `valkey`/`clamav`/`storage` profiles |
| **Generic Compose (BYO Proxy)** | [`deploy/compose/compose.byo-proxy.yml`](../../deploy/compose/compose.byo-proxy.yml) | Binds `127.0.0.1:3001` for Nginx, Traefik, Caddy, or Cloudflare Tunnel |
| **Dokploy (Self-Host)** | [`deploy/dokploy/`](../../deploy/dokploy/README.md) | Dokploy `template.toml` + `docker-compose.yml` with Traefik & auto-generated secrets |
| **Coolify** | [`deploy/coolify/`](../../deploy/coolify/README.md) | 1-click Compose with `SERVICE_FQDN_HURIRO_3001` & `SERVICE_PASSWORD_*` magic vars |
| **Fly.io** | [`deploy/fly/`](../../deploy/fly/README.md) | `fly.toml` + private 6PN `huriro-postgres` + Fly Volume or Tigris S3 |
| **Railway** | [`deploy/railway/`](../../deploy/railway/README.md) | `railway.json` + GHCR Postgres 18/`pgvector` service |
| **Render** | [`deploy/render/`](../../deploy/render/README.md) | `render.yaml` Blueprint |
| **Kubernetes (Helm)** | [`deploy/helm/huriro/`](../../deploy/helm/huriro/README.md) | Single-process (`all`) or split-role (`api`/`worker`/`realtime`) + Ingress |

For operating **Huriro Cloud** (`HURIRO_MODE=cloud`, including `marketing`, `docs`, `admin`, and `get`) on Dokploy, see [`deploy/cloud/dokploy/README.md`](../../deploy/cloud/dokploy/README.md).

## 1. Quick Start (Docker Compose)

1. Run the zero-clone installer (or download `compose.yml` and run `init`):

   ```bash
   curl -fsSL https://get.huriro.xyz/install.sh | sh -s -- --domain workspace.example.com
   ```

   Or manually:

   ```bash
   mkdir huriro && cd huriro
   curl -fsSL https://get.huriro.xyz/compose.yml -o compose.yml
   docker compose run --rm --no-deps -v "$PWD:/work" huriro init --domain workspace.example.com --dir /work
   docker compose up -d
   ```

2. Verify container topology & health:

   ```bash
   docker compose exec huriro bun src/index.ts doctor
   curl -fsS https://workspace.example.com/healthz
   curl -fsS https://workspace.example.com/readyz
   ```

## 2. Environment, Database Roles & Secret Management

- Never store secrets in git. Huriro resolves secrets from `*_FILE` paths (e.g., `DATABASE_URL_FILE`, `HURIRO_SECRET_KEY_FILE`, `S3_SECRET_KEY_FILE`, `BETTER_AUTH_SECRET_FILE`, `RESEND_API_KEY_FILE`).
- **Least-privilege Postgres roles**: Huriro enforces `huriro_app` (`NOBYPASSRLS`) for all app traffic and `huriro_auth` for identity lookups.
  - On hardened Compose (`huriro init`), all three role URLs (`DATABASE_URL`, `DATABASE_ADMIN_URL`, `DATABASE_AUTH_URL`) are written to `./secrets/`.
  - On PaaS targets (Dokploy, Coolify, Fly.io, Railway, Render, Helm), supplying `DATABASE_ADMIN_URL` + `HURIRO_SECRET_KEY` lets Huriro idempotently provision `huriro_app` and `huriro_auth` on boot under an advisory lock while still executing all app queries strictly as `huriro_app`.
- **Blob storage**: Defaults to `BLOB_STORE=fs` (`BLOB_DIR=/var/lib/huriro/files`). Set `BLOB_STORE=s3` with `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` (or `S3_SECRET_KEY_FILE`) for Cloudflare R2, AWS S3, Tigris, or Garage.
- Run `bun run genenv` after schema changes to refresh `apps/server/.env.example`.

## 2a. Email Provider Configuration

Huriro composes transactional and notification emails (verification, password recovery, workspace invitations, instant alerts, scheduled digests, and governance notices) with React Email.

- **Self-hosted (`HURIRO_MODE=selfhost`)**:
  - **Resend (Recommended)**: Set `EMAIL_FROM` (e.g., `"Huriro <noreply@example.com>"`) and `RESEND_API_KEY_FILE=/run/secrets/resend_api_key` (or `RESEND_API_KEY`). In `EMAIL_PROVIDER=auto`, Resend is selected automatically when configured.
  - **SMTP Relay**: Set `EMAIL_FROM` plus either `SMTP_URL_FILE=/run/secrets/smtp_url` (`smtps://user:pass@smtp.example.com:465`) or structured `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, and `SMTP_PASS_FILE`. Set `EMAIL_PROVIDER=smtp` if both Resend and SMTP are configured and you prefer SMTP.
- **Cloud (`HURIRO_MODE=cloud`)**: Uses Emailit via `EMAILIT_API_KEY_FILE` (or `EMAILIT_API_KEY`) automatically when `EMAIL_PROVIDER=auto`.
- **Verification enforcement**: Set `EMAIL_REQUIRE_VERIFICATION=true` once your provider is configured to require email verification before credential sign-in. Verify delivery end-to-end with `doctor` or **Settings → Notifications → Send test email**.

## 3. Process Roles (`serve --role`)

One server image ships all runtime roles (ADR-0018):

- `--role=all`: Combined UI + HTTP REST/Sync/MCP API + background worker + WebSocket/Hocuspocus realtime server on `PORT=3001` (recommended for single-node Docker Compose, Dokploy, Coolify, Fly.io, Railway, and Render).
- `--role=api`: HTTP REST/Sync/MCP API + static SPA UI on `PORT=3001`.
- `--role=worker`: Outbox relay, email digest, push notification fan-out, and scheduled jobs.
- `--role=realtime`: WebSocket signal gateway + collaborative Yjs Hocuspocus server on `WS_PORT=3005`; configure `VALKEY_URL` for multi-replica signal fan-out.

## 4. Upgrades & Migrations

```bash
docker compose pull
docker compose exec huriro bun src/index.ts backup --verify
docker compose up -d
```

Migrations follow expand→migrate→contract and run automatically at startup under a PostgreSQL advisory lock (`pg_advisory_lock`) with immutable SHA-256 checksums.
