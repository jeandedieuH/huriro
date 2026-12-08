import type {
	BoardArrowhead,
	BoardBackgroundKind,
	BoardBookmarkElementDto,
	BoardConnectorElementDto,
	BoardConnectorEnd,
	BoardConnectorRoute,
	BoardElementDto,
	BoardElementStyle,
	BoardElementType,
	BoardEmbedElementDto,
	BoardEntityCardElementDto,
	BoardFrameElementDto,
	BoardImageElementDto,
	BoardMetaDto,
	BoardShapeElementDto,
	BoardShapeKind,
	BoardStickyElementDto,
	BoardStickySize,
	BoardStrokeElementDto,
	BoardStrokeTool,
	BoardTextElementDto
} from '@huriro/contracts'
import { comparePositions } from '@huriro/domain'
import * as Y from 'yjs'
import { BOARD_SCHEMA_VERSION, DEFAULT_GRID_SIZE } from '../constants'
import { decodeStrokePoints, encodeStrokePoints, type StrokePoint } from '../strokes/codec'

export const BOARD_META_KEY = 'meta'
export const BOARD_ELEMENTS_KEY = 'elements'
export const BOARD_SESSION_KEY = 'session'
export const BOARD_GHOST_KEY = 'ghost'
export const BOARD_TEXT_FIELD = 'text'

export type BoardElement =
	| Exclude<BoardElementDto, BoardStrokeElementDto>
	| (Omit<BoardStrokeElementDto, 'pointsBase64'> & {
			readonly points: Uint8Array
	  })

export const TEXT_BEARING_TYPES = new Set<BoardElementType>(['shape', 'sticky', 'text', 'connector'])

export interface BoardInitOptions {
	readonly background?: BoardBackgroundKind | undefined
	readonly gridSize?: number | undefined
	readonly createdFromTemplate?: string | undefined
}

export function getBoardMetaMap(doc: Y.Doc): Y.Map<unknown> {
	return doc.getMap(BOARD_META_KEY)
}

export function getBoardElementsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
	return doc.getMap<Y.Map<unknown>>(BOARD_ELEMENTS_KEY)
}

export function getBoardSessionMap(doc: Y.Doc): Y.Map<unknown> {
	return doc.getMap(BOARD_SESSION_KEY)
}

export function getBoardGhostMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
	return doc.getMap<Y.Map<unknown>>(BOARD_GHOST_KEY)
}

/** Create an initialized empty whiteboard `Y.Doc` at `schemaVersion = 1`. */
export function createEmptyBoardYDoc(opts: BoardInitOptions = {}): Y.Doc {
	const doc = new Y.Doc()
	doc.transact(() => {
		const meta = getBoardMetaMap(doc)
		meta.set('schemaVersion', BOARD_SCHEMA_VERSION)
		meta.set('background', opts.background ?? 'dots')
		meta.set('gridSize', opts.gridSize ?? DEFAULT_GRID_SIZE)
		if (opts.createdFromTemplate) {
			meta.set('createdFromTemplate', opts.createdFromTemplate)
		}
		// Touch root maps so they exist in the encoded Y.Doc state.
		getBoardElementsMap(doc)
		getBoardSessionMap(doc)
		getBoardGhostMap(doc)
	}, 'huriro:init')
	return doc
}

export function createEmptyBoardState(opts: BoardInitOptions = {}): {
	readonly state: Uint8Array
	readonly stateVector: Uint8Array
} {
	const doc = createEmptyBoardYDoc(opts)
	try {
		return {
			state: Y.encodeStateAsUpdate(doc),
			stateVector: Y.encodeStateVector(doc)
		}
	} finally {
		doc.destroy()
	}
}

/** True when the Y.Doc carries board metadata (`meta.schemaVersion`) or board elements. */
export function isBoardYDoc(doc: Y.Doc): boolean {
	const meta = doc.share.get(BOARD_META_KEY)
	if (meta instanceof Y.Map && meta.has('schemaVersion')) return true
	const els = doc.share.get(BOARD_ELEMENTS_KEY)
	return els instanceof Y.Map && els.size > 0
}

