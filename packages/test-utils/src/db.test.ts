import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { getTestDb, type TestDb } from './db'

setDefaultTimeout(120_000)

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

describe('test database harness', () => {
	test('app pool runs as huriro_app through startup role instead of role mutation', async () => {
		if (!db) return
		const [row] = await db.app<{ currentUser: string; sessionUser: string }[]>`
			SELECT current_user AS "currentUser", session_user AS "sessionUser"
		`
		// PostgreSQL roles are cluster-global. Starting owner connections with
		// role=huriro_app preserves production-like permission and FORCE-RLS checks
		// without overwriting the shared huriro_app password on dev clusters.
		if (!row) throw new Error('expected current/session user row')
		expect(row.currentUser).toBe('huriro_app')
		expect(row.sessionUser).not.toBe('huriro_app')
	})
})
