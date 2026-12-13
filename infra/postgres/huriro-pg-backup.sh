#!/bin/sh
# Run an on-demand or cron-triggered pgBackRest backup against S3/R2 when
# PGBACKREST_S3_BUCKET is configured on the huriro-postgres container.
# Usage: huriro-pg-backup.sh [full|diff|incr]
set -eu

BACKUP_TYPE="${1:-diff}"
CONF="/tmp/pgbackrest.conf"

if [ ! -f "$CONF" ]; then
	echo "pgBackRest is not configured (PGBACKREST_S3_BUCKET unset or /tmp/pgbackrest.conf missing)" >&2
	exit 1
fi

pgbackrest --config="$CONF" --stanza=huriro stanza-create
exec pgbackrest --config="$CONF" --stanza=huriro backup --type="$BACKUP_TYPE"
