import type {
	BoardConnectorEnd,
	BoardElementStyle,
	BoardElementType,
	BoardMetaDto,
	BoardOp
} from '@huriro/contracts'
import { comparePositions, generateKeyBetween, isValidPositionKey, rebalanceKeys } from '@huriro/domain'
import { createRandomId } from '@huriro/editor'
import * as Y from 'yjs'
import { isBoundConnectorEnd, type Point, type Rect, resolveConnectorEndPoint } from '../geometry/bounds'
import {
	BOARD_TEXT_FIELD,
	type BoardElement,
	getBoardElementsMap,
	getBoardMetaMap,
	listBoardElements,
	readBoardElement,
	TEXT_BEARING_TYPES
} from '../schema/board-doc'
import { decodeStrokePoints, encodeStrokePoints, type StrokePoint } from '../strokes/codec'
import { getElementPlainText, setXmlFragmentPlainText } from '../text/extract'

export interface CreateBoardElementInput {
	readonly id?: string | undefined
	readonly type: BoardElementType
	readonly x?: number | undefined
	readonly y?: number | undefined
	readonly w?: number | undefined
	readonly h?: number | undefined
	readonly rotation?: number | undefined
	readonly z?: string | undefined
	readonly parentId?: string | null | undefined
	readonly groupIds?: readonly string[] | undefined
	readonly locked?: boolean | undefined
	readonly style?: BoardElementStyle | undefined
	readonly createdBy?: string | undefined
	readonly createdAt?: number | undefined
	readonly text?: string | undefined
	// Type-specific fields
	readonly shape?: string | undefined
	readonly colorToken?: string | undefined
	readonly sizePreset?: 's' | 'm' | 'l' | undefined
	readonly author?: string | undefined
	readonly autoWidth?: boolean | undefined
	readonly title?: string | undefined
	readonly clipChildren?: boolean | undefined
	readonly start?: BoardConnectorEnd | undefined
	readonly end?: BoardConnectorEnd | undefined
	readonly route?: 'straight' | 'elbow' | 'curve' | undefined
	readonly startArrow?: string | undefined
	readonly endArrow?: string | undefined
	readonly tool?: 'pen' | 'highlighter' | undefined
	readonly color?: string | undefined
	readonly width?: number | undefined
	readonly points?: Uint8Array | readonly StrokePoint[] | undefined
	readonly pointsBase64?: string | undefined
	readonly fileId?: string | undefined
	readonly naturalWidth?: number | undefined
	readonly naturalHeight?: number | undefined
	readonly crop?:
		| { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
		| undefined
	readonly entityType?: string | undefined
	readonly entityId?: string | undefined
	readonly url?: string | undefined
	readonly pageId?: string | undefined
}

function generateId(): string {
	return createRandomId()
}

function lastZKey(doc: Y.Doc): string | null {
	const map = getBoardElementsMap(doc)
	let best: string | null = null
	for (const yEl of map.values()) {
		if (!(yEl instanceof Y.Map)) continue
		const z = yEl.get('z')
		if (typeof z !== 'string' || !z) continue
		if (best === null || comparePositions(z, best) > 0) {
			best = z
		}
	}
	return best
}

function wouldCreateParentCycle(doc: Y.Doc, id: string, nextParentId: string | null): boolean {
	if (!nextParentId) return false
	if (nextParentId === id) return true
	const yMap = getBoardElementsMap(doc)
	const visited = new Set<string>([id])
	let cursor: string | null = nextParentId
	while (cursor) {
		if (visited.has(cursor)) return true
		visited.add(cursor)
		const yParent = yMap.get(cursor)
		if (!(yParent instanceof Y.Map)) break
		const p = yParent.get('parentId')
		cursor = typeof p === 'string' ? p : null
	}
	return false
}

function writeElementFields(
	doc: Y.Doc,
	yEl: Y.Map<unknown>,
	input: CreateBoardElementInput,
	resolvedId: string,
	zKey: string
): void {
	yEl.set('id', resolvedId)
	yEl.set('type', input.type)
	yEl.set('x', input.x ?? 0)
	yEl.set('y', input.y ?? 0)
	yEl.set('w', Math.max(0, input.w ?? 160))
	yEl.set('h', Math.max(0, input.h ?? 100))
	yEl.set('rotation', input.rotation ?? 0)
	yEl.set('z', zKey)
	const parentId = input.parentId ?? null
	yEl.set('parentId', wouldCreateParentCycle(doc, resolvedId, parentId) ? null : parentId)
	yEl.set('groupIds', [...(input.groupIds ?? [])])
	yEl.set('locked', input.locked ?? false)
	yEl.set('style', input.style ?? {})
	yEl.set('createdBy', input.createdBy ?? '')
	yEl.set('createdAt', input.createdAt ?? Date.now())

	switch (input.type) {
		case 'shape':
			yEl.set('shape', input.shape ?? 'rectangle')
			break
		case 'sticky':
			yEl.set('colorToken', input.colorToken ?? 'sticky-yellow')
			yEl.set('sizePreset', input.sizePreset ?? 'm')
			if (input.author !== undefined) yEl.set('author', input.author)
			break
		case 'text':
			yEl.set('autoWidth', input.autoWidth ?? true)
			break
		case 'frame':
			yEl.set('title', input.title ?? 'Frame')
			yEl.set('clipChildren', input.clipChildren ?? true)
			break
		case 'connector':
			yEl.set('start', input.start ?? { x: input.x ?? 0, y: input.y ?? 0 })
			yEl.set('end', input.end ?? { x: (input.x ?? 0) + 120, y: input.y ?? 0 })
			yEl.set('route', input.route ?? 'elbow')
			yEl.set('startArrow', input.startArrow ?? 'none')
			yEl.set('endArrow', input.endArrow ?? 'arrow')
			break
		case 'stroke': {
			const pts = input.points
			let bytes: Uint8Array
			if (pts instanceof Uint8Array) {
				bytes = pts
			} else if (Array.isArray(pts)) {
				bytes = encodeStrokePoints(pts)
			} else if (typeof input.pointsBase64 === 'string' && input.pointsBase64.length > 0) {
				const bin = atob(input.pointsBase64)
				const arr = new Uint8Array(bin.length)
				for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
				bytes = arr
			} else {
				bytes = new Uint8Array()
			}
			yEl.set('tool', input.tool ?? 'pen')
			yEl.set('color', input.color ?? '#111827')
			yEl.set('width', input.width ?? 3)
			yEl.set('points', bytes)
			break
		}
		case 'image':
			yEl.set('fileId', input.fileId ?? '')
			yEl.set('naturalWidth', input.naturalWidth ?? 100)
			yEl.set('naturalHeight', input.naturalHeight ?? 100)
			if (input.crop !== undefined) yEl.set('crop', input.crop)
			break
		case 'entity_card':
			yEl.set('entityType', input.entityType ?? 'task')
			yEl.set('entityId', input.entityId ?? '')
			break
		case 'bookmark':
			yEl.set('url', input.url ?? '')
			break
		case 'embed':
			yEl.set('pageId', input.pageId ?? '')
			break
	}

	if (TEXT_BEARING_TYPES.has(input.type)) {
		const frag = new Y.XmlFragment()
		yEl.set(BOARD_TEXT_FIELD, frag)
		if (input.text && input.text.length > 0) {
			setXmlFragmentPlainText(frag, input.text)
		}
	}
}

export function createElement(doc: Y.Doc, input: CreateBoardElementInput, origin = 'huriro:local'): string {
	const id = input.id ?? generateId()
	doc.transact(() => {
		const map = getBoardElementsMap(doc)
		const zKey = input.z && isValidPositionKey(input.z) ? input.z : generateKeyBetween(lastZKey(doc), null)
		const yEl = new Y.Map<unknown>()
		map.set(id, yEl)
		writeElementFields(doc, yEl, input, id, zKey)
	}, origin)
	return id
}

export function updateElement(
	doc: Y.Doc,
	id: string,
	patch: Record<string, unknown>,
	origin = 'huriro:local',
	text?: string
): boolean {
	const map = getBoardElementsMap(doc)
	const yEl = map.get(id)
	if (!(yEl instanceof Y.Map)) return false
	doc.transact(() => {
		for (const [key, value] of Object.entries(patch)) {
			if (key === 'id' || key === 'type' || key === BOARD_TEXT_FIELD) continue
			if (key === 'parentId') {
				const nextParent = typeof value === 'string' ? value : null
				if (wouldCreateParentCycle(doc, id, nextParent)) continue
				yEl.set('parentId', nextParent)
				continue
			}
			if (key === 'z') {
				if (typeof value === 'string' && isValidPositionKey(value)) {
					yEl.set('z', value)
				}
				continue
			}
			if (value !== undefined) {
				yEl.set(key, value)
			}
		}
		if (text !== undefined) {
			let frag = yEl.get(BOARD_TEXT_FIELD)
			if (!(frag instanceof Y.XmlFragment)) {
				frag = new Y.XmlFragment()
				yEl.set(BOARD_TEXT_FIELD, frag)
			}
			setXmlFragmentPlainText(frag as Y.XmlFragment, text)
		}
	}, origin)
	return true
}

/** Restore an entity card converted from a sticky back to its sticky representation. */
export function restoreEntityCardToSticky(
	doc: Y.Doc,
	id: string,
	sticky: {
		readonly colorToken?: string | undefined
		readonly sizePreset?: string | undefined
		readonly author?: string | undefined
	},
	origin = 'huriro:sticky-restore'
): boolean {
	const map = getBoardElementsMap(doc)
	const yEl = map.get(id)
	if (!(yEl instanceof Y.Map) || yEl.get('type') !== 'entity_card') return false
	doc.transact(() => {
		yEl.set('type', 'sticky')
		yEl.set('colorToken', sticky.colorToken ?? 'sticky-yellow')
		yEl.set('sizePreset', sticky.sizePreset === 's' || sticky.sizePreset === 'l' ? sticky.sizePreset : 'm')
		if (sticky.author) yEl.set('author', sticky.author)
		yEl.delete('entityType')
		yEl.delete('entityId')
	}, origin)
	return true
}

/** Convert a sticky element in-place into a live entity card, preserving position,
 * z-order, frame parenting, groups, lock state and its text fragment (undo/history). */
export function convertStickyToEntityCard(
	doc: Y.Doc,
	id: string,
	entity: { readonly entityType: string; readonly entityId: string },
	origin = 'huriro:sticky-convert'
): boolean {
	const map = getBoardElementsMap(doc)
	const yEl = map.get(id)
	if (!(yEl instanceof Y.Map) || yEl.get('type') !== 'sticky') return false
	doc.transact(() => {
		yEl.set('type', 'entity_card')
		yEl.set('entityType', entity.entityType)
		yEl.set('entityId', entity.entityId)
		yEl.delete('colorToken')
		yEl.delete('sizePreset')
		yEl.delete('author')
	}, origin)
	return true
}

export function moveElements(
	doc: Y.Doc,
	moves: readonly {
		readonly id: string
		readonly x: number
		readonly y: number
		readonly parentId?: string | null | undefined
	}[],
	origin = 'huriro:local'
): void {
	const map = getBoardElementsMap(doc)
	doc.transact(() => {
		for (const m of moves) {
			const yEl = map.get(m.id)
			if (!(yEl instanceof Y.Map)) continue
			const prevX = Number(yEl.get('x') ?? 0)
			const prevY = Number(yEl.get('y') ?? 0)
			const dx = m.x - prevX
			const dy = m.y - prevY
			yEl.set('x', m.x)
			yEl.set('y', m.y)
			if ((dx !== 0 || dy !== 0) && yEl.get('type') === 'stroke') {
				const rawPts = yEl.get('points')
				if (rawPts instanceof Uint8Array && rawPts.byteLength > 0) {
					const translated = decodeStrokePoints(rawPts).map(
						([px, py, p]): StrokePoint => [px + dx, py + dy, p]
					)
					yEl.set('points', encodeStrokePoints(translated))
				}
			}
			if (m.parentId !== undefined && !wouldCreateParentCycle(doc, m.id, m.parentId)) {
				yEl.set('parentId', m.parentId)
			}
		}
	}, origin)
}

export function deleteElements(doc: Y.Doc, ids: readonly string[], origin = 'huriro:local'): void {
	if (ids.length === 0) return
	const idSet = new Set(ids)
	const snapshot = new Map(listBoardElements(doc).map((el) => [el.id, el]))
	const map = getBoardElementsMap(doc)

	doc.transact(() => {
		// Detach any remaining connectors bound to a deleted element so no dangling bindings exist.
		for (const [elId, yEl] of map.entries()) {
			if (idSet.has(elId) || !(yEl instanceof Y.Map)) continue
			if (yEl.get('type') !== 'connector') continue
			const parsed = readBoardElement(elId, yEl)
			if (!parsed || parsed.type !== 'connector') continue
			if (isBoundConnectorEnd(parsed.start) && idSet.has(parsed.start.elementId)) {
				yEl.set('start', resolveConnectorEndPoint(parsed.start, snapshot))
			}
			if (isBoundConnectorEnd(parsed.end) && idSet.has(parsed.end.elementId)) {
				yEl.set('end', resolveConnectorEndPoint(parsed.end, snapshot))
			}
		}

		for (const id of idSet) {
			map.delete(id)
		}

		// Clear parentId for any surviving elements whose parent frame was deleted.
		for (const [elId, yEl] of map.entries()) {
			if (idSet.has(elId) || !(yEl instanceof Y.Map)) continue
			const p = yEl.get('parentId')
			if (typeof p === 'string' && idSet.has(p)) {
				yEl.set('parentId', null)
			}
		}
	}, origin)
}

export function reorderElement(
	doc: Y.Doc,
	id: string,
	beforeId: string | null | undefined,
	afterId: string | null | undefined,
	origin = 'huriro:local'
): void {
	const map = getBoardElementsMap(doc)
	const yEl = map.get(id)
	if (!(yEl instanceof Y.Map)) return
	const ordered = listBoardElements(doc).filter((el) => el.id !== id)
	const afterEl = afterId ? (ordered.find((el) => el.id === afterId) ?? null) : null
	const beforeEl = beforeId ? (ordered.find((el) => el.id === beforeId) ?? null) : null

	const lower = afterEl?.z ?? null
	let upper = beforeEl?.z ?? null
	if (lower !== null && upper !== null && comparePositions(lower, upper) >= 0) {
		upper = null
	}
	const nextZ = generateKeyBetween(lower, upper)
	doc.transact(() => {
		yEl.set('z', nextZ)
	}, origin)
}

export function setBoardMeta(doc: Y.Doc, patch: Partial<BoardMetaDto>, origin = 'huriro:local'): void {
	const meta = getBoardMetaMap(doc)
	doc.transact(() => {
		for (const [key, value] of Object.entries(patch)) {
			if (key === 'schemaVersion') continue
			if (value !== undefined) meta.set(key, value)
		}
	}, origin)
}

/** Group ≥ 2 unlocked elements under a new (or supplied) groupId, supporting nested groups. */
export function groupElements(
	doc: Y.Doc,
	ids: readonly string[],
	origin = 'huriro:local',
	groupId = generateId()
): string | null {
	const uniqueIds = [...new Set(ids)]
	if (uniqueIds.length < 2) return null
	const map = getBoardElementsMap(doc)
	const elementsById = new Map(listBoardElements(doc).map((el) => [el.id, el]))
	const targets: Y.Map<unknown>[] = []
	for (const id of uniqueIds) {
		const yEl = map.get(id)
		const parsed = elementsById.get(id)
		if (!(yEl instanceof Y.Map) || !parsed) continue
		if (isElementEffectivelyLocked(parsed, elementsById)) continue
		targets.push(yEl)
	}
	if (targets.length < 2) return null
	doc.transact(() => {
		for (const yEl of targets) {
			const existing = Array.isArray(yEl.get('groupIds')) ? (yEl.get('groupIds') as string[]) : []
			if (!existing.includes(groupId)) {
				yEl.set('groupIds', [...existing, groupId])
			}
		}
	}, origin)
	return groupId
}

/** Remove the outermost shared groupId from the given elements. */
export function ungroupElements(doc: Y.Doc, ids: readonly string[], origin = 'huriro:local'): boolean {
	if (ids.length === 0) return false
	const map = getBoardElementsMap(doc)
	const elementsById = new Map(listBoardElements(doc).map((el) => [el.id, el]))
	const outermostIds = new Set<string>()
	for (const id of ids) {
		const parsed = elementsById.get(id)
		if (!parsed || isElementEffectivelyLocked(parsed, elementsById)) continue
		const lastGroup = parsed.groupIds.at(-1)
		if (lastGroup) outermostIds.add(lastGroup)
	}
	if (outermostIds.size === 0) return false
	doc.transact(() => {
		for (const [, yEl] of map.entries()) {
			if (!(yEl instanceof Y.Map)) continue
			const existing = yEl.get('groupIds')
			if (!Array.isArray(existing) || existing.length === 0) continue
			const last = existing.at(-1)
			if (typeof last === 'string' && outermostIds.has(last)) {
				yEl.set('groupIds', existing.slice(0, -1))
			}
		}
	}, origin)
	return true
}

/** Return all element IDs sharing the outermost `groupId` with `elementId`. */
export function getGroupMemberIds(elements: readonly BoardElement[], elementId: string): string[] {
	const target = elements.find((el) => el.id === elementId)
	if (!target) return []
	const outer = target.groupIds.at(-1)
	if (!outer) return [elementId]
	return elements.filter((el) => el.groupIds.at(-1) === outer).map((el) => el.id)
}

export function bringForward(doc: Y.Doc, id: string, origin = 'huriro:local'): void {
	const ordered = listBoardElements(doc)
	const idx = ordered.findIndex((el) => el.id === id)
	if (idx < 0 || idx >= ordered.length - 1) return
	const afterEl = ordered[idx + 1]!
	const beforeEl = ordered[idx + 2] ?? null
	reorderElement(doc, id, beforeEl?.id ?? null, afterEl.id, origin)
}

export function sendBackward(doc: Y.Doc, id: string, origin = 'huriro:local'): void {
	const ordered = listBoardElements(doc)
	const idx = ordered.findIndex((el) => el.id === id)
	if (idx <= 0) return
	const beforeEl = ordered[idx - 1]!
	const afterEl = ordered[idx - 2] ?? null
	reorderElement(doc, id, beforeEl.id, afterEl?.id ?? null, origin)
}

export function bringToFront(doc: Y.Doc, id: string, origin = 'huriro:local'): void {
	const ordered = listBoardElements(doc)
	const last = ordered.at(-1)
	if (!last || last.id === id) return
	reorderElement(doc, id, null, last.id, origin)
}

export function sendToBack(doc: Y.Doc, id: string, origin = 'huriro:local'): void {
	const ordered = listBoardElements(doc)
	const first = ordered[0]
	if (!first || first.id === id) return
	reorderElement(doc, id, first.id, null, origin)
}

export function toggleFrameLock(
	doc: Y.Doc,
	frameId: string,
	locked: boolean,
	origin = 'huriro:local'
): boolean {
	const yEl = getBoardElementsMap(doc).get(frameId)
	if (!(yEl instanceof Y.Map) || yEl.get('type') !== 'frame') return false
	doc.transact(() => {
		yEl.set('locked', locked)
	}, origin)
	return true
}

/** True when `el` is locked directly OR any ancestor frame in its `parentId` chain is locked. */
export function isElementEffectivelyLocked(
	el: BoardElement,
	byId: ReadonlyMap<string, BoardElement>
): boolean {
	if (el.locked) return true
	const visited = new Set<string>([el.id])
	let cursor = el.parentId
	while (cursor) {
		if (visited.has(cursor)) break
		visited.add(cursor)
		const parent = byId.get(cursor)
		if (!parent) break
		if (parent.locked) return true
		cursor = parent.parentId
	}
	return false
}

/** Find the topmost frame whose bounding box encloses the center of `rect`. */
export function findEnclosingFrame(
	elements: readonly BoardElement[],
	rect: Rect,
	excludeId?: string
): BoardElement | null {
	const cx = rect.x + rect.w / 2
	const cy = rect.y + rect.h / 2
	for (let i = elements.length - 1; i >= 0; i--) {
		const el = elements[i]!
		if (el.type !== 'frame' || el.id === excludeId) continue
		if (cx >= el.x && cx <= el.x + el.w && cy >= el.y && cy <= el.y + el.h) {
			return el
		}
	}
	return null
}

/** Apply a sequence of typed `BoardOp`s inside a single Yjs transaction. */
export function applyBoardOps(doc: Y.Doc, ops: readonly BoardOp[], origin = 'huriro:local'): void {
	if (ops.length === 0) return
	doc.transact(() => {
		for (const op of ops) {
			switch (op.op) {
				case 'create': {
					const raw = op.element as unknown as CreateBoardElementInput
					createElement(doc, { ...raw, ...(op.text !== undefined ? { text: op.text } : {}) }, origin)
					break
				}
				case 'update':
					updateElement(doc, op.id, op.patch, origin, op.text)
					break
				case 'delete':
					deleteElements(doc, op.ids, origin)
					break
				case 'move':
					moveElements(doc, op.moves, origin)
					break
				case 'reorder':
					reorderElement(doc, op.id, op.beforeId, op.afterId, origin)
					break
				case 'group':
					groupElements(doc, op.ids, origin, op.groupId)
					break
				case 'ungroup':
					ungroupElements(doc, op.ids, origin)
					break
				case 'set_meta':
					setBoardMeta(doc, op.patch, origin)
					break
			}
		}
	}, origin)
}

/**
 * Repair post-merge CRDT invariants deterministically so all replicas converge:
 * 1. Detach connector bindings whose target element no longer exists.
 * 2. Break any `parentId` cycles or dangling `parentId` references.
 * 3. Ensure every element has a valid, unique fractional `z` index.
 */
export function repairBoardInvariants(doc: Y.Doc, origin = 'huriro:repair'): boolean {
	const map = getBoardElementsMap(doc)
	const elements = listBoardElements(doc)
	const byId = new Map(elements.map((el) => [el.id, el]))

	const detachStarts: Array<{ id: string; point: { x: number; y: number } }> = []
	const detachEnds: Array<{ id: string; point: { x: number; y: number } }> = []
	const clearParents: string[] = []

	for (const el of elements) {
		if (el.type === 'connector') {
			if (isBoundConnectorEnd(el.start) && !byId.has(el.start.elementId)) {
				detachStarts.push({ id: el.id, point: { x: el.x, y: el.y } })
			}
			if (isBoundConnectorEnd(el.end) && !byId.has(el.end.elementId)) {
				detachEnds.push({ id: el.id, point: { x: el.x + el.w, y: el.y + el.h } })
			}
		}

		if (el.parentId !== null) {
			if (!byId.has(el.parentId) || wouldCreateParentCycle(doc, el.id, el.parentId)) {
				clearParents.push(el.id)
			}
		}
	}

	const seenZ = new Set<string>()
	let hasCollisionOrInvalid = false
	for (const el of elements) {
		if (!isValidPositionKey(el.z) || seenZ.has(el.z)) {
			hasCollisionOrInvalid = true
			break
		}
		seenZ.add(el.z)
	}

	// Fast path: healthy boards produce zero Yjs transactions or phantom updates.
	if (
		detachStarts.length === 0 &&
		detachEnds.length === 0 &&
		clearParents.length === 0 &&
		!hasCollisionOrInvalid
	) {
		return false
	}

	doc.transact(() => {
		for (const item of detachStarts) {
			const yEl = map.get(item.id)
			if (yEl instanceof Y.Map) yEl.set('start', item.point)
		}
		for (const item of detachEnds) {
			const yEl = map.get(item.id)
			if (yEl instanceof Y.Map) yEl.set('end', item.point)
		}
		for (const id of clearParents) {
			const yEl = map.get(id)
			if (yEl instanceof Y.Map) yEl.set('parentId', null)
		}
		if (hasCollisionOrInvalid && elements.length > 0) {
			const freshKeys = rebalanceKeys(elements.length)
			for (let i = 0; i < elements.length; i++) {
				const el = elements[i]!
				const yEl = map.get(el.id)
				if (yEl instanceof Y.Map && freshKeys[i]) {
					yEl.set('z', freshKeys[i])
				}
			}
		}
	}, origin)
	return true
}

/**
 * Non-destructively replace the live board's `meta` and `elements` with a snapshot's
 * state inside a forward Yjs transaction (used for version restore).
 */
export function replaceBoardContent(
	liveDoc: Y.Doc,
	snapshotState: Uint8Array,
	origin = 'huriro:restore'
): void {
	const snapDoc = new Y.Doc()
	try {
		Y.applyUpdate(snapDoc, snapshotState)
		const snapMeta = getBoardMetaMap(snapDoc)
		const snapElements = listBoardElements(snapDoc)
		const snapElementMaps = getBoardElementsMap(snapDoc)

		liveDoc.transact(() => {
			const liveMeta = getBoardMetaMap(liveDoc)
			for (const key of [...liveMeta.keys()]) {
				if (!snapMeta.has(key)) liveMeta.delete(key)
			}
			for (const [key, value] of snapMeta.entries()) {
				liveMeta.set(key, value)
			}

			const liveElements = getBoardElementsMap(liveDoc)
			for (const existingId of [...liveElements.keys()]) {
				liveElements.delete(existingId)
			}

			for (const el of snapElements) {
				const srcMap = snapElementMaps.get(el.id)
				const dstMap = new Y.Map<unknown>()
				liveElements.set(el.id, dstMap)
				if (srcMap instanceof Y.Map) {
					for (const [k, v] of srcMap.entries()) {
						if (k === BOARD_TEXT_FIELD && v instanceof Y.XmlFragment) {
							const clonedFrag = new Y.XmlFragment()
							dstMap.set(BOARD_TEXT_FIELD, clonedFrag)
							const plain = extractXmlFragmentTextFallback(v)
							if (plain.length > 0) setXmlFragmentPlainText(clonedFrag, plain)
						} else {
							dstMap.set(k, v)
						}
					}
				}
			}
		}, origin)
	} finally {
		snapDoc.destroy()
	}
}

function extractXmlFragmentTextFallback(frag: Y.XmlFragment): string {
	const lines: string[] = []
	for (let i = 0; i < frag.length; i++) {
		const node = frag.get(i)
		if (node instanceof Y.XmlElement) {
			let line = ''
			for (let j = 0; j < node.length; j++) {
				const child = node.get(j)
				if (child instanceof Y.XmlText) line += String(child.toString())
			}
			lines.push(line)
		} else if (node instanceof Y.XmlText) {
			lines.push(String(node.toString()))
		}
	}
	return lines.join('\n')
}

/**
 * Collect all unlocked element IDs that should move together during a drag,
 * recursively expanding any selected frames to include their unlocked descendants.
 */
export function collectDragTargetIds(
	elements: readonly BoardElement[],
	selectedIds: readonly string[],
	byId?: ReadonlyMap<string, BoardElement>
): string[] {
	const lookup = byId ?? new Map(elements.map((el) => [el.id, el]))
	const childrenByParent = new Map<string, BoardElement[]>()
	for (const el of elements) {
		if (!el.parentId) continue
		const bucket = childrenByParent.get(el.parentId)
		if (bucket) bucket.push(el)
		else childrenByParent.set(el.parentId, [el])
	}

	const result = new Set<string>()
	const queue = [...selectedIds]
	while (queue.length > 0) {
		const id = queue.shift()!
		if (result.has(id)) continue
		const el = lookup.get(id)
		if (!el || isElementEffectivelyLocked(el, lookup)) continue
		result.add(id)
		if (el.type === 'frame') {
			const children = childrenByParent.get(el.id)
			if (children) {
				for (const child of children) {
					if (!result.has(child.id)) queue.push(child.id)
				}
			}
		}
	}
	return [...result]
}

/**
 * Duplicate `ids` in a single atomic transaction, preserving text, strokes,
 * remapped group IDs, nested frame `parentId`s, and internal connector bindings.
 */
export function duplicateElements(
	doc: Y.Doc,
	ids: readonly string[],
	offset: Point = { x: 28, y: 28 },
	origin = 'huriro:local',
	createdBy?: string
): string[] {
	if (ids.length === 0) return []
	const elements = listBoardElements(doc)
	const byId = new Map(elements.map((el) => [el.id, el]))
	const selectedSet = new Set(ids)
	// Include descendants of selected frames so duplicating a frame duplicates its contents cleanly
	const expandedIds = new Set<string>(selectedSet)
	let added = true
	while (added) {
		added = false
		for (const el of elements) {
			if (!expandedIds.has(el.id) && el.parentId && expandedIds.has(el.parentId)) {
				expandedIds.add(el.id)
				added = true
			}
		}
	}

	const targets = elements.filter((el) => expandedIds.has(el.id))
	if (targets.length === 0) return []

	const idMap = new Map<string, string>()
	const groupMap = new Map<string, string>()
	for (const el of targets) {
		idMap.set(el.id, generateId())
		for (const gid of el.groupIds) {
			if (!groupMap.has(gid)) groupMap.set(gid, generateId())
		}
	}

	const newIds: string[] = []
	doc.transact(() => {
		for (const el of targets) {
			const nextId = idMap.get(el.id)!
			const text = TEXT_BEARING_TYPES.has(el.type) ? getElementPlainText(doc, el.id) : undefined
			const remappedParent = el.parentId ? (idMap.get(el.parentId) ?? null) : null
			const remappedGroups = el.groupIds.map((gid) => groupMap.get(gid) ?? gid)

			const baseInput: CreateBoardElementInput = {
				id: nextId,
				type: el.type,
				x: el.x + offset.x,
				y: el.y + offset.y,
				w: el.w,
				h: el.h,
				rotation: el.rotation,
				parentId: remappedParent,
				groupIds: remappedGroups,
				locked: false,
				style: { ...el.style },
				createdBy: createdBy ?? el.createdBy,
				...(text ? { text } : {})
			}

			let input: CreateBoardElementInput = baseInput
			if (el.type === 'shape') {
				input = { ...baseInput, shape: el.shape }
			} else if (el.type === 'sticky') {
				input = {
					...baseInput,
					colorToken: el.colorToken,
					sizePreset: el.sizePreset,
					...(el.author ? { author: el.author } : {})
				}
			} else if (el.type === 'text') {
				input = { ...baseInput, autoWidth: el.autoWidth }
			} else if (el.type === 'frame') {
				input = { ...baseInput, title: el.title, clipChildren: el.clipChildren }
			} else if (el.type === 'connector') {
				const remapEnd = (end: BoardConnectorEnd): BoardConnectorEnd => {
					if (isBoundConnectorEnd(end)) {
						const mappedTarget = idMap.get(end.elementId)
						if (mappedTarget) return { ...end, elementId: mappedTarget }
						const origTarget = byId.get(end.elementId)
						const resolved = origTarget
							? {
									x: origTarget.x + origTarget.w * end.anchor.x + offset.x,
									y: origTarget.y + origTarget.h * end.anchor.y + offset.y
								}
							: { x: el.x + offset.x, y: el.y + offset.y }
						return resolved
					}
					return { x: end.x + offset.x, y: end.y + offset.y }
				}
				input = {
					...baseInput,
					start: remapEnd(el.start),
					end: remapEnd(el.end),
					route: el.route,
					startArrow: el.startArrow,
					endArrow: el.endArrow
				}
			} else if (el.type === 'stroke') {
				const shifted = decodeStrokePoints(el.points).map(
					([px, py, p]): StrokePoint => [px + offset.x, py + offset.y, p]
				)
				input = {
					...baseInput,
					tool: el.tool,
					color: el.color,
					width: el.width,
					points: encodeStrokePoints(shifted)
				}
			} else if (el.type === 'image') {
				input = {
					...baseInput,
					fileId: el.fileId,
					naturalWidth: el.naturalWidth,
					naturalHeight: el.naturalHeight,
					...(el.crop ? { crop: el.crop } : {})
				}
			} else if (el.type === 'entity_card') {
				input = { ...baseInput, entityType: el.entityType, entityId: el.entityId }
			} else if (el.type === 'bookmark') {
				input = { ...baseInput, url: el.url }
			} else if (el.type === 'embed') {
				input = { ...baseInput, pageId: el.pageId }
			}

			createElement(doc, input, origin)
			if (selectedSet.has(el.id)) {
				newIds.push(nextId)
			}
		}
	}, origin)

	return newIds
}

/** Lock or unlock one or more elements in a single transaction. */
export function toggleElementsLock(
	doc: Y.Doc,
	ids: readonly string[],
	locked: boolean,
	origin = 'huriro:local'
): void {
	if (ids.length === 0) return
	const map = getBoardElementsMap(doc)
	doc.transact(() => {
		for (const id of ids) {
			const yEl = map.get(id)
			if (yEl instanceof Y.Map) {
				yEl.set('locked', locked)
			}
		}
	}, origin)
}

export type BoardAlignment = 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom'

/** Align 2+ unlocked non-connector elements in a single transaction. */
export function alignElements(
	doc: Y.Doc,
	ids: readonly string[],
	alignment: BoardAlignment,
	origin = 'huriro:local'
): void {
	if (ids.length < 2) return
	const elements = listBoardElements(doc)
	const byId = new Map(elements.map((el) => [el.id, el]))
	const targets = ids
		.map((id) => byId.get(id))
		.filter((el): el is BoardElement => Boolean(el))
		.filter((el) => el.type !== 'connector' && !isElementEffectivelyLocked(el, byId))
	if (targets.length < 2) return

	const minX = Math.min(...targets.map((e) => e.x))
	const maxX = Math.max(...targets.map((e) => e.x + e.w))
	const midX = (minX + maxX) / 2
	const minY = Math.min(...targets.map((e) => e.y))
	const maxY = Math.max(...targets.map((e) => e.y + e.h))
	const midY = (minY + maxY) / 2

	const moves: Array<{ id: string; x: number; y: number }> = []
	for (const el of targets) {
		let nx = el.x
		let ny = el.y
		switch (alignment) {
			case 'left':
				nx = minX
				break
			case 'center-h':
				nx = midX - el.w / 2
				break
			case 'right':
				nx = maxX - el.w
				break
			case 'top':
				ny = minY
				break
			case 'center-v':
				ny = midY - el.h / 2
				break
			case 'bottom':
				ny = maxY - el.h
				break
		}
		if (nx !== el.x || ny !== el.y) {
			moves.push({ id: el.id, x: nx, y: ny })
		}
	}
	if (moves.length > 0) {
		moveElements(doc, moves, origin)
	}
}

/** Evenly distribute 3+ unlocked non-connector elements along `axis`. */
export function distributeElements(
	doc: Y.Doc,
	ids: readonly string[],
	axis: 'horizontal' | 'vertical',
	origin = 'huriro:local'
): void {
	if (ids.length < 3) return
	const elements = listBoardElements(doc)
	const byId = new Map(elements.map((el) => [el.id, el]))
	const targets = ids
		.map((id) => byId.get(id))
		.filter((el): el is BoardElement => Boolean(el))
		.filter((el) => el.type !== 'connector' && !isElementEffectivelyLocked(el, byId))
	if (targets.length < 3) return

	const sorted = [...targets].sort((a, b) => (axis === 'horizontal' ? a.x - b.x : a.y - b.y))
	const first = sorted[0]!
	const last = sorted.at(-1)!

	const totalSpan = axis === 'horizontal' ? last.x + last.w - first.x : last.y + last.h - first.y
	const totalSize = sorted.reduce((acc, el) => acc + (axis === 'horizontal' ? el.w : el.h), 0)
	const gap = (totalSpan - totalSize) / (sorted.length - 1)

	let cursor = axis === 'horizontal' ? first.x + first.w + gap : first.y + first.h + gap
	const moves: Array<{ id: string; x: number; y: number }> = []
	for (let i = 1; i < sorted.length - 1; i++) {
		const el = sorted[i]!
		if (axis === 'horizontal') {
			moves.push({ id: el.id, x: cursor, y: el.y })
			cursor += el.w + gap
		} else {
			moves.push({ id: el.id, x: el.x, y: cursor })
			cursor += el.h + gap
		}
	}
	if (moves.length > 0) {
		moveElements(doc, moves, origin)
	}
}

/** Proportionally scale a group of elements from `origGroupRect` to `nextGroupRect`. */
export function resizeElementsGroup(
	doc: Y.Doc,
	items: ReadonlyArray<{ readonly id: string; readonly orig: Rect }>,
	origGroupRect: Rect,
	nextGroupRect: Rect,
	origin = 'huriro:local'
): void {
	if (items.length === 0 || origGroupRect.w <= 0 || origGroupRect.h <= 0) return
	const scaleX = nextGroupRect.w / origGroupRect.w
	const scaleY = nextGroupRect.h / origGroupRect.h
	const map = getBoardElementsMap(doc)

	doc.transact(() => {
		for (const item of items) {
			const yEl = map.get(item.id)
			if (!(yEl instanceof Y.Map)) continue
			const type = yEl.get('type')
			if (type === 'connector' || type === 'stroke') continue
			const nx = nextGroupRect.x + (item.orig.x - origGroupRect.x) * scaleX
			const ny = nextGroupRect.y + (item.orig.y - origGroupRect.y) * scaleY
			const nw = Math.max(16, item.orig.w * scaleX)
			const nh = Math.max(16, item.orig.h * scaleY)
			yEl.set('x', nx)
			yEl.set('y', ny)
			yEl.set('w', nw)
			yEl.set('h', nh)
		}
	}, origin)
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function uint8ArrayToBase64(bytes: Uint8Array): string {
	let out = ''
	for (let i = 0; i < bytes.length; i += 3) {
		const a = bytes[i] ?? 0
		const b = i + 1 < bytes.length ? (bytes[i + 1] ?? 0) : 0
		const c = i + 2 < bytes.length ? (bytes[i + 2] ?? 0) : 0
		const triplet = (a << 16) | (b << 8) | c
		out += BASE64_CHARS[(triplet >> 18) & 0x3f]
		out += BASE64_CHARS[(triplet >> 12) & 0x3f]
		out += i + 1 < bytes.length ? BASE64_CHARS[(triplet >> 6) & 0x3f] : '='
		out += i + 2 < bytes.length ? BASE64_CHARS[triplet & 0x3f] : '='
	}
	return out
}

function serializeElementRecord(el: BoardElement): Record<string, unknown> {
	if (el.type === 'stroke') {
		const { points, ...rest } = el
		return { ...rest, pointsBase64: uint8ArrayToBase64(points) }
	}
	return { ...(el as unknown as Record<string, unknown>) }
}

/**
 * Compute minimal wire `BoardOp`s that transition `beforeElements` into `afterElements`.
 * Pure TypeScript (no DOM/Buffer globals) so mobile clients can sync Y.UndoManager steps.
 */
export function diffBoardElementsToOps(
	beforeElements: readonly BoardElement[],
	beforeTexts: ReadonlyMap<string, string>,
	afterElements: readonly BoardElement[],
	afterTexts: ReadonlyMap<string, string>
): BoardOp[] {
	const beforeById = new Map(beforeElements.map((el) => [el.id, el]))
	const afterById = new Map(afterElements.map((el) => [el.id, el]))
	const ops: BoardOp[] = []

	for (const afterEl of afterElements) {
		const beforeEl = beforeById.get(afterEl.id)
		const afterText = afterTexts.get(afterEl.id) ?? ''
		if (!beforeEl) {
			ops.push({
				op: 'create',
				element: serializeElementRecord(afterEl),
				...(afterText ? { text: afterText } : {})
			})
			continue
		}

		const beforeText = beforeTexts.get(afterEl.id) ?? ''
		const patch: Record<string, unknown> = {}
		const beforeRec = serializeElementRecord(beforeEl)
		const afterRec = serializeElementRecord(afterEl)

		if (beforeEl.type !== afterEl.type) {
			// Element kind changed in place (rare, e.g., sticky conversion): replace cleanly.
			ops.push({ op: 'delete', ids: [afterEl.id] })
			ops.push({
				op: 'create',
				element: afterRec,
				...(afterText ? { text: afterText } : {})
			})
			continue
		}

		for (const [key, val] of Object.entries(afterRec)) {
			if (key === 'id' || key === 'type') continue
			if (JSON.stringify(beforeRec[key]) !== JSON.stringify(val)) {
				patch[key] = val
			}
		}

		const textChanged = beforeText !== afterText
		if (Object.keys(patch).length > 0 || textChanged) {
			ops.push({
				op: 'update',
				id: afterEl.id,
				patch,
				...(textChanged ? { text: afterText } : {})
			})
		}
	}

	const deletedIds: string[] = []
	for (const beforeEl of beforeElements) {
		if (!afterById.has(beforeEl.id)) {
			deletedIds.push(beforeEl.id)
		}
	}
	if (deletedIds.length > 0) {
		ops.push({ op: 'delete', ids: deletedIds })
	}

	return ops
}
