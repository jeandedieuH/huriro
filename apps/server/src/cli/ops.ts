/**
 * Operator commands: migrate, create-admin, backup, restore, health (§19.2).
 * Backup/restore shell out to pg_dump/pg_restore — the honest tools, streamed
 * to a timestamped file with a manifest (§19.3).
 */

import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { createAppPool, migrate, migrationsDir, type Sql, uuid7 } from '@huriro/db'
import { hashPassword } from 'better-auth/crypto'
import postgres from 'postgres'
import { loadEnv } from '../env'
import { AdminBootstrapError, rotateAdminBootstrapToken } from '../modules/admin'
import { reconcileFlutterwaveTxRefManual } from '../modules/billing'
import { rotateBootstrapSetupToken, SetupError } from '../modules/tenancy'
import { replayDeadLetterEvents } from '../worker/index'

const SENTINEL_TABLES = [
	'workspaces',
	'users',
	'tasks',
	'doc_pages',
	'chat_messages',
	'mail_conversations',
	'audit_log'
] as const

export function fingerprintSecretKey(secretKey: string | undefined): string | null {
	if (!secretKey) return null
	return createHash('sha256').update(secretKey, 'utf8').digest('hex').slice(0, 12)
}

export async function collectSentinelCounts(sql: Sql): Promise<Record<string, number>> {
	const counts: Record<string, number> = {}
	for (const table of SENTINEL_TABLES) {
		const [row] = await sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`)
		counts[table] = row?.n ?? 0
	}
	return counts
}

export async function migrateCmd(args: string[]): Promise<void> {
	const dir = flag(args, '--dir') ?? migrationsDir
	const env = await loadEnv()
	const sql = postgres(env.databaseAdminUrl, { max: 1 })
	try {
		const applied = await migrate(sql, dir)
		if (applied.length === 0) console.log('schema is current')
		for (const m of applied) console.log(`  applied ${m.version}_${m.name}`)
	} finally {
		await sql.end()
	}
}

export async function createAdmin(args: string[]): Promise<void> {
	const email = flag(args, '--email')
	const name = flag(args, '--name') ?? 'Instance Admin'
	const role = flag(args, '--role') ?? 'super_admin'
	const password = flag(args, '--password') ?? process.env['HURIRO_ADMIN_PASSWORD']
	const allowedRoles = ['super_admin', 'billing_ops', 'support', 'auditor']
	if (!email || !allowedRoles.includes(role)) {
		console.error(
			'usage: huriro create-admin --email <email> [--name <name>] [--role super_admin|billing_ops|support|auditor] [--password <pw>]'
		)
		process.exit(1)
	}
	if (password !== undefined && password.length < 8) {
		console.error('error: --password (or HURIRO_ADMIN_PASSWORD) must be at least 8 characters')
		process.exit(1)
	}
	const env = await loadEnv()
	const sql = postgres(env.databaseAdminUrl, { max: 1 })
	try {
		const [row] = await sql<{ id: string }[]>`
			INSERT INTO users (email, display_name, email_verified)
			VALUES (${email.toLowerCase()}, ${name}, ${password !== undefined})
			ON CONFLICT (email) DO UPDATE
			SET display_name = EXCLUDED.display_name,
				email_verified = CASE WHEN ${password !== undefined} THEN true ELSE users.email_verified END
			RETURNING id
		`
		const userId = row!.id

		if (password !== undefined) {
			const passwordHash = await hashPassword(password)
			await sql`
				INSERT INTO auth.account (id, user_id, account_id, provider_id, password)
				VALUES (${uuid7()}, ${userId}, ${userId}, 'credential', ${passwordHash})
				ON CONFLICT (provider_id, account_id) DO UPDATE
				SET password = EXCLUDED.password,
					updated_at = now()
			`
		} else {
			const [cred] = await sql<{ cnt: number }[]>`
				SELECT (
					(SELECT count(*)::int FROM auth.account WHERE user_id = ${userId}) +
					(SELECT count(*)::int FROM auth.passkey WHERE user_id = ${userId})
				) AS cnt
			`
			if ((cred?.cnt ?? 0) === 0) {
				console.warn(
					'warning: this user has no password or passkey credential yet — re-run with --password <pw> (or HURIRO_ADMIN_PASSWORD) or register via apps/platform before signing into apps/admin'
				)
			}
		}

		await sql`
			INSERT INTO instance_settings (key, value) VALUES ('instance_admin_user_id', to_jsonb(${userId}::text))
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
		`
		await sql`
			INSERT INTO platform_admins (user_id, role, granted_reason, revoked_at, revoked_by)
			VALUES (${userId}, ${role}, 'bootstrapped via huriro create-admin CLI', NULL, NULL)
			ON CONFLICT (user_id) DO UPDATE
			SET role = EXCLUDED.role,
				granted_reason = EXCLUDED.granted_reason,
				revoked_at = NULL,
				revoked_by = NULL,
				updated_at = now()
		`
		await sql`
			UPDATE huriro_bootstrap
			SET value = '"consumed"'::jsonb
			WHERE key = 'admin_bootstrap_token_hash'
		`
		console.log(
			`instance admin (${role}): ${userId} <${email}>${password !== undefined ? ' (password set)' : ''}`
		)
	} finally {
		await sql.end()
	}
}

export async function adminBootstrapTokenCmd(): Promise<void> {
	const env = await loadEnv()
	const sql = postgres(env.databaseAdminUrl, { max: 1 })
	try {
		const { token } = await rotateAdminBootstrapToken(sql)
		const adminUrl = (env.HURIRO_ADMIN_ORIGIN ?? 'http://localhost:3300').replace(/\/+$/, '')
		console.log(
			[
				'Huriro Cloud Admin first-run bootstrap URL:',
				`  ${adminUrl}`,
				'',
				'ONE-TIME ADMIN BOOTSTRAP TOKEN (shown once; only its sha256 is stored):',
				`  ${token}`
			].join('\n')
		)
	} catch (err) {
		if (err instanceof AdminBootstrapError && err.code === 'already_configured') {
			console.error(err.message)
			process.exit(1)
		}
		throw err
	} finally {
		await sql.end()
	}
}

export async function setupTokenCmd(): Promise<void> {
	const env = await loadEnv()
	const sql = postgres(env.databaseAdminUrl, { max: 1 })
	try {
		const { token } = await rotateBootstrapSetupToken(sql)
		console.log(
			[
				'First-run setup URL:',
				`  ${env.HURIRO_URL}/setup`,
				'',
				'ONE-TIME SETUP TOKEN (shown once; only its sha256 is stored):',
				`  ${token}`
			].join('\n')
		)
	} catch (err) {
		if (err instanceof SetupError && err.code === 'already_configured') {
			console.error(err.message)
			process.exit(1)
		}
		throw err
	} finally {
		await sql.end()
	}
}

export async function backup(args: string[]): Promise<void> {
	const outDir = flag(args, '--out') ?? 'backups'
	const env = await loadEnv()
	await mkdir(outDir, { recursive: true })
	const stamp = new Date().toISOString().replace(/[:.]/g, '-')
	const file = `${outDir}/huriro-${stamp}.dump`

	const sourcePool = postgres(env.databaseAdminUrl, { max: 1 })
	let sentinelCounts: Record<string, number> = {}
	try {
		sentinelCounts = await collectSentinelCounts(sourcePool)
	} finally {
		await sourcePool.end()
	}

	// --format=custom restores selectively + compresses; --no-owner keeps
	// restores portable across role names (§19.3).
	const proc = Bun.spawn(
		['pg_dump', '--format=custom', '--compress=6', '--no-owner', '--file', file, env.databaseAdminUrl],
		{ stdout: 'inherit', stderr: 'inherit' }
	)
	const code = await proc.exited
	if (code !== 0) {
		console.error(`pg_dump failed (exit ${code})`)
		process.exit(code)
	}
	const manifest = {
		file,
		at: stamp,
		format: 'custom',
		secretKeyFingerprint: fingerprintSecretKey(env.secretKey),
		sentinelCounts
	}
	await Bun.write(`${file}.manifest.json`, JSON.stringify(manifest, null, 2))
	console.log(`backup: ${file}`)

	if (args.includes('--verify')) {
		// Restore into a scratch DB — a backup that can't restore isn't a backup.
		const scratch = `huriro_verify_${Date.now()}`
		const admin = postgres(env.databaseAdminUrl, { max: 1 })
		try {
			await admin.unsafe(`CREATE DATABASE ${scratch}`)
			const u = new URL(env.databaseAdminUrl)
			const scratchUrl = `${u.protocol}//${u.username}:${u.password}@${u.host}/${scratch}`
			const rp = Bun.spawn(['pg_restore', '--no-owner', '--dbname', scratchUrl, file], {
				stdout: 'inherit',
				stderr: 'inherit'
			})
			if ((await rp.exited) !== 0) throw new Error('pg_restore failed')
			const s = postgres(scratchUrl, { max: 1 })
			try {
				const restoredCounts = await collectSentinelCounts(s)
				for (const table of SENTINEL_TABLES) {
					const expected = sentinelCounts[table] ?? 0
					const actual = restoredCounts[table] ?? 0
					if (actual !== expected) {
						throw new Error(`verify mismatch on ${table}: expected ${expected}, restored ${actual}`)
					}
				}
				console.log(
					`verify: restored into ${scratch} (${restoredCounts['workspaces']} workspaces, ${restoredCounts['tasks']} tasks, ${restoredCounts['doc_pages']} docs)`
				)
			} finally {
				await s.end()
			}
		} finally {
			await admin.unsafe(`DROP DATABASE IF EXISTS ${scratch}`).catch(() => {})
			await admin.end()
		}
	}
}

