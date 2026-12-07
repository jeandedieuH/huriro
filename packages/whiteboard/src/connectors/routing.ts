import type { BoardArrowhead, BoardConnectorElementDto, BoardConnectorEnd } from '@huriro/contracts'
import type { BoardElement } from '../schema/board-doc'

interface Point {
	readonly x: number
	readonly y: number
}

interface Aabb {
	readonly minX: number
	readonly minY: number
	readonly maxX: number
	readonly maxY: number
}

function isBoundEnd(
	end: BoardConnectorEnd
): end is Extract<BoardConnectorEnd, { readonly elementId: string }> {
	return 'elementId' in end && typeof end.elementId === 'string'
}

export interface ElementAnchor {
	readonly anchor: { readonly x: number; readonly y: number }
	readonly point: Point
	readonly normal: Point
}

export interface AnchorMatch {
	readonly elementId: string
	readonly anchor: { readonly x: number; readonly y: number }
	readonly point: Point
}

export interface ConnectorPathResult {
	readonly points: readonly Point[]
	readonly labelPoint: Point
	readonly startAngle: number
	readonly endAngle: number
	readonly curveControls?: {
		readonly c1: Point
		readonly c2: Point
	}
}

function rotatePointAround(p: Point, center: Point, deg: number): Point {
	if (deg === 0) return p
	const rad = (deg * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const dx = p.x - center.x
	const dy = p.y - center.y
	return {
		x: center.x + dx * cos - dy * sin,
		y: center.y + dx * sin + dy * cos
	}
}

function rotateNormal(n: Point, deg: number): Point {
	if (deg === 0) return n
	const rad = (deg * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	return {
		x: n.x * cos - n.y * sin,
		y: n.x * sin + n.y * cos
	}
}

/** Standard cardinal anchor ports (top, right, bottom, left, center) for bindable elements. */
export function getElementAnchors(el: BoardElement): readonly ElementAnchor[] {
	if (el.type === 'connector' || el.type === 'stroke') return []
	const cx = el.x + el.w / 2
	const cy = el.y + el.h / 2
	const center = { x: cx, y: cy }
	const defs: Array<{ anchor: { x: number; y: number }; normal: Point }> = [
		{ anchor: { x: 0.5, y: 0 }, normal: { x: 0, y: -1 } },
		{ anchor: { x: 1, y: 0.5 }, normal: { x: 1, y: 0 } },
		{ anchor: { x: 0.5, y: 1 }, normal: { x: 0, y: 1 } },
		{ anchor: { x: 0, y: 0.5 }, normal: { x: -1, y: 0 } },
		{ anchor: { x: 0.5, y: 0.5 }, normal: { x: 0, y: 0 } }
	]
	return defs.map((d) => ({
		anchor: d.anchor,
		point: rotatePointAround(
			{ x: el.x + el.w * d.anchor.x, y: el.y + el.h * d.anchor.y },
			center,
			el.rotation
		),
		normal: rotateNormal(d.normal, el.rotation)
	}))
}

/** Find the closest anchor port within `threshold` world units. */
export function findNearestAnchor(
	elements: readonly BoardElement[],
	worldPoint: Point,
	threshold = 18,
	excludeIds?: ReadonlySet<string>
): AnchorMatch | null {
	let best: AnchorMatch | null = null
	let bestDist = threshold
	for (let i = elements.length - 1; i >= 0; i--) {
		const el = elements[i]!
		if (excludeIds?.has(el.id)) continue
		if (el.type === 'connector' || el.type === 'stroke') continue
		for (const port of getElementAnchors(el)) {
			const dist = Math.hypot(worldPoint.x - port.point.x, worldPoint.y - port.point.y)
			if (dist <= bestDist) {
				bestDist = dist
				best = {
					elementId: el.id,
					anchor: port.anchor,
					point: port.point
				}
			}
		}
	}
	return best
}

function resolveEndWithNormal(
	end: BoardConnectorEnd,
	byId: ReadonlyMap<string, BoardElement>
): { readonly point: Point; readonly normal: Point; readonly element?: BoardElement } {
	if (!isBoundEnd(end)) {
		return { point: { x: end.x, y: end.y }, normal: { x: 0, y: 0 } }
	}
	const target = byId.get(end.elementId)
	if (!target) {
		return { point: { x: 0, y: 0 }, normal: { x: 0, y: 0 } }
	}
	const center = { x: target.x + target.w / 2, y: target.y + target.h / 2 }
	const rawPoint = {
		x: target.x + target.w * end.anchor.x,
		y: target.y + target.h * end.anchor.y
	}
	const point = rotatePointAround(rawPoint, center, target.rotation)

	// Determine outward normal from normalized anchor offset
	const dx = end.anchor.x - 0.5
	const dy = end.anchor.y - 0.5
	let localNormal: Point = { x: 0, y: 0 }
	if (Math.abs(dx) >= Math.abs(dy) && Math.abs(dx) > 0.05) {
		localNormal = { x: dx > 0 ? 1 : -1, y: 0 }
	} else if (Math.abs(dy) > 0.05) {
		localNormal = { x: 0, y: dy > 0 ? 1 : -1 }
	}
	const normal = rotateNormal(localNormal, target.rotation)
	const gap = end.gap ?? 0
	return {
		point: gap > 0 ? { x: point.x + normal.x * gap, y: point.y + normal.y * gap } : point,
		normal,
		element: target
	}
}

function elementObstacleBox(el: BoardElement, margin = 16): Aabb {
	return {
		minX: el.x - margin,
		minY: el.y - margin,
		maxX: el.x + el.w + margin,
		maxY: el.y + el.h + margin
	}
}

function segmentIntersectsBox(a: Point, b: Point, box: Aabb): boolean {
	const minX = Math.min(a.x, b.x)
	const maxX = Math.max(a.x, b.x)
	const minY = Math.min(a.y, b.y)
	const maxY = Math.max(a.y, b.y)
	if (maxX < box.minX || minX > box.maxX || maxY < box.minY || minY > box.maxY) return false
	return true
}

function pathIntersectsAnyBox(pts: readonly Point[], boxes: readonly Aabb[]): boolean {
	for (let i = 0; i < pts.length - 1; i++) {
		const a = pts[i]!
		const b = pts[i + 1]!
		for (const box of boxes) {
			if (segmentIntersectsBox(a, b, box)) return true
		}
	}
	return false
}

function dedupeCollinearOrtho(pts: readonly Point[]): Point[] {
	const clean: Point[] = []
	for (const pt of pts) {
		const prev = clean.at(-1)
		if (prev && Math.abs(prev.x - pt.x) < 0.5 && Math.abs(prev.y - pt.y) < 0.5) continue
		clean.push(pt)
	}
	if (clean.length <= 2) return clean
	const out: Point[] = [clean[0]!]
	for (let i = 1; i < clean.length - 1; i++) {
		const a = out.at(-1)!
		const b = clean[i]!
		const c = clean[i + 1]!
		const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5
		const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5
		if (!sameX && !sameY) out.push(b)
	}
	out.push(clean.at(-1)!)
	return out
}

function routeElbow(
	start: Point,
	startNormal: Point,
	end: Point,
	endNormal: Point,
	endpointBoxes: readonly Aabb[],
	interveningBoxes: readonly Aabb[]
): Point[] {
	const stub = 24
	const sOut: Point =
		startNormal.x !== 0 || startNormal.y !== 0
			? { x: start.x + startNormal.x * stub, y: start.y + startNormal.y * stub }
			: start
	const eOut: Point =
		endNormal.x !== 0 || endNormal.y !== 0
			? { x: end.x + endNormal.x * stub, y: end.y + endNormal.y * stub }
			: end

	const midX = (sOut.x + eOut.x) / 2
	const midY = (sOut.y + eOut.y) / 2

	const candidateHFirst = dedupeCollinearOrtho([
		start,
		sOut,
		{ x: midX, y: sOut.y },
		{ x: midX, y: eOut.y },
		eOut,
		end
	])
	const candidateVFirst = dedupeCollinearOrtho([
		start,
		sOut,
		{ x: sOut.x, y: midY },
		{ x: eOut.x, y: midY },
		eOut,
		end
	])
	const candidateDirectH = dedupeCollinearOrtho([start, sOut, { x: eOut.x, y: sOut.y }, eOut, end])
	const candidateDirectV = dedupeCollinearOrtho([start, sOut, { x: sOut.x, y: eOut.y }, eOut, end])

	const preferH = Math.abs(startNormal.x) >= Math.abs(startNormal.y)
	const orderedCandidates = preferH
		? [candidateHFirst, candidateDirectH, candidateVFirst, candidateDirectV]
		: [candidateVFirst, candidateDirectV, candidateHFirst, candidateDirectH]

	const isBlocked = (pts: readonly Point[]) =>
		pathIntersectsAnyBox(pts, interveningBoxes) || pathIntersectsAnyBox(pts.slice(1, -1), endpointBoxes)

	for (const cand of orderedCandidates) {
		if (!isBlocked(cand)) {
			return cand
		}
	}

	const allBoxes = [...endpointBoxes, ...interveningBoxes]
	// Obstacle-avoidance detour: route above, below, left, or right of the combined obstacle envelope.
	if (allBoxes.length > 0) {
		let minX = Number.POSITIVE_INFINITY
		let minY = Number.POSITIVE_INFINITY
		let maxX = Number.NEGATIVE_INFINITY
		let maxY = Number.NEGATIVE_INFINITY
		for (const box of allBoxes) {
			if (box.minX < minX) minX = box.minX
			if (box.minY < minY) minY = box.minY
			if (box.maxX > maxX) maxX = box.maxX
			if (box.maxY > maxY) maxY = box.maxY
		}
		const pad = 20
		const detours: Point[][] = [
			dedupeCollinearOrtho([
				start,
				sOut,
				{ x: sOut.x, y: minY - pad },
				{ x: eOut.x, y: minY - pad },
				eOut,
				end
			]),
			dedupeCollinearOrtho([
				start,
				sOut,
				{ x: sOut.x, y: maxY + pad },
				{ x: eOut.x, y: maxY + pad },
				eOut,
				end
			]),
			dedupeCollinearOrtho([
				start,
				sOut,
				{ x: minX - pad, y: sOut.y },
				{ x: minX - pad, y: eOut.y },
				eOut,
				end
			]),
			dedupeCollinearOrtho([
				start,
				sOut,
				{ x: maxX + pad, y: sOut.y },
				{ x: maxX + pad, y: eOut.y },
				eOut,
				end
			])
		]
		let best = detours[0]!
		let bestLen = Number.POSITIVE_INFINITY
		for (const d of detours) {
			if (isBlocked(d)) continue
			const len = polylineLength(d)
			if (len < bestLen) {
				bestLen = len
				best = d
			}
		}
		if (Number.isFinite(bestLen)) return best
	}

	return orderedCandidates[0]!
}

function polylineLength(pts: readonly Point[]): number {
	let len = 0
	for (let i = 0; i < pts.length - 1; i++) {
		len += Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y)
	}
	return len
}

function midpointAlongPolyline(pts: readonly Point[]): Point {
	if (pts.length === 0) return { x: 0, y: 0 }
	if (pts.length === 1) return pts[0]!
	const total = polylineLength(pts)
	if (total === 0) return pts[0]!
	const half = total / 2
	let acc = 0
	for (let i = 0; i < pts.length - 1; i++) {
		const a = pts[i]!
		const b = pts[i + 1]!
		const seg = Math.hypot(b.x - a.x, b.y - a.y)
		if (acc + seg >= half && seg > 0) {
			const t = (half - acc) / seg
			return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
		}
		acc += seg
	}
	return pts[Math.floor(pts.length / 2)]!
}

function sampleCubicBezier(p0: Point, c1: Point, c2: Point, p1: Point, segments = 20): Point[] {
	const pts: Point[] = []
	for (let i = 0; i <= segments; i++) {
		const t = i / segments
		const u = 1 - t
		const tt = t * t
		const uu = u * u
		const uuu = uu * u
		const ttt = tt * t
		pts.push({
			x: uuu * p0.x + 3 * uu * t * c1.x + 3 * u * tt * c2.x + ttt * p1.x,
			y: uuu * p0.y + 3 * uu * t * c1.y + 3 * u * tt * c2.y + ttt * p1.y
		})
	}
	return pts
}

/**
 * Compute routed polyline points, Bezier curve controls (for `'curve'`), label midpoint,
 * and endpoint tangent angles for a connector element.
 */
export function computeConnectorPath(
	connector: Pick<BoardConnectorElementDto, 'id' | 'start' | 'end' | 'route'>,
	byId: ReadonlyMap<string, BoardElement>,
	obstacles?: readonly BoardElement[]
): ConnectorPathResult {
	const s = resolveEndWithNormal(connector.start, byId)
	const e = resolveEndWithNormal(connector.end, byId)

	if (connector.route === 'straight') {
		const angle = Math.atan2(e.point.y - s.point.y, e.point.x - s.point.x)
		return {
			points: [s.point, e.point],
			labelPoint: { x: (s.point.x + e.point.x) / 2, y: (s.point.y + e.point.y) / 2 },
			startAngle: angle + Math.PI,
			endAngle: angle
		}
	}

	if (connector.route === 'curve') {
		const dist = Math.hypot(e.point.x - s.point.x, e.point.y - s.point.y)
		const handle = Math.max(40, Math.min(180, dist * 0.45))
		const c1: Point =
			s.normal.x !== 0 || s.normal.y !== 0
				? { x: s.point.x + s.normal.x * handle, y: s.point.y + s.normal.y * handle }
				: { x: s.point.x + (e.point.x - s.point.x) * 0.45, y: s.point.y }
		const c2: Point =
			e.normal.x !== 0 || e.normal.y !== 0
				? { x: e.point.x + e.normal.x * handle, y: e.point.y + e.normal.y * handle }
				: { x: e.point.x - (e.point.x - s.point.x) * 0.45, y: e.point.y }
		const pts = sampleCubicBezier(s.point, c1, c2, e.point, 20)
		const pNext = pts[1] ?? e.point
		const pPrev = pts.at(-2) ?? s.point
		return {
			points: pts,
			labelPoint: pts[Math.floor(pts.length / 2)] ?? s.point,
			startAngle: Math.atan2(s.point.y - pNext.y, s.point.x - pNext.x),
			endAngle: Math.atan2(e.point.y - pPrev.y, e.point.x - pPrev.x),
			curveControls: { c1, c2 }
		}
	}

	// Elbow routing with obstacle avoidance
	const endpointBoxes: Aabb[] = []
	if (s.element) endpointBoxes.push(elementObstacleBox(s.element, 10))
	if (e.element && e.element.id !== s.element?.id) endpointBoxes.push(elementObstacleBox(e.element, 10))
	const interveningBoxes: Aabb[] = []
	const obstacleList = obstacles ?? (byId.size <= 500 ? [...byId.values()] : [])
	for (const ob of obstacleList) {
		if (ob.id === connector.id || ob.id === s.element?.id || ob.id === e.element?.id) continue
		if (ob.type === 'connector' || ob.type === 'stroke' || ob.type === 'frame') continue
		interveningBoxes.push(elementObstacleBox(ob, 12))
	}

	const pts = routeElbow(s.point, s.normal, e.point, e.normal, endpointBoxes, interveningBoxes)
	const pNext = pts[1] ?? e.point
	const pPrev = pts.at(-2) ?? s.point
	return {
		points: pts,
		labelPoint: midpointAlongPolyline(pts),
		startAngle: Math.atan2(s.point.y - pNext.y, s.point.x - pNext.x),
		endAngle: Math.atan2(e.point.y - pPrev.y, e.point.x - pPrev.x)
	}
}

/** Generate closed polygon vertices (or open V wings for `'arrow'`) for an arrowhead at `tip`. */
export function computeArrowheadPolygon(
	tip: Point,
	angle: number,
	kind: BoardArrowhead,
	size = 11
): { readonly points: readonly Point[]; readonly closed: boolean } {
	if (kind === 'none') return { points: [], closed: false }
	const cos = Math.cos(angle)
	const sin = Math.sin(angle)
	const rot = (lx: number, ly: number): Point => ({
		x: tip.x + lx * cos - ly * sin,
		y: tip.y + lx * sin + ly * cos
	})

	if (kind === 'arrow') {
		return {
			closed: false,
			points: [rot(-size, -size * 0.5), tip, rot(-size, size * 0.5)]
		}
	}
	if (kind === 'triangle') {
		return {
			closed: true,
			points: [tip, rot(-size, -size * 0.5), rot(-size, size * 0.5)]
		}
	}
	if (kind === 'diamond') {
		const half = size * 0.65
		return {
			closed: true,
			points: [tip, rot(-half, -half * 0.6), rot(-half * 2, 0), rot(-half, half * 0.6)]
		}
	}
	// 'dot' approximated as an 8-point octagon
	const r = size * 0.38
	const center = rot(-r, 0)
	const pts: Point[] = []
	for (let i = 0; i < 8; i++) {
		const a = (Math.PI * 2 * i) / 8
		pts.push({ x: center.x + r * Math.cos(a), y: center.y + r * Math.sin(a) })
	}
	return { closed: true, points: pts }
}
