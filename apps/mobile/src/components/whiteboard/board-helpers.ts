import type { BoardOp } from '@huriro/contracts'
import {
	applyBoardOps,
	type BoardElement,
	computeArrowheadPolygon,
	computeConnectorPath,
	countBoardElements,
	createEmptyBoardState,
	getStickyPaletteEntry,
	listBoardElements,
	STICKY_PALETTE_TOKENS
} from '@huriro/whiteboard'
import * as Y from 'yjs'

export type MobileBoardTool = 'select' | 'pan' | 'sticky' | 'pen' | 'highlighter' | 'comment' | 'react'

export const MOBILE_BOARD_LOCAL_ORIGIN = 'mobile:board-native'

export interface BoardCamera {
	readonly x: number
	readonly y: number
	readonly zoom: number
}

export function encodeBytesToBase64(bytes: Uint8Array): string {
	let bin = ''
	for (let i = 0; i < bytes.byteLength; i++) {
		bin += String.fromCharCode(bytes[i] ?? 0)
	}
	return btoa(bin)
}

export function decodeBase64ToBytes(b64: string): Uint8Array {
	if (!b64) return new Uint8Array()
	const bin = atob(b64)
	const out = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) {
		out[i] = bin.charCodeAt(i)
	}
	return out
}

export function clampMobileZoom(zoom: number): number {
	return Math.max(0.2, Math.min(4, zoom))
}

export function resolveStickyColors(
	token: string,
	dark: boolean
): { readonly fill: string; readonly text: string; readonly stroke: string } {
	const entry = getStickyPaletteEntry(token)
	return {
		fill: dark ? entry.darkBg : entry.lightBg,
		text: dark ? entry.darkText : entry.lightText,
		stroke: entry.border
	}
}

/**
 * Hydrates a Y.Doc from a base64 update snapshot (initializing an empty board if empty).
 */
export function hydrateBoardYDoc(doc: Y.Doc, stateBase64?: string | null): void {
	if (stateBase64 && stateBase64.length > 0) {
		const bytes = decodeBase64ToBytes(stateBase64)
		if (bytes.byteLength > 0) {
			Y.applyUpdate(doc, bytes)
			if (countBoardElements(doc) >= 0) return
		}
	}
	if (listBoardElements(doc).length === 0) {
		const empty = createEmptyBoardState()
		Y.applyUpdate(doc, empty.state)
	}
}

export function applyRemoteBoardOps(doc: Y.Doc, ops: readonly BoardOp[], origin = 'mobile:remote'): void {
	applyBoardOps(doc, ops, origin)
}

export const MOBILE_STICKY_COLORS: readonly string[] = STICKY_PALETTE_TOKENS.map((p) => p.token)
export const MOBILE_DEFAULT_STICKY_COLOR = 'sticky-yellow'
export const MOBILE_PEN_COLORS = ['#111827', '#2563eb', '#dc2626', '#16a34a', '#7c3aed', '#d97706'] as const
export const MOBILE_HIGHLIGHTER_COLORS = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4'] as const
export const MOBILE_QUICK_REACTIONS = ['👍', '🎉', '❤️', '🔥', '👀'] as const

function fmt(n: number): string {
	return n.toFixed(1)
}

/** Build a closed/open SVG path string from 2D points with an optional world offset. */
export function pointsToPath(
	points: readonly (readonly [number, number])[],
	closed = false,
	offsetX = 0,
	offsetY = 0
): string {
	if (points.length === 0) return ''
	const [first, ...rest] = points
	if (!first) return ''
	const parts = [`M${fmt(first[0] + offsetX)},${fmt(first[1] + offsetY)}`]
	for (const pt of rest) {
		parts.push(`L${fmt(pt[0] + offsetX)},${fmt(pt[1] + offsetY)}`)
	}
	if (closed) parts.push('Z')
	return parts.join('')
}

export function pointObjectsToPath(
	points: readonly { readonly x: number; readonly y: number }[],
	closed = false
): string {
	if (points.length === 0) return ''
	const [first, ...rest] = points
	if (!first) return ''
	const parts = [`M${fmt(first.x)},${fmt(first.y)}`]
	for (const pt of rest) {
		parts.push(`L${fmt(pt.x)},${fmt(pt.y)}`)
	}
	if (closed) parts.push('Z')
	return parts.join('')
}