export async function restore(args: string[]): Promise<void> {
	const file = args.find((a) => !a.startsWith('--'))
	if (!file) {
		console.error('usage: huriro restore <file.dump> [--yes] [--ignore-key-mismatch]')
		process.exit(1)
	}
	if (!args.includes('--yes')) {
		console.error(`This restores over the database in DATABASE_ADMIN_URL. Re-run with --yes to proceed.`)
		process.exit(1)
	}
	const env = await loadEnv()
	const manifestFile = Bun.file(`${file}.manifest.json`)
	if (await manifestFile.exists()) {
		const manifest = (await manifestFile.json()) as { secretKeyFingerprint?: string | null }
		const currentFp = fingerprintSecretKey(env.secretKey)
		if (
			manifest.secretKeyFingerprint &&
			currentFp !== manifest.secretKeyFingerprint &&
			!args.includes('--ignore-key-mismatch')
		) {
			console.error(
				`Secret key mismatch: backup expects HURIRO_SECRET_KEY fingerprint ${manifest.secretKeyFingerprint}, current is ${currentFp ?? 'unset'} (§19.5 key escrow). Pass --ignore-key-mismatch to override.`
			)
			process.exit(1)
		}
	}
	const proc = Bun.spawn(
		['pg_restore', '--clean', '--if-exists', '--no-owner', '--dbname', env.databaseAdminUrl, file],
		{
			stdout: 'inherit',
			stderr: 'inherit'
		}
	)
	const code = await proc.exited
	if (code !== 0) {
		console.error(`pg_restore failed (exit ${code})`)
		process.exit(code)
	}
	console.log('restore complete — run `huriro doctor` to verify')
}

