/**
 * Whiteboard-specific docs service helpers (W1 Core, whiteboard-plan §5.2):
 *   - Size (40 MB) & element-count (50k) enforcement
 *   - Whiteboard creation (`pageKind = 'whiteboard'`)
 *   - Server-side `writeBoardOps` transaction path (direct collab bridge or DB fallback)
 */
import type {
	BoardCardDto,
	BoardElementDto,
	BoardGhostProposalDto,
	BoardOp,
	ConvertBoardStickiesBody,
	ConvertBoardStickiesResponse,
	CreateTaskBody,
	CreateWhiteboardBody,
	DocPageDto
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { extractPersonHandleMentions } from '@huriro/editor'
import {
	acceptGhostProposal,
	applyBoardOps,
	BOARD_MAX_ELEMENTS,
	BOARD_SIZE_MAX_BYTES,
	BOARD_SIZE_WARN_BYTES,
	BOARD_THUMBNAIL_MAX_BYTES,
	boardToMarkdownOutline,
	boardToPdfHtml,
	boardToSvg,
	convertStickyToEntityCard,
	countBoardElements,
	createEmptyBoardState,
	discardGhostProposal,
	extractBoardText,
	getBoardElementsMap,
	getElementPlainText,
	listBoardElements,
	renderBoardThumbnailSvg,
	restoreEntityCardToSticky,
	validateAndClampProposalOps,
	writeGhostProposal
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import { appendChange } from '../../api/changelog'
import { insertEntityLink } from '../../api/entity-links'
import { HttpError } from '../../api/error'
import { log } from '../../api/observability'
import type { CollabDirectBridge } from './collab-ticket'
import { DOCS_EVENTS } from './events'
import { assertPageUnlocked, requireDocPageAccess } from './page-access'
import {
	auditDocsAction,
	emitDocsEvent,
	getDocPageById,
	getDocPageBySlug,
	getDocStateRow,
	saveUnfencedDocState
} from './repo'
import { createDocPage } from './service'
import { reconcileBoardEntityLinks } from './service-board-links'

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
	input: CreateWhiteboardBody,
	opts?: Parameters<typeof createDocPage>[3]
): Promise<{ readonly data: DocPageDto; readonly cursor: number }> {
	return createDocPage(
		tx,
		actor,
		{
			...(input.id !== undefined ? { id: input.id } : {}),
			...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
			...(input.teamspaceId !== undefined ? { teamspaceId: input.teamspaceId } : {}),
			title: input.title,
			...(input.slug !== undefined ? { slug: input.slug } : {}),
			...(input.icon !== undefined ? { icon: input.icon } : {}),
			...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
			...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
			...(input.includeSampleContent !== undefined
				? { includeSampleContent: input.includeSampleContent }
				: {}),
			...(input.position !== undefined ? { position: input.position } : {}),
			pageKind: 'whiteboard'
		},
		{
			...opts,
			...(input.background !== undefined ? { boardBackground: input.background } : {})
		}
	)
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
	const prevHandles = new Set(extractPersonHandleMentions(stateRow?.plainText ?? ''))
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
		const nextMentionHandles = extractPersonHandleMentions(extracted.plainText).filter(
			(handle) => !prevHandles.has(handle)
		)
		const boardMentionTargets = nextMentionHandles.flatMap((handle) => {
			const needle = `@${handle}`.toLowerCase()
			const block = extracted.blocks.find((b) => b.text.toLowerCase().includes(needle))
			return block ? [{ handle, elementId: block.blockId }] : []
		})
		await saveUnfencedDocState(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			state: nextState,
			stateVector: nextVector,
			byteSize: nextState.byteLength,
			plainText: extracted.plainText,
			headings: extracted.headings
		})

		await reconcileBoardEntityLinks(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			ydoc,
			actorId: actor.principalId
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
				pageKind: page.pageKind,
				canvasChannelId: page.canvasChannelId ?? null,
				plainText: extracted.plainText,
				headings: extracted.headings,
				blocks: extracted.blocks,
				newMentionUserIds: [],
				newMentionHandles: nextMentionHandles,
				boardMentionTargets,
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

function encodeStickyUndoToken(payload: unknown): string {
	return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

function decodeStickyUndoToken(token: string): {
	readonly pageId: string
	readonly expiresAt: number
	readonly taskIds: string[]
	readonly stickies: {
		readonly elementId: string
		readonly colorToken?: string
		readonly sizePreset?: string
		readonly author?: string
		readonly text: string
	}[]
} | null {
	try {
		const parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as Record<string, unknown>
		if (
			typeof parsed['pageId'] !== 'string' ||
			typeof parsed['expiresAt'] !== 'number' ||
			!Array.isArray(parsed['taskIds']) ||
			!Array.isArray(parsed['stickies'])
		) {
			return null
		}
		return parsed as never
	} catch {
		return null
	}
}

/** Convert stickies into tasks and replace them with live task cards in one transaction. */
/**
 * Task module seam injected by app composition (no static docs → tasks import,
 * keeping the module graph acyclic while tasks → docs remains a seam).
 */
export interface DocsTaskSeam {
	createTask(
		tx: Queryable,
		actor: ActorContext,
		input: CreateTaskBody
	): Promise<{
		readonly data: { readonly id: string; readonly identifier: string; readonly title: string }
		readonly cursor: number
	}>
	deleteTask(tx: Queryable, actor: ActorContext, taskId: string, expectedVersion?: number): Promise<unknown>
}

export async function convertStickiesToTasks(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: ConvertBoardStickiesBody,
	opts?: {
		readonly collabBridge?: CollabDirectBridge | undefined
		readonly tasksSeam?: DocsTaskSeam | undefined
	}
): Promise<ConvertBoardStickiesResponse> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	assertPageUnlocked(page)

	const liveBridge =
		opts?.collabBridge?.isRoomLoaded?.(actor.workspaceId, page.id) && opts.collabBridge.applyYDocTransform
			? opts.collabBridge
			: null
	let capturedLiveState: Uint8Array | null = null
	if (liveBridge?.applyYDocTransform) {
		await liveBridge.applyYDocTransform(
			actor.workspaceId,
			page.id,
			`server:sticky-convert-read:${actor.principalId}`,
			actor.userId,
			(liveDoc) => {
				capturedLiveState = Y.encodeStateAsUpdate(liveDoc)
			}
		)
	}
	const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
	const ydoc = new Y.Doc()
	try {
		const initialState =
			capturedLiveState ?? (stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state)
		Y.applyUpdate(ydoc, initialState)
		const elementsById = new Map(listBoardElements(ydoc).map((el) => [el.id, el]))
		const uniqueIds = [...new Set(input.elementIds)]
		const converted: ConvertBoardStickiesResponse['converted'][number][] = []
		const taskIds: string[] = []
		const undoStickies: {
			elementId: string
			colorToken?: string
			sizePreset?: string
			author?: string
			text: string
		}[] = []

		for (const elementId of uniqueIds) {
			const sticky = elementsById.get(elementId)
			if (sticky?.type !== 'sticky') {
				throw new HttpError(422, 'validation_failed', `Element ${elementId} is not a sticky note`)
			}
			const text = getElementPlainText(ydoc, elementId).trim()
			const title = (text.split('\n')[0] ?? '').trim() || 'Untitled sticky'
			if (!opts?.tasksSeam) {
				throw new HttpError(501, 'not_implemented', 'Task conversion is not configured')
			}
			const created = await opts.tasksSeam.createTask(tx, actor, {
				projectId: input.projectId,
				title: title.slice(0, 200),
				descriptionText: text,
				...(input.statusId ? { statusId: input.statusId } : {}),
				...(input.priority !== undefined ? { priority: input.priority } : {}),
				...(input.assigneeId ? { assigneeType: 'user' as const, assigneeId: input.assigneeId } : {}),
				sourceKind: 'manual'
			})
			const task = created.data
			taskIds.push(task.id)
			converted.push({ elementId, taskId: task.id, identifier: task.identifier, title: task.title })
			undoStickies.push({
				elementId,
				...(sticky.colorToken ? { colorToken: sticky.colorToken } : {}),
				...(sticky.sizePreset ? { sizePreset: sticky.sizePreset } : {}),
				...(sticky.author ? { author: sticky.author } : {}),
				text
			})

			await insertEntityLink(tx, {
				workspaceId: actor.workspaceId,
				sourceType: 'task',
				sourceId: task.id,
				targetType: 'doc_page',
				targetId: page.id,
				relationKind: 'originated_from',
				createdBy: actor.userId,
				actorId: actor.principalId
			})
			await insertEntityLink(tx, {
				workspaceId: actor.workspaceId,
				sourceType: 'doc_page',
				sourceId: page.id,
				targetType: 'task',
				targetId: task.id,
				relationKind: 'references',
				createdBy: actor.userId,
				actorId: actor.principalId
			})

			if (
				!convertStickyToEntityCard(
					ydoc,
					elementId,
					{ entityType: 'task', entityId: task.id },
					`server:sticky-convert:${actor.principalId}`
				)
			) {
				throw new HttpError(422, 'validation_failed', `Unable to convert sticky ${elementId}`)
			}
		}

		const nextState = Y.encodeStateAsUpdate(ydoc)
		const nextVector = Y.encodeStateVector(ydoc)
		assertWithinBoardLimits(nextState, countBoardElements(ydoc), {
			workspaceId: actor.workspaceId,
			pageId: page.id
		})
		const extracted = extractBoardText(ydoc)
		if (liveBridge?.applyYDocTransform) {
			// Convert inside the live collab document as well. Skipping this would
			// let the room's next debounced persistence overwrite the DB-side edit.
			await liveBridge.applyYDocTransform(
				actor.workspaceId,
				page.id,
				`server:sticky-convert:${actor.principalId}`,
				actor.userId,
				(liveDoc) => {
					for (const item of converted) {
						if (
							!convertStickyToEntityCard(
								liveDoc,
								item.elementId,
								{ entityType: 'task', entityId: item.taskId },
								`server:sticky-convert:${actor.principalId}`
							)
						) {
							throw new HttpError(422, 'validation_failed', `Unable to convert sticky ${item.elementId}`)
						}
					}
				}
			)
		} else {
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
					pageKind: page.pageKind,
					plainText: extracted.plainText,
					headings: extracted.headings,
					blocks: extracted.blocks,
					newMentionUserIds: [],
					newMentionHandles: [],
					actorId: actor.principalId
				}
			})
		}

		await auditDocsAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'doc.whiteboard.stickies_converted',
			targetType: 'doc_page',
			targetId: page.id,
			metadata: { elementIds: uniqueIds, taskIds, projectId: input.projectId }
		})

		const expiresAt = Date.now() + 10 * 60 * 1000
		return {
			converted,
			taskIds,
			undoToken: encodeStickyUndoToken({ pageId: page.id, expiresAt, taskIds, stickies: undoStickies }),
			undoWindowMs: 10 * 60 * 1000
		}
	} finally {
		ydoc.destroy()
	}
}

