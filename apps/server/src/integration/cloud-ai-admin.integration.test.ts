/**
 * Cloud AI management SQL surface (ADR-0043): admin model catalog, runtime
 * settings, embedding registry lifecycle and activation/backfill queueing.
 * Every mutation runs inside a transaction that rolls back at the end so the
 * shared test database keeps the seeded catalog untouched.
 */
import { beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { type Queryable, withPlatformAdmin } from '@huriro/db'
import { aUser, aWorkspace, getTestDb, type TestDb } from '@huriro/test-utils'
import { runEmbeddingBackfillOnce } from '../modules/ai'

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

const ROLLBACK = '__rollback_cloud_ai_admin__'

async function inRollback<T>(userId: string, fn: (tx: Queryable) => Promise<T>): Promise<T> {
	if (!db) throw new Error('test db unavailable')
	let result: T | undefined
	try {
		await withPlatformAdmin(db.app, { adminUserId: userId, requestId: 'req_ai_admin_test' }, async (tx) => {
			result = await fn(tx)
			throw new Error(ROLLBACK)
		})
	} catch (err) {
		if (!(err instanceof Error) || err.message !== ROLLBACK) throw err
	}
	if (result === undefined) throw new Error('rollback helper produced no result')
	return result
}

describe('cloud AI management admin functions', () => {
	test('catalog, settings, embedding lifecycle and activation roll back cleanly', async () => {
		if (!db) return
		const tag = randomUUID().slice(0, 8)
		const admin = await aUser(db.owner, {
			email: `ai-admin-${tag}@test.huriro.xyz`,
			displayName: `AI Admin ${tag}`
		})
		const workspace = await aWorkspace(db.owner, {
			slug: `ai-ws-${tag}`,
			name: `AI Workspace ${tag}`
		})
		await db.owner`
			INSERT INTO platform_admins (user_id, role)
			VALUES (${admin.id}::uuid, 'super_admin')
		`
		const zeroVec = `[${Array.from({ length: 1536 }, () => '0').join(',')}]`
		await db.owner`
			INSERT INTO chunk_embeddings (
				workspace_id, entity_type, entity_id, chunk_ix, content_hash, model_id, embedding
			) VALUES (
				${workspace.id}::uuid, 'task', ${randomUUID()}::uuid, 0, 'hash-1',
				'openai/text-embedding-3-small', ${zeroVec}::halfvec
			)
		`
		await db.owner`
			INSERT INTO ai_runs (
				workspace_id, run_type, model, model_tier, tokens_in, tokens_out,
				latency_ms, outcome, credits_charged, provider_cost_usd_micros, prompt_trace
			) VALUES (
				${workspace.id}::uuid, 'chat', 'anthropic/claude-sonnet-4.5', 'balanced',
				10, 5, 42, 'ok', 7, 4000, '{"secret":"SHOULD_NOT_LEAK"}'::jsonb
			)
		`

		const outcome = await inRollback(admin.id, async (tx) => {
			const [modelsRow] = await tx<
				{
					data: {
						chatModels: unknown[]
						embeddingModels: { id: string; isActive: boolean; hasHnswIndex: boolean; chunkCount: number }[]
						activeEmbeddingModelId: string | null
					}
				}[]
			>`
				SELECT admin_list_ai_models() AS data
			`
			const models = modelsRow!.data
			expect(models.chatModels).toHaveLength(3)
			expect(models.activeEmbeddingModelId).toBe('openai/text-embedding-3-small')
			const openai = models.embeddingModels.find((m) => m.id === 'openai/text-embedding-3-small')
			expect(openai?.isActive).toBe(true)
			expect(openai?.hasHnswIndex).toBe(true)
			expect(openai?.chunkCount).toBeGreaterThanOrEqual(1)

			// Last-active-tier guard + successful edit
			const deactivateFast = await tx<{ data: { ok: boolean } }[]>`
				SELECT admin_update_ai_chat_model('fast', 'google/gemini-2.5-flash', 'Fast', 'Quick', 400, false) AS data
			`
			expect(deactivateFast[0]?.data.ok).toBe(true)
			const deactivateBalanced = await tx<{ data: { ok: boolean } }[]>`
				SELECT admin_update_ai_chat_model('balanced', 'anthropic/claude-sonnet-4.5', 'Balanced', 'Bal', 2500, false) AS data
			`
			expect(deactivateBalanced[0]?.data.ok).toBe(true)
			const deactivateLast = await tx<{ data: { ok: boolean; code?: string } }[]>`
				SELECT admin_update_ai_chat_model('deep', 'anthropic/claude-opus-4.5', 'Deep', 'Deep', 8000, false) AS data
			`
			expect(deactivateLast[0]?.data.ok).toBe(false)
			expect(deactivateLast[0]?.data.code).toBe('last_active_tier')

			// Runtime settings override + readback
			const setKill = await tx<{ data: { ok: boolean } }[]>`
				SELECT admin_set_ai_setting('ai_kill_switch', 'true'::jsonb) AS data
			`
			expect(setKill[0]?.data.ok).toBe(true)
			const invalidSetting = await tx<{ data: { ok: boolean } }[]>`
				SELECT admin_set_ai_setting('ai_default_model_tier', '"nope"'::jsonb) AS data
			`
			expect(invalidSetting[0]?.data.ok).toBe(false)
			const [settingsRow] = await tx<{ value: unknown }[]>`
				SELECT value FROM admin_get_ai_settings() WHERE key = 'ai_kill_switch'
			`
			expect(settingsRow?.value).toBe(true)
			const resetKill = await tx<{ data: { ok: boolean; after: unknown } }[]>`
				SELECT admin_set_ai_setting('ai_kill_switch', NULL::jsonb) AS data
			`
			expect(resetKill[0]?.data.ok).toBe(true)
			expect(resetKill[0]?.data.after).toBeNull()

			// Embedding row lifecycle
			const created = await tx<{ data: { ok: boolean } }[]>`
				SELECT admin_create_ai_embedding_model('acme/test-embed', 'acme', 1024) AS data
			`
			expect(created[0]?.data.ok).toBe(true)
			const duplicate = await tx<{ data: { ok: boolean; code?: string } }[]>`
				SELECT admin_create_ai_embedding_model('acme/test-embed', 'acme', 1024) AS data
			`
			expect(duplicate[0]?.data.ok).toBe(false)
			expect(duplicate[0]?.data.code).toBe('already_exists')

			// Active row: dimensions locked + delete blocked
			const lockedDims = await tx<{ data: { ok: boolean; code?: string } }[]>`
				SELECT admin_update_ai_embedding_model('openai/text-embedding-3-small', 'openai', 1024) AS data
			`
			expect(lockedDims[0]?.data.code).toBe('active_dimensions_locked')
			const deleteActive = await tx<{ data: { ok: boolean; code?: string } }[]>`
				SELECT admin_delete_ai_embedding_model('openai/text-embedding-3-small') AS data
			`
			expect(deleteActive[0]?.data.code).toBe('active_model')

			// Missing HNSW index blocks activation
			const noIndex = await tx<{ data: { ok: boolean; code?: string } }[]>`
				SELECT admin_activate_ai_embedding_model('acme/test-embed') AS data
			`
			expect(noIndex[0]?.data.ok).toBe(false)
			expect(noIndex[0]?.data.code).toBe('embedding_index_missing')

			// Activating the indexed 768-dim seed queues a backfill for our workspace
			const activated = await tx<{ data: { ok: boolean; queued?: number; switchId?: string } }[]>`
				SELECT admin_activate_ai_embedding_model('google/text-embedding-004') AS data
			`
			expect(activated[0]?.data.ok).toBe(true)
			expect(activated[0]?.data.queued).toBeGreaterThanOrEqual(1)
			const items = await tx<
				{ workspaceId: string; fromModelId: string; toModelId: string; status: string }[]
			>`
				SELECT workspace_id AS "workspaceId", from_model_id AS "fromModelId",
					to_model_id AS "toModelId", status
				FROM ai_embedding_backfill_items
				WHERE switch_id = ${activated[0]!.data.switchId!}::uuid
			`
			expect(items.some((i) => i.workspaceId === workspace.id)).toBe(true)
			expect(items.find((i) => i.workspaceId === workspace.id)?.toModelId).toBe('google/text-embedding-004')

			const usage = await tx<{ data: { runs30d: number } }[]>`
				SELECT admin_get_workspace_ai_usage(${workspace.id}::uuid) AS data
			`
			expect(usage[0]?.data.runs30d).toBe(1)

			// Usage summary + runs list are strictly metadata-only (never trace content)
			const [summaryRow] = await tx<{ data: { totals: { runs: number; creditsCharged: number } } }[]>`
				SELECT admin_ai_usage_summary(
					now() - interval '7 days', ${workspace.id}::uuid
				) AS data
			`
			expect(summaryRow?.data.totals.runs).toBe(1)
			expect(summaryRow?.data.totals.creditsCharged).toBe(7)
			const runRows = await tx<Record<string, unknown>[]>`
				SELECT * FROM admin_list_ai_runs(
					now() - interval '7 days', ${workspace.id}::uuid
				)
			`
			expect(runRows).toHaveLength(1)
			expect(runRows[0]).not.toHaveProperty('prompt_trace')
			expect(runRows[0]).not.toHaveProperty('promptTrace')
			expect(JSON.stringify(runRows[0])).not.toContain('SHOULD_NOT_LEAK')
			return true
		})
		expect(outcome).toBe(true)

		// Rolled back: seed state intact
		const [active] = await db.owner<{ id: string }[]>`
			SELECT id FROM embedding_models WHERE is_active = true
		`
		expect(active?.id).toBe('openai/text-embedding-3-small')

		await db.owner`DELETE FROM workspaces WHERE id = ${workspace.id}::uuid`
		await db.owner`DELETE FROM users WHERE id = ${admin.id}::uuid`
	})

	test('embedding backfill worker cuts a workspace over and cleans pending state', async () => {
		if (!db) return
		const tag = randomUUID().slice(0, 8)
		const workspace = await aWorkspace(db.owner, {
			slug: `bf-ws-${tag}`,
			name: `Backfill Workspace ${tag}`
		})
		const [sw] = await db.owner<{ id: string }[]>`
			INSERT INTO ai_embedding_switches (from_model_id, to_model_id, status)
			VALUES ('openai/text-embedding-3-small', 'google/text-embedding-004', 'running')
			RETURNING id
		`
		const switchId = sw!.id
		try {
			const zeroVec = `[${Array.from({ length: 1536 }, () => '0').join(',')}]`
			await db.owner`
				INSERT INTO chunk_embeddings (
					workspace_id, entity_type, entity_id, chunk_ix, content_hash, model_id, embedding
				) VALUES (
					${workspace.id}::uuid, 'task', ${randomUUID()}::uuid, 0, 'hash-bf',
					'openai/text-embedding-3-small', ${zeroVec}::halfvec
				)
			`
			await db.owner`
				INSERT INTO ai_workspace_embedding_state (workspace_id, search_model_id)
				VALUES (${workspace.id}::uuid, 'openai/text-embedding-3-small')
			`
			await db.owner`
				INSERT INTO ai_embedding_backfill_items (
					switch_id, workspace_id, from_model_id, to_model_id, status
				) VALUES (
					${switchId}::uuid, ${workspace.id}::uuid,
					'openai/text-embedding-3-small', 'google/text-embedding-004', 'pending'
				)
			`

			const res = await runEmbeddingBackfillOnce(db.app, {
				sql: db.app,
				rootSecret: 'r'.repeat(48),
				mode: 'cloud'
			})
			expect(res.completed).toBeGreaterThanOrEqual(1)

			const [item] = await db.owner<{ status: string }[]>`
				SELECT status FROM ai_embedding_backfill_items
				WHERE switch_id = ${switchId}::uuid AND workspace_id = ${workspace.id}::uuid
			`
			expect(item?.status).toBe('complete')
			const [switchRow] = await db.owner<{ status: string }[]>`
				SELECT status FROM ai_embedding_switches WHERE id = ${switchId}::uuid
			`
			expect(switchRow?.status).toBe('complete')
			const [state] = await db.owner<{ workspaceId: string }[]>`
				SELECT workspace_id AS "workspaceId" FROM ai_workspace_embedding_state
				WHERE workspace_id = ${workspace.id}::uuid
			`
			expect(state).toBeUndefined()
			const [chunk] = await db.owner<{ n: number }[]>`
				SELECT count(*)::int AS n FROM chunk_embeddings WHERE workspace_id = ${workspace.id}::uuid
			`
			expect(chunk?.n).toBe(0)
		} finally {
			await db.owner`DELETE FROM ai_embedding_switches WHERE id = ${switchId}::uuid`
			await db.owner`DELETE FROM ai_workspace_embedding_state WHERE workspace_id = ${workspace.id}::uuid`
			await db.owner`DELETE FROM workspaces WHERE id = ${workspace.id}::uuid`
		}
	})
})