export function roundedPolylinePath(
	points: readonly { readonly x: number; readonly y: number }[],
	radius: number
): string {
	if (points.length === 0) return ''
	if (points.length <= 2) return pointObjectsToPath(points)
	const first = points[0]
	if (!first) return ''
	const cmds: string[] = [`M${fmt(first.x)},${fmt(first.y)}`]
	for (let i = 1; i < points.length - 1; i++) {
		const prev = points[i - 1]
		const cur = points[i]
		const next = points[i + 1]
		if (!prev || !cur || !next) continue
		const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y)
		const d2 = Math.hypot(next.x - cur.x, next.y - cur.y)
		const r = Math.min(radius, d1 / 2, d2 / 2)
		if (r <= 0.5 || d1 === 0 || d2 === 0) {
			cmds.push(`L${fmt(cur.x)},${fmt(cur.y)}`)
			continue
		}
		const ax = cur.x - ((cur.x - prev.x) / d1) * r
		const ay = cur.y - ((cur.y - prev.y) / d1) * r
		const bx = cur.x + ((next.x - cur.x) / d2) * r
		const by = cur.y + ((next.y - cur.y) / d2) * r
		cmds.push(`L${fmt(ax)},${fmt(ay)}`)
		cmds.push(`Q${fmt(cur.x)},${fmt(cur.y)} ${fmt(bx)},${fmt(by)}`)
	}
	const last = points[points.length - 1]
	if (last) cmds.push(`L${fmt(last.x)},${fmt(last.y)}`)
	return cmds.join('')
}

export interface ConnectorGeometry {
	readonly path: string
	readonly startHeadPath?: string
	readonly startHeadClosed?: boolean
	readonly endHeadPath?: string
	readonly endHeadClosed?: boolean
	readonly labelPoint: { readonly x: number; readonly y: number }
}

export function connectorGeometry(
	el: Extract<BoardElement, { readonly type: 'connector' }>,
	byId: ReadonlyMap<string, BoardElement>,
	allElements: readonly BoardElement[]
): ConnectorGeometry {
	const routed = computeConnectorPath(el, byId, allElements)
	let path = ''
	const p0 = routed.points[0]
	const p1 = routed.points[routed.points.length - 1]
	if (el.route === 'curve' && routed.curveControls && p0 && p1) {
		const { c1, c2 } = routed.curveControls
		path = `M${fmt(p0.x)},${fmt(p0.y)} C${fmt(c1.x)},${fmt(c1.y)} ${fmt(c2.x)},${fmt(c2.y)} ${fmt(p1.x)},${fmt(p1.y)}`
	} else if (el.route === 'elbow' && routed.points.length >= 3) {
		path = roundedPolylinePath(routed.points, 8)
	} else {
		path = pointObjectsToPath(routed.points)
	}

	const startPt = routed.points[0]
	const endPt = routed.points[routed.points.length - 1]
	const sw = el.style.strokeWidth ?? 2
	const startHead =
		startPt && el.startArrow !== 'none'
			? computeArrowheadPolygon(startPt, routed.startAngle, el.startArrow, 10 + sw)
			: null
	const endHead =
		endPt && el.endArrow !== 'none'
			? computeArrowheadPolygon(endPt, routed.endAngle, el.endArrow, 10 + sw)
			: null
	return {
		path,
		...(startHead
			? {
					startHeadPath: pointObjectsToPath(startHead.points, startHead.closed),
					startHeadClosed: startHead.closed
				}
			: {}),
		...(endHead
			? {
					endHeadPath: pointObjectsToPath(endHead.points, endHead.closed),
					endHeadClosed: endHead.closed
				}
			: {}),
		labelPoint: routed.labelPoint
	}
}

export interface GridPaths {
	readonly dots: string
	readonly lines: string
}

/** Build screen-space dot/grid paths for the visible viewport. */
export function buildGridPaths(
	background: 'dots' | 'grid' | 'none',
	gridSize: number,
	camera: BoardCamera,
	width: number,
	height: number
): GridPaths {
	if (background === 'none' || width <= 0 || height <= 0) return { dots: '', lines: '' }
	const step = gridSize * camera.zoom
	if (step < 12) return { dots: '', lines: '' }
	const startX = ((camera.x % step) + step) % step
	const startY = ((camera.y % step) + step) % step
	if (background === 'grid') {
		const lines: string[] = []
		for (let x = startX; x <= width; x += step) {
			lines.push(`M${fmt(x)},0V${fmt(height)}`)
		}
		for (let y = startY; y <= height; y += step) {
			lines.push(`M0,${fmt(y)}H${fmt(width)}`)
		}
		return { dots: '', lines: lines.join('') }
	}
	const dots: string[] = []
	for (let x = startX; x <= width; x += step) {
		for (let y = startY; y <= height; y += step) {
			dots.push(`M${fmt(x)},${fmt(y)}h0.01`)
		}
	}
	return { dots: dots.join(''), lines: '' }
}
