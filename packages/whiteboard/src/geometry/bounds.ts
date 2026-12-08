import type { BoardConnectorEnd } from '@huriro/contracts'
import { computeConnectorPath } from '../connectors/routing'
import type { BoardElement } from '../schema/board-doc'
import { decodeStrokePoints } from '../strokes/codec'

export interface Rect {
	readonly x: number
	readonly y: number
	readonly w: number
	readonly h: number
}

export interface Point {
	readonly x: number
	readonly y: number
}

export interface Aabb {
	readonly minX: number
	readonly minY: number
	readonly maxX: number
	readonly maxY: number
}

export function isBoundConnectorEnd(
	end: BoardConnectorEnd
): end is Extract<BoardConnectorEnd, { readonly elementId: string }> {
	return 'elementId' in end && typeof end.elementId === 'string'
}

/** Resolve a connector endpoint in world coordinates using an element lookup map. */
export function resolveConnectorEndPoint(
	end: BoardConnectorEnd,
	byId: ReadonlyMap<string, BoardElement>
): Point {
	if (!isBoundConnectorEnd(end)) {
		return { x: end.x, y: end.y }
	}
	const target = byId.get(end.elementId)
	if (!target) {
		return { x: 0, y: 0 }
	}
	return {
		x: target.x + target.w * end.anchor.x,
		y: target.y + target.h * end.anchor.y
	}
}

/** Compute the axis-aligned bounding box of any board element in world coordinates. */
export function getElementBounds(el: BoardElement, byId?: ReadonlyMap<string, BoardElement>): Aabb {
	if (el.type === 'connector') {
		const pad = Math.max(12, (el.style.strokeWidth ?? 2) * 2 + 6)
		if (byId) {
			const routed = computeConnectorPath(el, byId)
			let minX = Number.POSITIVE_INFINITY
			let minY = Number.POSITIVE_INFINITY
			let maxX = Number.NEGATIVE_INFINITY
			let maxY = Number.NEGATIVE_INFINITY
			for (const pt of routed.points) {
				if (pt.x < minX) minX = pt.x
				if (pt.y < minY) minY = pt.y
				if (pt.x > maxX) maxX = pt.x
				if (pt.y > maxY) maxY = pt.y
			}
			if (Number.isFinite(minX)) {
				return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }
			}
		}
		const start = isBoundConnectorEnd(el.start) ? { x: el.x, y: el.y } : el.start
		const end = isBoundConnectorEnd(el.end) ? { x: el.x + el.w, y: el.y + el.h } : el.end
		return {
			minX: Math.min(start.x, end.x) - pad,
			minY: Math.min(start.y, end.y) - pad,
			maxX: Math.max(start.x, end.x) + pad,
			maxY: Math.max(start.y, end.y) + pad
		}
	}

	if (el.type === 'stroke' && el.w === 0 && el.h === 0 && el.points.byteLength > 0) {
		const pts = decodeStrokePoints(el.points)
		if (pts.length > 0) {
			let minX = Number.POSITIVE_INFINITY
			let minY = Number.POSITIVE_INFINITY
			let maxX = Number.NEGATIVE_INFINITY
			let maxY = Number.NEGATIVE_INFINITY
			for (const [px, py] of pts) {
				if (px < minX) minX = px
				if (py < minY) minY = py
				if (px > maxX) maxX = px
				if (py > maxY) maxY = py
			}
			const pad = el.width
			return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }
		}
	}

	if (el.rotation === 0) {
		return {
			minX: el.x,
			minY: el.y,
			maxX: el.x + el.w,
			maxY: el.y + el.h
		}
	}

	// Rotate corners around element center for rotated AABB.
	const cx = el.x + el.w / 2
	const cy = el.y + el.h / 2
	const rad = (el.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const hw = el.w / 2
	const hh = el.h / 2
	const dx = Math.abs(hw * cos) + Math.abs(hh * sin)
	const dy = Math.abs(hw * sin) + Math.abs(hh * cos)
	return {
		minX: cx - dx,
		minY: cy - dy,
		maxX: cx + dx,
		maxY: cy + dy
	}
}

