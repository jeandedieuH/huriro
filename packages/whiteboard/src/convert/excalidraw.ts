import type {
	BoardArrowhead,
	BoardConnectorEnd,
	BoardConnectorRoute,
	BoardOp,
	ExcalidrawImportPayload
} from '@huriro/contracts'
import { createRandomId } from '@huriro/editor'
import { encodeStrokePoints, type StrokePoint } from '../strokes/codec'

export interface ImportedEmbeddedImage {
	readonly remoteFileId: string
	readonly localElementId: string
	readonly dataUrl: string
	readonly mimeType: string
}

export interface ImportedRemoteItemRef {
	readonly remoteId: string
	readonly localElementId: string
	readonly remoteType: 'board' | 'item'
}

export interface ExcalidrawConvertResult {
	readonly title: string
	readonly ops: BoardOp[]
	readonly remoteItems: ImportedRemoteItemRef[]
	readonly embeddedImages: ImportedEmbeddedImage[]
	readonly unsupported: string[]
}

function bytesToBase64Pure(bytes: Uint8Array): string {
	const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
	let out = ''
	for (let i = 0; i < bytes.length; i += 3) {
		const a = bytes[i]!
		const b = i + 1 < bytes.length ? bytes[i + 1]! : 0
		const c = i + 2 < bytes.length ? bytes[i + 2]! : 0
		const triple = (a << 16) | (b << 8) | c
		out += chars[(triple >> 18) & 63]
		out += chars[(triple >> 12) & 63]
		out += i + 1 < bytes.length ? chars[(triple >> 6) & 63] : '='
		out += i + 2 < bytes.length ? chars[triple & 63] : '='
	}
	return out
}

function mapArrowhead(raw: unknown): BoardArrowhead {
	switch (raw) {
		case 'arrow':
		case 'bar':
			return 'arrow'
		case 'triangle':
		case 'triangle_outline':
			return 'triangle'
		case 'dot':
		case 'circle':
		case 'circle_outline':
			return 'dot'
		case 'diamond':
		case 'diamond_outline':
			return 'diamond'
		default:
			return 'none'
	}
}