/** Undo a conversion inside its window: archive created tasks and restore sticky cards. */
export async function undoConvertStickiesToTasks(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	undoToken: string,
	opts?: {
		readonly collabBridge?: CollabDirectBridge | undefined
		readonly tasksSeam?: DocsTaskSeam | undefined
	}
): Promise<{ readonly restored: number; readonly archivedTaskIds: readonly string[] }> {
	const payload = decodeStickyUndoToken(undoToken)
	if (!payload || payload.pageId !== pageId || payload.expiresAt < Date.now()) {
		throw new HttpError(422, 'validation_failed', 'Sticky conversion undo token is invalid or expired')
	}
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	if (page.pageKind !== 'whiteboard')
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')

	for (const taskId of payload.taskIds) {
		if (!opts?.tasksSeam) {
			throw new HttpError(501, 'not_implemented', 'Task conversion undo is not configured')
		}
		await opts.tasksSeam.deleteTask(tx, actor, taskId)
	}

	const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state)
		let restored = 0
		for (const sticky of payload.stickies) {
			if (
				!restoreEntityCardToSticky(ydoc, sticky.elementId, sticky, `server:sticky-undo:${actor.principalId}`)
			)
				continue
			const yEl = getBoardElementsMap(ydoc).get(sticky.elementId)
			const frag = yEl?.get('text')
			if (frag instanceof Y.XmlFragment) {
				ydoc.transact(() => {
					frag.delete(0, frag.length)
					if (sticky.text) {
						const para = new Y.XmlElement('paragraph')
						para.insert(0, [new Y.XmlText(sticky.text)])
						frag.insert(0, [para])
					}
				}, `server:sticky-undo:${actor.principalId}`)
			}
			restored += 1
		}
		const liveBridge =
			opts?.collabBridge?.isRoomLoaded?.(actor.workspaceId, page.id) && opts.collabBridge.applyYDocTransform
				? opts.collabBridge
				: null
		if (liveBridge?.applyYDocTransform) {
			await liveBridge.applyYDocTransform(
				actor.workspaceId,
				page.id,
				`server:sticky-undo:${actor.principalId}`,
				actor.userId,
				(liveDoc) => {
					for (const sticky of payload.stickies) {
						if (
							!restoreEntityCardToSticky(
								liveDoc,
								sticky.elementId,
								sticky,
								`server:sticky-undo:${actor.principalId}`
							)
						)
							continue
						const yEl = getBoardElementsMap(liveDoc).get(sticky.elementId)
						const frag = yEl?.get('text')
						if (frag instanceof Y.XmlFragment) {
							liveDoc.transact(() => {
								frag.delete(0, frag.length)
								if (sticky.text) {
									const para = new Y.XmlElement('paragraph')
									para.insert(0, [new Y.XmlText(sticky.text)])
									frag.insert(0, [para])
								}
							}, `server:sticky-undo:${actor.principalId}`)
						}
					}
				}
			)
		} else {
			const nextState = Y.encodeStateAsUpdate(ydoc)
			const nextVector = Y.encodeStateVector(ydoc)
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
		}
		await auditDocsAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'doc.whiteboard.sticky_conversion_undone',
			targetType: 'doc_page',
			targetId: page.id,
			metadata: { taskIds: payload.taskIds, restored }
		})
		return { restored, archivedTaskIds: payload.taskIds }
	} finally {
		ydoc.destroy()
	}
}