export function rectsIntersect(a: Aabb, b: Aabb): boolean {
	return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
}

export function rectToAabb(rect: Rect): Aabb {
	const x1 = Math.min(rect.x, rect.x + rect.w)
	const x2 = Math.max(rect.x, rect.x + rect.w)
	const y1 = Math.min(rect.y, rect.y + rect.h)
	const y2 = Math.max(rect.y, rect.y + rect.h)
	return { minX: x1, minY: y1, maxX: x2, maxY: y2 }
}

/** Point-in-element check accounting for rotation around the element center. */
export function isPointInElement(
	el: BoardElement,
	px: number,
	py: number,
	tolerance = 4,
	byId?: ReadonlyMap<string, BoardElement>
): boolean {
	if (el.type === 'connector') {
		const threshold = Math.max(6, tolerance)
		if (byId) {
			const routed = computeConnectorPath(el, byId)
			for (let i = 0; i < routed.points.length - 1; i++) {
				const a = routed.points[i]!
				const b = routed.points[i + 1]!
				if (distanceToSegment(px, py, a.x, a.y, b.x, b.y) <= threshold) return true
			}
			return false
		}
		const start = isBoundConnectorEnd(el.start) ? { x: el.x, y: el.y } : el.start
		const end = isBoundConnectorEnd(el.end) ? { x: el.x + el.w, y: el.y + el.h } : el.end
		return distanceToSegment(px, py, start.x, start.y, end.x, end.y) <= threshold
	}

	if (el.type === 'stroke') {
		const pad = Math.max(tolerance, el.width / 2 + 4)
		if (px < el.x - pad || px > el.x + el.w + pad || py < el.y - pad || py > el.y + el.h + pad) {
			return false
		}
		const pts = decodeStrokePoints(el.points)
		if (pts.length === 0) return true
		if (pts.length === 1) {
			const [sx, sy] = pts[0]!
			return Math.hypot(px - sx, py - sy) <= pad
		}
		for (let i = 0; i < pts.length - 1; i++) {
			const [x1, y1] = pts[i]!
			const [x2, y2] = pts[i + 1]!
			if (distanceToSegment(px, py, x1, y1, x2, y2) <= pad) return true
		}
		return false
	}

	const cx = el.x + el.w / 2
	const cy = el.y + el.h / 2
	let lx = px
	let ly = py
	if (el.rotation !== 0) {
		const rad = (-el.rotation * Math.PI) / 180
		const cos = Math.cos(rad)
		const sin = Math.sin(rad)
		const dx = px - cx
		const dy = py - cy
		lx = cx + dx * cos - dy * sin
		ly = cy + dx * sin + dy * cos
	}
	if (el.type === 'frame') {
		const titleW = Math.min(Math.max(el.w, 120), 260)
		const inTitleBar =
			lx >= el.x - tolerance &&
			lx <= el.x + titleW + tolerance &&
			ly >= el.y - 28 - tolerance &&
			ly <= el.y + tolerance
		if (inTitleBar) return true
	}
	return (
		lx >= el.x - tolerance &&
		lx <= el.x + el.w + tolerance &&
		ly >= el.y - tolerance &&
		ly <= el.y + el.h + tolerance
	)
}

