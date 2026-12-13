/**
 * Idempotent least-privilege PostgreSQL role provisioning (§12.4, §19.2).
 *
 * Used automatically on boot when only DATABASE_ADMIN_URL + HURIRO_SECRET_KEY
 * are supplied (PaaS / 1-click deploys) and explicitly via `huriro provision-db`.
 * Ensures app traffic always executes as `huriro_app` (NOINHERIT NOBYPASSRLS)
 * and auth lookups execute as `huriro_auth` (NOINHERIT NOBYPASSRLS).
 */
import type { Sql } from '@huriro/db'
import postgres from 'postgres'
import { loadEnv } from '../env'

const ROLE_PROVISION_LOCK_ID = 7_482_910_002

export interface ProvisionRolesOptions {
	readonly appPassword: string
	readonly authPassword: string
	readonly maintPassword?: string
}

export async function provisionDatabaseRoles(adminSql: Sql, opts: ProvisionRolesOptions): Promise<void> {
	try {
		await adminSql.begin(async (tx) => {
			await tx`SELECT pg_advisory_xact_lock(${ROLE_PROVISION_LOCK_ID})`
			await tx`
				DO $$
				BEGIN
					IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'huriro_app') THEN
						CREATE ROLE huriro_app NOINHERIT NOBYPASSRLS LOGIN;
					END IF;
					IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'huriro_auth') THEN
						CREATE ROLE huriro_auth NOINHERIT NOBYPASSRLS LOGIN;
					END IF;
					IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'huriro_maint') THEN
						CREATE ROLE huriro_maint NOINHERIT BYPASSRLS LOGIN;
					END IF;
				END
				$$
			`
			await tx`SELECT set_config('huriro.provision_pw', ${opts.appPassword}, true)`
			await tx`DO $$ BEGIN EXECUTE format('ALTER ROLE huriro_app WITH PASSWORD %L', current_setting('huriro.provision_pw')); END $$`
			await tx`SELECT set_config('huriro.provision_pw', ${opts.authPassword}, true)`
			await tx`DO $$ BEGIN EXECUTE format('ALTER ROLE huriro_auth WITH PASSWORD %L', current_setting('huriro.provision_pw')); END $$`
			if (opts.maintPassword) {
				await tx`SELECT set_config('huriro.provision_pw', ${opts.maintPassword}, true)`
				await tx`DO $$ BEGIN EXECUTE format('ALTER ROLE huriro_maint WITH PASSWORD %L', current_setting('huriro.provision_pw')); END $$`
			}
		})
	} catch (err) {
		const code = (err as { readonly code?: unknown } | null | undefined)?.code
		if (code === '42501') {
			throw new Error(
				[
					'DATABASE_ADMIN_URL lacks CREATEROLE permission to provision huriro_app / huriro_auth.',
					'Either:',
					'  1. Use ghcr.io/jeandedieuh/huriro-postgres (or grant CREATEROLE to the admin user), OR',
					'  2. Pre-create the roles as superuser and set explicit DATABASE_URL / DATABASE_AUTH_URL:',
					"       CREATE ROLE huriro_app NOINHERIT NOBYPASSRLS LOGIN PASSWORD '...';",
					"       CREATE ROLE huriro_auth NOINHERIT NOBYPASSRLS LOGIN PASSWORD '...';",
					"       CREATE ROLE huriro_maint NOINHERIT BYPASSRLS LOGIN PASSWORD '...';"
				].join('\n'),
				{ cause: err }
			)
		}
		throw err
	}
}

export async function provisionDbCmd(): Promise<void> {
	const env = await loadEnv()
	if (!env.provisionedAppDbPassword || !env.provisionedAuthDbPassword) {
		console.log('provision-db: explicit DATABASE_URL configured; nothing to auto-provision')
		return
	}
	const sql = postgres(env.databaseAdminUrl, { max: 1 })
	try {
		await provisionDatabaseRoles(sql, {
			appPassword: env.provisionedAppDbPassword,
			authPassword: env.provisionedAuthDbPassword
		})
		console.log('provisioned huriro_app, huriro_auth, and huriro_maint roles')
	} finally {
		await sql.end()
	}
}