export type BoardCardBatchResolver = (
	tx: Queryable,
	actor: ActorContext,
	refs: readonly { readonly entityType: string; readonly entityId: string }[]
) => Promise<readonly BoardCardDto[]>

function collectEntityCardRefs(ydoc: Y.Doc): { readonly entityType: string; readonly entityId: string }[] {
	const seen = new Set<string>()
	const refs: { entityType: string; entityId: string }[] = []
	for (const el of listBoardElements(ydoc)) {
		if (el.type !== 'entity_card') continue
		const key = `${el.entityType}:${el.entityId}`
		if (seen.has(key)) continue
		seen.add(key)
		refs.push({ entityType: el.entityType, entityId: el.entityId })
	}
	return refs
}

/** Thumbnail/count/editor metadata behind board hover peek cards (W3 sec. 8). */
export async function getWhiteboardPeekMetadata(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	opts?: { readonly collabBridge?: CollabDirectBridge | undefined }
): Promise<{
	readonly elementCount: number
	readonly previewSvg: string | null
	readonly lastEditorId: string | null
	readonly lastEditedAt: number | null
}> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	const bytes = await loadBoardYDocState(tx, actor, page.id, opts?.collabBridge)
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, bytes)
		const elements = listBoardElements(ydoc)
		let lastEditorId: string | null = null
		let lastEditedAt: number | null = null
		for (const el of elements) {
			if (el.createdAt > 0 && (lastEditedAt === null || el.createdAt > lastEditedAt)) {
				lastEditedAt = el.createdAt
				lastEditorId = el.createdBy || null
			}
		}
		let previewSvg: string | null = null
		if (elements.length > 0) {
			// Render readable full SVG (with sticky/frame/text content) for authorized
			// peeks; fall back to the simplified thumbnail if the board exceeds 256 KB.
			// Entity cards default to 'Private item' because no cardLabelResolver is passed.
			const richSvg = boardToSvg(ydoc)
			previewSvg =
				Buffer.byteLength(richSvg, 'utf8') <= BOARD_THUMBNAIL_MAX_BYTES
					? richSvg
					: renderBoardThumbnailSvg(ydoc)
		}
		return {
			elementCount: elements.length,
			previewSvg,
			lastEditorId,
			lastEditedAt
		}
	} finally {
		ydoc.destroy()
	}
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
		readonly resolveCards?: BoardCardBatchResolver | undefined
		readonly collabBridge?: CollabDirectBridge | undefined
	}
): Promise<string> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	const bytes = await loadBoardYDocState(tx, actor, page.id, opts?.collabBridge)
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, bytes)
		const labels = new Map<string, string>()
		if (opts?.resolveCards) {
			const cards = await opts.resolveCards(tx, actor, collectEntityCardRefs(ydoc))
			for (const card of cards) {
				if (card.visible && card.title) labels.set(`${card.entityType}:${card.entityId}`, card.title)
			}
		}
		return boardToSvg(ydoc, {
			dark: opts?.dark,
			transparent: opts?.transparent,
			...(opts?.frameId ? { scope: 'frame' as const, frameId: opts.frameId } : {}),
			cardLabelResolver: (entityType, entityId) => labels.get(`${entityType}:${entityId}`) ?? null
		})
	} finally {
		ydoc.destroy()
	}
}

