# Self-Hosting Huriro on Fly.io

Huriro runs on Fly.io as two private/public apps over Fly's 6PN network:

1. **`huriro-postgres` (private)** — PostgreSQL 18 + `pgvector` + `pgBackRest`, reachable only at `<db-app>.internal:5432`.
2. **`huriro` (public HTTPS)** — single-port `3001` serving the UI, REST API, background worker, and `/ws` + `/collab` WebSockets.

## Quick Start

```bash
cd deploy/fly
chmod +x deploy.sh
./deploy.sh --app my-huriro --region iad --org personal
```

## Using Tigris S3 instead of a Fly Volume (for multi-region or multi-machine scaling)

1. Provision a Tigris bucket on Fly: `flyctl storage create -a my-huriro`
2. Set `BLOB_STORE=s3`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, and `S3_REGION=auto` via `flyctl secrets set`.
3. Remove the `[mounts]` section from `fly.toml` before scaling past 1 machine.

## Custom Domain

```bash
flyctl certs add workspace.example.com -a my-huriro
flyctl secrets set -a my-huriro "HURIRO_URL=https://workspace.example.com"
```
