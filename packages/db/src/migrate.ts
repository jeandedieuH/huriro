/**
 * Migration runner (§8.8, §19.2).
 *
 * - Hand-written SQL files in migrations/NNNN_name.sql — expand-phase only.
 * - Applied inside a Postgres advisory lock so concurrent boots can't double-apply.
 * - Each migration runs in its own transaction unless the file carries a
 *   `-- no-transaction` marker (only for CONCURRENTLY index builds, §8.8).
 * - Applied files are checksum-pinned (sha256): editing an applied migration
 *   fails loudly instead of drifting silently.
 * - The server refuses to boot against a schema NEWER than itself (§19.2).
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Sql } from './client'

const LOCK_ID = 727_272 // arbitrary but fixed: `SELECT pg_advisory_lock(727272)`

export interface AppliedMigration {
	readonly version: number
	readonly name: string
}

const FILE_RE = /^(\d{4})_[a-z0-9_]+\.sql$/

/**
 * One-off checksum compatibility for migrations that had non-semantic
 * wrapper cleanup after being released. 0041 originally contained redundant
 * top-level `BEGIN;`/`COMMIT;` statements inside the runner's transaction
 * wrapper (emitting PG 25001/25P01 warnings). Existing DBs that already
 * applied the pre-fix file carry this exact sha256.
 */
const HISTORICAL_CHECKSUM_ALIASES: ReadonlyMap<number, ReadonlySet<string>> = new Map([
	[41, new Set(['de08964e1b961335c6b639486c2d5ca011127f24539a65ad4627e91504da0095'])]
])

const TOP_LEVEL_TX_RE =
	/^(BEGIN|START\s+TRANSACTION|COMMIT|END(?:\s+(?:WORK|TRANSACTION))?(?:\s+AND\s+(?:NO\s+)?CHAIN)?$|ROLLBACK(?!\s+TO\b)|ABORT)\b/i

/**
 * Strip PostgreSQL comments, quoted identifiers/strings, and `$tag$...$tag$`
 * dollar-quoted blocks so only top-level SQL statements remain.
 */
function stripNonTopLevelSql(sql: string): string {
	let out = ''
	let i = 0
	const n = sql.length

	while (i < n) {
		const ch = sql[i] ?? ''
		const next = sql[i + 1]

		// Line comment: -- ... \n
		if (ch === '-' && next === '-') {
			while (i < n && sql[i] !== '\n') i += 1
			out += ' '
			continue
		}

		// Nested block comment: /* ... */
		if (ch === '/' && next === '*') {
			let depth = 1
			i += 2
			while (i < n && depth > 0) {
				if (sql[i] === '/' && sql[i + 1] === '*') {
					depth += 1
					i += 2
				} else if (sql[i] === '*' && sql[i + 1] === '/') {
					depth -= 1
					i += 2
				} else {
					i += 1
				}
			}
			out += ' '
			continue
		}

		// Escape string literal: E'...' or e'...'
		if ((ch === 'E' || ch === 'e') && next === "'") {
			i += 2
			while (i < n) {
				if (sql[i] === '\\') {
					i += 2
					continue
				}
				if (sql[i] === "'" && sql[i + 1] === "'") {
					i += 2
					continue
				}
				if (sql[i] === "'") {
					i += 1
					break
				}
				i += 1
			}
			out += " '' "
			continue
		}

		// Standard single-quoted string literal
		if (ch === "'") {
			i += 1
			while (i < n) {
				if (sql[i] === "'" && sql[i + 1] === "'") {
					i += 2
					continue
				}
				if (sql[i] === "'") {
					i += 1
					break
				}
				i += 1
			}
			out += " '' "
			continue
		}

		// Double-quoted identifier
		if (ch === '"') {
			i += 1
			while (i < n) {
				if (sql[i] === '"' && sql[i + 1] === '"') {
					i += 2
					continue
				}
				if (sql[i] === '"') {
					i += 1
					break
				}
				i += 1
			}
			out += ' "" '
			continue
		}

		// Dollar-quoted block (DO $$ ... $$, functions, etc.)
		if (ch === '$') {
			const match = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i))
			if (match) {
				const tag = match[0]
				const end = sql.indexOf(tag, i + tag.length)
				i = end === -1 ? n : end + tag.length
				out += ' $$ '
				continue
			}
		}

		out += ch
		i += 1
	}

	return out
}

