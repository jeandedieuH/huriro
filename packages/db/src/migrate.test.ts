import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Sql } from './client'
import { findTopLevelTransactionControl, listMigrationFiles, migrate, migrationsDir } from './migrate'

function createTransactionalMockSql(
	initialApplied: { version: number; name: string; checksum: string }[] = []
) {
	const applied = [...initialApplied]
	const executedBodies: string[] = []
	const beginCalls: number[] = []
	const unsafeCalls: string[] = []
	let shouldFailInsert = false
	let reserveCalls = 0
	let releaseCalls = 0
	let lockCalls = 0
	let unlockCalls = 0

	const createHandle = (pendingApplied: typeof applied, pendingBodies: string[]) => {
		let txSnapshot: { applied: typeof applied; bodies: string[] } | null = null

		const fn = async (strings: TemplateStringsArray, ...values: unknown[]) => {
			const query = strings.join(' ? ').replace(/\s+/g, ' ').trim()
			if (query.startsWith('SELECT pg_advisory_lock')) {
				lockCalls += 1
				return []
			}
			if (query.startsWith('SELECT pg_advisory_unlock')) {
				unlockCalls += 1
				return []
			}
			if (query.includes('FROM schema_migrations ORDER BY version')) {
				return [...pendingApplied]
			}
			if (query.startsWith('INSERT INTO schema_migrations')) {
				if (shouldFailInsert) throw new Error('simulated schema_migrations insert failure')
				pendingApplied.push({
					version: Number(values[0]),
					name: String(values[1]),
					checksum: String(values[2])
				})
				return []
			}
			return []
		}

		return Object.assign(fn, {
			unsafe: async (body: string) => {
				const trimmed = body.trim().toUpperCase()
				if (trimmed === 'BEGIN') {
					txSnapshot = { applied: [...pendingApplied], bodies: [...pendingBodies] }
					return []
				}
				if (trimmed === 'COMMIT') {
					txSnapshot = null
					return []
				}
				if (trimmed === 'ROLLBACK') {
					if (txSnapshot) {
						pendingApplied.splice(0, pendingApplied.length, ...txSnapshot.applied)
						pendingBodies.splice(0, pendingBodies.length, ...txSnapshot.bodies)
						txSnapshot = null
					}
					return []
				}
				unsafeCalls.push(body)
				if (/RAISE_TEST_ERROR/i.test(body)) {
					throw new Error('simulated mid-migration SQL failure')
				}
				pendingBodies.push(body)
				return []
			}
		})
	}

	const begin = async <T>(_cb: (tx: Sql) => Promise<T>): Promise<T> => {
		beginCalls.push(1)
		throw new Error('migrate must not call sql.begin() — it uses a reserved connection')
	}

	const root = Object.assign(createHandle(applied, executedBodies), {
		begin,
		reserve: async () => {
			reserveCalls += 1
			return reserved
		}
	}) as unknown as Sql

	const reserved = Object.assign(createHandle(applied, executedBodies), {
		begin,
		release: () => {
			releaseCalls += 1
		}
	}) as unknown as Sql

	return {
		sql: root,
		applied,
		executedBodies,
		beginCalls,
		unsafeCalls,
		setFailInsert: (v: boolean) => {
			shouldFailInsert = v
		},
		stats: () => ({ reserveCalls, releaseCalls, lockCalls, unlockCalls })
	}
}

describe('findTopLevelTransactionControl', () => {
	test('detects top-level transaction control statements', () => {
		expect(findTopLevelTransactionControl('BEGIN;\nCREATE TABLE t (id int);\nCOMMIT;')).toBe('BEGIN')
		expect(findTopLevelTransactionControl('CREATE TABLE t (id int);\nCOMMIT;')).toBe('COMMIT')
		expect(findTopLevelTransactionControl('START TRANSACTION;\nSELECT 1;')).toBe('START TRANSACTION')
		expect(findTopLevelTransactionControl('BEGIN TRANSACTION;\nSELECT 1;')).toBe('BEGIN TRANSACTION')
		expect(findTopLevelTransactionControl('SELECT 1;\nEND TRANSACTION;')).toBe('END TRANSACTION')
		expect(findTopLevelTransactionControl('SELECT 1;\nROLLBACK;')).toBe('ROLLBACK')
		expect(findTopLevelTransactionControl('SELECT 1;\nABORT;')).toBe('ABORT')
	})

	test('ignores PL/pgSQL dollar-quoted blocks, comments, strings, and quoted identifiers', () => {
		const sql = `
			-- BEGIN; COMMIT;
			/* nested /* BEGIN; */ COMMIT; */
			SELECT 'BEGIN; COMMIT; ROLLBACK;', E'it\\'s BEGIN;', "BEGIN";
			SAVEPOINT sp1;
			ROLLBACK TO SAVEPOINT sp1;
			DO $$
			BEGIN
				PERFORM 1;
			END
			$$;
			CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $fn$
			BEGIN
				RETURN;
			END;
			$fn$;
		`
		expect(findTopLevelTransactionControl(sql)).toBeNull()
	})
})

describe('repository migration files', () => {
	test('no wrapped migration contains top-level BEGIN/COMMIT/ROLLBACK', () => {
		const files = listMigrationFiles(migrationsDir)
		expect(files.length).toBeGreaterThanOrEqual(43)
		for (const file of files) {
			const body = readFileSync(file.path, 'utf8')
			const noTxn = /^\s*--\s*no-transaction\b/im.test(body)
			if (!noTxn) {
				expect(findTopLevelTransactionControl(body)).toBeNull()
			}
		}
	})
})