function num(v: unknown, fallback = 0): number {
	return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function str(v: unknown, fallback = ''): string {
	return typeof v === 'string' ? v : fallback
}

/**
 * Normalize an Excalidraw (`.excalidraw`) or Excalidraw Library (`.excalidrawlib`) payload
 * into typed Huriro whiteboard `BoardOp[]`. Hand-drawn roughness is dropped (clean style, Q6).
 */
export function excalidrawToBoard(
	payload: ExcalidrawImportPayload,
	opts: { readonly createdBy?: string | undefined } = {}
): ExcalidrawConvertResult {
	const createdBy = opts.createdBy ?? ''
	const now = Date.now()
	const unsupportedSet = new Set<string>()
	const filesMap = payload.files ?? {}

	// Flatten .excalidrawlib libraryItems cleanly with spacing if top-level elements are absent
	const rawElements: Record<string, unknown>[] = []
	if (Array.isArray(payload.elements) && payload.elements.length > 0) {
		rawElements.push(...payload.elements)
	} else if (Array.isArray(payload.libraryItems)) {
		payload.libraryItems.forEach((item, idx) => {
			const itemEls = Array.isArray(item['elements']) ? (item['elements'] as Record<string, unknown>[]) : []
			const col = idx % 4
			const row = Math.floor(idx / 4)
			const shiftX = col * 360
			const shiftY = row * 280
			for (const el of itemEls) {
				rawElements.push({
					...el,
					x: num(el['x'], 0) + shiftX,
					y: num(el['y'], 0) + shiftY
				})
			}
		})
	}

	const active = rawElements.filter((el) => el['isDeleted'] !== true)

	// Map bound text elements (`containerId`) onto their parent shape instead of duplicating text elements
	const boundTextByContainer = new Map<string, string>()
	const boundTextIds = new Set<string>()
	for (const el of active) {
		if (el['type'] === 'text' && typeof el['containerId'] === 'string' && el['containerId']) {
			const cid = el['containerId']
			const txt = str(el['text'])
			const existing = boundTextByContainer.get(cid)
			boundTextByContainer.set(cid, existing ? `${existing}\n${txt}` : txt)
			if (typeof el['id'] === 'string') boundTextIds.add(el['id'])
		}
	}

	const idMap = new Map<string, string>()
	for (const el of active) {
		const remoteId = str(el['id'])
		if (remoteId && !boundTextIds.has(remoteId)) {
			idMap.set(remoteId, createRandomId())
		}
	}

	// Emit frames first so children can reference parentId cleanly
	const ordered = [...active].sort((a, b) => {
		const af = a['type'] === 'frame' ? 0 : 1
		const bf = b['type'] === 'frame' ? 0 : 1
		return af - bf
	})

	const ops: BoardOp[] = []
	const remoteItems: ImportedRemoteItemRef[] = []
	const embeddedImages: ImportedEmbeddedImage[] = []

	for (const el of ordered) {
		const remoteId = str(el['id']) || createRandomId()
		if (boundTextIds.has(remoteId)) continue

		const localId = idMap.get(remoteId) ?? createRandomId()
		const type = str(el['type'])
		const x = num(el['x'], 0)
		const y = num(el['y'], 0)
		const w = Math.max(4, num(el['width'], 160))
		const h = Math.max(4, num(el['height'], 100))
		const rotation = (num(el['angle'], 0) * 180) / Math.PI
		const frameId = typeof el['frameId'] === 'string' ? (idMap.get(el['frameId']) ?? null) : null
		const strokeColor = str(el['strokeColor'], '#1e293b')
		const bgColor = str(el['backgroundColor'], 'transparent')
		const strokeWidth = Math.max(1, num(el['strokeWidth'], 2))
		const opacity = Math.max(0.05, Math.min(1, num(el['opacity'], 100) / 100))
		const style = {
			fill: bgColor === 'transparent' ? 'transparent' : bgColor,
			stroke: strokeColor,
			strokeWidth,
			opacity
		}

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
					parentId: frameId,
					title: str(el['name'], 'Frame') || 'Frame',
					clipChildren: true,
					style: {},
					createdBy,
					createdAt: now
				}
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'rectangle' || type === 'ellipse' || type === 'diamond') {
			const hasRoundness = Boolean(el['roundness'] && typeof el['roundness'] === 'object')
			const shape =
				type === 'ellipse'
					? 'ellipse'
					: type === 'diamond'
						? 'diamond'
						: hasRoundness
							? 'rounded'
							: 'rectangle'
			const containerText = boundTextByContainer.get(remoteId)
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'shape',
					shape,
					x,
					y,
					w,
					h,
					rotation,
					parentId: frameId,
					style,
					createdBy,
					createdAt: now
				},
				...(containerText ? { text: containerText } : {})
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'text') {
			const text = str(el['text'])
			const fontSize = Math.max(10, Math.min(96, num(el['fontSize'], 16)))
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'text',
					x,
					y,
					w: Math.max(40, w),
					h: Math.max(24, h),
					rotation,
					parentId: frameId,
					autoWidth: true,
					style: { fontSize, textColor: strokeColor, opacity },
					createdBy,
					createdAt: now
				},
				text
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'arrow' || type === 'line') {
			const pts = Array.isArray(el['points']) ? (el['points'] as unknown[]) : []
			const firstPt = Array.isArray(pts[0]) ? (pts[0] as number[]) : [0, 0]
			const lastPt = Array.isArray(pts.at(-1)) ? (pts.at(-1) as number[]) : [w, 0]
			const startPoint = { x: x + num(firstPt[0], 0), y: y + num(firstPt[1], 0) }
			const endPoint = { x: x + num(lastPt[0], w), y: y + num(lastPt[1], 0) }

			const startBinding = el['startBinding'] as Record<string, unknown> | null | undefined
			const endBinding = el['endBinding'] as Record<string, unknown> | null | undefined
			const startMapped =
				startBinding && typeof startBinding['elementId'] === 'string'
					? idMap.get(startBinding['elementId'])
					: undefined
			const endMapped =
				endBinding && typeof endBinding['elementId'] === 'string'
					? idMap.get(endBinding['elementId'])
					: undefined

			const start: BoardConnectorEnd = startMapped
				? { elementId: startMapped, anchor: { x: 0.5, y: 0.5 }, gap: num(startBinding?.['gap'], 4) }
				: startPoint
			const end: BoardConnectorEnd = endMapped
				? { elementId: endMapped, anchor: { x: 0.5, y: 0.5 }, gap: num(endBinding?.['gap'], 4) }
				: endPoint

			const route: BoardConnectorRoute = el['elbowed'] ? 'elbow' : el['roundness'] ? 'curve' : 'straight'
			const containerText = boundTextByContainer.get(remoteId)
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'connector',
					x: Math.min(startPoint.x, endPoint.x),
					y: Math.min(startPoint.y, endPoint.y),
					w: Math.max(8, Math.abs(endPoint.x - startPoint.x)),
					h: Math.max(8, Math.abs(endPoint.y - startPoint.y)),
					parentId: frameId,
					start,
					end,
					route,
					startArrow: type === 'line' ? 'none' : mapArrowhead(el['startArrowhead']),
					endArrow: type === 'line' ? 'none' : mapArrowhead(el['endArrowhead'] ?? 'arrow'),
					style: { stroke: strokeColor, strokeWidth, opacity },
					createdBy,
					createdAt: now
				},
				...(containerText ? { text: containerText } : {})
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'freedraw') {
			const rawPts = Array.isArray(el['points']) ? (el['points'] as unknown[]) : []
			const pressures = Array.isArray(el['pressures']) ? (el['pressures'] as unknown[]) : []
			const strokePoints: StrokePoint[] = rawPts.map((pt, idx) => {
				const arr = Array.isArray(pt) ? (pt as number[]) : [0, 0]
				const p = typeof pressures[idx] === 'number' ? num(pressures[idx], 0.5) : 0.5
				return [x + num(arr[0], 0), y + num(arr[1], 0), p]
			})
			const encoded = encodeStrokePoints(strokePoints)
			ops.push({
				op: 'create',
				element: {
					id: localId,
					type: 'stroke',
					tool: 'pen',
					x,
					y,
					w,
					h,
					parentId: frameId,
					color: strokeColor,
					width: Math.max(1, strokeWidth),
					pointsBase64: bytesToBase64Pure(encoded),
					style: { opacity },
					createdBy,
					createdAt: now
				}
			})
			remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			continue
		}

		if (type === 'image') {
			const remoteFileId = str(el['fileId'])
			const fileRec = remoteFileId ? filesMap[remoteFileId] : undefined
			const dataUrl = fileRec && typeof fileRec['dataURL'] === 'string' ? fileRec['dataURL'] : ''
			const mimeType = fileRec && typeof fileRec['mimeType'] === 'string' ? fileRec['mimeType'] : 'image/png'
			const placeholderFileId = createRandomId()
			if (dataUrl) {
				embeddedImages.push({
					remoteFileId: remoteFileId || localId,
					localElementId: localId,
					dataUrl,
					mimeType
				})
				ops.push({
					op: 'create',
					element: {
						id: localId,
						type: 'image',
						fileId: placeholderFileId,
						naturalWidth: Math.max(1, w),
						naturalHeight: Math.max(1, h),
						x,
						y,
						w,
						h,
						rotation,
						parentId: frameId,
						style: { opacity },
						createdBy,
						createdAt: now
					}
				})
				remoteItems.push({ remoteId, localElementId: localId, remoteType: 'item' })
			} else {
				unsupportedSet.add('image (missing file dataURL)')
			}
			continue
		}

		unsupportedSet.add(type || 'unknown')
	}

	return {
		title: payload.title?.trim() || 'Excalidraw Import',
		ops,
		remoteItems,
		embeddedImages,
		unsupported: [...unsupportedSet]
	}
}
