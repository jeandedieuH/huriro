/**
 * Database hardening invariants discovered in the production-readiness audit:
 *   - every tenant table has a NOT NULL workspace_id + cascading FK to workspaces
 *   - every tenant policy scopes to app.workspace_id (no unconditional policies)
 *   - composite ON DELETE SET NULL FKs name only the nullable link column
 *   - every table with updated_at has the set_updated_at trigger
 *   - SECURITY DEFINER functions pin pg_temp and are never PUBLIC-executable
 *   - narrow/append-only grants survive future migrations' default privileges
 *   - deleting referenced parents no longer fails on NOT NULL workspace_id
 */
import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { getTestDb, type TestDb } from './db'
import { aCycle, aNotification, anTask, aProject, seedTwoTenants } from './factories'
import { INSTANCE_RLS_TABLES, SYSTEM_TABLES, TENANT_TABLES } from './rls'

setDefaultTimeout(120_000)

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

describe('database hardening invariants', () => {
	test('every tenant table has NOT NULL workspace_id with cascading FK to workspaces', async () => {
		if (!db) return
		const rows = await db.owner<{ tableName: string; notNull: boolean; hasCascade: boolean }[]>`
			SELECT
				c.relname AS "tableName",
				a.attnotnull AS "notNull",
				EXISTS (
					SELECT 1
					FROM pg_constraint k
					WHERE k.conrelid = c.oid
						AND k.contype = 'f'
						AND k.confrelid = 'workspaces'::regclass
						AND k.confkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'workspaces'::regclass AND attname = 'id' AND NOT attisdropped)]
						AND k.conkey = ARRAY[a.attnum]
						AND k.confdeltype = 'c'
				) AS "hasCascade"
			FROM pg_class c
			JOIN pg_namespace n ON n.oid = c.relnamespace
			LEFT JOIN pg_attribute a
				ON a.attrelid = c.oid AND a.attname = 'workspace_id' AND a.attnum > 0 AND NOT a.attisdropped
			WHERE n.nspname = 'public' AND c.relkind = 'r'
		`
		const byName = new Map(rows.map((r) => [r.tableName, r]))
		for (const table of TENANT_TABLES) {
			const row = byName.get(table)
			expect(row, `missing tenant table ${table}`).toBeDefined()
			expect(row!.notNull, `${table}.workspace_id must be NOT NULL`).toBe(true)
			expect(row!.hasCascade, `${table} lacks ON DELETE CASCADE FK to workspaces`).toBe(true)
		}
	})

	test('tenant policies scope to app.workspace_id and none are unconditionally permissive', async () => {
		if (!db) return
		const tenant = new Set<string>(TENANT_TABLES)
		const rows = await db.owner<
			{ tableName: string; policyName: string; qual: string | null; withCheck: string | null }[]
		>`
			SELECT tablename AS "tableName", policyname AS "policyName", qual, with_check AS "withCheck"
			FROM pg_policies WHERE schemaname = 'public'
		`
		for (const table of TENANT_TABLES) {
			const policies = rows.filter((r) => r.tableName === table)
			expect(policies.length, `no policy on ${table}`).toBeGreaterThan(0)
			for (const p of policies) {
				const expr = `${p.qual ?? ''} ${p.withCheck ?? ''}`
				expect(expr, `${table}.${p.policyName} does not reference app.workspace_id`).toContain(
					'app.workspace_id'
				)
				expect(p.qual, `${table}.${p.policyName} USING(true)`).not.toBe('true')
				expect(p.withCheck, `${table}.${p.policyName} WITH CHECK(true)`).not.toBe('true')
			}
		}
		// Sanity: non-tenant classifications stay disjoint from tenant tables.
		for (const table of [...SYSTEM_TABLES, ...INSTANCE_RLS_TABLES]) {
			expect(tenant.has(table), `${table} classified in multiple lists`).toBe(false)
		}
	})

	test('composite ON DELETE SET NULL FKs name only the nullable column (never workspace_id)', async () => {
		if (!db) return
		const rows = await db.owner<{ tableName: string; constraintName: string }[]>`
			SELECT k.conrelid::regclass::text AS "tableName", k.conname AS "constraintName"
			FROM pg_constraint k
			WHERE k.contype = 'f'
				AND k.confdeltype = 'n'
				AND array_length(k.conkey, 1) > 1
				AND (
					k.confdelsetcols IS NULL
					OR EXISTS (
						SELECT 1
						FROM unnest(k.confdelsetcols) AS c(attnum)
						JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = c.attnum
						WHERE a.attname = 'workspace_id'
					)
				)
			ORDER BY 1, 2
		`
		expect(rows.map((r) => `${r.tableName}.${r.constraintName}`)).toEqual([])
	})

	test('deleting a referenced parent nulls only the optional link and preserves the tenant row', async () => {
		if (!db) return
		const { wsA, userA } = await seedTwoTenants(db.owner)
		const proj = await aProject(db.owner, { workspaceId: wsA.id, createdBy: userA.id })
		const cycleId = await aCycle(db.owner, { workspaceId: wsA.id, projectId: proj.id })
		const parent = await anTask(db.owner, {
			workspaceId: wsA.id,
			projectId: proj.id,
			statusId: proj.statusIds['Todo']!,
			creatorId: userA.id
		})
		const child = await anTask(db.owner, {
			workspaceId: wsA.id,
			projectId: proj.id,
			statusId: proj.statusIds['Todo']!,
			creatorId: userA.id
		})
		await db.owner`
			UPDATE tasks SET parent_id = ${parent.id}, cycle_id = ${cycleId}
			WHERE workspace_id = ${wsA.id} AND id = ${child.id}
		`

		await db.owner`DELETE FROM tasks WHERE workspace_id = ${wsA.id} AND id = ${parent.id}`
		const [afterParent] = await db.owner<
			{ workspaceId: string; projectId: string; parentId: string | null; cycleId: string | null }[]
		>`
			SELECT workspace_id AS "workspaceId", project_id AS "projectId",
				parent_id AS "parentId", cycle_id AS "cycleId"
			FROM tasks WHERE workspace_id = ${wsA.id} AND id = ${child.id}
		`
		expect(afterParent).toMatchObject({
			workspaceId: wsA.id,
			projectId: proj.id,
			parentId: null,
			cycleId
		})

		await db.owner`DELETE FROM cycles WHERE workspace_id = ${wsA.id} AND id = ${cycleId}`
		const [afterCycle] = await db.owner<{ workspaceId: string; cycleId: string | null }[]>`
			SELECT workspace_id AS "workspaceId", cycle_id AS "cycleId"
			FROM tasks WHERE workspace_id = ${wsA.id} AND id = ${child.id}
		`
		expect(afterCycle).toEqual({ workspaceId: wsA.id, cycleId: null })

		const notificationId = await aNotification(db.owner, {
			workspaceId: wsA.id,
			recipientUserId: userA.id,
			entityType: 'task',
			entityId: child.id
		})
		const [log] = await db.owner<{ id: string }[]>`
			INSERT INTO notification_delivery_log (workspace_id, notification_id, user_id, channel, status)
			VALUES (${wsA.id}, ${notificationId}, ${userA.id}, 'in_app', 'sent')
			RETURNING id
		`
		await db.owner`DELETE FROM notifications WHERE workspace_id = ${wsA.id} AND id = ${notificationId}`
		const [afterNotif] = await db.owner<{ workspaceId: string; notificationId: string | null }[]>`
			SELECT workspace_id AS "workspaceId", notification_id AS "notificationId"
			FROM notification_delivery_log WHERE workspace_id = ${wsA.id} AND id = ${log!.id}
		`
		expect(afterNotif).toEqual({ workspaceId: wsA.id, notificationId: null })
	})

	test('every table with updated_at has an enabled set_updated_at trigger', async () => {
		if (!db) return
		const rows = await db.owner<{ tableName: string }[]>`
			SELECT c.relname AS "tableName"
			FROM pg_class c
			JOIN pg_namespace n ON n.oid = c.relnamespace
			JOIN pg_attribute a
				ON a.attrelid = c.oid AND a.attname = 'updated_at' AND a.attnum > 0 AND NOT a.attisdropped
			WHERE n.nspname = 'public' AND c.relkind = 'r'
				AND NOT EXISTS (
					SELECT 1
					FROM pg_trigger t
					JOIN pg_proc p ON p.oid = t.tgfoid
					WHERE t.tgrelid = c.oid
						AND NOT t.tgisinternal
						AND t.tgenabled <> 'D'
						AND p.proname = 'set_updated_at'
				)
			ORDER BY 1
		`
		expect(rows.map((r) => r.tableName)).toEqual([])
	})

	test('SECURITY DEFINER functions pin pg_temp and are not executable by PUBLIC', async () => {
		if (!db) return
		const rows = await db.owner<{ proname: string; proconfig: string[] | null; publicExec: boolean }[]>`
			SELECT
				p.proname,
				p.proconfig,
				has_function_privilege('public', p.oid, 'EXECUTE') AS "publicExec"
			FROM pg_proc p
			JOIN pg_namespace n ON n.oid = p.pronamespace
			WHERE n.nspname IN ('public', 'auth') AND p.prosecdef
		`
		expect(rows.length).toBeGreaterThan(0)
		for (const row of rows) {
			expect(
				row.proconfig?.some((c) => /^search_path=/i.test(c) && c.includes('pg_temp')) ?? false,
				`${row.proname} lacks a pinned pg_temp-inclusive search_path`
			).toBe(true)
			expect(row.publicExec, `${row.proname} is executable by PUBLIC`).toBe(false)
		}
	})

	test('least-privilege grants: append-only, select-only, revoke-only and admin-only tables', async () => {
		if (!db) return
		const rows = await db.owner<{ tableName: string; privilege: string }[]>`
			SELECT table_name AS "tableName", privilege_type AS "privilege"
			FROM information_schema.role_table_grants
			WHERE table_schema = 'public' AND grantee = 'huriro_app'
		`
		const grants = new Map<string, Set<string>>()
		for (const r of rows) {
			let set = grants.get(r.tableName)
			if (!set) {
				set = new Set()
				grants.set(r.tableName, set)
			}
			set.add(r.privilege)
		}
		const privs = (t: string) => [...(grants.get(t) ?? [])].sort()

		const appendOnly = [
			'audit_log',
			'change_log',
			'agent_tool_calls',
			'ai_runs',
			'meeting_usage_ledger',
			'billing_payment_audit',
			'ai_credit_ledger',
			'notification_delivery_log'
		]
		for (const table of appendOnly) {
			expect(privs(table), `${table} must be SELECT+INSERT only`).toEqual(['INSERT', 'SELECT'])
		}

		const selectOnly = ['ai_cloud_chat_models', 'embedding_models', 'schema_migrations']
		for (const table of selectOnly) {
			expect(privs(table), `${table} must be SELECT only for huriro_app`).toEqual(['SELECT'])
		}

		const noDelete = [
			'users',
			'workspaces',
			'files',
			'workspace_seq',
			'agent_api_keys',
			'agent_undo_log',
			'scim_tokens',
			'github_webhook_events',
			'billing_webhook_events',
			'stream_webhook_events'
		]
		for (const table of noDelete) {
			expect(grants.get(table)?.has('DELETE') ?? false, `${table} must not grant DELETE`).toBe(false)
		}

		for (const table of ['platform_admins', 'platform_admin_step_ups', 'platform_admin_invites']) {
			expect(privs(table), `${table} must be revoked from huriro_app`).toEqual([])
		}

		// huriro_auth (identity boundary) must have zero grants on tenant tables.
		const authRows = await db.owner<{ tableName: string }[]>`
			SELECT DISTINCT table_name AS "tableName"
			FROM information_schema.role_table_grants
			WHERE table_schema = 'public' AND grantee = 'huriro_auth'
		`
		expect(authRows.map((r) => r.tableName)).toEqual(['users'])
	})
})