describe('migrate runner transaction boundaries & checksum compatibility', () => {
	const tempDirs: string[] = []

	afterEach(() => {
		for (const dir of tempDirs.splice(0)) {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	function makeDir(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-migrate-test-'))
		tempDirs.push(dir)
		for (const [name, content] of Object.entries(files)) {
			writeFileSync(join(dir, name), content, 'utf8')
		}
		return dir
	}

	test('rejects migrations with top-level BEGIN/COMMIT before opening a transaction', async () => {
		const dir = makeDir({
			'0001_bad.sql': 'BEGIN;\nCREATE TABLE t (id int);\nCOMMIT;\n'
		})
		const mock = createTransactionalMockSql()
		await expect(migrate(mock.sql, dir)).rejects.toThrow(/top-level transaction control/i)
		expect(mock.beginCalls.length).toBe(0)
		expect(mock.unsafeCalls.length).toBe(0)
		expect(mock.applied.length).toBe(0)
	})

	test('allows -- no-transaction migrations to run unwrapped', async () => {
		const dir = makeDir({
			'0001_concurrent.sql': '-- no-transaction\nCREATE INDEX CONCURRENTLY idx_t ON t(id);\n'
		})
		const mock = createTransactionalMockSql()
		const done = await migrate(mock.sql, dir)
		expect(done).toEqual([{ version: 1, name: '0001_concurrent.sql' }])
		expect(mock.beginCalls.length).toBe(0)
		expect(mock.unsafeCalls.length).toBe(1)
	})

	test('rolls back cleanly when a migration fails mid-run', async () => {
		const dir = makeDir({
			'0001_ok.sql': 'CREATE TABLE ok_table (id int);\n',
			'0002_fail.sql': 'CREATE TABLE partial_table (id int);\nRAISE_TEST_ERROR;\n'
		})
		const mock = createTransactionalMockSql()
		await expect(migrate(mock.sql, dir)).rejects.toThrow(/simulated mid-migration SQL failure/)
		// 0001 committed in its own tx; 0002 rolled back completely.
		expect(mock.applied.map((a) => a.version)).toEqual([1])
		expect(mock.executedBodies.length).toBe(1)
	})

	test('accepts historical pre-fix 0041 checksum while still rejecting tampered checksums', async () => {
		const current0041 = readFileSync(join(migrationsDir, '0041_tasks_rename_issues_to_tasks.sql'), 'utf8')
		const preFix0041 = current0041
			.replace(
				'-- Only safe if no rows use the new values yet.\n\n-- ---------- 1. Tables ----------',
				'-- Only safe if no rows use the new values yet.\n\nBEGIN;\n\n-- ---------- 1. Tables ----------'
			)
			.replace(/END\n\$\$;\n$/, () => 'END\n$$;\n\nCOMMIT;\n')
		const preFixChecksum = createHash('sha256').update(preFix0041).digest('hex')
		expect(preFixChecksum).toBe('de08964e1b961335c6b639486c2d5ca011127f24539a65ad4627e91504da0095')

		const dir = makeDir({
			'0041_tasks_rename_issues_to_tasks.sql': current0041
		})
		const mockHistorical = createTransactionalMockSql([
			{ version: 41, name: '0041_tasks_rename_issues_to_tasks.sql', checksum: preFixChecksum }
		])
		await expect(migrate(mockHistorical.sql, dir)).resolves.toEqual([])

		const mockTampered = createTransactionalMockSql([
			{ version: 41, name: '0041_tasks_rename_issues_to_tasks.sql', checksum: 'f'.repeat(64) }
		])
		await expect(migrate(mockTampered.sql, dir)).rejects.toThrow(/modified after being applied/i)
	})

	test('holds the advisory lock on a reserved connection and always releases it', async () => {
		const dir = makeDir({
			'0001_ok.sql': 'CREATE TABLE ok_table (id int);\n',
			'0002_fail.sql': 'CREATE TABLE partial_table (id int);\nRAISE_TEST_ERROR;\n'
		})
		const failed = createTransactionalMockSql()
		await expect(migrate(failed.sql, dir)).rejects.toThrow()
		expect(failed.stats()).toEqual({ reserveCalls: 1, releaseCalls: 1, lockCalls: 1, unlockCalls: 1 })

		const okDir = makeDir({ '0001_ok.sql': 'CREATE TABLE ok_table (id int);\n' })
		const ok = createTransactionalMockSql()
		await migrate(ok.sql, okDir)
		expect(ok.stats()).toEqual({ reserveCalls: 1, releaseCalls: 1, lockCalls: 1, unlockCalls: 1 })
	})

	test('rejects duplicate migration versions and sequence gaps', async () => {
		const duplicateDir = makeDir({
			'0001_a.sql': 'SELECT 1;\n',
			'0001_b.sql': 'SELECT 2;\n'
		})
		await expect(migrate(createTransactionalMockSql().sql, duplicateDir)).rejects.toThrow(
			/duplicate migration version/i
		)

		const gapDir = makeDir({
			'0001_a.sql': 'SELECT 1;\n',
			'0003_c.sql': 'SELECT 3;\n'
		})
		await expect(migrate(createTransactionalMockSql().sql, gapDir)).rejects.toThrow(/migration sequence gap/i)
	})
})