/** Idempotent forward upgrade for older boards opened by newer clients/servers. */
export function upgradeBoard(doc: Y.Doc, origin = 'huriro:upgrade'): void {
	const meta = getBoardMetaMap(doc)
	const currentVersion = Number(meta.get('schemaVersion') ?? 0)
	if (currentVersion >= BOARD_SCHEMA_VERSION && meta.has('background') && meta.has('gridSize')) {
		return
	}
	doc.transact(() => {
		if (!meta.has('schemaVersion') || currentVersion < BOARD_SCHEMA_VERSION) {
			meta.set('schemaVersion', BOARD_SCHEMA_VERSION)
		}
		if (!meta.has('background')) {
			meta.set('background', 'dots')
		}
		if (!meta.has('gridSize')) {
			meta.set('gridSize', DEFAULT_GRID_SIZE)
		}
	}, origin)
}

export function readBoardMeta(doc: Y.Doc): BoardMetaDto {
	const meta = getBoardMetaMap(doc)
	const bgRaw = meta.get('background')
	const background: BoardBackgroundKind =
		bgRaw === 'dots' || bgRaw === 'grid' || bgRaw === 'none' ? bgRaw : 'dots'
	const gridRaw = Number(meta.get('gridSize'))
	const gridSize = Number.isFinite(gridRaw) && gridRaw >= 4 ? gridRaw : DEFAULT_GRID_SIZE
	const schemaVersion = Math.max(1, Math.floor(Number(meta.get('schemaVersion') ?? BOARD_SCHEMA_VERSION)))
	const defaultStyle = meta.get('defaultStyle') as BoardElementStyle | undefined
	const createdFromTemplate = meta.get('createdFromTemplate')
	return {
		schemaVersion,
		background,
		gridSize,
		...(defaultStyle ? { defaultStyle } : {}),
		...(typeof createdFromTemplate === 'string' && createdFromTemplate ? { createdFromTemplate } : {})
	}
}

function asString(v: unknown, fallback = ''): string {
	return typeof v === 'string' ? v : fallback
}