export async function health(): Promise<void> {
	const env = await loadEnv()
	const sql = postgres(env.databaseUrl, { max: 1, connect_timeout: 5 })
	try {
		await sql`SELECT 1`
		process.exit(0)
	} catch {
		process.exit(1)
	}
}

/**
 * Dead-letter browser + replay (§5.5): the operator surface for outbox events
 * that exhausted their retry budget. `list` shows payload metadata + error;
 * `show` the full payload; `replay` re-arms rows so the drain picks them up
 * again with a fresh attempt budget. No silent drops, no silent revivals —
 * every replay is an explicit operator action.
 */
export async function deadLettersCmd(args: string[]): Promise<void> {
	const env = await loadEnv()
	const sql = postgres(env.databaseAdminUrl, { max: 1 })
	try {
		const [sub, ...rest] = args
		if (sub === 'replay') {
			const all = rest.includes('--all')
			const id = rest.find((a) => !a.startsWith('--'))
			if (!all && !id) {
				console.error('usage: huriro dead-letters replay <id> | --all')
				process.exit(1)
			}
			const n = id ? await replayDeadLetterEvents(sql, [id]) : await replayDeadLetterEvents(sql)
			console.log(n === 0 ? 'no dead-lettered rows matched' : `replayed ${n} dead-lettered event(s)`)
			return
		}
		if (sub === 'show') {
			const id = rest.find((a) => !a.startsWith('--'))
			if (!id) {
				console.error('usage: huriro dead-letters show <id>')
				process.exit(1)
			}
			const [row] = await sql<
				{
					id: string
					workspaceId: string | null
					eventType: string
					payload: unknown
					attempts: number
					lastError: string | null
					createdAt: Date
					deadLetteredAt: Date
				}[]
			>`
				SELECT id, workspace_id AS "workspaceId", event_type AS "eventType", payload,
					attempts, last_error AS "lastError", created_at AS "createdAt", dead_lettered_at AS "deadLetteredAt"
				FROM outbox
				WHERE id = ${id} AND dead_lettered_at IS NOT NULL
			`
			if (!row) {
				console.error(`no dead-lettered outbox row with id ${id}`)
				process.exit(1)
			}
			console.log(JSON.stringify(row, null, 2))
			return
		}
		// default: list
		const limit = Number.parseInt(flag(args, '--limit') ?? '50', 10)
		const rows = await sql<
			{
				id: string
				workspaceId: string | null
				eventType: string
				attempts: number
				lastError: string | null
				deadLetteredAt: Date
			}[]
		>`
			SELECT id, workspace_id AS "workspaceId", event_type AS "eventType",
				attempts, last_error AS "lastError", dead_lettered_at AS "deadLetteredAt"
			FROM outbox
			WHERE dead_lettered_at IS NOT NULL
			ORDER BY dead_lettered_at DESC
			LIMIT ${Number.isFinite(limit) ? limit : 50}
		`
		if (rows.length === 0) {
			console.log('no dead-lettered outbox events')
			return
		}
		for (const r of rows) {
			const err = (r.lastError ?? '').replaceAll('\n', ' ').slice(0, 80)
			console.log(
				`${r.id}  ${r.eventType}  ws=${r.workspaceId ?? '-'}  attempts=${r.attempts}  at=${r.deadLetteredAt.toISOString()}\n  ${err}`
			)
		}
		console.log(
			`\n${rows.length} dead-lettered event(s) — inspect with \`huriro dead-letters show <id>\`, re-arm with \`huriro dead-letters replay <id>|--all\``
		)
	} finally {
		await sql.end()
	}
}

