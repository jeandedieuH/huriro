/**
 * Board → entity reference reconciliation (W3 §8).
 *
 * Whiteboard `entity_card` elements intentionally store only `{entityType, entityId}`.
 * This module derives the graph edges from the collaborative board document on every
 * server-side persistence pass, so links appear when the first card for an entity is
 * created and disappear when the last card is removed — regardless of which collab
 * client made the edit.
 */
import type { EntityType } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { listBoardElements } from '@huriro/whiteboard'
import type * as Y from 'yjs'
import { deleteEntityLink, insertEntityLink, listEntityLinksBySource } from '../../api/entity-links'

const LINKABLE_CARD_TYPES = new Set<EntityType>(['issue', 'doc_page', 'mail_conversation', 'chat_message'])

function keyOf(entityType: string, entityId: string): string {
	return `${entityType}:${entityId}`
}

/** Existence-check ids in their owning tables. Visibility is deliberately not part of
 * this write-side check: the edge records a relationship, while every read projection
 * (cards endpoint, graph links, peeks) still filters per viewer. */
async function listExistingTargetIds(
	tx: Queryable,
	workspaceId: string,
	entityType: EntityType,
	ids: readonly string[]
): Promise<readonly string[]> {
	if (ids.length === 0) return []
	if (entityType === 'issue') {
		const rows = await tx<{ id: string }[]>`
			SELECT id FROM issues
			WHERE workspace_id = ${workspaceId} AND id = ANY(${[...ids]}::uuid[]) AND deleted_at IS NULL
		`
		return rows.map((r) => r.id)
	}
	if (entityType === 'doc_page') {
		const rows = await tx<{ id: string }[]>`
			SELECT id FROM doc_pages
			WHERE workspace_id = ${workspaceId} AND id = ANY(${[...ids]}::uuid[]) AND archived_at IS NULL
		`
		return rows.map((r) => r.id)
	}
	if (entityType === 'mail_conversation') {
		const rows = await tx<{ id: string }[]>`
			SELECT id FROM mail_conversations
			WHERE workspace_id = ${workspaceId} AND id = ANY(${[...ids]}::uuid[])
		`
		return rows.map((r) => r.id)
	}
	if (entityType === 'chat_message') {
		const rows = await tx<{ id: string }[]>`
			SELECT id FROM chat_messages
			WHERE workspace_id = ${workspaceId} AND id = ANY(${[...ids]}::uuid[]) AND deleted_at IS NULL
		`
		return rows.map((r) => r.id)
	}
	return []
}

export function collectBoardEntityRefs(
	ydoc: Y.Doc
): { readonly entityType: EntityType; readonly entityId: string }[] {
	const seen = new Set<string>()
	const refs: { entityType: EntityType; entityId: string }[] = []
	for (const el of listBoardElements(ydoc)) {
		if (el.type !== 'entity_card') continue
		if (!LINKABLE_CARD_TYPES.has(el.entityType as EntityType)) continue
		const entityType = el.entityType as EntityType
		const key = keyOf(entityType, el.entityId)
		if (seen.has(key)) continue
		seen.add(key)
		refs.push({ entityType, entityId: el.entityId })
	}
	return refs
}

/** Reconcile outgoing `references` edges for a whiteboard page with its live card set. */
export async function reconcileBoardEntityLinks(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly pageId: string
		readonly ydoc: Y.Doc
		readonly actorId: string | null
	}
): Promise<void> {
	const refs = collectBoardEntityRefs(args.ydoc)
	const desired = new Map<string, { readonly targetType: EntityType; readonly targetId: string }>()
	const idsByType = new Map<EntityType, Set<string>>()
	for (const ref of refs) {
		if (ref.entityType === 'doc_page' && ref.entityId === args.pageId) continue
		const list = idsByType.get(ref.entityType) ?? new Set<string>()
		list.add(ref.entityId)
		idsByType.set(ref.entityType, list)
	}

	for (const [entityType, ids] of idsByType) {
		const existing = await listExistingTargetIds(tx, args.workspaceId, entityType, [...ids])
		for (const id of existing) {
			desired.set(keyOf(entityType, id), { targetType: entityType, targetId: id })
		}
	}

	const existingLinks = await listEntityLinksBySource(tx, {
		workspaceId: args.workspaceId,
		sourceType: 'doc_page',
		sourceId: args.pageId,
		relationKind: 'references'
	})

	const alreadyDesired = new Set<string>()
	for (const link of existingLinks) {
		const key = keyOf(link.targetType, link.targetId)
		// Only card-capable edge types are owned by this reconciliation pass;
		// unrelated manually-created references stay untouched.
		if (!LINKABLE_CARD_TYPES.has(link.targetType)) continue
		if (!desired.has(key)) {
			await deleteEntityLink(tx, {
				workspaceId: args.workspaceId,
				linkId: link.id,
				actorId: args.actorId
			})
		} else {
			alreadyDesired.add(key)
		}
	}

	for (const [key, target] of desired) {
		if (alreadyDesired.has(key)) continue
		await insertEntityLink(tx, {
			workspaceId: args.workspaceId,
			sourceType: 'doc_page',
			sourceId: args.pageId,
			targetType: target.targetType,
			targetId: target.targetId,
			relationKind: 'references',
			createdBy: args.actorId,
			actorId: args.actorId
		})
	}
}
