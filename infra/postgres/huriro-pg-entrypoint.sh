#!/usr/bin/env bash
# Huriro PostgreSQL 19 entrypoint (§19.2, §19.3, §19.5):
#   - Always enables wal_level=logical for CDC/zero-downtime upgrades.
#   - When S3 backup storage is configured (HURIRO_PGBACKREST_S3_BUCKET,
#     PGBACKREST_REPO1_S3_BUCKET, or legacy PGBACKREST_S3_BUCKET), generates
#     /var/run/postgresql/pgbackrest/pgbackrest.conf owned by postgres:postgres
#     (0600, compatible with read_only: true rootfs) and turns on continuous WAL
#     archiving (disabled during initial initdb so pg_ctl stop never hangs).
set -eu

read_var() {
	eval "printf '%s' \"\${$1:-}\""
}

read_secret() {
	file="$(read_var "$1")"
	if [ -n "$file" ] && [ -f "$file" ]; then
		tr -d '[:space:]' <"$file"
	else
		read_var "$2"
	fi
}

resolve_var() {
	for var_name in "$1" "$2" "$3"; do
		val="$(read_var "$var_name")"
		if [ -n "$val" ]; then
			printf '%s' "$val"
			return 0
		fi
	done
	printf '%s' "${4:-}"
}

resolve_secret() {
	val="$(read_secret "$1" "$2")"
	if [ -n "$val" ]; then
		printf '%s' "$val"
		return 0
	fi
	val="$(read_secret "$3" "$4")"
	if [ -n "$val" ]; then
		printf '%s' "$val"
		return 0
	fi
	read_secret "$5" "$6"
}

unset_pgbackrest_env() {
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
}

PG_MAJOR="${PG_MAJOR:-19}"
PG_DATA_DIR="${PGDATA:-/var/lib/postgresql/${PG_MAJOR}/docker}"
PGBACKREST_DIR="/var/run/postgresql/pgbackrest"
PGBACKREST_CONF="${PGBACKREST_DIR}/pgbackrest.conf"

ensure_stanza_created() {
	if [ -f "${PGBACKREST_CONF}" ] && [ -s "${PG_DATA_DIR}/PG_VERSION" ]; then
		pgbackrest --config="${PGBACKREST_CONF}" --stanza=huriro --no-online --io-timeout=15 stanza-create \
			|| echo "huriro-pg-entrypoint: warning: stanza-create failed; WAL archiving will retry once stanza is created" >&2
	fi
}

run_with_offline_initdb() {
	set +u
	# shellcheck source=/dev/null
	source /usr/local/bin/docker-entrypoint.sh
	# Disable WAL archiving during initdb's temporary server so pg_ctl stop
	# never hangs on an unreachable S3 endpoint or a not-yet-created stanza.
	eval "$(declare -f docker_temp_server_start | sed '1s/docker_temp_server_start/_upstream_docker_temp_server_start/')"
	docker_temp_server_start() {
		_upstream_docker_temp_server_start "$@" -c archive_mode=off
	}
	eval "$(declare -f docker_temp_server_stop | sed '1s/docker_temp_server_stop/_upstream_docker_temp_server_stop/')"
	docker_temp_server_stop() {
		_upstream_docker_temp_server_stop "$@"
		ensure_stanza_created
	}
	ensure_stanza_created
	_main "$@"
}

if [ "${_HURIRO_PG_READY:-}" = "1" ]; then
	unset _HURIRO_PG_READY
	run_with_offline_initdb "$@"
	exit $?
fi