/** Combined outer bounding rect for a set of elements, or `null` when empty. */
export function getSelectionBounds(
	elements: readonly BoardElement[],
	byId?: ReadonlyMap<string, BoardElement>
): Rect | null {
	if (elements.length === 0) return null
	let minX = Number.POSITIVE_INFINITY
	let minY = Number.POSITIVE_INFINITY
	let maxX = Number.NEGATIVE_INFINITY
	let maxY = Number.NEGATIVE_INFINITY
	for (const el of elements) {
		const b = getElementBounds(el, byId)
		if (b.minX < minX) minX = b.minX
		if (b.minY < minY) minY = b.minY
		if (b.maxX > maxX) maxX = b.maxX
		if (b.maxY > maxY) maxY = b.maxY
	}
	return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/** True when a sweep segment `(p1, p2)` intersects an element within `radius` world units. */
export function segmentIntersectsElement(
	el: BoardElement,
	p1: Point,
	p2: Point,
	radius = 6,
	byId?: ReadonlyMap<string, BoardElement>
): boolean {
	const segAabb: Aabb = {
		minX: Math.min(p1.x, p2.x) - radius,
		minY: Math.min(p1.y, p2.y) - radius,
		maxX: Math.max(p1.x, p2.x) + radius,
		maxY: Math.max(p1.y, p2.y) + radius
	}
	if (!rectsIntersect(getElementBounds(el, byId), segAabb)) return false

	if (el.type === 'stroke') {
		const pts = decodeStrokePoints(el.points)
		const thresh = Math.max(radius, el.width / 2 + 4)
		if (pts.length === 0) return false
		if (pts.length === 1) {
			return distanceToSegment(pts[0]![0], pts[0]![1], p1.x, p1.y, p2.x, p2.y) <= thresh
		}
		for (let i = 0; i < pts.length - 1; i++) {
			const a = pts[i]!
			const b = pts[i + 1]!
			if (segmentsDistance(p1.x, p1.y, p2.x, p2.y, a[0], a[1], b[0], b[1]) <= thresh) {
				return true
			}
		}
		return false
	}

	if (el.type === 'connector') {
		const thresh = Math.max(radius, 6)
		const pts = byId
			? computeConnectorPath(el, byId).points
			: [
					isBoundConnectorEnd(el.start) ? { x: el.x, y: el.y } : el.start,
					isBoundConnectorEnd(el.end) ? { x: el.x + el.w, y: el.y + el.h } : el.end
				]
		for (let i = 0; i < pts.length - 1; i++) {
			const a = pts[i]!
			const b = pts[i + 1]!
			if (segmentsDistance(p1.x, p1.y, p2.x, p2.y, a.x, a.y, b.x, b.y) <= thresh) {
				return true
			}
		}
		return false
	}

	const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y)
	const steps = Math.max(2, Math.min(24, Math.ceil(dist / Math.max(4, radius))))
	for (let i = 0; i <= steps; i++) {
		const t = i / steps
		const sx = p1.x + (p2.x - p1.x) * t
		const sy = p1.y + (p2.y - p1.y) * t
		if (isPointInElement(el, sx, sy, radius, byId)) return true
	}
	return false
}

function segmentsDistance(
	ax1: number,
	ay1: number,
	ax2: number,
	ay2: number,
	bx1: number,
	by1: number,
	bx2: number,
	by2: number
): number {
	if (segmentsCross(ax1, ay1, ax2, ay2, bx1, by1, bx2, by2)) return 0
	return Math.min(
		distanceToSegment(ax1, ay1, bx1, by1, bx2, by2),
		distanceToSegment(ax2, ay2, bx1, by1, bx2, by2),
		distanceToSegment(bx1, by1, ax1, ay1, ax2, ay2),
		distanceToSegment(bx2, by2, ax1, ay1, ax2, ay2)
	)
}

function segmentsCross(
	ax1: number,
	ay1: number,
	ax2: number,
	ay2: number,
	bx1: number,
	by1: number,
	bx2: number,
	by2: number
): boolean {
	const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
		(p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x)
	return (
		ccw(ax1, ay1, bx1, by1, bx2, by2) !== ccw(ax2, ay2, bx1, by1, bx2, by2) &&
		ccw(ax1, ay1, ax2, ay2, bx1, by1) !== ccw(ax1, ay1, ax2, ay2, bx2, by2)
	)
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
	const dx = x2 - x1
	const dy = y2 - y1
	const lenSq = dx * dx + dy * dy
	if (lenSq === 0) return Math.hypot(px - x1, py - y1)
	const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
	return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}
