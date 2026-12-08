import type { BoardElement } from '../schema/board-doc'
import {
	getElementBounds,
	isPointInElement,
	type Point,
	type Rect,
	rectsIntersect,
	rectToAabb,
	segmentIntersectsElement
} from './bounds'

/**
 * Return the top-most element under `(x, y)` (searching back-to-front array in reverse).
 * Frames are only matched near their header/border when non-frame items overlap, or as fallback.
 */
export function hitTestPoint(
	orderedElements: readonly BoardElement[],
	x: number,
	y: number,
	tolerance = 4,
	byId?: ReadonlyMap<string, BoardElement>
): BoardElement | null {
	const lookup = byId ?? new Map(orderedElements.map((el) => [el.id, el]))
	let frameFallback: BoardElement | null = null
	for (let i = orderedElements.length - 1; i >= 0; i--) {
		const el = orderedElements[i]!
		if (!isPointInElement(el, x, y, tolerance, lookup)) continue
		if (el.type === 'frame') {
			frameFallback ??= el
			continue
		}
		return el
	}
	return frameFallback
}

/** Return all elements intersecting the marquee rectangle, preserving `z` order. */
export function hitTestMarquee(
	orderedElements: readonly BoardElement[],
	marquee: Rect,
	byId?: ReadonlyMap<string, BoardElement>
): BoardElement[] {
	const lookup = byId ?? new Map(orderedElements.map((el) => [el.id, el]))
	const box = rectToAabb(marquee)
	return orderedElements.filter((el) => rectsIntersect(getElementBounds(el, lookup), box))
}

/** Return non-frame elements intersected by an eraser sweep segment `(p1, p2)`. */
export function hitTestSegment(
	orderedElements: readonly BoardElement[],
	p1: Point,
	p2: Point,
	radius = 6,
	byId?: ReadonlyMap<string, BoardElement>
): BoardElement[] {
	const lookup = byId ?? new Map(orderedElements.map((el) => [el.id, el]))
	const hits: BoardElement[] = []
	for (const el of orderedElements) {
		if (el.type === 'frame') continue
		if (segmentIntersectsElement(el, p1, p2, radius, lookup)) {
			hits.push(el)
		}
	}
	return hits
}
