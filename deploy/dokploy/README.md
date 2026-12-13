# Self-Hosting Huriro on Dokploy

Deploy Huriro on any Dokploy server in ~2 minutes. `huriro` serves the web UI, REST API, background worker, and `/ws` + `/collab` WebSockets on port `3001` behind Dokploy's Traefik proxy.

## Option 1: Deploy via Compose Service in Dokploy

1. In Dokploy, create **Compose** → **Git** (repository `https://github.com/jeandedieuH/huriro`, Compose Path: `deploy/dokploy/docker-compose.yml`) or paste `deploy/dokploy/docker-compose.yml` directly into **Raw Compose**.
2. Set environment variables in Dokploy:
   ```env
   HURIRO_URL=https://workspace.example.com
   HURIRO_DOMAIN=workspace.example.com
   POSTGRES_PASSWORD=<32-char random password>
   HURIRO_SECRET_KEY=<32+ byte random base64 secret>
   EMAIL_FROM=noreply@example.com
   RESEND_API_KEY=<optional>
   ```
3. Under **Domains**, attach `workspace.example.com` to service **`huriro`**, port **`3001`**, with HTTPS enabled.
4. Click **Deploy**, check logs for the one-time setup token, and open `https://workspace.example.com/setup`.

## Option 2: Use as a Dokploy Custom Template

`deploy/dokploy/template.toml` and `deploy/dokploy/docker-compose.yml` follow the Dokploy Blueprint specification (auto-generating `postgres_password`, `secret_key`, and Traefik domain routing for `${main_domain}`). Add this directory to a Dokploy Template repository to offer 1-click installs.

## Hardening & Backups

- Keep Dokploy's panel (`:3000`) private behind Tailscale, Cloudflare Tunnel, or VPN (§19.3).
- Do not back up the live `pgdata` volume with panel-level volume snapshots; schedule `docker exec <huriro-container> bun src/index.ts backup --verify` or configure `PGBACKREST_S3_*` for continuous WAL archiving.