/**
 * `huriro settings` — inspect/flip instance-level settings (§19.2). Keys are
 * validated where the app semantics are enumerated; unknown keys are accepted
 * (the app ignores keys it doesn't know) so forward-compat ops scripts don't
 * break on older binaries.
 */
const VALIDATED_SETTINGS: Record<string, readonly string[]> = {
	workspace_creation: ['open', 'restricted']
}

export async function settingsCmd(args: string[]): Promise<void> {
	const [sub, key, ...rest] = args
	const env = await loadEnv()
	const sql = postgres(env.databaseAdminUrl, { max: 1 })
	try {
		if (sub === 'list' || sub === undefined) {
			const rows = await sql<{ key: string; value: unknown }[]>`
				SELECT key, value FROM instance_settings ORDER BY key
			`
			if (rows.length === 0) {
				console.log('no instance settings (setup not completed yet?)')
				return
			}
			for (const row of rows) console.log(`${row.key} = ${JSON.stringify(row.value)}`)
			return
		}
		if (sub === 'get') {
			if (!key) {
				console.error('usage: huriro settings get <key>')
				process.exit(1)
			}
			const [row] = await sql<{ value: unknown }[]>`
				SELECT value FROM instance_settings WHERE key = ${key}
			`
			if (!row) {
				console.error(`setting "${key}" is not set`)
				process.exit(1)
			}
			console.log(JSON.stringify(row.value))
			return
		}
		if (sub === 'set') {
			const value = rest.join(' ')
			if (!key || !value) {
				console.error('usage: huriro settings set <key> <value>')
				process.exit(1)
			}
			const allowed = VALIDATED_SETTINGS[key]
			if (allowed && !allowed.includes(value)) {
				console.error(`invalid value for ${key}: "${value}" — expected one of: ${allowed.join(', ')}`)
				process.exit(1)
			}
			await sql`
				INSERT INTO instance_settings (key, value) VALUES (${key}, to_jsonb(${value}::text))
				ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
			`
			if (key === 'workspace_creation') {
				console.log(
					value === 'restricted'
						? 'workspace_creation = restricted — only the instance admin may create workspaces'
						: 'workspace_creation = open — any authenticated user may create workspaces'
				)
			} else {
				console.log(`${key} = ${JSON.stringify(value)}`)
			}
			return
		}
		console.error('usage: huriro settings [list] | get <key> | set <key> <value>')
		process.exit(1)
	} finally {
		await sql.end()
	}
}

