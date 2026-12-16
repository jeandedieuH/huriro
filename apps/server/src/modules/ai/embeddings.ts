/**
 * Embedding pipeline (§11.1): search_documents → ~1.5k-char chunks →
 * chunk_embeddings, keyed by content_hash so unchanged chunks skip
 * re-embedding. Runs as an outbox consumer in the worker drain — two-phase:
 * diff inside the tenant tx, provider call outside it, write-back in a fresh
 * tx (no network inside a DB lock).
 */
import { createHash } from 'node:crypto'
import type { Sql } from '@huriro/db'
import { withSystem, withWorkspace } from '@huriro/db'
import { HttpError } from '../../api/error'
import { loadCloudAiConfig } from './cloud-config'
import { hasActiveCloudAiAccess } from './credits'
import type { GatewayDeps } from './gateway'
import { embed } from './gateway'
import {
	deleteEntityChunks,
	getAiFlags,
	getChunkHashes,
	getDefaultEmbeddingProvider,
	getEmbeddingModel,
	upsertChunks
} from './repo'

const CHUNK_CHARS = 1500
const CHUNK_OVERLAP = 150
const MAX_CHUNKS_PER_DOC = 64

export function chunkText(title: string, body: string): readonly string[] {
	const full = `${title}\n\n${body}`.trim()
	if (full.length === 0) return []
	const chunks: string[] = []
	for (let start = 0; start < full.length && chunks.length < MAX_CHUNKS_PER_DOC; ) {
		chunks.push(full.slice(start, start + CHUNK_CHARS))
		start += CHUNK_CHARS - CHUNK_OVERLAP
	}
	return chunks
}

function hash(text: string): string {
	return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 32)
}

interface EmbeddingEvent {
	readonly workspaceId: string | null
	readonly eventType: string
	readonly payload: Record<string, unknown>
}

const DELETED_RE = /\.deleted\.v1$/
const UPSERTED_RE = /\.(created|updated)\.v1$/
const EMBEDDED_TYPES = new Set(['task', 'doc_page'])

function entityFrom(event: EmbeddingEvent): { entityType: string; entityId: string } | null {
	const p = event.payload
	if (event.eventType.startsWith('tasks.task.')) {
		const id = typeof p['taskId'] === 'string' ? p['taskId'] : null
		return id ? { entityType: 'task', entityId: id } : null
	}
	if (event.eventType.startsWith('docs.page.')) {
		const id = typeof p['pageId'] === 'string' ? p['pageId'] : null
		return id ? { entityType: 'doc_page', entityId: id } : null
	}
	return null
}

/**
 * Called from drainOutboxOnce for every outbox row (after search indexing).
 * Returns true when the event was handled (or correctly ignored); throws are
 * the drain's retry signal, same contract as other consumers.
 */
export async function processEmbeddingOutboxEvent(
	app: Sql,
	event: EmbeddingEvent,
	deps: GatewayDeps
): Promise<boolean> {
	if (!event.workspaceId) return false
	const entity = entityFrom(event)
	if (!entity || !EMBEDDED_TYPES.has(entity.entityType)) return false
	if (!DELETED_RE.test(event.eventType) && !UPSERTED_RE.test(event.eventType)) return false

	// Cloud config is instance-level: resolve before opening the tenant tx so
	// no nested pool connection is held while the tenant transaction is open.
	const cloudEmbeddingModelId =
		deps.mode === 'cloud' ? (await loadCloudAiConfig(deps)).activeEmbeddingModelId : null

	// Phase 1 (inside tenant tx): flags + provider + content diff.
	const plan = await withWorkspace(app, { workspaceId: event.workspaceId }, async (tx) => {
		const flags = await getAiFlags(tx, event.workspaceId as string)
		if (!flags.aiEnabled) return null
		let provider: Awaited<ReturnType<typeof getDefaultEmbeddingProvider>> = null
		let modelId: string | null = null
		if (deps.mode === 'cloud') {
			const hasAccess = await hasActiveCloudAiAccess(tx, event.workspaceId as string)
			if (!hasAccess) return null
			modelId = cloudEmbeddingModelId
		} else {
			provider = await getDefaultEmbeddingProvider(tx, event.workspaceId as string)
			modelId = provider?.embeddingModel ?? null
		}
		if (!modelId) return null

		if (DELETED_RE.test(event.eventType)) {
			await deleteEntityChunks(tx, event.workspaceId as string, entity.entityType, entity.entityId)
			return null
		}

		const [doc] = await tx<{ title: string; body: string }[]>`
			SELECT title, body FROM search_documents
			WHERE workspace_id = ${event.workspaceId}
				AND entity_type = ${entity.entityType}
				AND entity_id = ${entity.entityId}
		`
		if (!doc) {
			await deleteEntityChunks(tx, event.workspaceId as string, entity.entityType, entity.entityId)
			return null
		}

		const texts = chunkText(doc.title, doc.body)
		const existing = await getChunkHashes(
			tx,
			event.workspaceId as string,
			entity.entityType,
			entity.entityId,
			modelId
		)
		const wanted = texts.map((text, i) => ({ chunkIx: i, text, contentHash: hash(text) }))
		const dirty = wanted.filter((w) => existing.get(w.chunkIx) !== w.contentHash)
		// Whole-doc replace when any chunk changed or count differs — keeps
		// chunk_ix alignment simple at v1 scale.
		if (dirty.length === 0 && existing.size === wanted.length) return null
		return { provider, modelId, texts: wanted.map((w) => w.text), wanted }
	})
	if (!plan) return true

	const model = await withWorkspace(app, { workspaceId: event.workspaceId }, (tx) =>
		getEmbeddingModel(tx, plan.modelId)
	)
	if (!model) return true

	// Phase 2 (outside tx): provider call.
	const vectors = await embed(deps, event.workspaceId, null, plan.provider, plan.texts, model.id)

	// Phase 3 (fresh tenant tx): write-back.
	await withWorkspace(app, { workspaceId: event.workspaceId }, (tx) =>
		upsertChunks(tx, event.workspaceId as string, {
			entityType: entity.entityType,
			entityId: entity.entityId,
			modelId: model.id,
			chunks: plan.wanted.map((w, i) => ({
				chunkIx: w.chunkIx,
				contentHash: w.contentHash,
				embedding: vectors[i] ?? []
			}))
		})
	)
	return true
}