/** Export a whiteboard page to print-ready PDF-HTML (one frame per page, whiteboard-plan §11). */
export async function exportWhiteboardPdfHtml(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	opts?: {
		readonly dark?: boolean | undefined
		readonly autoPrint?: boolean | undefined
		readonly resolveCards?: BoardCardBatchResolver | undefined
		readonly collabBridge?: CollabDirectBridge | undefined
	}
): Promise<string> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	const bytes = await loadBoardYDocState(tx, actor, page.id, opts?.collabBridge)
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, bytes)
		const labels = new Map<string, string>()
		if (opts?.resolveCards) {
			const cards = await opts.resolveCards(tx, actor, collectEntityCardRefs(ydoc))
			for (const card of cards) {
				if (card.visible && card.title) labels.set(`${card.entityType}:${card.entityId}`, card.title)
			}
		}
		return boardToPdfHtml(ydoc, {
			title: page.title,
			dark: opts?.dark,
			autoPrint: opts?.autoPrint,
			cardLabelResolver: (entityType, entityId) => labels.get(`${entityType}:${entityId}`) ?? null
		})
	} finally {
		ydoc.destroy()
	}
}

async function loadBoardYDocState(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	collabBridge?: CollabDirectBridge
): Promise<Uint8Array> {
	if (collabBridge?.isRoomLoaded?.(actor.workspaceId, pageId)) {
		// AI/search readers are read-only even when a live room is present. Never use
		// applyYDocTransform here: that bridge intentionally forces persistence hooks.
		const liveSnapshot = collabBridge.readYDocSnapshot?.(actor.workspaceId, pageId)
		if (liveSnapshot) return liveSnapshot
	}
	const stateRow = await getDocStateRow(tx, actor.workspaceId, pageId)
	return stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state
}

