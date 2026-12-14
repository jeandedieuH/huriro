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

	const createHandle = (pendingApplied: typeof applied, pendingBodies: string[]) => {
		const fn = async (strings: TemplateStringsArray, ...values: unknown[]) => {
			const query = strings.join(' ? ').replace(/\s+/g, ' ').trim()
			if (query.startsWith('SELECT pg_advisory_lock') || query.startsWith('SELECT pg_advisory_unlock')) {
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
				unsafeCalls.push(body)
				if (/RAISE_TEST_ERROR/i.test(body)) {
					throw new Error('simulated mid-migration SQL failure')
				}
				pendingBodies.push(body)
				return []
			}
		})
	}

	const root = Object.assign(createHandle(applied, executedBodies), {
		begin: async <T>(cb: (tx: Sql) => Promise<T>): Promise<T> => {
			beginCalls.push(1)
			const stagingApplied = [...applied]
			const stagingBodies = [...executedBodies]
			const tx = createHandle(stagingApplied, stagingBodies)
			const result = await cb(tx as unknown as Sql)
			// Commit staged changes only if callback succeeded (rollback on throw).
			applied.splice(0, applied.length, ...stagingApplied)
			executedBodies.splice(0, executedBodies.length, ...stagingBodies)
			return result
		}
	})

	return {
		sql: root as unknown as Sql,
		applied,
		executedBodies,
		beginCalls,
		unsafeCalls,
		setFailInsert: (v: boolean) => {
			shouldFailInsert = v
		}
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
})
