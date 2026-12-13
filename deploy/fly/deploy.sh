#!/bin/sh
# Guided Fly.io deployment helper for Huriro + private huriro-postgres.
# Usage:
#   ./deploy.sh --app my-huriro --region iad
set -eu

APP_NAME="huriro-workspace"
REGION="iad"
ORG="personal"

while [ "$#" -gt 0 ]; do
	case "$1" in
		--app) APP_NAME="${2:-}"; shift 2 ;;
		--region) REGION="${2:-}"; shift 2 ;;
		--org) ORG="${2:-}"; shift 2 ;;
		-h|--help)
			echo "Usage: deploy.sh [--app NAME] [--region CODE] [--org SLUG]"
			exit 0
			;;
		*) echo "Unknown argument: $1" >&2; exit 1 ;;
	esac
done

DB_APP="${APP_NAME}-db"
PG_PW="$(openssl rand -base64 24 | tr -d '\n/+=' | cut -c1-32)"
SECRET_KEY="$(openssl rand -base64 48 | tr -d '\n')"

command -v flyctl >/dev/null 2>&1 || { echo "flyctl is required (https://fly.io/docs/flyctl/install/)" >&2; exit 1; }

echo "1/4 Creating private Postgres app: ${DB_APP}"
flyctl apps create "$DB_APP" --org "$ORG" || true
flyctl secrets set -a "$DB_APP" "POSTGRES_PASSWORD=${PG_PW}"
flyctl volumes create pgdata --app "$DB_APP" --region "$REGION" --size 20 --yes || true
flyctl deploy --config postgres.fly.toml --app "$DB_APP" --primary-region "$REGION" --ha=false

echo "2/4 Creating Huriro app: ${APP_NAME}"
flyctl apps create "$APP_NAME" --org "$ORG" || true
flyctl volumes create huriro_files --app "$APP_NAME" --region "$REGION" --size 20 --yes || true

echo "3/4 Setting Huriro secrets"
flyctl secrets set -a "$APP_NAME" \
	"HURIRO_URL=https://${APP_NAME}.fly.dev" \
	"HURIRO_SECRET_KEY=${SECRET_KEY}" \
	"DATABASE_ADMIN_URL=postgres://huriro:${PG_PW}@${DB_APP}.internal:5432/huriro?sslmode=disable"

echo "4/4 Deploying Huriro"
flyctl deploy --config fly.toml --app "$APP_NAME" --primary-region "$REGION" --ha=false

echo ""
echo "Done! Check logs for your one-time setup token:"
echo "  flyctl logs -a ${APP_NAME}"
echo "Then open https://${APP_NAME}.fly.dev/setup"