export async function billingCmd(args: string[]): Promise<void> {
	const [sub, ...rest] = args
	if (sub !== 'reconcile') {
		console.error('usage: huriro billing reconcile --tx-ref <ref>')
		process.exit(1)
	}
	const txRef = flag(rest, '--tx-ref')
	if (!txRef) {
		console.error('usage: huriro billing reconcile --tx-ref <ref>')
		process.exit(1)
	}
	const env = await loadEnv()
	const app = createAppPool(env.databaseUrl, { max: 2 })
	try {
		const res = await reconcileFlutterwaveTxRefManual(app, txRef, {
			mode: env.HURIRO_MODE,
			flutterwaveApiUrl: env.FLUTTERWAVE_API_URL,
			flutterwaveSecretKey: env.flutterwaveSecretKey,
			workspacePriceUsdCents: env.BILLING_WORKSPACE_PRICE_USD_CENTS,
			workspaceAnnualUsdCents: env.BILLING_WORKSPACE_ANNUAL_USD_CENTS,
			businessPriceUsdCents: env.BILLING_BUSINESS_PRICE_USD_CENTS,
			businessAnnualUsdCents: env.BILLING_BUSINESS_ANNUAL_USD_CENTS,
			voiceAddonUsdCents: env.BILLING_VOICE_ADDON_USD_CENTS,
			voiceAnnualUsdCents: env.BILLING_VOICE_ANNUAL_USD_CENTS,
			voiceIncludedMinutes: env.BILLING_VOICE_INCLUDED_MINUTES,
			videoAddonUsdCents: env.BILLING_VIDEO_ADDON_USD_CENTS,
			videoAnnualUsdCents: env.BILLING_VIDEO_ANNUAL_USD_CENTS,
			videoIncludedMinutes: env.BILLING_VIDEO_INCLUDED_MINUTES,
			topupPackUsdCents: env.BILLING_TOPUP_PACK_USD_CENTS,
			topupPackMinutes: env.BILLING_TOPUP_PACK_MINUTES,
			aiStarterUsdCents: env.BILLING_AI_STARTER_USD_CENTS,
			aiStarterAnnualUsdCents: env.BILLING_AI_STARTER_ANNUAL_USD_CENTS,
			aiStarterCredits: env.BILLING_AI_STARTER_CREDITS,
			aiProUsdCents: env.BILLING_AI_PRO_USD_CENTS,
			aiProAnnualUsdCents: env.BILLING_AI_PRO_ANNUAL_USD_CENTS,
			aiProCredits: env.BILLING_AI_PRO_CREDITS,
			aiTopupUsdCents: env.BILLING_AI_TOPUP_USD_CENTS,
			aiTopupCredits: env.BILLING_AI_TOPUP_CREDITS
		})
		console.log(JSON.stringify(res, null, 2))
	} finally {
		await app.end()
	}
}

function flag(args: string[], name: string): string | undefined {
	const i = args.indexOf(name)
	return i >= 0 ? args[i + 1] : undefined
}
