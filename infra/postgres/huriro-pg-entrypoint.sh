#!/bin/sh
# Huriro PostgreSQL 18 entrypoint (§19.2, §19.3, §19.5):
#   - Always enables wal_level=logical for CDC/zero-downtime upgrades.
#   - When PGBACKREST_S3_BUCKET is set, generates /tmp/pgbackrest.conf (compatible
#     with read_only: true rootfs) and turns on continuous WAL archiving.
set -eu

read_secret() {
	file="$(eval "echo \${$1:-}")"
	if [ -n "$file" ] && [ -f "$file" ]; then
		tr -d '[:space:]' <"$file"
	else
		eval "echo \${$2:-}"
	fi
}

PG_MAJOR="${PG_MAJOR:-18}"
PG_DATA_DIR="${PGDATA:-/var/lib/postgresql/${PG_MAJOR}/docker}"

if [ "${1:-}" = "postgres" ]; then
	shift
	if [ -n "${PGBACKREST_S3_BUCKET:-}" ]; then
		S3_KEY="$(read_secret PGBACKREST_S3_KEY_FILE PGBACKREST_S3_KEY)"
		S3_SECRET="$(read_secret PGBACKREST_S3_KEY_SECRET_FILE PGBACKREST_S3_KEY_SECRET)"
		CIPHER_PASS="$(read_secret PGBACKREST_CIPHER_PASS_FILE PGBACKREST_CIPHER_PASS)"
		S3_ENDPOINT="${PGBACKREST_S3_ENDPOINT:?PGBACKREST_S3_ENDPOINT is required when PGBACKREST_S3_BUCKET is set}"
		S3_REGION="${PGBACKREST_S3_REGION:-auto}"
		S3_URI_STYLE="${PGBACKREST_S3_URI_STYLE:-path}"
		S3_REPO_PATH="${PGBACKREST_REPO_PATH:-/huriro}"

		{
			echo "[global]"
			echo "repo1-type=s3"
			echo "repo1-path=${S3_REPO_PATH}"
			echo "repo1-s3-bucket=${PGBACKREST_S3_BUCKET}"
			echo "repo1-s3-endpoint=${S3_ENDPOINT}"
			echo "repo1-s3-region=${S3_REGION}"
			echo "repo1-s3-uri-style=${S3_URI_STYLE}"
			echo "repo1-s3-key=${S3_KEY}"
			echo "repo1-s3-key-secret=${S3_SECRET}"
			echo "repo1-retention-full=${PGBACKREST_RETENTION_FULL:-7}"
			echo "repo1-retention-diff=${PGBACKREST_RETENTION_DIFF:-30}"
			if [ -n "$CIPHER_PASS" ]; then
				echo "repo1-cipher-type=aes-256-cbc"
				echo "repo1-cipher-pass=${CIPHER_PASS}"
			fi
			echo "log-path=/tmp"
			echo "lock-path=/tmp"
			echo "spool-path=/tmp"
			echo ""
			echo "[huriro]"
			echo "pg1-path=${PG_DATA_DIR}"
		} >/tmp/pgbackrest.conf
		chmod 0600 /tmp/pgbackrest.conf

		exec docker-entrypoint.sh postgres \
			-c wal_level=logical \
			-c archive_mode=on \
			-c archive_timeout=60 \
			-c "archive_command=pgbackrest --config=/tmp/pgbackrest.conf --stanza=huriro archive-push %p" \
			"$@"
	fi

	exec docker-entrypoint.sh postgres -c wal_level=logical "$@"
fi

exec docker-entrypoint.sh "$@"
