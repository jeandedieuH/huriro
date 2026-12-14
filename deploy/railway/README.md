# Self-Hosting Huriro on Railway

Deploy Huriro on Railway using either prebuilt GHCR images or Railway's Git builder (`deploy/railway/railway.json`).

## Setup Steps

1. **Create a Railway Project** and add two services:
   - **Database service**: Deploy Docker image `ghcr.io/jeandedieuh/huriro-postgres:latest` (recommended — ships PostgreSQL 19 + `pgvector`) with a persistent volume mounted at `/var/lib/postgresql` and:
     ```env
     POSTGRES_DB=huriro
     POSTGRES_USER=huriro
     POSTGRES_PASSWORD=<random-32-char-password>
     ```
     *(If using Railway's built-in Postgres template instead, make sure it is PostgreSQL 19+ with `pgvector` and `CREATEROLE` enabled.)*
   - **Huriro service**: Either connect this repo (uses `deploy/railway/railway.json`) or deploy Docker image `ghcr.io/jeandedieuh/huriro:latest`.
2. Attach a persistent volume at `/var/lib/huriro/files` (or configure `BLOB_STORE=s3` + `S3_*` for Cloudflare R2 / S3).
3. Configure Huriro environment variables:
   ```env
   HURIRO_ENV=production
   HURIRO_MODE=selfhost
   PORT=3001
   HURIRO_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
   HURIRO_SECRET_KEY=<random-48-char-base64-secret>
   DATABASE_ADMIN_URL=postgres://huriro:<POSTGRES_PASSWORD>@postgres.railway.internal:5432/huriro
   BLOB_STORE=fs
   EMAIL_PROVIDER=auto
   EMAIL_FROM=noreply@example.com
   ```
4. Expose port `3001` via Railway Networking, check logs for your one-time setup token, and open `https://<your-domain>/setup`.
