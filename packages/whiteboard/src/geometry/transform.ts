import type { StrokePoint } from '../strokes/codec'
import type { Point, Rect } from './bounds'

export type ResizeCorner = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export type TransformHandle = ResizeCorner | 'rotate'

/** Convert a world-space point into the local (unrotated) coordinate space around `center`. */
export function toLocalPoint(world: Point, center: Point, rotationDeg: number): Point {
	if (rotationDeg === 0) return world
	const rad = (-rotationDeg * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const dx = world.x - center.x
	const dy = world.y - center.y
	return {
		x: center.x + dx * cos - dy * sin,
		y: center.y + dx * sin + dy * cos
	}
}

/** Convert a local (unrotated) point around `center` back into world coordinates. */
export function toWorldPoint(local: Point, center: Point, rotationDeg: number): Point {
	if (rotationDeg === 0) return local
	const rad = (rotationDeg * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const dx = local.x - center.x
	const dy = local.y - center.y
	return {
		x: center.x + dx * cos - dy * sin,
		y: center.y + dx * sin + dy * cos
	}
}

/** Compute world-space positions for the 8 resize handles and optional top rotation handle. */
export function getTransformHandlePositions(
	box: Rect,
	rotationDeg: number,
	zoom: number,
	includeRotate = true
): ReadonlyArray<{ readonly handle: TransformHandle; readonly point: Point }> {
	const cx = box.x + box.w / 2
	const cy = box.y + box.h / 2
	const center = { x: cx, y: cy }
	const localHandles: Array<{ handle: TransformHandle; point: Point }> = [
		{ handle: 'nw', point: { x: box.x, y: box.y } },
		{ handle: 'n', point: { x: cx, y: box.y } },
		{ handle: 'ne', point: { x: box.x + box.w, y: box.y } },
		{ handle: 'e', point: { x: box.x + box.w, y: cy } },
		{ handle: 'se', point: { x: box.x + box.w, y: box.y + box.h } },
		{ handle: 's', point: { x: cx, y: box.y + box.h } },
		{ handle: 'sw', point: { x: box.x, y: box.y + box.h } },
		{ handle: 'w', point: { x: box.x, y: cy } }
	]
	if (includeRotate) {
		const rotateOffset = 24 / Math.max(0.1, zoom)
		localHandles.push({
			handle: 'rotate',
			point: { x: cx, y: box.y - rotateOffset }
		})
	}
	if (rotationDeg === 0) return localHandles
	return localHandles.map((entry) => ({
		handle: entry.handle,
		point: toWorldPoint(entry.point, center, rotationDeg)
	}))
}

/** Hit-test the 8 resize handles and optional rotation handle in world coordinates. */
export function hitTestTransformHandle(
	box: Rect,
	rotationDeg: number,
	worldPoint: Point,
	zoom: number,
	includeRotate = true
): TransformHandle | null {
	const radius = 9 / Math.max(0.1, zoom)
	const positions = getTransformHandlePositions(box, rotationDeg, zoom, includeRotate)
	// Test rotation handle first so it isn't shadowed on small elements.
	for (let i = positions.length - 1; i >= 0; i--) {
		const entry = positions[i]!
		if (Math.hypot(worldPoint.x - entry.point.x, worldPoint.y - entry.point.y) <= radius) {
			return entry.handle
		}
	}
	return null
}

export interface ComputeResizedBoxOptions {
	readonly rotation?: number | undefined
	readonly keepAspect?: boolean | undefined
	readonly fromCenter?: boolean | undefined
	readonly minSize?: number | undefined
}

/**
 * Compute an updated `{ x, y, w, h }` bounding box for a corner/edge drag.
 * Accounts for element rotation so the opposite edge stays anchored in world space,
 * and supports `keepAspect` (Shift) and `fromCenter` (Alt).
 */
export function computeResizedBox(
	origBox: Rect,
	corner: ResizeCorner,
	deltaWorld: Point,
	opts: ComputeResizedBoxOptions = {}
): Rect {
	const rotation = opts.rotation ?? 0
	const minSize = opts.minSize ?? 24
	const keepAspect = opts.keepAspect ?? false
	const fromCenter = opts.fromCenter ?? false

	const rad = (-rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	// Project world delta into local unrotated axes
	const localDx = deltaWorld.x * cos - deltaWorld.y * sin
	const localDy = deltaWorld.x * sin + deltaWorld.y * cos

	let left = 0
	let top = 0
	let right = origBox.w
	let bottom = origBox.h

	const hasE = corner.includes('e')
	const hasW = corner.includes('w')
	const hasS = corner.includes('s')
	const hasN = corner.includes('n')

	if (fromCenter) {
		if (hasE) {
			right = origBox.w + localDx
			left = -localDx
		} else if (hasW) {
			left = localDx
			right = origBox.w - localDx
		}
		if (hasS) {
			bottom = origBox.h + localDy
			top = -localDy
		} else if (hasN) {
			top = localDy
			bottom = origBox.h - localDy
		}
		if (right - left < minSize) {
			const midX = origBox.w / 2
			left = midX - minSize / 2
			right = midX + minSize / 2
		}
		if (bottom - top < minSize) {
			const midY = origBox.h / 2
			top = midY - minSize / 2
			bottom = midY + minSize / 2
		}
	} else {
		if (hasE) right = Math.max(minSize, origBox.w + localDx)
		if (hasW) left = Math.min(origBox.w - minSize, localDx)
		if (hasS) bottom = Math.max(minSize, origBox.h + localDy)
		if (hasN) top = Math.min(origBox.h - minSize, localDy)
	}

	let w = right - left
	let h = bottom - top

	if (keepAspect && origBox.w > 0 && origBox.h > 0) {
		const aspect = origBox.w / origBox.h
		const isCorner = (hasE || hasW) && (hasN || hasS)
		if (isCorner) {
			if (w / h > aspect) {
				h = Math.max(minSize, w / aspect)
			} else {
				w = Math.max(minSize, h * aspect)
			}
		} else if (hasE || hasW) {
			h = Math.max(minSize, w / aspect)
		} else if (hasN || hasS) {
			w = Math.max(minSize, h * aspect)
		}

		if (fromCenter) {
			left = (origBox.w - w) / 2
			top = (origBox.h - h) / 2
		} else {
			if (hasW) left = origBox.w - w
			else left = 0
			if (hasN) top = origBox.h - h
			else top = 0
		}
		right = left + w
		bottom = top + h
	}

	// Shift center in local space and rotate that shift back to world space so the
	// anchored opposite edge remains fixed even when the element is rotated.
	const origCx = origBox.x + origBox.w / 2
	const origCy = origBox.y + origBox.h / 2
	const localCenterShiftX = (left + right) / 2 - origBox.w / 2
	const localCenterShiftY = (top + bottom) / 2 - origBox.h / 2

	const worldCenter = toWorldPoint(
		{ x: origCx + localCenterShiftX, y: origCy + localCenterShiftY },
		{ x: origCx, y: origCy },
		rotation
	)

	return {
		x: worldCenter.x - w / 2,
		y: worldCenter.y - h / 2,
		w,
		h
	}
}

/**
 * Compute rotation angle in degrees `[-180, 180]` relative to top-center (`0°`),
 * optionally snapping to 15-degree increments.
 */
export function computeRotationAngle(center: Point, worldPoint: Point, snap15Deg = false): number {
	const raw = (Math.atan2(worldPoint.y - center.y, worldPoint.x - center.x) * 180) / Math.PI + 90
	let deg = ((((raw + 180) % 360) + 360) % 360) - 180
	if (snap15Deg) {
		deg = Math.round(deg / 15) * 15
		if (deg === -180) deg = 180
	}
	return Math.round(deg * 10) / 10
}

/**
 * Drop redundant dense samples closer than `minDistanceWorld` while preserving
 * start/end points and pressure data.
 */
export function simplifyStrokePoints(points: readonly StrokePoint[], minDistanceWorld = 1.5): StrokePoint[] {
	if (points.length <= 2) return [...points]
	const out: StrokePoint[] = [points[0]!]
	const minSq = minDistanceWorld * minDistanceWorld
	for (let i = 1; i < points.length - 1; i++) {
		const prev = out.at(-1)!
		const cur = points[i]!
		const dx = cur[0] - prev[0]
		const dy = cur[1] - prev[1]
		if (dx * dx + dy * dy >= minSq) {
			out.push(cur)
		}
	}
	out.push(points.at(-1)!)
	return out
}
