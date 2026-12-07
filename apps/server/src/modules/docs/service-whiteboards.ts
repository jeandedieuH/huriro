/**
 * Whiteboard-specific docs service helpers (W1 Core, whiteboard-plan §5.2):
 *   - Size (40 MB) & element-count (50k) enforcement
 *   - Whiteboard creation (`pageKind = 'whiteboard'`)
 *   - Server-side `writeBoardOps` transaction path (direct collab bridge or DB fallback)
 */
import type { BoardOp, CreateWhiteboardBody, DocPageDto } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import {
	applyBoardOps,
	BOARD_MAX_ELEMENTS,
	BOARD_SIZE_MAX_BYTES,
	BOARD_SIZE_WARN_BYTES,
	boardToSvg,
	countBoardElements,
	createEmptyBoardState,
	extractBoardText,
	getBoardElementsMap
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import { appendChange } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { log } from '../../api/observability'
import type { CollabDirectBridge } from './collab-ticket'
import { DOCS_EVENTS } from './events'
import { assertPageUnlocked, requireDocPageAccess } from './page-access'
import { auditDocsAction, emitDocsEvent, getDocPageById, getDocStateRow, saveUnfencedDocState } from './repo'
import { createDocPage } from './service'

export function assertWithinBoardLimits(
	stateBytes: Uint8Array,
	elementCount?: number,
	context?: { readonly workspaceId?: string; readonly pageId?: string }
): void {
	if (stateBytes.byteLength > BOARD_SIZE_MAX_BYTES) {
		throw new HttpError(
			413,
			'board_too_large',
			`Whiteboard exceeds maximum Yjs state size of ${BOARD_SIZE_MAX_BYTES} bytes`
		)
	}
	if (stateBytes.byteLength > BOARD_SIZE_WARN_BYTES) {
		log.warn(
			{
				...context,
				byteSize: stateBytes.byteLength,
				warnBytes: BOARD_SIZE_WARN_BYTES
			},
			'whiteboard state exceeds 10 MB warning threshold'
		)
	}
	if (elementCount !== undefined && elementCount > BOARD_MAX_ELEMENTS) {
		throw new HttpError(
			422,
			'board_element_limit',
			`Whiteboard exceeds maximum element limit of ${BOARD_MAX_ELEMENTS}`
		)
	}
}

export async function createWhiteboardPage(
	tx: Queryable,
	actor: ActorContext,
	input: CreateWhiteboardBody
): Promise<{ readonly data: DocPageDto; readonly cursor: number }> {
	return createDocPage(tx, actor, {
		...(input.id !== undefined ? { id: input.id } : {}),
		...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
		...(input.teamspaceId !== undefined ? { teamspaceId: input.teamspaceId } : {}),
		title: input.title,
		...(input.slug !== undefined ? { slug: input.slug } : {}),
		...(input.icon !== undefined ? { icon: input.icon } : {}),
		...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
		...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
		...(input.position !== undefined ? { position: input.position } : {}),
		pageKind: 'whiteboard'
	})
}

export async function writeBoardOps(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	ops: readonly BoardOp[],
	opts?: {
		readonly origin?: string | undefined
		readonly collabBridge?: CollabDirectBridge | undefined
	}
): Promise<{ readonly page: DocPageDto; readonly cursor: number; readonly appliedInDb: boolean }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	assertPageUnlocked(page)

	const origin = opts?.origin ?? `server:ops:${actor.principalId}`
	const roomLoaded = opts?.collabBridge?.isRoomLoaded?.(actor.workspaceId, page.id) ?? false
	if (roomLoaded && opts?.collabBridge?.applyYDocTransform) {
		await opts.collabBridge.applyYDocTransform(
			actor.workspaceId,
			page.id,
			origin,
			actor.userId,
			(liveDoc) => {
				applyBoardOps(liveDoc, ops, origin)
			}
		)
		const updated = (await getDocPageById(tx, actor.workspaceId, page.id, actor.userId)) ?? page
		return { page: updated, cursor: 0, appliedInDb: false }
	}

	const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state)
		applyBoardOps(ydoc, ops, origin)

		const nextState = Y.encodeStateAsUpdate(ydoc)
		const nextVector = Y.encodeStateVector(ydoc)
		const elCount = countBoardElements(ydoc)
		assertWithinBoardLimits(nextState, elCount, {
			workspaceId: actor.workspaceId,
			pageId: page.id
		})

		const extracted = extractBoardText(ydoc)
		await saveUnfencedDocState(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			state: nextState,
			stateVector: nextVector,
			byteSize: nextState.byteLength,
			plainText: extracted.plainText,
			headings: extracted.headings
		})

		await emitDocsEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'doc_page',
			aggregateId: page.id,
			eventType: DOCS_EVENTS.StateSaved,
			payload: {
				pageId: page.id,
				title: page.title,
				slug: page.slug,
				visibility: page.visibility,
				plainText: extracted.plainText,
				headings: extracted.headings,
				blocks: [],
				newMentionUserIds: [],
				newMentionHandles: [],
				actorId: actor.principalId
			}
		})

		await auditDocsAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'doc.whiteboard.ops_applied',
			targetType: 'doc_page',
			targetId: page.id,
			metadata: { opCount: ops.length, origin }
		})

		const updatedPage = (await getDocPageById(tx, actor.workspaceId, page.id, actor.userId)) ?? page
		const cursor = page.canvasChannelId
			? 0
			: await appendChange(tx, actor.workspaceId, {
					entityType: 'doc_page',
					entityId: page.id,
					action: 'upsert',
					scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
					payload: updatedPage as unknown as Record<string, unknown>,
					actorId: actor.principalId
				})

		return { page: updatedPage, cursor, appliedInDb: true }
	} finally {
		ydoc.destroy()
	}
}

/** Pure check used by orphan sync and tests: true when a board element-bound comment's target was deleted. */
export function isBoardCommentOrphaned(ydoc: Y.Doc, boardElementId: string | null | undefined): boolean {
	if (!boardElementId) return false
	return !getBoardElementsMap(ydoc).has(boardElementId)
}

/** Export a whiteboard page to deterministic SVG with caller-scoped card visibility. */
export async function exportWhiteboardSvg(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	opts?: {
		readonly dark?: boolean | undefined
		readonly frameId?: string | undefined
		readonly transparent?: boolean | undefined
	}
): Promise<string> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state)
		return boardToSvg(ydoc, {
			dark: opts?.dark,
			transparent: opts?.transparent,
			...(opts?.frameId ? { scope: 'frame' as const, frameId: opts.frameId } : {})
		})
	} finally {
		ydoc.destroy()
	}
}
