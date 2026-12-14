#!/bin/sh
# Runs once at initdb (empty PGDATA). Provisions app-role passwords + the
# setup-token hash from secret files — provision-time secrets must never live
# in migration files (§12.7).
#
# When password env/secret vars are omitted (e.g. PaaS deployments that pass
# only DATABASE_ADMIN_URL + HURIRO_SECRET_KEY), roles are created here and
# passwords are set idempotently on boot by `huriro` under advisory lock.
set -eu

read_secret() {
	file="$(eval "echo \${$1:-}")"
	if [ -n "$file" ] && [ -f "$file" ]; then
		tr -d '[:space:]' <"$file"
	else
		eval "echo \${$2:-}"
	fi
}

APP_PW="$(read_secret HURIRO_APP_DB_PASSWORD_FILE HURIRO_APP_DB_PASSWORD)"
MAINT_PW="$(read_secret HURIRO_MAINT_DB_PASSWORD_FILE HURIRO_MAINT_DB_PASSWORD)"
AUTH_PW="$(read_secret HURIRO_AUTH_DB_PASSWORD_FILE HURIRO_AUTH_DB_PASSWORD)"
SETUP_HASH="$(read_secret HURIRO_SETUP_TOKEN_HASH_FILE HURIRO_SETUP_TOKEN_HASH)"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-SQL
	-- Migration 0001 also creates these roles IF NOT EXISTS; both orders
	-- (provision-first / migrate-first) converge.
	DO \$\$
	BEGIN
		IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'huriro_app') THEN
			CREATE ROLE huriro_app NOINHERIT NOBYPASSRLS LOGIN;
		END IF;
		IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'huriro_maint') THEN
			CREATE ROLE huriro_maint NOINHERIT BYPASSRLS LOGIN;
		END IF;
		IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'huriro_auth') THEN
			CREATE ROLE huriro_auth NOINHERIT NOBYPASSRLS LOGIN;
		END IF;
	END
	\$\$;
SQL

if [ -n "$APP_PW" ]; then
	psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v pw="$APP_PW" <<-SQL >/dev/null
		BEGIN;
		SELECT set_config('huriro.provision_pw', :'pw', true);
		DO \$\$ BEGIN EXECUTE format('ALTER ROLE huriro_app PASSWORD %L', current_setting('huriro.provision_pw')); END \$\$;
		COMMIT;
	SQL
fi

if [ -n "$MAINT_PW" ]; then
	psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v pw="$MAINT_PW" <<-SQL >/dev/null
		BEGIN;
		SELECT set_config('huriro.provision_pw', :'pw', true);
		DO \$\$ BEGIN EXECUTE format('ALTER ROLE huriro_maint PASSWORD %L', current_setting('huriro.provision_pw')); END \$\$;
		COMMIT;
	SQL
fi

if [ -n "$AUTH_PW" ]; then
	psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v pw="$AUTH_PW" <<-SQL >/dev/null
		BEGIN;
		SELECT set_config('huriro.provision_pw', :'pw', true);
		DO \$\$ BEGIN EXECUTE format('ALTER ROLE huriro_auth PASSWORD %L', current_setting('huriro.provision_pw')); END \$\$;
		COMMIT;
	SQL
fi

if [ -n "$SETUP_HASH" ]; then
	psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v setup_hash="$SETUP_HASH" <<-SQL
		CREATE TABLE IF NOT EXISTS huriro_bootstrap (key text PRIMARY KEY, value jsonb NOT NULL);
		INSERT INTO huriro_bootstrap (key, value)
		VALUES ('setup_token_hash', to_jsonb(:'setup_hash'::text))
		ON CONFLICT (key) DO NOTHING;
	SQL
fi