/** Read a whiteboard's outline, elements, and plain text for AI/MCP consumers. */
export async function readWhiteboardForAi(
	tx: Queryable,
	actor: ActorContext,
	pageRef: string,
	opts?: {
		readonly elementIds?: readonly string[] | undefined
		readonly frameId?: string | undefined
		readonly collabBridge?: CollabDirectBridge | undefined
	}
): Promise<{
	readonly page: DocPageDto
	readonly outline: string
	readonly elements: readonly (Record<string, unknown> & { readonly id: string; readonly type: string })[]
	readonly textById: Record<string, string>
}> {
	const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pageRef)
	const pageId = isUuid ? pageRef : (await getDocPageBySlug(tx, actor.workspaceId, pageRef, actor.userId))?.id
	if (!pageId) {
		throw new HttpError(404, 'not_found', 'Whiteboard not found')
	}
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}

	const bytes = await loadBoardYDocState(tx, actor, page.id, opts?.collabBridge)
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, bytes)
		const allElements = listBoardElements(ydoc)
		let scoped = allElements
		if (opts?.elementIds && opts.elementIds.length > 0) {
			const idSet = new Set(opts.elementIds)
			scoped = allElements.filter((el) => idSet.has(el.id))
		} else if (opts?.frameId) {
			scoped = allElements.filter((el) => el.id === opts.frameId || el.parentId === opts.frameId)
		}

		const textById: Record<string, string> = {}
		const serialized = scoped.map((el) => {
			const text = getElementPlainText(ydoc, el.id)
			if (text) textById[el.id] = text
			if (el.type === 'stroke') {
				const { points, ...rest } = el
				return {
					...rest,
					pointsBase64: Buffer.from(points).toString('base64'),
					text
				}
			}
			return { ...(el as unknown as BoardElementDto), text }
		})

		const outline = boardToMarkdownOutline(ydoc, {
			title: page.title,
			elementIds: opts?.elementIds,
			frameId: opts?.frameId
		})

		return { page, outline, elements: serialized, textById }
	} finally {
		ydoc.destroy()
	}
}

