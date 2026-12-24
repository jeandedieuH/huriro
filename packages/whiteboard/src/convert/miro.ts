import type {
	BoardArrowhead,
	BoardConnectorEnd,
	BoardConnectorRoute,
	BoardOp,
	BoardShapeKind,
	MiroImportPayload
} from '@huriro/contracts'
import { createRandomId } from '@huriro/editor'
import type { ImportedRemoteItemRef } from './excalidraw'

export interface ImportedRemoteImageUrl {
	readonly remoteItemId: string
	readonly localElementId: string
	readonly url: string
}

export interface MiroConvertResult {
	readonly title: string
	readonly ops: BoardOp[]
	readonly remoteItems: ImportedRemoteItemRef[]
	readonly remoteImages: ImportedRemoteImageUrl[]
	readonly unsupported: string[]
}

function stripHtmlTags(raw: string): string {
	return raw
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/p>\s*<p[^>]*>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/gi, "'")
		.trim()
}

function num(v: unknown, fallback = 0): number {
	return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function str(v: unknown, fallback = ''): string {
	return typeof v === 'string' ? v : fallback
}

function mapMiroStickyColor(raw: unknown): string {
	const name = str(raw).toLowerCase()
	if (name.includes('blue') || name.includes('cyan')) return 'sticky-blue'
	if (name.includes('green')) return 'sticky-green'
	if (name.includes('pink') || name.includes('red') || name.includes('magenta')) return 'sticky-pink'
	if (name.includes('violet') || name.includes('purple')) return 'sticky-purple'
	if (name.includes('orange')) return 'sticky-orange'
	return 'sticky-yellow'
}

function mapMiroShape(raw: unknown): BoardShapeKind {
	switch (str(raw).toLowerCase()) {
		case 'round_rectangle':
			return 'rounded'
		case 'circle':
		case 'ellipse':
			return 'ellipse'
		case 'rhombus':
		case 'diamond':
			return 'diamond'
		case 'triangle':
			return 'triangle'
		case 'hexagon':
			return 'hexagon'
		case 'parallelogram':
			return 'parallelogram'
		case 'can':
		case 'cylinder':
			return 'cylinder'
		case 'star':
			return 'star'
		case 'cloud':
			return 'cloud'
		case 'left_arrow':
			return 'arrow-left'
		case 'right_arrow':
			return 'arrow-right'
		case 'wedge_round_rectangle_callout':
			return 'speech'
		default:
			return 'rectangle'
	}
}

function mapMiroArrowhead(raw: unknown): BoardArrowhead {
	switch (str(raw).toLowerCase()) {
		case 'none':
		case '':
			return 'none'
		case 'stealth':
		case 'arrow':
			return 'arrow'
		case 'filled_triangle':
		case 'triangle':
			return 'triangle'
		case 'filled_oval':
		case 'oval':
			return 'dot'
		case 'filled_diamond':
		case 'diamond':
			return 'diamond'
		default:
			return 'arrow'
	}
}

/**
 * Normalize a Miro REST API v2 board payload (`items` + `connectors`) into Huriro `BoardOp[]`.
 * Unsupported item types become labelled placeholders + entries in `unsupported` (§11).
 */
export function miroToBoard(
	payload: MiroImportPayload,
	opts: { readonly createdBy?: string | undefined } = {}
): MiroConvertResult {
	const createdBy = opts.createdBy ?? ''
	const now = Date.now()
	const items = Array.isArray(payload.items) ? payload.items : []
	const connectors = Array.isArray(payload.connectors) ? payload.connectors : []
	const unsupportedSet = new Set<string>()

	const idMap = new Map<string, string>()
	for (const item of items) {
		const rid = str(item['id'])
		if (rid) idMap.set(rid, createRandomId())
	}
	for (const conn of connectors) {
		const rid = str(conn['id'])
		if (rid) idMap.set(rid, createRandomId())
	}

	// Calculate frame top-left coordinates first so child items with `relativeTo: 'parent_top_left'` resolve accurately
	const frameOrigins = new Map<string, { x: number; y: number }>()
	for (const item of items) {
		if (item['type'] !== 'frame') continue
		const rid = str(item['id'])
		const geom = (item['geometry'] as Record<string, unknown> | undefined) ?? {}
		const pos = (item['position'] as Record<string, unknown> | undefined) ?? {}
		const w = Math.max(40, num(geom['width'], 400))
		const h = Math.max(40, num(geom['height'], 300))
		frameOrigins.set(rid, {
			x: num(pos['x'], 0) - w / 2,
			y: num(pos['y'], 0) - h / 2
		})
	}

	const orderedItems = [...items].sort((a, b) => {
		const af = a['type'] === 'frame' ? 0 : 1
		const bf = b['type'] === 'frame' ? 0 : 1
		return af - bf
	})

	const ops: BoardOp[] = []
	const remoteItems: ImportedRemoteItemRef[] = []
	const remoteImages: ImportedRemoteImageUrl[] = []

	for (const item of orderedItems) {
		const remoteId = str(item['id']) || createRandomId()
		const localId = idMap.get(remoteId) ?? createRandomId()
		const type = str(item['type'])
		const data = (item['data'] as Record<string, unknown> | undefined) ?? {}
		const styleRaw = (item['style'] as Record<string, unknown> | undefined) ?? {}
		const geom = (item['geometry'] as Record<string, unknown> | undefined) ?? {}
		const pos = (item['position'] as Record<string, unknown> | undefined) ?? {}
		const parentRec = (item['parent'] as Record<string, unknown> | undefined) ?? null
		const parentRemoteId = parentRec && typeof parentRec['id'] === 'string' ? parentRec['id'] : null
		const parentId = parentRemoteId ? (idMap.get(parentRemoteId) ?? null) : null

		const w = Math.max(24, num(geom['width'], type === 'sticky_note' ? 200 : 160))
		const h = Math.max(24, num(geom['height'], type === 'sticky_note' ? 200 : 100))
		const relative = str(pos['relativeTo']) === 'parent_top_left'
		const parentOrigin = relative && parentRemoteId ? frameOrigins.get(parentRemoteId) : undefined
		const x = (parentOrigin?.x ?? 0) + num(pos['x'], 0) - w / 2
		const y = (parentOrigin?.y ?? 0) + num(pos['y'], 0) - h / 2
		const rotation = num(geom['rotation'], 0)

		if (type === 'frame') {
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'frame',
					x,
					y,
					w,
					h,
					rotation,
					title: stripHtmlTags(str(data['title'], 'Frame')) || 'Frame',
					clipChildren: true,
					style: {},
					createdBy,
					createdAt: now
				}
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'sticky_note') {
			const content = stripHtmlTags(str(data['content']))
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'sticky',
					colorToken: mapMiroStickyColor(styleRaw['fillColor']),
					sizePreset: w >= 240 ? 'l' : w <= 170 ? 's' : 'm',
					x,
					y,
					w,
					h,
					rotation,
					parentId,
					style: {},
					createdBy,
					createdAt: now
				},
				text: content
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'shape') {
			const content = stripHtmlTags(str(data['content']))
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'shape',
					shape: mapMiroShape(data['shape']),
					x,
					y,
					w,
					h,
					rotation,
					parentId,
					style: {
						...(typeof styleRaw['fillColor'] === 'string' ? { fill: styleRaw['fillColor'] } : {}),
						...(typeof styleRaw['borderColor'] === 'string' ? { stroke: styleRaw['borderColor'] } : {})
					},
					createdBy,
					createdAt: now
				},
				...(content ? { text: content } : {})
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'text') {
			const content = stripHtmlTags(str(data['content']))
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'text',
					x,
					y,
					w,
					h,
					rotation,
					parentId,
					autoWidth: true,
					style: {},
					createdBy,
					createdAt: now
				},
				text: content
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'card' || type === 'app_card') {
			const title = stripHtmlTags(str(data['title']))
			const desc = stripHtmlTags(str(data['description']))
			const label = [title, desc].filter(Boolean).join('\n') || '[Card]'
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'sticky',
					colorToken: 'sticky-blue',
					sizePreset: 'm',
					x,
					y,
					w: Math.max(200, w),
					h: Math.max(140, h),
					rotation,
					parentId,
					style: {},
					createdBy,
					createdAt: now
				},
				text: label
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'image') {
			const imageUrl =
				str(data['imageUrl']) || str((item['links'] as Record<string, unknown> | undefined)?.['self'])
			const placeholderFileId = createRandomId()
			if (imageUrl.startsWith('https://') || imageUrl.startsWith('http://')) {
				remoteImages.push({
					remoteItemId: remoteId,
					localElementId: localId,
					url: imageUrl
				})
				ops.push({
					op: 'create',
					element: {
						id: localId,
						type: 'image',
						fileId: placeholderFileId,
						naturalWidth: w,
						naturalHeight: h,
						x,
						y,
						w,
						h,
						rotation,
						parentId,
						style: {},
						createdBy,
						createdAt: now
					}
				})
				remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			} else {
				unsupportedSet.add('image (missing url)')
			}
			continue
		}

		if (type === 'connector') {
			// Connectors may appear in items or in the dedicated connectors array
			connectors.push(item)
			continue
		}

		// Unsupported item → labelled placeholder + report entry (§11)
		const fallbackType = type || 'unknown'
		unsupportedSet.add(fallbackType)
		const fallbackTitle = stripHtmlTags(str(data['title'] ?? data['content']))
		ops.push({
			op: 'create',
			element: {
				id: localId,
				type: 'shape',
				shape: 'rounded',
				x,
				y,
				w,
				h,
				rotation,
				parentId,
				style: { fill: 'transparent' },
				createdBy,
				createdAt: now
			},
			text: `[Unsupported Miro ${fallbackType}]${fallbackTitle ? ` ${fallbackTitle}` : ''}`
		})
		remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
	}

	const seenConnectorIds = new Set<string>()
	for (const conn of connectors) {
		const remoteId = str(conn['id']) || createRandomId()
		if (seenConnectorIds.has(remoteId)) continue
		seenConnectorIds.add(remoteId)
		const localId = idMap.get(remoteId) ?? createRandomId()
		const startRec = (conn['startItem'] as Record<string, unknown> | undefined) ?? {}
		const endRec = (conn['endItem'] as Record<string, unknown> | undefined) ?? {}
		const startMapped = typeof startRec['id'] === 'string' ? idMap.get(startRec['id']) : undefined
		const endMapped = typeof endRec['id'] === 'string' ? idMap.get(endRec['id']) : undefined
		const startPos = (startRec['position'] as Record<string, unknown> | undefined) ?? {}
		const endPos = (endRec['position'] as Record<string, unknown> | undefined) ?? {}

		const start: BoardConnectorEnd = startMapped
			? {
					elementId: startMapped,
					anchor: {
						x: Math.max(0, Math.min(1, num(startPos['x'], 50) / 100)),
						y: Math.max(0, Math.min(1, num(startPos['y'], 50) / 100))
					}
				}
			: { x: 0, y: 0 }
		const end: BoardConnectorEnd = endMapped
			? {
					elementId: endMapped,
					anchor: {
						x: Math.max(0, Math.min(1, num(endPos['x'], 50) / 100)),
						y: Math.max(0, Math.min(1, num(endPos['y'], 50) / 100))
					}
				}
			: { x: 160, y: 0 }

		const shapeRaw = str(conn['shape']).toLowerCase()
		const route: BoardConnectorRoute =
			shapeRaw === 'curved' ? 'curve' : shapeRaw === 'straight' ? 'straight' : 'elbow'
		const styleRaw = (conn['style'] as Record<string, unknown> | undefined) ?? {}
		const captions = Array.isArray(conn['captions']) ? (conn['captions'] as Record<string, unknown>[]) : []
		const label = captions
			.map((c) => stripHtmlTags(str(c['content'])))
			.filter(Boolean)
			.join(' ')

		ops.push({
			op: 'create',
			element: {
				id: localId,
				type: 'connector',
				x: 0,
				y: 0,
				w: 120,
				h: 40,
				start,
				end,
				route,
				startArrow: mapMiroArrowhead(styleRaw['startStrokeCap']),
				endArrow: mapMiroArrowhead(styleRaw['endStrokeCap'] ?? 'stealth'),
				style: {
					...(typeof styleRaw['strokeColor'] === 'string' ? { stroke: styleRaw['strokeColor'] } : {})
				},
				createdBy,
				createdAt: now
			},
			...(label ? { text: label } : {})
		})
		remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
	}

	return {
		title: payload.title?.trim() || 'Miro Import',
		ops,
		remoteItems,
		remoteImages,
		unsupported: [...unsupportedSet]
	}
}