/**
 * Return the first top-level transaction-control statement (`BEGIN`, `COMMIT`,
 * `START TRANSACTION`, `ROLLBACK`, `END`, `ABORT`) outside PL/pgSQL dollar-quoted
 * bodies, comments, and string literals, or `null` if clean.
 */
export function findTopLevelTransactionControl(sql: string): string | null {
	const stripped = stripNonTopLevelSql(sql)
	for (const segment of stripped.split(';')) {
		const stmt = segment.replace(/\s+/g, ' ').trim()
		if (stmt && TOP_LEVEL_TX_RE.test(stmt)) {
			return stmt.slice(0, 60)
		}
	}
	return null
}

/**
 * Canonical migrations dir — resolved from this file so callers work from any
 * cwd. Handles both running from source (`packages/db/src`) and from the
 * bundled server entry (`apps/server/dist`), where `import.meta.dir` is the
 * output folder instead of the package source folder.
 */
function resolveMigrationsDir(): string {
	const sourceDir = join(import.meta.dir, '..', 'migrations')
	const bundledDir = join(import.meta.dir, '..', '..', '..', 'packages', 'db', 'migrations')
	return existsSync(sourceDir) ? sourceDir : existsSync(bundledDir) ? bundledDir : sourceDir
}

export const migrationsDir = resolveMigrationsDir()

export function listMigrationFiles(dir: string): { version: number; name: string; path: string }[] {
	return readdirSync(dir)
		.filter((f) => FILE_RE.test(f))
		.map((f) => {
			// FILE_RE.test() above guarantees the match; index access needs a guard.
			const m = FILE_RE.exec(f)
			const version = m?.[1] ? Number.parseInt(m[1], 10) : 0
			return { version, name: f, path: join(dir, f) }
		})
		.sort((a, b) => a.version - b.version)
}

function checksum(sql: string): string {
	return createHash('sha256').update(sql).digest('hex')
}

