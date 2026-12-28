import type { BoardArrowhead, BoardConnectorEnd, BoardOp } from '@huriro/contracts'
import {
	applyBoardOps,
	type BoardElement,
	collectDragTargetIds,
	computeArrowheadPolygon,
	computeConnectorPath,
	computeStrokeBounds,
	countBoardElements,
	createEmptyBoardState,
	duplicateElements,
	getElementAnchors,
	getElementBounds,
	getElementPlainText,
	getGroupMemberIds,
	getStickyPaletteEntry,
	isBoundConnectorEnd,
	isElementEffectivelyLocked,
	listBoardElements,
	STICKY_PALETTE_TOKENS,
	type StrokePoint,
	TEXT_BEARING_TYPES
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

/**
 * Plain-data hit target mirrored into a Reanimated SharedValue so Select-tool
 * touch hit-testing runs synchronously on the UI thread with zero JS round-trip.
 */
export interface BoardHitTarget {
	readonly id: string
	readonly type: BoardElement['type']
	readonly x: number
	readonly y: number
	readonly w: number
	readonly h: number
	readonly minX: number
	readonly minY: number
	readonly maxX: number
	readonly maxY: number
	readonly rotation: number
	readonly locked: boolean
	readonly dragIds: readonly string[]
	readonly dragKey: string
	/** Routed polyline vertices for accurate segment-based connector hit-testing on the UI thread. */
	readonly hitPoints?: readonly (readonly [number, number])[] | undefined
}

/** Precompute z-ordered hit targets and expanded drag target IDs (groups & frame children). */
export function buildBoardHitTargets(
	elements: readonly BoardElement[],
	byId: ReadonlyMap<string, BoardElement>,
	boundsById?: ReadonlyMap<
		string,
		{ readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
	>
): BoardHitTarget[] {
	const targets: BoardHitTarget[] = []
	for (const el of elements) {
		const bounds = boundsById?.get(el.id) ?? getElementBounds(el, byId)
		const locked = isElementEffectivelyLocked(el, byId)
		let dragIds: string[] = []
		let hitPoints: Array<readonly [number, number]> | undefined
		if (el.type === 'connector') {
			const routed = computeConnectorPath(el, byId, elements)
			// Keep curve hit-testing lightweight (~9 points max) while preserving exact elbow/straight vertices.
			if (routed.points.length > 10) {
				const step = Math.max(1, Math.floor((routed.points.length - 1) / 8))
				hitPoints = []
				for (let i = 0; i < routed.points.length; i += step) {
					const pt = routed.points[i]
					if (pt) hitPoints.push([pt.x, pt.y])
				}
				const last = routed.points[routed.points.length - 1]
				const prev = hitPoints[hitPoints.length - 1]
				if (last && (!prev || prev[0] !== last.x || prev[1] !== last.y)) {
					hitPoints.push([last.x, last.y])
				}
			} else {
				hitPoints = routed.points.map((pt) => [pt.x, pt.y] as const)
			}
			const bothBound = isBoundConnectorEnd(el.start) && isBoundConnectorEnd(el.end)
			// Doubly-bound connectors are moved via their endpoint handles or attached elements, not body drag.
			if (!locked && !bothBound) {
				const groupMembers = getGroupMemberIds(elements, el.id)
				dragIds = collectDragTargetIds(elements, groupMembers, byId)
			}
		} else if (!locked) {
			const groupMembers = getGroupMemberIds(elements, el.id)
			dragIds = collectDragTargetIds(elements, groupMembers, byId)
		}
		targets.push({
			id: el.id,
			type: el.type,
			x: el.x,
			y: el.y,
			w: el.w,
			h: el.h,
			minX: bounds.minX,
			minY: bounds.minY,
			maxX: bounds.maxX,
			maxY: bounds.maxY,
			rotation: el.rotation,
			locked,
			dragIds,
			dragKey: dragIds.join(','),
			...(hitPoints ? { hitPoints } : {})
		})
	}
	return targets
}

function distanceToSegmentWorklet(
	px: number,
	py: number,
	x1: number,
	y1: number,
	x2: number,
	y2: number
): number {
	'worklet'
	const dx = x2 - x1
	const dy = y2 - y1
	const lenSq = dx * dx + dy * dy
	if (lenSq === 0) return Math.hypot(px - x1, py - y1)
	const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
	return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

/** Worklet-safe point-in-target test with rotation, connector segment distance, and frame title-bar support. */
export function pointInHitTarget(target: BoardHitTarget, px: number, py: number, tolerance: number): boolean {
	'worklet'
	if (target.type === 'connector') {
		const threshold = Math.max(8, tolerance)
		if (
			px < target.minX - threshold ||
			px > target.maxX + threshold ||
			py < target.minY - threshold ||
			py > target.maxY + threshold
		) {
			return false
		}
		const pts = target.hitPoints
		if (pts && pts.length >= 2) {
			for (let i = 0; i < pts.length - 1; i++) {
				const a = pts[i]
				const b = pts[i + 1]
				if (a && b && distanceToSegmentWorklet(px, py, a[0], a[1], b[0], b[1]) <= threshold) {
					return true
				}
			}
			return false
		}
		return true
	}

	if (target.type === 'stroke') {
		return (
			px >= target.minX - tolerance &&
			px <= target.maxX + tolerance &&
			py >= target.minY - tolerance &&
			py <= target.maxY + tolerance
		)
	}

	let lx = px
	let ly = py
	if (target.rotation !== 0) {
		const cx = target.x + target.w / 2
		const cy = target.y + target.h / 2
		const rad = (-target.rotation * Math.PI) / 180
		const cos = Math.cos(rad)
		const sin = Math.sin(rad)
		const dx = px - cx
		const dy = py - cy
		lx = cx + dx * cos - dy * sin
		ly = cy + dx * sin + dy * cos
	}

	if (target.type === 'frame') {
		const titleW = Math.min(Math.max(target.w, 120), 260)
		if (
			lx >= target.x - tolerance &&
			lx <= target.x + titleW + tolerance &&
			ly >= target.y - 28 - tolerance &&
			ly <= target.y + tolerance
		) {
			return true
		}
	}

	return (
		lx >= target.x - tolerance &&
		lx <= target.x + target.w + tolerance &&
		ly >= target.y - tolerance &&
		ly <= target.y + target.h + tolerance
	)
}

function matchesHitTarget(
	target: BoardHitTarget,
	wx: number,
	wy: number,
	tolerance: number,
	hasPendingOffset: boolean,
	pendingDragIds: readonly string[],
	pendingDx: number,
	pendingDy: number
): boolean {
	'worklet'
	let tx = wx
	let ty = wy
	if (hasPendingOffset) {
		for (let j = 0; j < pendingDragIds.length; j++) {
			if (pendingDragIds[j] === target.id) {
				tx = wx - pendingDx
				ty = wy - pendingDy
				break
			}
		}
	}
	return pointInHitTarget(target, tx, ty, tolerance)
}

/**
 * Worklet-safe two-pass touch hit test:
 * 1. Exact hit on top-most non-frame element
 * 2. Screen-scaled touch-slop hit (~14pt) on top-most non-frame element
 * 3. Exact hit on top-most frame, then touch-slop hit on top-most frame
 *
 * Also accounts for any in-flight UI-thread drag offset on `pendingDragIds`
 * so rapid consecutive grabs always match the element's visible on-screen position.
 */
export function hitTestBoardTargets(
	targets: readonly BoardHitTarget[],
	wx: number,
	wy: number,
	zoom: number,
	pendingDragIds: readonly string[] = [],
	pendingDx = 0,
	pendingDy = 0
): BoardHitTarget | null {
	'worklet'
	const slop = Math.max(10, 14 / Math.max(0.2, zoom))
	const hasPendingOffset = pendingDragIds.length > 0 && (pendingDx !== 0 || pendingDy !== 0)

	for (let i = targets.length - 1; i >= 0; i--) {
		const target = targets[i]
		if (!target || target.type === 'frame') continue
		if (matchesHitTarget(target, wx, wy, 0, hasPendingOffset, pendingDragIds, pendingDx, pendingDy)) {
			return target
		}
	}
	for (let i = targets.length - 1; i >= 0; i--) {
		const target = targets[i]
		if (!target || target.type === 'frame') continue
		if (matchesHitTarget(target, wx, wy, slop, hasPendingOffset, pendingDragIds, pendingDx, pendingDy)) {
			return target
		}
	}
	for (let i = targets.length - 1; i >= 0; i--) {
		const target = targets[i]
		if (target?.type !== 'frame') continue
		if (matchesHitTarget(target, wx, wy, 0, hasPendingOffset, pendingDragIds, pendingDx, pendingDy)) {
			return target
		}
	}
	for (let i = targets.length - 1; i >= 0; i--) {
		const target = targets[i]
		if (target?.type !== 'frame') continue
		if (matchesHitTarget(target, wx, wy, slop, hasPendingOffset, pendingDragIds, pendingDx, pendingDy)) {
			return target
		}
	}
	return null
}

/**
 * World-space strokes store points in world coordinates (`offset = 0, 0`),
 * matching `@huriro/whiteboard` and web Pixi/SVG renderers.
 * Legacy mobile strokes stored points normalized near `(0, 0)` with non-zero `(el.x, el.y)`.
 */
export function resolveStrokeRenderOffset(
	el: Extract<BoardElement, { readonly type: 'stroke' }>,
	pts: readonly StrokePoint[]
): { readonly x: number; readonly y: number } {
	if (pts.length === 0 || (Math.abs(el.x) <= 2 && Math.abs(el.y) <= 2)) {
		return { x: 0, y: 0 }
	}
	const bounds = computeStrokeBounds(pts)
	const looksLocalOrigin = Math.abs(bounds.minX) <= 1 && Math.abs(bounds.minY) <= 1
	return looksLocalOrigin ? { x: el.x, y: el.y } : { x: 0, y: 0 }
}

/** Flat anchor port record mirrored into a SharedValue for UI-thread connector endpoint snapping. */
export interface BoardAnchorTarget {
	readonly elementId: string
	readonly ax: number
	readonly ay: number
	readonly x: number
	readonly y: number
	readonly nx: number
	readonly ny: number
}

/** Precompute all bindable element anchor ports for magnetic connector endpoint snapping. */
export function buildBoardAnchorTargets(elements: readonly BoardElement[]): BoardAnchorTarget[] {
	const anchors: BoardAnchorTarget[] = []
	for (const el of elements) {
		if (el.type === 'connector' || el.type === 'stroke') continue
		for (const port of getElementAnchors(el)) {
			anchors.push({
				elementId: el.id,
				ax: port.anchor.x,
				ay: port.anchor.y,
				x: port.point.x,
				y: port.point.y,
				nx: port.normal.x,
				ny: port.normal.y
			})
		}
	}
	return anchors
}

/** Worklet-safe nearest anchor port lookup within `threshold` world units. */
export function findNearestAnchorWorklet(
	anchors: readonly BoardAnchorTarget[],
	wx: number,
	wy: number,
	threshold: number
): BoardAnchorTarget | null {
	'worklet'
	let best: BoardAnchorTarget | null = null
	let bestDist = threshold
	for (let i = anchors.length - 1; i >= 0; i--) {
		const port = anchors[i]
		if (!port) continue
		const dist = Math.hypot(wx - port.x, wy - port.y)
		if (dist <= bestDist) {
			bestDist = dist
			best = port
		}
	}
	return best
}

function resolveConnectorEndForMobile(
	end: BoardConnectorEnd,
	byId: ReadonlyMap<string, BoardElement>
): { readonly x: number; readonly y: number; readonly nx: number; readonly ny: number } {
	if (!isBoundConnectorEnd(end)) {
		return { x: end.x, y: end.y, nx: 0, ny: 0 }
	}
	const target = byId.get(end.elementId)
	if (!target) return { x: 0, y: 0, nx: 0, ny: 0 }
	const cx = target.x + target.w / 2
	const cy = target.y + target.h / 2
	const rawX = target.x + target.w * end.anchor.x
	const rawY = target.y + target.h * end.anchor.y
	let px = rawX
	let py = rawY
	if (target.rotation !== 0) {
		const rad = (target.rotation * Math.PI) / 180
		const cos = Math.cos(rad)
		const sin = Math.sin(rad)
		const dx = rawX - cx
		const dy = rawY - cy
		px = cx + dx * cos - dy * sin
		py = cy + dx * sin + dy * cos
	}
	const adx = end.anchor.x - 0.5
	const ady = end.anchor.y - 0.5
	let lnx = 0
	let lny = 0
	if (Math.abs(adx) >= Math.abs(ady) && Math.abs(adx) > 0.05) {
		lnx = adx > 0 ? 1 : -1
	} else if (Math.abs(ady) > 0.05) {
		lny = ady > 0 ? 1 : -1
	}
	let nx = lnx
	let ny = lny
	if (target.rotation !== 0 && (lnx !== 0 || lny !== 0)) {
		const rad = (target.rotation * Math.PI) / 180
		const cos = Math.cos(rad)
		const sin = Math.sin(rad)
		nx = lnx * cos - lny * sin
		ny = lnx * sin + lny * cos
	}
	const gap = end.gap ?? 0
	return {
		x: gap > 0 ? px + nx * gap : px,
		y: gap > 0 ? py + ny * gap : py,
		nx,
		ny
	}
}

/** Selected connector endpoint metadata shared with the UI thread for direct handle dragging. */
export interface SelectedConnectorEndpoints {
	readonly id: string
	readonly startX: number
	readonly startY: number
	readonly startBound: boolean
	readonly endX: number
	readonly endY: number
	readonly endBound: boolean
}

export function buildSelectedConnectorEndpoints(
	el: Extract<BoardElement, { readonly type: 'connector' }>,
	byId: ReadonlyMap<string, BoardElement>
): SelectedConnectorEndpoints {
	const s = resolveConnectorEndForMobile(el.start, byId)
	const e = resolveConnectorEndForMobile(el.end, byId)
	return {
		id: el.id,
		startX: s.x,
		startY: s.y,
		startBound: isBoundConnectorEnd(el.start),
		endX: e.x,
		endY: e.y,
		endBound: isBoundConnectorEnd(el.end)
	}
}

/** Serializable connector spec used by UI-thread worklets to rubber-band connectors at 60/120fps. */
export interface LiveConnectorSpec {
	readonly id: string
	readonly startX: number
	readonly startY: number
	readonly startNormalX: number
	readonly startNormalY: number
	readonly endX: number
	readonly endY: number
	readonly endNormalX: number
	readonly endNormalY: number
	readonly route: 'straight' | 'elbow' | 'curve'
	readonly startArrow: BoardArrowhead
	readonly endArrow: BoardArrowhead
	readonly strokeWidth: number
	readonly startMoves: boolean
	readonly endMoves: boolean
}

export function buildLiveConnectorSpec(
	el: Extract<BoardElement, { readonly type: 'connector' }>,
	byId: ReadonlyMap<string, BoardElement>,
	startMoves: boolean,
	endMoves: boolean
): LiveConnectorSpec {
	const s = resolveConnectorEndForMobile(el.start, byId)
	const e = resolveConnectorEndForMobile(el.end, byId)
	return {
		id: el.id,
		startX: s.x,
		startY: s.y,
		startNormalX: s.nx,
		startNormalY: s.ny,
		endX: e.x,
		endY: e.y,
		endNormalX: e.nx,
		endNormalY: e.ny,
		route: el.route,
		startArrow: el.startArrow,
		endArrow: el.endArrow,
		strokeWidth: el.style.strokeWidth ?? 2,
		startMoves,
		endMoves
	}
}

export interface LiveConnectorFrame {
	readonly mainPath: string
	readonly startHeadPath: string
	readonly startHeadClosed: boolean
	readonly endHeadPath: string
	readonly endHeadClosed: boolean
	readonly labelX: number
	readonly labelY: number
	readonly startX: number
	readonly startY: number
	readonly endX: number
	readonly endY: number
}

function fmtWorklet(n: number): string {
	'worklet'
	return n.toFixed(1)
}

function buildArrowheadPathWorklet(
	tipX: number,
	tipY: number,
	angle: number,
	kind: BoardArrowhead,
	size: number
): { readonly path: string; readonly closed: boolean } {
	'worklet'
	if (kind === 'none') return { path: '', closed: false }
	const cos = Math.cos(angle)
	const sin = Math.sin(angle)

	if (kind === 'arrow') {
		const lx0 = -size
		const ly0 = -size * 0.5
		const ly2 = size * 0.5
		const p0x = tipX + lx0 * cos - ly0 * sin
		const p0y = tipY + lx0 * sin + ly0 * cos
		const p2x = tipX + lx0 * cos - ly2 * sin
		const p2y = tipY + lx0 * sin + ly2 * cos
		return {
			closed: false,
			path: `M${fmtWorklet(p0x)},${fmtWorklet(p0y)}L${fmtWorklet(tipX)},${fmtWorklet(tipY)}L${fmtWorklet(p2x)},${fmtWorklet(p2y)}`
		}
	}
	if (kind === 'triangle') {
		const lx = -size
		const ly1 = -size * 0.5
		const ly2 = size * 0.5
		const p1x = tipX + lx * cos - ly1 * sin
		const p1y = tipY + lx * sin + ly1 * cos
		const p2x = tipX + lx * cos - ly2 * sin
		const p2y = tipY + lx * sin + ly2 * cos
		return {
			closed: true,
			path: `M${fmtWorklet(tipX)},${fmtWorklet(tipY)}L${fmtWorklet(p1x)},${fmtWorklet(p1y)}L${fmtWorklet(p2x)},${fmtWorklet(p2y)}Z`
		}
	}
	if (kind === 'diamond') {
		const half = size * 0.65
		const hy = half * 0.6
		const p1x = tipX - half * cos + hy * sin
		const p1y = tipY - half * sin - hy * cos
		const p2x = tipX - half * 2 * cos
		const p2y = tipY - half * 2 * sin
		const p3x = tipX - half * cos - hy * sin
		const p3y = tipY - half * sin + hy * cos
		return {
			closed: true,
			path: `M${fmtWorklet(tipX)},${fmtWorklet(tipY)}L${fmtWorklet(p1x)},${fmtWorklet(p1y)}L${fmtWorklet(p2x)},${fmtWorklet(p2y)}L${fmtWorklet(p3x)},${fmtWorklet(p3y)}Z`
		}
	}
	// 'dot' octagon
	const r = size * 0.38
	const cx = tipX - r * cos
	const cy = tipY - r * sin
	let path = ''
	for (let i = 0; i < 8; i++) {
		const a = (Math.PI * 2 * i) / 8
		const px = cx + r * Math.cos(a)
		const py = cy + r * Math.sin(a)
		path += `${i === 0 ? 'M' : 'L'}${fmtWorklet(px)},${fmtWorklet(py)}`
	}
	return { closed: true, path: `${path}Z` }
}

function buildRoundedOrthoPathWorklet(xs: number[], ys: number[], radius: number): string {
	'worklet'
	const n = xs.length
	if (n === 0) return ''
	const x0 = xs[0] ?? 0
	const y0 = ys[0] ?? 0
	if (n === 1) return `M${fmtWorklet(x0)},${fmtWorklet(y0)}`
	if (n === 2)
		return `M${fmtWorklet(x0)},${fmtWorklet(y0)}L${fmtWorklet(xs[1] ?? x0)},${fmtWorklet(ys[1] ?? y0)}`
	let path = `M${fmtWorklet(x0)},${fmtWorklet(y0)}`
	for (let i = 1; i < n - 1; i++) {
		const prevX = xs[i - 1] ?? 0
		const prevY = ys[i - 1] ?? 0
		const curX = xs[i] ?? 0
		const curY = ys[i] ?? 0
		const nextX = xs[i + 1] ?? 0
		const nextY = ys[i + 1] ?? 0
		const d1 = Math.hypot(curX - prevX, curY - prevY)
		const d2 = Math.hypot(nextX - curX, nextY - curY)
		const r = Math.min(radius, d1 / 2, d2 / 2)
		if (r <= 0.5 || d1 === 0 || d2 === 0) {
			path += `L${fmtWorklet(curX)},${fmtWorklet(curY)}`
			continue
		}
		const ax = curX - ((curX - prevX) / d1) * r
		const ay = curY - ((curY - prevY) / d1) * r
		const bx = curX + ((nextX - curX) / d2) * r
		const by = curY + ((nextY - curY) / d2) * r
		path += `L${fmtWorklet(ax)},${fmtWorklet(ay)}Q${fmtWorklet(curX)},${fmtWorklet(curY)} ${fmtWorklet(bx)},${fmtWorklet(by)}`
	}
	path += `L${fmtWorklet(xs[n - 1] ?? x0)},${fmtWorklet(ys[n - 1] ?? y0)}`
	return path
}

/**
 * Worklet-safe live connector routing (straight, curve, elbow + arrowheads + label midpoint).
 * Runs inside Reanimated `useDerivedValue` so bound connectors and dragged endpoints stretch at 60/120fps.
 */
export function computeLiveConnectorFrame(
	spec: LiveConnectorSpec,
	dx: number,
	dy: number,
	overrideStartNx?: number,
	overrideStartNy?: number,
	overrideEndNx?: number,
	overrideEndNy?: number
): LiveConnectorFrame {
	'worklet'
	const sx = spec.startMoves ? spec.startX + dx : spec.startX
	const sy = spec.startMoves ? spec.startY + dy : spec.startY
	const ex = spec.endMoves ? spec.endX + dx : spec.endX
	const ey = spec.endMoves ? spec.endY + dy : spec.endY
	const snx = overrideStartNx !== undefined ? overrideStartNx : spec.startNormalX
	const sny = overrideStartNy !== undefined ? overrideStartNy : spec.startNormalY
	const enx = overrideEndNx !== undefined ? overrideEndNx : spec.endNormalX
	const eny = overrideEndNy !== undefined ? overrideEndNy : spec.endNormalY

	let mainPath = ''
	let startAngle = 0
	let endAngle = 0
	let labelX = (sx + ex) / 2
	let labelY = (sy + ey) / 2

	if (spec.route === 'straight') {
		mainPath = `M${fmtWorklet(sx)},${fmtWorklet(sy)}L${fmtWorklet(ex)},${fmtWorklet(ey)}`
		endAngle = Math.atan2(ey - sy, ex - sx)
		startAngle = endAngle + Math.PI
	} else if (spec.route === 'curve') {
		const dist = Math.hypot(ex - sx, ey - sy)
		const handle = Math.max(40, Math.min(180, dist * 0.45))
		const c1x = snx !== 0 || sny !== 0 ? sx + snx * handle : sx + (ex - sx) * 0.45
		const c1y = snx !== 0 || sny !== 0 ? sy + sny * handle : sy
		const c2x = enx !== 0 || eny !== 0 ? ex + enx * handle : ex - (ex - sx) * 0.45
		const c2y = enx !== 0 || eny !== 0 ? ey + eny * handle : ey
		mainPath = `M${fmtWorklet(sx)},${fmtWorklet(sy)} C${fmtWorklet(c1x)},${fmtWorklet(c1y)} ${fmtWorklet(c2x)},${fmtWorklet(c2y)} ${fmtWorklet(ex)},${fmtWorklet(ey)}`
		// Evaluate cubic Bezier at t=0.5 for label and t=0.05 / t=0.95 for endpoint tangents.
		labelX = 0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * ex
		labelY = 0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ey
		const t1 = 0.05
		const u1 = 1 - t1
		const n1x = u1 * u1 * u1 * sx + 3 * u1 * u1 * t1 * c1x + 3 * u1 * t1 * t1 * c2x + t1 * t1 * t1 * ex
		const n1y = u1 * u1 * u1 * sy + 3 * u1 * u1 * t1 * c1y + 3 * u1 * t1 * t1 * c2y + t1 * t1 * t1 * ey
		const t2 = 0.95
		const u2 = 1 - t2
		const p2x = u2 * u2 * u2 * sx + 3 * u2 * u2 * t2 * c1x + 3 * u2 * t2 * t2 * c2x + t2 * t2 * t2 * ex
		const p2y = u2 * u2 * u2 * sy + 3 * u2 * u2 * t2 * c1y + 3 * u2 * t2 * t2 * c2y + t2 * t2 * t2 * ey
		startAngle = Math.atan2(sy - n1y, sx - n1x)
		endAngle = Math.atan2(ey - p2y, ex - p2x)
	} else {
		// Fast UI-thread orthogonal elbow routing (matches routing.ts stub & midpoint geometry).
		const stub = 24
		const sOutX = snx !== 0 || sny !== 0 ? sx + snx * stub : sx
		const sOutY = snx !== 0 || sny !== 0 ? sy + sny * stub : sy
		const eOutX = enx !== 0 || eny !== 0 ? ex + enx * stub : ex
		const eOutY = enx !== 0 || eny !== 0 ? ey + eny * stub : ey
		const preferH = Math.abs(snx) >= Math.abs(sny)
		const rawXs = preferH
			? [sx, sOutX, (sOutX + eOutX) / 2, (sOutX + eOutX) / 2, eOutX, ex]
			: [sx, sOutX, sOutX, eOutX, eOutX, ex]
		const rawYs = preferH
			? [sy, sOutY, sOutY, eOutY, eOutY, ey]
			: [sy, sOutY, (sOutY + eOutY) / 2, (sOutY + eOutY) / 2, eOutY, ey]

		// Dedupe adjacent duplicates and collinear points.
		const dedupXs: number[] = []
		const dedupYs: number[] = []
		for (let i = 0; i < rawXs.length; i++) {
			const rx = rawXs[i] ?? 0
			const ry = rawYs[i] ?? 0
			const len = dedupXs.length
			if (
				len > 0 &&
				Math.abs((dedupXs[len - 1] ?? 0) - rx) < 0.5 &&
				Math.abs((dedupYs[len - 1] ?? 0) - ry) < 0.5
			) {
				continue
			}
			dedupXs.push(rx)
			dedupYs.push(ry)
		}
		const xs: number[] = []
		const ys: number[] = []
		for (let i = 0; i < dedupXs.length; i++) {
			const cx = dedupXs[i] ?? 0
			const cy = dedupYs[i] ?? 0
			if (i > 0 && i < dedupXs.length - 1) {
				const ax = xs[xs.length - 1] ?? 0
				const ay = ys[ys.length - 1] ?? 0
				const nx = dedupXs[i + 1] ?? 0
				const ny = dedupYs[i + 1] ?? 0
				const sameX = Math.abs(ax - cx) < 0.5 && Math.abs(cx - nx) < 0.5
				const sameY = Math.abs(ay - cy) < 0.5 && Math.abs(cy - ny) < 0.5
				if (sameX || sameY) continue
			}
			xs.push(cx)
			ys.push(cy)
		}

		mainPath = buildRoundedOrthoPathWorklet(xs, ys, 8)
		const n = xs.length
		const pNextX = n >= 2 ? (xs[1] ?? ex) : ex
		const pNextY = n >= 2 ? (ys[1] ?? ey) : ey
		const pPrevX = n >= 2 ? (xs[n - 2] ?? sx) : sx
		const pPrevY = n >= 2 ? (ys[n - 2] ?? sy) : sy
		startAngle = Math.atan2(sy - pNextY, sx - pNextX)
		endAngle = Math.atan2(ey - pPrevY, ex - pPrevX)

		// Midpoint along polyline for label placement.
		let total = 0
		for (let i = 0; i < n - 1; i++) {
			total += Math.hypot((xs[i + 1] ?? 0) - (xs[i] ?? 0), (ys[i + 1] ?? 0) - (ys[i] ?? 0))
		}
		if (total > 0) {
			const half = total / 2
			let acc = 0
			for (let i = 0; i < n - 1; i++) {
				const ax = xs[i] ?? 0
				const ay = ys[i] ?? 0
				const bx = xs[i + 1] ?? 0
				const by = ys[i + 1] ?? 0
				const seg = Math.hypot(bx - ax, by - ay)
				if (acc + seg >= half && seg > 0) {
					const t = (half - acc) / seg
					labelX = ax + (bx - ax) * t
					labelY = ay + (by - ay) * t
					break
				}
				acc += seg
			}
		}
	}

	const headSize = 10 + spec.strokeWidth
	const startHead = buildArrowheadPathWorklet(sx, sy, startAngle, spec.startArrow, headSize)
	const endHead = buildArrowheadPathWorklet(ex, ey, endAngle, spec.endArrow, headSize)

	return {
		mainPath,
		startHeadPath: startHead.path,
		startHeadClosed: startHead.closed,
		endHeadPath: endHead.path,
		endHeadClosed: endHead.closed,
		labelX,
		labelY,
		startX: sx,
		startY: sy,
		endX: ex,
		endY: ey
	}
}

export type ElementLayerDirection = 'front' | 'forward' | 'backward' | 'back'

export interface ElementLayerAvailability {
	readonly canBringForward: boolean
	readonly canSendBackward: boolean
}

export interface BoardElementSummary {
	readonly title: string
	readonly subtitle?: string | undefined
}

/**
 * Resolve the element IDs an element-level long-press action applies to:
 * frames act on themselves (keeping child management explicit), while grouped
 * elements expand to their outermost group members to match selection behavior.
 */
export function resolveElementActionTargetIds(
	elements: readonly BoardElement[],
	elementId: string
): readonly string[] {
	const el = elements.find((item) => item.id === elementId)
	if (!el) return []
	if (el.type === 'frame' || el.groupIds.length === 0) return [el.id]
	return getGroupMemberIds(elements, el.id)
}

/**
 * Walk the `parentId` chain (with cycle guard) to find the nearest locked
 * ancestor frame when an element is indirectly locked by its container.
 */
export function findLockedAncestorFrame(
	el: BoardElement,
	byId: ReadonlyMap<string, BoardElement>
): Extract<BoardElement, { readonly type: 'frame' }> | null {
	const visited = new Set<string>([el.id])
	let cursor = el.parentId
	while (cursor) {
		if (visited.has(cursor)) break
		visited.add(cursor)
		const parent = byId.get(cursor)
		if (!parent) break
		if (parent.locked && parent.type === 'frame') return parent
		cursor = parent.parentId
	}
	return null
}

/** Determine whether an element can move higher or lower in z-order. */
export function getElementLayerAvailability(
	elements: readonly BoardElement[],
	id: string
): ElementLayerAvailability {
	const idx = elements.findIndex((el) => el.id === id)
	if (idx < 0 || elements.length <= 1) {
		return { canBringForward: false, canSendBackward: false }
	}
	return {
		canBringForward: idx < elements.length - 1,
		canSendBackward: idx > 0
	}
}

/**
 * Build the exact wire `reorder` BoardOp for moving `id` along the z-stack.
 * Returns `null` when the element is missing or already at the target boundary.
 */
export function buildElementReorderOp(
	elements: readonly BoardElement[],
	id: string,
	direction: ElementLayerDirection
): BoardOp | null {
	const idx = elements.findIndex((el) => el.id === id)
	if (idx < 0 || elements.length <= 1) return null

	if (direction === 'front') {
		const last = elements.at(-1)
		if (!last || last.id === id) return null
		return { op: 'reorder', id, beforeId: null, afterId: last.id }
	}
	if (direction === 'back') {
		const first = elements[0]
		if (!first || first.id === id) return null
		return { op: 'reorder', id, beforeId: first.id, afterId: null }
	}
	if (direction === 'forward') {
		if (idx >= elements.length - 1) return null
		const afterEl = elements[idx + 1]
		const beforeEl = elements[idx + 2] ?? null
		if (!afterEl) return null
		return { op: 'reorder', id, beforeId: beforeEl?.id ?? null, afterId: afterEl.id }
	}
	if (idx <= 0) return null
	const beforeEl = elements[idx - 1]
	const afterEl = elements[idx - 2] ?? null
	if (!beforeEl) return null
	return { op: 'reorder', id, beforeId: beforeEl.id, afterId: afterEl?.id ?? null }
}

/**
 * Convert a live `BoardElement` into a JSON/wire-safe `create` `BoardOp` so
 * locally duplicated elements replicate identically via `applyBoardOps`.
 */
export function elementToCreateBoardOp(el: BoardElement, text?: string): BoardOp {
	if (el.type === 'stroke') {
		const { points, ...rest } = el
		return {
			op: 'create',
			element: {
				...rest,
				pointsBase64: encodeBytesToBase64(points)
			}
		}
	}
	return {
		op: 'create',
		element: { ...el },
		...(text !== undefined && TEXT_BEARING_TYPES.has(el.type) ? { text } : {})
	}
}

/**
 * Duplicate `ids` in `doc` and emit wire-safe `create` ops for every newly
 * created element (including descendants of duplicated frames) in z-order.
 */
export function duplicateBoardElementsWithOps(
	doc: Y.Doc,
	ids: readonly string[],
	offset: { readonly x: number; readonly y: number } = { x: 28, y: 28 },
	origin = MOBILE_BOARD_LOCAL_ORIGIN
): { readonly createdIds: readonly string[]; readonly ops: readonly BoardOp[] } {
	if (ids.length === 0) return { createdIds: [], ops: [] }
	const beforeIds = new Set(listBoardElements(doc).map((el) => el.id))
	const createdIds = duplicateElements(doc, ids, offset, origin)
	if (createdIds.length === 0) return { createdIds: [], ops: [] }

	const ops: BoardOp[] = []
	for (const el of listBoardElements(doc)) {
		if (beforeIds.has(el.id)) continue
		const text = TEXT_BEARING_TYPES.has(el.type) ? getElementPlainText(doc, el.id) : undefined
		ops.push(elementToCreateBoardOp(el, text))
	}
	return { createdIds, ops }
}

/** Build a concise human-readable title and optional subtitle for the element actions sheet. */
export function describeBoardElement(el: BoardElement, text?: string): BoardElementSummary {
	const trimmedText = text?.trim().replace(/\s+/g, ' ')
	const excerpt = trimmedText && trimmedText.length > 0 ? trimmedText.slice(0, 64) : undefined

	switch (el.type) {
		case 'sticky':
			return { title: 'Sticky note', subtitle: excerpt }
		case 'shape':
			return {
				title: `Shape · ${el.shape.replace('-', ' ')}`,
				subtitle: excerpt
			}
		case 'text':
			return { title: 'Text', subtitle: excerpt }
		case 'frame':
			return {
				title: 'Frame',
				subtitle: el.title.trim() || undefined
			}
		case 'connector':
			return {
				title: 'Connector',
				subtitle: excerpt ?? `${el.route[0]?.toUpperCase() ?? ''}${el.route.slice(1)} route`
			}
		case 'stroke':
			return {
				title: el.tool === 'highlighter' ? 'Highlighter stroke' : 'Pen stroke'
			}
		case 'entity_card':
			return {
				title: 'Entity card',
				subtitle: `${el.entityType} #${el.entityId.slice(0, 6)}`
			}
		case 'image':
			return { title: 'Image' }
		case 'bookmark':
			return {
				title: 'Bookmark',
				subtitle: el.url.replace(/^https?:\/\//i, '').slice(0, 64) || undefined
			}
		case 'embed':
			return { title: 'Embedded page' }
	}
}
