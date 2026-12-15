#!/bin/sh
# Run an on-demand or cron-triggered pgBackRest command against S3/R2 when
# S3 backup storage is configured on the huriro-postgres container.
# Usage: huriro-pg-backup.sh [full|diff|incr|info|check|stanza-create]
set -eu

if [ "$(id -u)" = "0" ]; then
	exec gosu postgres "$0" "$@"
fi

# docker exec re-injects container environment variables; clear wrapper and
# legacy PGBACKREST_* variables so pgBackRest reads only pgbackrest.conf.
unset \
	HURIRO_PGBACKREST_S3_BUCKET \
	HURIRO_PGBACKREST_S3_ENDPOINT \
	HURIRO_PGBACKREST_S3_REGION \
	HURIRO_PGBACKREST_S3_URI_STYLE \
	HURIRO_PGBACKREST_S3_KEY \
	HURIRO_PGBACKREST_S3_KEY_FILE \
	HURIRO_PGBACKREST_S3_KEY_SECRET \
	HURIRO_PGBACKREST_S3_KEY_SECRET_FILE \
	HURIRO_PGBACKREST_S3_KEY_TYPE \
	HURIRO_PGBACKREST_REPO_PATH \
	HURIRO_PGBACKREST_CIPHER_PASS \
	HURIRO_PGBACKREST_CIPHER_PASS_FILE \
	HURIRO_PGBACKREST_CIPHER_TYPE \
	HURIRO_PGBACKREST_RETENTION_FULL \
	HURIRO_PGBACKREST_RETENTION_DIFF \
	PGBACKREST_REPO1_S3_BUCKET \
	PGBACKREST_REPO1_S3_ENDPOINT \
	PGBACKREST_REPO1_S3_REGION \
	PGBACKREST_REPO1_S3_URI_STYLE \
	PGBACKREST_REPO1_S3_KEY \
	PGBACKREST_REPO1_S3_KEY_FILE \
	PGBACKREST_REPO1_S3_KEY_SECRET \
	PGBACKREST_REPO1_S3_KEY_SECRET_FILE \
	PGBACKREST_REPO1_S3_KEY_TYPE \
	PGBACKREST_REPO1_PATH \
	PGBACKREST_REPO1_CIPHER_PASS \
	PGBACKREST_REPO1_CIPHER_PASS_FILE \
	PGBACKREST_REPO1_CIPHER_TYPE \
	PGBACKREST_REPO1_RETENTION_FULL \
	PGBACKREST_REPO1_RETENTION_DIFF \
	PGBACKREST_S3_BUCKET \
	PGBACKREST_S3_ENDPOINT \
	PGBACKREST_S3_REGION \
	PGBACKREST_S3_URI_STYLE \
	PGBACKREST_S3_KEY \
	PGBACKREST_S3_KEY_FILE \
	PGBACKREST_S3_KEY_SECRET \
	PGBACKREST_S3_KEY_SECRET_FILE \
	PGBACKREST_S3_KEY_TYPE \
	PGBACKREST_REPO_PATH \
	PGBACKREST_CIPHER_PASS \
	PGBACKREST_CIPHER_PASS_FILE \
	PGBACKREST_CIPHER_TYPE \
	PGBACKREST_RETENTION_FULL \
	PGBACKREST_RETENTION_DIFF

CONF="/var/run/postgresql/pgbackrest/pgbackrest.conf"

if [ ! -f "$CONF" ]; then
	echo "pgBackRest is not configured (S3 bucket unset or ${CONF} missing)" >&2
	exit 1
fi

ACTION="${1:-diff}"
if [ "$#" -gt 0 ]; then
	shift
fi

case "$ACTION" in
info | check | stanza-create)
	exec pgbackrest --config="$CONF" --stanza=huriro "$ACTION" "$@"
	;;
full | diff | incr)
	pgbackrest --config="$CONF" --stanza=huriro stanza-create
	exec pgbackrest --config="$CONF" --stanza=huriro backup --type="$ACTION" "$@"
	;;
*)
	echo "Usage: $0 [full|diff|incr|info|check|stanza-create]" >&2
	exit 1
	;;
esac