// ---------- Embedding model switch backfill (ADR-0043) ----------

const BACKFILL_MAX_ATTEMPTS = 5

export interface EmbeddingBackfillItemRow {
	readonly switchId: string
	readonly workspaceId: string
	readonly fromModelId: string
	readonly toModelId: string
	readonly attempts: number
}

/**
 * Re-embed every document in one workspace under the target embedding model.
 * Short tenant transactions only — provider calls run outside DB transactions.
 */
async function backfillWorkspaceEmbeddings(
	app: Sql,
	item: EmbeddingBackfillItemRow,
	deps: GatewayDeps
): Promise<void> {
	const docs = await withWorkspace(
		app,
		{ workspaceId: item.workspaceId },
		(tx) =>
			tx<{ entityType: string; entityId: string; title: string; body: string }[]>`
			SELECT
				entity_type AS "entityType",
				entity_id AS "entityId",
				title,
				body
			FROM search_documents
			WHERE workspace_id = ${item.workspaceId}
			ORDER BY entity_type, entity_id
		`
	)

	for (const doc of docs) {
		const texts = chunkText(doc.title, doc.body)
		if (texts.length === 0) continue
		const wanted = texts.map((text, i) => ({ chunkIx: i, text, contentHash: hash(text) }))
		const dirty = await withWorkspace(app, { workspaceId: item.workspaceId }, async (tx) => {
			const existing = await getChunkHashes(
				tx,
				item.workspaceId,
				doc.entityType,
				doc.entityId,
				item.toModelId
			)
			return wanted.some((w) => existing.get(w.chunkIx) !== w.contentHash) || existing.size !== wanted.length
		})
		if (!dirty) continue

		const vectors = await embed(
			deps,
			item.workspaceId,
			null,
			null,
			wanted.map((w) => w.text),
			item.toModelId
		)
		await withWorkspace(app, { workspaceId: item.workspaceId }, (tx) =>
			upsertChunks(tx, item.workspaceId, {
				entityType: doc.entityType,
				entityId: doc.entityId,
				modelId: item.toModelId,
				chunks: wanted.map((w, i) => ({
					chunkIx: w.chunkIx,
					contentHash: w.contentHash,
					embedding: vectors[i] ?? []
				}))
			})
		)
	}
}

async function switchStatus(app: Sql, switchId: string): Promise<string | null> {
	return withSystem(app, async (tx) => {
		const [row] = await tx<{ status: string }[]>`
			SELECT status FROM ai_embedding_switches WHERE id = ${switchId}::uuid
		`
		return row?.status ?? null
	})
}

async function markBackfillCancelled(app: Sql, item: EmbeddingBackfillItemRow): Promise<void> {
	await withSystem(app, async (tx) => {
		await tx`
			UPDATE ai_embedding_backfill_items
			SET status = 'cancelled', updated_at = now()
			WHERE switch_id = ${item.switchId}::uuid
				AND workspace_id = ${item.workspaceId}::uuid
				AND status IN ('pending', 'in_progress')
		`
	})
}

/**
 * Worker sweep: claim due backfill items for the running embedding switch and
 * re-embed each workspace under the target model. On success the workspace cuts
 * over atomically (delete old-model chunks + pending state override, mark item
 * complete, finalize the switch when no work remains). Failures use capped
 * exponential backoff; after 5 attempts the item is marked failed and the
 * workspace stays on its previous search model (visible in /ai/models).
 */
