/**
 * Huriro Cloud first-admin bootstrap token management (ADR-0041).
 *
 * Mirrors `tenancy/setup.ts`: stores only the sha256 digest in
 * `huriro_bootstrap.admin_bootstrap_token_hash`, never logs plaintext secrets in
 * production or non-TTY streams, and locks itself automatically once at least
 * one active `platform_admins` row exists.
 */
import { createHash, randomBytes } from 'node:crypto'
import type { Sql } from '@huriro/db'

const ADMIN_BOOTSTRAP_KEY = 'admin_bootstrap_token_hash'
const ADMIN_BOOTSTRAP_LOCK_KEY = 72819402

export function hashAdminBootstrapToken(token: string): string {
	return createHash('sha256').update(token).digest('hex')
}

export class AdminBootstrapError extends Error {
	readonly code: 'already_configured'

	constructor(code: 'already_configured', message: string) {
		super(message)
		this.name = 'AdminBootstrapError'
		this.code = code
	}
}

export interface EnsureAdminBootstrapTokenOptions {
	readonly suppliedToken?: string | undefined
	readonly suppliedTokenHash?: string | undefined
	readonly allowAutoGenerate?: boolean | undefined
}

export type AdminBootstrapTokenEnsureResult =
	| { readonly status: 'configured' }
	| { readonly status: 'existing' }
	| { readonly status: 'provisioned' }
	| { readonly status: 'missing' }
	| { readonly status: 'generated'; readonly token: string }

export async function ensureAdminBootstrapToken(
	adminSql: Sql,
	options: EnsureAdminBootstrapTokenOptions = {}
): Promise<AdminBootstrapTokenEnsureResult> {
	return adminSql.begin(async (tx) => {
		await tx`SELECT pg_advisory_xact_lock(${ADMIN_BOOTSTRAP_LOCK_KEY})`

		const [countRow] = await tx<{ cnt: number }[]>`
			SELECT count(*)::int AS cnt
			FROM public.platform_admins pa
			JOIN public.users u ON u.id = pa.user_id
			WHERE pa.revoked_at IS NULL
				AND u.deleted_at IS NULL
				AND u.banned_at IS NULL
		`
		if ((countRow?.cnt ?? 0) > 0) {
			return { status: 'configured' }
		}

		const suppliedHash =
			options.suppliedTokenHash?.toLowerCase() ??
			(options.suppliedToken ? hashAdminBootstrapToken(options.suppliedToken) : undefined)

		const [existing] = await tx<{ value: unknown }[]>`
			SELECT value FROM public.huriro_bootstrap WHERE key = ${ADMIN_BOOTSTRAP_KEY}
		`
		const existingHash =
			typeof existing?.value === 'string' && existing.value.length > 0 && existing.value !== 'consumed'
				? existing.value.toLowerCase()
				: undefined

		if (suppliedHash) {
			if (existingHash === suppliedHash) {
				return { status: 'existing' }
			}
			await tx`
				INSERT INTO public.huriro_bootstrap (key, value)
				VALUES (${ADMIN_BOOTSTRAP_KEY}, to_jsonb(${suppliedHash}::text))
				ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
			`
			return { status: 'provisioned' }
		}

		if (existingHash) {
			return { status: 'existing' }
		}

		if (options.allowAutoGenerate === true) {
			const token = randomBytes(32).toString('base64url')
			const hash = hashAdminBootstrapToken(token)
			await tx`
				INSERT INTO public.huriro_bootstrap (key, value)
				VALUES (${ADMIN_BOOTSTRAP_KEY}, to_jsonb(${hash}::text))
				ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
			`
			return { status: 'generated', token }
		}

		return { status: 'missing' }
	})
}

export async function rotateAdminBootstrapToken(adminSql: Sql): Promise<{ readonly token: string }> {
	return adminSql.begin(async (tx) => {
		await tx`SELECT pg_advisory_xact_lock(${ADMIN_BOOTSTRAP_LOCK_KEY})`

		const [countRow] = await tx<{ cnt: number }[]>`
			SELECT count(*)::int AS cnt
			FROM public.platform_admins pa
			JOIN public.users u ON u.id = pa.user_id
			WHERE pa.revoked_at IS NULL
				AND u.deleted_at IS NULL
				AND u.banned_at IS NULL
		`
		if ((countRow?.cnt ?? 0) > 0) {
			throw new AdminBootstrapError(
				'already_configured',
				'An active platform admin already exists; a new admin bootstrap token cannot be issued.'
			)
		}

		const token = randomBytes(32).toString('base64url')
		const hash = hashAdminBootstrapToken(token)
		await tx`
			INSERT INTO public.huriro_bootstrap (key, value)
			VALUES (${ADMIN_BOOTSTRAP_KEY}, to_jsonb(${hash}::text))
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
		`
		return { token }
	})
}
