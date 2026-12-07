import type { BoardElement } from '../schema/board-doc'

function compareSpatialReadingOrder(a: BoardElement, b: BoardElement): number {
	const rowBucketA = Math.round(a.y / 32)
	const rowBucketB = Math.round(b.y / 32)
	if (rowBucketA !== rowBucketB) return rowBucketA - rowBucketB
	if (a.x !== b.x) return a.x - b.x
	if (a.y !== b.y) return a.y - b.y
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * Order elements for screen-reader outline & `Tab` / `Shift+Tab` keyboard navigation:
 * frames sorted top-left → bottom-right with their direct children nested immediately after
 * in top-left → bottom-right order, followed by unframed elements in top-left → bottom-right order.
 */
export function sortElementsInReadingOrder(elements: readonly BoardElement[]): BoardElement[] {
	const frames = elements.filter((el) => el.type === 'frame').sort(compareSpatialReadingOrder)
	const frameIds = new Set(frames.map((f) => f.id))
	const childrenByFrame = new Map<string, BoardElement[]>()
	const unframed: BoardElement[] = []

	for (const el of elements) {
		if (el.type === 'frame') continue
		if (el.parentId && frameIds.has(el.parentId)) {
			const bucket = childrenByFrame.get(el.parentId) ?? []
			bucket.push(el)
			childrenByFrame.set(el.parentId, bucket)
		} else {
			unframed.push(el)
		}
	}

	const result: BoardElement[] = []
	for (const frame of frames) {
		result.push(frame)
		const children = (childrenByFrame.get(frame.id) ?? []).sort(compareSpatialReadingOrder)
		result.push(...children)
	}
	unframed.sort(compareSpatialReadingOrder)
	result.push(...unframed)
	return result
}