export async function runEmbeddingBackfillOnce(
	app: Sql,
	deps: GatewayDeps,
	opts?: { readonly maxItems?: number }
): Promise<{ processed: number; completed: number; failed: number; skipped: number }> {
	const maxItems = Math.max(1, Math.min(opts?.maxItems ?? 5, 50))
	const claimed = await withSystem(
		app,
		(tx) =>
			tx<EmbeddingBackfillItemRow[]>`
			WITH due AS (
				SELECT i.switch_id, i.workspace_id
				FROM ai_embedding_backfill_items i
				JOIN ai_embedding_switches s ON s.id = i.switch_id
				WHERE i.status = 'pending' AND s.status = 'running' AND i.next_attempt_at <= now()
				ORDER BY i.next_attempt_at ASC, i.created_at ASC
				LIMIT ${maxItems}
				FOR UPDATE OF i SKIP LOCKED
			), upd AS (
				UPDATE ai_embedding_backfill_items i
				SET status = 'in_progress', updated_at = now()
				FROM due
				WHERE i.switch_id = due.switch_id AND i.workspace_id = due.workspace_id
				RETURNING
					i.switch_id AS "switchId",
					i.workspace_id AS "workspaceId",
					i.from_model_id AS "fromModelId",
					i.to_model_id AS "toModelId",
					i.attempts
			)
			SELECT * FROM upd
		`
	)

	let completed = 0
	let failed = 0
	let skipped = 0

	for (const item of claimed) {
		if ((await switchStatus(app, item.switchId)) !== 'running') {
			await markBackfillCancelled(app, item)
			skipped += 1
			continue
		}

		try {
			await backfillWorkspaceEmbeddings(app, item, deps)
			const cutOver = await withWorkspace(app, { workspaceId: item.workspaceId }, async (tx) => {
				const [sw] = await tx<{ status: string }[]>`
					SELECT status FROM ai_embedding_switches WHERE id = ${item.switchId}::uuid FOR SHARE
				`
				if (sw?.status !== 'running') return false
				// Cutover: drop every non-target model's chunks (the previous model and
				// any intermediate superseded-switch chunks) so only the live model remains.
				await tx`
					DELETE FROM chunk_embeddings
					WHERE workspace_id = ${item.workspaceId}
						AND model_id <> ${item.toModelId}
				`
				await tx`
					DELETE FROM ai_workspace_embedding_state
					WHERE workspace_id = ${item.workspaceId}
				`
				await tx`
					UPDATE ai_embedding_backfill_items
					SET status = 'complete', last_error = NULL, updated_at = now()
					WHERE switch_id = ${item.switchId}::uuid AND workspace_id = ${item.workspaceId}::uuid
				`
				await tx`
					UPDATE ai_embedding_switches s
					SET status = 'complete', completed_at = now()
					WHERE s.id = ${item.switchId}::uuid
						AND s.status = 'running'
						AND NOT EXISTS (
							SELECT 1 FROM ai_embedding_backfill_items i
							WHERE i.switch_id = s.id AND i.status IN ('pending', 'in_progress')
						)
				`
				return true
			})
			if (cutOver) {
				completed += 1
			} else {
				await markBackfillCancelled(app, item)
				skipped += 1
			}
		} catch (err) {
			const code = err instanceof HttpError ? err.code : ''
			const message = err instanceof Error ? err.message.slice(0, 300) : 'Embedding backfill failed'
			const terminal = await withSystem(app, async (tx) => {
				const [sw] = await tx<{ status: string }[]>`
					SELECT status FROM ai_embedding_switches WHERE id = ${item.switchId}::uuid
				`
				if (sw?.status !== 'running') {
					await tx`
						UPDATE ai_embedding_backfill_items
						SET status = 'cancelled', updated_at = now()
						WHERE switch_id = ${item.switchId}::uuid
							AND workspace_id = ${item.workspaceId}::uuid
							AND status IN ('pending', 'in_progress')
					`
					return false
				}
				if (code === 'ai_unavailable') {
					// Kill switch: defer without burning an attempt.
					await tx`
						UPDATE ai_embedding_backfill_items
						SET status = 'pending',
							next_attempt_at = now() + interval '30 seconds',
							updated_at = now()
						WHERE switch_id = ${item.switchId}::uuid AND workspace_id = ${item.workspaceId}::uuid
					`
					return false
				}
				const attempts = item.attempts + 1
				if (attempts >= BACKFILL_MAX_ATTEMPTS) {
					await tx`
						UPDATE ai_embedding_backfill_items
						SET status = 'failed', attempts = ${attempts}, last_error = ${message},
							updated_at = now()
						WHERE switch_id = ${item.switchId}::uuid AND workspace_id = ${item.workspaceId}::uuid
					`
					return true
				}
				const backoffSeconds = Math.min(1800, 30 * 2 ** (attempts - 1))
				await tx`
					UPDATE ai_embedding_backfill_items
					SET status = 'pending',
						attempts = ${attempts},
						last_error = ${message},
						next_attempt_at = now() + (${backoffSeconds} || ' seconds')::interval,
						updated_at = now()
					WHERE switch_id = ${item.switchId}::uuid AND workspace_id = ${item.workspaceId}::uuid
				`
				return false
			})
			if (terminal) failed += 1
			else skipped += 1
		}
	}

	return { processed: claimed.length, completed, failed, skipped }
}
