#!/bin/sh
# Huriro self-host installer (POSIX sh).
# Usage:
#   curl -fsSL https://get.huriro.xyz/install.sh | sh -s -- --domain workspace.example.com
#   sh install.sh --mode byo-proxy --domain workspace.example.com --dir ./huriro
set -eu

MODE="caddy"
DOMAIN=""
DIR="./huriro"
BASE_URL="${HURIRO_GET_BASE_URL:-https://get.huriro.xyz}"

while [ "$#" -gt 0 ]; do
	case "$1" in
		--mode)
			MODE="${2:-}"
			shift 2
			;;
		--domain)
			DOMAIN="${2:-}"
			shift 2
			;;
		--dir)
			DIR="${2:-}"
			shift 2
			;;
		-h|--help)
			echo "Usage: install.sh [--mode caddy|byo-proxy] [--domain workspace.example.com] [--dir ./huriro]"
			exit 0
			;;
		*)
			echo "Unknown argument: $1" >&2
			exit 1
			;;
	esac
done

if [ -z "$DOMAIN" ]; then
	printf "Public domain for Huriro (e.g. workspace.example.com): "
	read -r DOMAIN
fi
if [ -z "$DOMAIN" ]; then
	echo "A domain is required." >&2
	exit 1
fi

command -v docker >/dev/null 2>&1 || { echo "Docker is required." >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 is required." >&2; exit 1; }

mkdir -p "$DIR"
cd "$DIR"

if [ "$MODE" = "caddy" ]; then
	curl -fsSL "${BASE_URL}/compose.yml" -o compose.yml
	docker compose pull huriro
	docker compose run --rm --no-deps -v "$PWD:/work" huriro init --domain "$DOMAIN" --dir /work
	docker compose up -d
	echo ""
	echo "Huriro is starting at https://${DOMAIN}"
	echo "Check readiness: curl -fsS https://${DOMAIN}/readyz"
elif [ "$MODE" = "byo-proxy" ]; then
	curl -fsSL "${BASE_URL}/compose.byo-proxy.yml" -o compose.yml
	curl -fsSL "${BASE_URL}/compose.env.example" -o .env
	PG_PW="$(openssl rand -base64 24 | tr -d '\n/+=' | cut -c1-32)"
	SECRET_KEY="$(openssl rand -base64 48 | tr -d '\n')"
	cat > .env <<EOF
HURIRO_IMAGE_TAG=latest
HURIRO_PG_TAG=latest
HURIRO_URL=https://${DOMAIN}
HURIRO_BIND_HOST=127.0.0.1
HURIRO_BIND_PORT=3001
POSTGRES_PASSWORD=${PG_PW}
HURIRO_SECRET_KEY=${SECRET_KEY}
BLOB_STORE=fs
EMAIL_PROVIDER=auto
EMAIL_FROM=noreply@${DOMAIN}
EOF
	chmod 0600 .env
	docker compose up -d
	echo ""
	echo "Huriro is listening on 127.0.0.1:3001 for https://${DOMAIN}"
	echo "Point your Nginx/Traefik/Cloudflare Tunnel to http://127.0.0.1:3001"
	echo "View your one-time setup token with: docker compose logs huriro"
else
	echo "Unsupported --mode: $MODE (use caddy or byo-proxy)" >&2
	exit 1
fi