if [ "${1:-}" = "postgres" ]; then
	for arg in "$@"; do
		case "$arg" in
		-'?' | --help | --describe-config | -V | --version)
			exec docker-entrypoint.sh "$@"
			;;
		esac
	done

	shift
	S3_BUCKET="$(resolve_var HURIRO_PGBACKREST_S3_BUCKET PGBACKREST_REPO1_S3_BUCKET PGBACKREST_S3_BUCKET '')"

	if [ -n "$S3_BUCKET" ]; then
		S3_ENDPOINT="$(resolve_var HURIRO_PGBACKREST_S3_ENDPOINT PGBACKREST_REPO1_S3_ENDPOINT PGBACKREST_S3_ENDPOINT '')"
		if [ -z "$S3_ENDPOINT" ]; then
			echo "huriro-pg-entrypoint: S3 endpoint is required when S3 bucket is set" >&2
			exit 1
		fi

		S3_REGION="$(resolve_var HURIRO_PGBACKREST_S3_REGION PGBACKREST_REPO1_S3_REGION PGBACKREST_S3_REGION 'auto')"
		S3_URI_STYLE="$(resolve_var HURIRO_PGBACKREST_S3_URI_STYLE PGBACKREST_REPO1_S3_URI_STYLE PGBACKREST_S3_URI_STYLE 'path')"
		S3_REPO_PATH="$(resolve_var HURIRO_PGBACKREST_REPO_PATH PGBACKREST_REPO1_PATH PGBACKREST_REPO_PATH '/huriro')"
		S3_KEY_TYPE="$(resolve_var HURIRO_PGBACKREST_S3_KEY_TYPE PGBACKREST_REPO1_S3_KEY_TYPE PGBACKREST_S3_KEY_TYPE '')"
		S3_KEY="$(resolve_secret HURIRO_PGBACKREST_S3_KEY_FILE HURIRO_PGBACKREST_S3_KEY PGBACKREST_REPO1_S3_KEY_FILE PGBACKREST_REPO1_S3_KEY PGBACKREST_S3_KEY_FILE PGBACKREST_S3_KEY)"
		S3_SECRET="$(resolve_secret HURIRO_PGBACKREST_S3_KEY_SECRET_FILE HURIRO_PGBACKREST_S3_KEY_SECRET PGBACKREST_REPO1_S3_KEY_SECRET_FILE PGBACKREST_REPO1_S3_KEY_SECRET PGBACKREST_S3_KEY_SECRET_FILE PGBACKREST_S3_KEY_SECRET)"

		if [ -z "$S3_KEY_TYPE" ] && { [ -z "$S3_KEY" ] || [ -z "$S3_SECRET" ]; }; then
			echo "huriro-pg-entrypoint: S3 key and secret are required when S3 bucket is set (unless S3 key type is configured)" >&2
			exit 1
		fi

		CIPHER_PASS="$(resolve_secret HURIRO_PGBACKREST_CIPHER_PASS_FILE HURIRO_PGBACKREST_CIPHER_PASS PGBACKREST_REPO1_CIPHER_PASS_FILE PGBACKREST_REPO1_CIPHER_PASS PGBACKREST_CIPHER_PASS_FILE PGBACKREST_CIPHER_PASS)"
		CIPHER_TYPE="$(resolve_var HURIRO_PGBACKREST_CIPHER_TYPE PGBACKREST_REPO1_CIPHER_TYPE PGBACKREST_CIPHER_TYPE 'aes-256-cbc')"
		RETENTION_FULL="$(resolve_var HURIRO_PGBACKREST_RETENTION_FULL PGBACKREST_REPO1_RETENTION_FULL PGBACKREST_RETENTION_FULL '7')"
		RETENTION_DIFF="$(resolve_var HURIRO_PGBACKREST_RETENTION_DIFF PGBACKREST_REPO1_RETENTION_DIFF PGBACKREST_RETENTION_DIFF '30')"

		mkdir -p "${PGBACKREST_DIR}/log" "${PGBACKREST_DIR}/lock" "${PGBACKREST_DIR}/spool"
		chmod 0700 "${PGBACKREST_DIR}" "${PGBACKREST_DIR}/log" "${PGBACKREST_DIR}/lock" "${PGBACKREST_DIR}/spool"

		(
			umask 0077
			{
				printf '[global]\n'
				printf '%s=%s\n' 'repo1-type' 's3'
				printf '%s=%s\n' 'repo1-path' "${S3_REPO_PATH}"
				printf '%s=%s\n' 'repo1-s3-bucket' "${S3_BUCKET}"
				printf '%s=%s\n' 'repo1-s3-endpoint' "${S3_ENDPOINT}"
				printf '%s=%s\n' 'repo1-s3-region' "${S3_REGION}"
				printf '%s=%s\n' 'repo1-s3-uri-style' "${S3_URI_STYLE}"
				if [ -n "$S3_KEY_TYPE" ]; then
					printf '%s=%s\n' 'repo1-s3-key-type' "${S3_KEY_TYPE}"
				else
					printf '%s=%s\n' 'repo1-s3-key' "${S3_KEY}"
					printf '%s=%s\n' 'repo1-s3-key-secret' "${S3_SECRET}"
				fi
				printf '%s=%s\n' 'repo1-retention-full' "${RETENTION_FULL}"
				printf '%s=%s\n' 'repo1-retention-diff' "${RETENTION_DIFF}"
				if [ -n "$CIPHER_PASS" ]; then
					printf '%s=%s\n' 'repo1-cipher-type' "${CIPHER_TYPE}"
					printf '%s=%s\n' 'repo1-cipher-pass' "${CIPHER_PASS}"
				fi
				printf '%s=%s\n' 'log-path' "${PGBACKREST_DIR}/log"
				printf '%s=%s\n' 'lock-path' "${PGBACKREST_DIR}/lock"
				printf '%s=%s\n' 'spool-path' "${PGBACKREST_DIR}/spool"
				printf '\n[huriro]\n'
				printf '%s=%s\n' 'pg1-path' "${PG_DATA_DIR}"
				printf '%s=%s\n' 'pg1-user' "${POSTGRES_USER:-postgres}"
				printf '%s=%s\n' 'pg1-database' "${POSTGRES_DB:-postgres}"
			} >"${PGBACKREST_CONF}"
		)
		chmod 0600 "${PGBACKREST_CONF}"
		if [ "$(id -u)" = "0" ]; then
			chown -R postgres:postgres "${PGBACKREST_DIR}"
		fi

		unset_pgbackrest_env

		set -- postgres \
			-c wal_level=logical \
			-c archive_mode=on \
			-c archive_timeout=60 \
			-c "archive_command=pgbackrest --config=${PGBACKREST_CONF} --stanza=huriro archive-push %p" \
			"$@"
	else
		unset_pgbackrest_env
		set -- postgres -c wal_level=logical "$@"
	fi

	if [ "$(id -u)" = "0" ]; then
		set +u
		# shellcheck source=/dev/null
		source /usr/local/bin/docker-entrypoint.sh
		docker_setup_env
		docker_create_db_directories
		export _HURIRO_PG_READY=1
		exec gosu postgres "$0" "$@"
	fi

	run_with_offline_initdb "$@"
	exit $?
fi

exec docker-entrypoint.sh "$@"