/** Write a validated AI/MCP proposal to the Y.Doc `ghost` layer (never mutating `elements`). */
export async function writeBoardGhostProposal(
	tx: Queryable,
	actor: ActorContext,
	pageRef: string,
	proposal: Omit<BoardGhostProposalDto, 'ops'> & { readonly ops: readonly BoardOp[] },
	opts?: { readonly collabBridge?: CollabDirectBridge | undefined }
): Promise<{ readonly page: DocPageDto; readonly proposal: BoardGhostProposalDto }> {
	const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pageRef)
	const pageId = isUuid ? pageRef : (await getDocPageBySlug(tx, actor.workspaceId, pageRef, actor.userId))?.id
	if (!pageId) {
		throw new HttpError(404, 'not_found', 'Whiteboard not found')
	}
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	assertPageUnlocked(page)

	const validated = validateAndClampProposalOps(proposal.ops)
	if (validated.ops.length === 0) {
		throw new HttpError(422, 'validation_failed', 'Proposal contains no valid board operations')
	}
	const normalized: BoardGhostProposalDto = {
		...proposal,
		ops: validated.ops
	}
	const origin = `server:ghost:${actor.principalId}`

	const roomLoaded = opts?.collabBridge?.isRoomLoaded?.(actor.workspaceId, page.id) ?? false
	if (roomLoaded && opts?.collabBridge?.applyYDocTransform) {
		await opts.collabBridge.applyYDocTransform(
			actor.workspaceId,
			page.id,
			origin,
			actor.userId,
			(liveDoc) => {
				writeGhostProposal(liveDoc, normalized, origin)
			}
		)
	} else {
		const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
		const ydoc = new Y.Doc()
		try {
			Y.applyUpdate(ydoc, stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state)
			writeGhostProposal(ydoc, normalized, origin)
			const nextState = Y.encodeStateAsUpdate(ydoc)
			const nextVector = Y.encodeStateVector(ydoc)
			assertWithinBoardLimits(nextState, countBoardElements(ydoc), {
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
		} finally {
			ydoc.destroy()
		}
	}

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.whiteboard.ai_proposed',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { proposalId: normalized.id, kind: normalized.kind, opCount: normalized.ops.length }
	})

	return { page, proposal: normalized }
}