function asNumber(v: unknown, fallback = 0): number {
	return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function asBoolean(v: unknown, fallback = false): boolean {
	return typeof v === 'boolean' ? v : fallback
}

function asStringArray(v: unknown): string[] {
	if (!Array.isArray(v)) return []
	return v.filter((item): item is string => typeof item === 'string')
}

function asStyle(v: unknown): BoardElementStyle {
	if (!v || typeof v !== 'object') return {}
	return v as BoardElementStyle
}

function asConnectorEnd(v: unknown): BoardConnectorEnd {
	if (v && typeof v === 'object') {
		const rec = v as Record<string, unknown>
		if (typeof rec['elementId'] === 'string' && rec['anchor'] && typeof rec['anchor'] === 'object') {
			const anchor = rec['anchor'] as Record<string, unknown>
			return {
				elementId: rec['elementId'],
				anchor: {
					x: asNumber(anchor['x'], 0.5),
					y: asNumber(anchor['y'], 0.5)
				},
				...(typeof rec['gap'] === 'number' ? { gap: rec['gap'] } : {})
			}
		}
		return {
			x: asNumber(rec['x'], 0),
			y: asNumber(rec['y'], 0)
		}
	}
	return { x: 0, y: 0 }
}

/** Read a single element `Y.Map` into a typed `BoardElement`. Returns `null` if invalid/missing type. */
export function readBoardElement(id: string, yEl: Y.Map<unknown>): BoardElement | null {
	const type = yEl.get('type') as BoardElementType | undefined
	if (!type) return null

	const base = {
		id,
		x: asNumber(yEl.get('x'), 0),
		y: asNumber(yEl.get('y'), 0),
		w: Math.max(0, asNumber(yEl.get('w'), 0)),
		h: Math.max(0, asNumber(yEl.get('h'), 0)),
		rotation: asNumber(yEl.get('rotation'), 0),
		z: asString(yEl.get('z'), 'V'),
		parentId: typeof yEl.get('parentId') === 'string' ? (yEl.get('parentId') as string) : null,
		groupIds: asStringArray(yEl.get('groupIds')),
		locked: asBoolean(yEl.get('locked'), false),
		style: asStyle(yEl.get('style')),
		createdBy: asString(yEl.get('createdBy'), ''),
		createdAt: asNumber(yEl.get('createdAt'), 0)
	}

	switch (type) {
		case 'shape':
			return {
				...base,
				type: 'shape',
				shape: asString(yEl.get('shape'), 'rectangle') as BoardShapeKind
			} satisfies BoardShapeElementDto
		case 'sticky': {
			const sizeRaw = yEl.get('sizePreset')
			const sizePreset: BoardStickySize = sizeRaw === 's' || sizeRaw === 'l' ? sizeRaw : 'm'
			const authorRaw = yEl.get('author')
			return {
				...base,
				type: 'sticky',
				colorToken: asString(yEl.get('colorToken'), 'sticky-yellow'),
				sizePreset,
				...(typeof authorRaw === 'string' ? { author: authorRaw } : {})
			} satisfies BoardStickyElementDto
		}
		case 'text':
			return {
				...base,
				type: 'text',
				autoWidth: asBoolean(yEl.get('autoWidth'), true)
			} satisfies BoardTextElementDto
		case 'frame':
			return {
				...base,
				type: 'frame',
				title: asString(yEl.get('title'), 'Frame'),
				clipChildren: asBoolean(yEl.get('clipChildren'), true)
			} satisfies BoardFrameElementDto
		case 'connector':
			return {
				...base,
				type: 'connector',
				start: asConnectorEnd(yEl.get('start')),
				end: asConnectorEnd(yEl.get('end')),
				route: asString(yEl.get('route'), 'elbow') as BoardConnectorRoute,
				startArrow: asString(yEl.get('startArrow'), 'none') as BoardArrowhead,
				endArrow: asString(yEl.get('endArrow'), 'arrow') as BoardArrowhead
			} satisfies BoardConnectorElementDto
		case 'stroke': {
			const rawPts = yEl.get('points')
			const points =
				rawPts instanceof Uint8Array
					? rawPts
					: Array.isArray(rawPts)
						? encodeStrokePoints(rawPts as StrokePoint[])
						: new Uint8Array()
			return {
				...base,
				type: 'stroke',
				tool: asString(yEl.get('tool'), 'pen') as BoardStrokeTool,
				color: asString(yEl.get('color'), '#111827'),
				width: Math.max(1, asNumber(yEl.get('width'), 3)),
				points
			}
		}
		case 'image': {
			const cropRaw = yEl.get('crop') as BoardImageElementDto['crop'] | undefined
			return {
				...base,
				type: 'image',
				fileId: asString(yEl.get('fileId'), ''),
				naturalWidth: Math.max(1, asNumber(yEl.get('naturalWidth'), 100)),
				naturalHeight: Math.max(1, asNumber(yEl.get('naturalHeight'), 100)),
				...(cropRaw ? { crop: cropRaw } : {})
			} satisfies BoardImageElementDto
		}
		case 'entity_card':
			return {
				...base,
				type: 'entity_card',
				// `issue` is the pre-0041 persisted spelling; read it as `task`.
				entityType:
					asString(yEl.get('entityType'), 'task') === 'issue'
						? 'task'
						: asString(yEl.get('entityType'), 'task'),
				entityId: asString(yEl.get('entityId'), '')
			} satisfies BoardEntityCardElementDto
		case 'bookmark':
			return {
				...base,
				type: 'bookmark',
				url: asString(yEl.get('url'), '')
			} satisfies BoardBookmarkElementDto
		case 'embed':
			return {
				...base,
				type: 'embed',
				pageId: asString(yEl.get('pageId'), '')
			} satisfies BoardEmbedElementDto
		default:
			return null
	}
}

/** List all valid elements ordered back-to-front by fractional `z` index (tie-broken by `id`). */
export function listBoardElements(doc: Y.Doc): BoardElement[] {
	const map = getBoardElementsMap(doc)
	const out: BoardElement[] = []
	for (const [id, yEl] of map.entries()) {
		if (!(yEl instanceof Y.Map)) continue
		const parsed = readBoardElement(id, yEl)
		if (parsed) out.push(parsed)
	}
	out.sort((a, b) => {
		const cmp = comparePositions(a.z, b.z)
		return cmp !== 0 ? cmp : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
	})
	return out
}

export function countBoardElements(doc: Y.Doc): number {
	return getBoardElementsMap(doc).size
}

export function getElementTextFragment(doc: Y.Doc, elementId: string): Y.XmlFragment | null {
	const yEl = getBoardElementsMap(doc).get(elementId)
	if (!(yEl instanceof Y.Map)) return null
	const frag = yEl.get(BOARD_TEXT_FIELD)
	return frag instanceof Y.XmlFragment ? frag : null
}

export function getStrokeElementPoints(
	element: Pick<BoardElement & { type: 'stroke' }, 'points'>
): StrokePoint[] {
	return decodeStrokePoints(element.points)
}
