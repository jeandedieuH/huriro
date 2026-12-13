# Self-Hosting Huriro on Render

1. Connect your fork or repository in Render → **New → Blueprint** and select `deploy/render/render.yaml`.
2. After the private `huriro-postgres` service starts, copy its generated `POSTGRES_PASSWORD` into `huriro`'s `DATABASE_ADMIN_URL`:
   ```text
   postgres://huriro:<POSTGRES_PASSWORD>@huriro-postgres:5432/huriro
   ```
   *(If you prefer an external managed database instead of `huriro-postgres`, it must run PostgreSQL 18+ with `pgvector` and allow `CREATEROLE`, or pre-create `huriro_app` and `huriro_auth` and set `DATABASE_URL` / `DATABASE_AUTH_URL`.)*
3. Set `HURIRO_URL` to your Render URL (`https://<service>.onrender.com`) or custom domain.
4. Check `huriro` deploy logs for the one-time setup token and visit `https://<your-domain>/setup`.