/** Accept a ghost proposal on the server, applying ops into `elements` and auditing. */
export async function acceptBoardGhostProposal(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	proposalId: string,
	opts?: {
		readonly collabBridge?: CollabDirectBridge | undefined
		readonly appliedLocally?: boolean | undefined
	}
): Promise<{ readonly accepted: boolean; readonly opsCount: number; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	assertPageUnlocked(page)

	const origin = `server:ghost-accept:${actor.principalId}`
	const roomLoaded = opts?.collabBridge?.isRoomLoaded?.(actor.workspaceId, page.id) ?? false
	let outcome = { accepted: false, opsCount: 0 }

	if (roomLoaded && opts?.collabBridge?.applyYDocTransform) {
		await opts.collabBridge.applyYDocTransform(
			actor.workspaceId,
			page.id,
			origin,
			actor.userId,
			(liveDoc) => {
				if (opts.appliedLocally) {
					// Connected clients apply the proposal optimistically through Yjs; avoid
					// replaying ops if HTTP arrives ahead of the WebSocket frame.
					const discarded = discardGhostProposal(liveDoc, proposalId, origin)
					outcome = { accepted: discarded, opsCount: 0 }
					return
				}
				outcome = acceptGhostProposal(liveDoc, proposalId, origin)
			}
		)
	} else if (!opts?.appliedLocally) {
		const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
		const ydoc = new Y.Doc()
		try {
			Y.applyUpdate(ydoc, stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state)
			outcome = acceptGhostProposal(ydoc, proposalId, origin)
			if (outcome.accepted) {
				const nextState = Y.encodeStateAsUpdate(ydoc)
				const nextVector = Y.encodeStateVector(ydoc)
				assertWithinBoardLimits(nextState, countBoardElements(ydoc), {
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
				await reconcileBoardEntityLinks(tx, {
					workspaceId: actor.workspaceId,
					pageId: page.id,
					ydoc,
					actorId: actor.principalId
				})
			}
		} finally {
			ydoc.destroy()
		}
	}

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.whiteboard.ai_accepted',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { proposalId, accepted: outcome.accepted, opsCount: outcome.opsCount }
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

	return { ...outcome, cursor }
}

/** Discard a ghost proposal on the server without modifying board elements. */
export async function discardBoardGhostProposal(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	proposalId: string,
	opts?: { readonly collabBridge?: CollabDirectBridge | undefined }
): Promise<{ readonly discarded: boolean }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	if (page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	}
	assertPageUnlocked(page)

	const origin = `server:ghost-discard:${actor.principalId}`
	const roomLoaded = opts?.collabBridge?.isRoomLoaded?.(actor.workspaceId, page.id) ?? false
	let discarded = false

	if (roomLoaded && opts?.collabBridge?.applyYDocTransform) {
		await opts.collabBridge.applyYDocTransform(
			actor.workspaceId,
			page.id,
			origin,
			actor.userId,
			(liveDoc) => {
				discarded = discardGhostProposal(liveDoc, proposalId, origin)
			}
		)
	} else {
		const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
		const ydoc = new Y.Doc()
		try {
			Y.applyUpdate(ydoc, stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state)
			discarded = discardGhostProposal(ydoc, proposalId, origin)
			if (discarded) {
				const nextState = Y.encodeStateAsUpdate(ydoc)
				const nextVector = Y.encodeStateVector(ydoc)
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
			}
		} finally {
			ydoc.destroy()
		}
	}

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.whiteboard.ai_discarded',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { proposalId, discarded }
	})

	return { discarded }
}
