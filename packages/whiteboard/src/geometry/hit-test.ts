import type { BoardElement } from '../schema/board-doc'
import { getElementBounds, isPointInElement, type Rect, rectsIntersect, rectToAabb } from './bounds'

/**
 * Return the top-most element under `(x, y)` (searching back-to-front array in reverse).
 * Frames are only matched near their header/border when non-frame items overlap, or as fallback.
 */
export function hitTestPoint(
	orderedElements: readonly BoardElement[],
	x: number,
	y: number,
	tolerance = 4
): BoardElement | null {
	const byId = new Map(orderedElements.map((el) => [el.id, el]))
	let frameFallback: BoardElement | null = null
	for (let i = orderedElements.length - 1; i >= 0; i--) {
		const el = orderedElements[i]!
		if (!isPointInElement(el, x, y, tolerance, byId)) continue
		if (el.type === 'frame') {
			frameFallback ??= el
			continue
		}
		return el
	}
	return frameFallback
}

/** Return all elements intersecting the marquee rectangle, preserving `z` order. */
export function hitTestMarquee(orderedElements: readonly BoardElement[], marquee: Rect): BoardElement[] {
	const byId = new Map(orderedElements.map((el) => [el.id, el]))
	const box = rectToAabb(marquee)
	return orderedElements.filter((el) => rectsIntersect(getElementBounds(el, byId), box))
}