function isUndefinedTableError(err: unknown): boolean {
	const code = (err as { readonly code?: unknown } | null | undefined)?.code
	if (code === '42P01') return true
	return err instanceof Error && /relation ["']?schema_migrations["']? does not exist/i.test(err.message)
}

/**
 * Reject duplicate or non-contiguous migration numbers within the provided
 * directory. (A directory containing a single migration — e.g. the rollback
 * probe in tests — is valid; production dirs start at 0001.)
 */
function assertMigrationSequence(files: readonly { version: number; name: string }[]): void {
	const seen = new Map<number, string>()
	let previous: number | null = null
	for (const file of files) {
		if (file.version < 1) {
			throw new Error(`Invalid migration version in ${file.name}`)
		}
		const duplicate = seen.get(file.version)
		if (duplicate) {
			throw new Error(
				`Duplicate migration version ${String(file.version).padStart(4, '0')}: ${duplicate} and ${file.name}`
			)
		}
		seen.set(file.version, file.name)
		if (previous !== null && file.version !== previous + 1) {
			throw new Error(
				`Migration sequence gap: expected ${String(previous + 1).padStart(4, '0')} after ` +
					`${String(previous).padStart(4, '0')}, found ${file.name}`
			)
		}
		previous = file.version
	}
}

/**
 * Apply pending migrations. Returns the migrations applied in this run.
 * Throws on checksum drift, gaps/duplicates in sequence, or a DB newer than the code.
 */
export async function migrate(sql: Sql, dir: string): Promise<AppliedMigration[]> {
	const files = listMigrationFiles(dir)
	if (files.length === 0) return []
	assertMigrationSequence(files)

	// Session-level advisory locks are bound to ONE backend connection. A pool
	// query can land on connection A for pg_advisory_lock and connection B for
	// pg_advisory_unlock, leaking the lock for the life of the pooled session.
	// Reserve a dedicated connection for the whole migration run.
	const conn = await sql.reserve()
	try {
		// Serialize all migrators on one advisory lock; released on session end or unlock.
		await conn`SELECT pg_advisory_lock(${LOCK_ID})`
		const applied = await conn<{ version: number; name: string; checksum: string }[]>`
			SELECT version, name, checksum FROM schema_migrations ORDER BY version
		`.catch(async (err: unknown) => {
			// schema_migrations doesn't exist until 0001 runs — that's the signal to apply all.
			if (isUndefinedTableError(err)) return []
			throw err
		})

		const appliedByVersion = new Map(applied.map((a) => [a.version, a]))

		// Refuse silent downgrade: DB must never be ahead of the code (§19.2).
		const dbMax = applied.at(-1)?.version ?? 0
		const codeMax = files.at(-1)?.version ?? 0
		if (dbMax > codeMax) {
			throw new Error(
				`Database is at migration ${dbMax} but this build only knows ${codeMax}. ` +
					'Upgrade the server instead of downgrading the schema.'
			)
		}

		const done: AppliedMigration[] = []
		for (const file of files) {
			const recorded = appliedByVersion.get(file.version)
			const body = readFileSync(file.path, 'utf8')
			const fileChecksum = checksum(body)
			if (recorded) {
				const isKnownHistorical =
					HISTORICAL_CHECKSUM_ALIASES.get(file.version)?.has(recorded.checksum) ?? false
				if (recorded.checksum !== fileChecksum && !isKnownHistorical) {
					throw new Error(
						`Migration ${file.name} was modified after being applied ` +
							`(recorded ${recorded.checksum.slice(0, 12)}…, file ${fileChecksum.slice(0, 12)}…). ` +
							'Migrations are immutable — write a new one.'
					)
				}
				continue
			}

			const noTxn = /^\s*--\s*no-transaction\b/im.test(body)
			if (noTxn) {
				// Justified only for CONCURRENTLY index builds (§8.8): the file runs
				// unwrapped, then bookkeeping lands in its own transaction.
				await conn.unsafe(body)
				await conn`
					INSERT INTO schema_migrations (version, name, checksum)
					VALUES (${file.version}, ${file.name}, ${fileChecksum})
				`
			} else {
				const txControl = findTopLevelTransactionControl(body)
				if (txControl) {
					throw new Error(
						`Migration ${file.name} contains top-level transaction control ("${txControl}") without a \`-- no-transaction\` marker. ` +
							'Remove explicit BEGIN/COMMIT so the migration runner owns the transaction boundary, or add `-- no-transaction` if required.'
					)
				}
				// ReservedSql has no .begin() helper — drive the transaction
				// explicitly on the same pinned connection as the advisory lock.
				await conn.unsafe('BEGIN')
				try {
					await conn.unsafe(body)
					await conn`
						INSERT INTO schema_migrations (version, name, checksum)
						VALUES (${file.version}, ${file.name}, ${fileChecksum})
					`
					await conn.unsafe('COMMIT')
				} catch (err) {
					await conn.unsafe('ROLLBACK').catch(() => {})
					throw err
				}
			}
			done.push({ version: file.version, name: file.name })
		}
		return done
	} finally {
		await conn`SELECT pg_advisory_unlock(${LOCK_ID})`.catch(() => {})
		conn.release()
	}
}

/** Pending migrations relative to the recorded state — `doctor` uses this. */
export async function pendingMigrations(sql: Sql, dir: string): Promise<AppliedMigration[]> {
	const files = listMigrationFiles(dir)
	const applied = await sql<{ version: number }[]>`
		SELECT version FROM schema_migrations
	`.catch((err: unknown) => {
		if (isUndefinedTableError(err)) return [] as { version: number }[]
		throw err
	})
	const done = new Set(applied.map((a) => a.version))
	return files.filter((f) => !done.has(f.version)).map(({ version, name }) => ({ version, name }))
}
