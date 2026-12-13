# Self-Hosting Huriro on Coolify

1. In Coolify, create a **New Resource** → **Docker Compose** (from this repository path `deploy/coolify/docker-compose.yml` or paste the file directly).
2. Coolify detects `SERVICE_FQDN_HURIRO_3001`, `SERVICE_PASSWORD_POSTGRES`, and `SERVICE_BASE64_64_SECRETKEY` automatically:
   - Set your public domain (e.g. `https://workspace.example.com`) on the `huriro` service.
   - Optionally add `RESEND_API_KEY` and `EMAIL_FROM` (or `S3_*` if storing files in object storage instead of the `huriro_files` volume).
3. Click **Deploy**.
4. Open the `huriro` container logs to copy your one-time setup token and visit `https://workspace.example.com/setup`.

## Notes

- Keep Coolify's dashboard behind Tailscale, VPN, or Cloudflare Access (§19.3).
- For multi-replica scaling or external S3 WAL archiving, set `PGBACKREST_S3_*` and schedule `huriro backup --verify` as a Coolify Scheduled Task.
