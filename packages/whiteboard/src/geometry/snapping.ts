import type { BoardElement } from '../schema/board-doc'
import type { Rect } from './bounds'

export interface SnapGuide {
	readonly axis: 'x' | 'y'
	readonly value: number
	readonly start: number
	readonly end: number
	readonly kind: 'edge' | 'center' | 'spacing'
}

export interface SnapOptions {
	readonly gridSize: number
	readonly snapToGrid: boolean
	readonly snapToElements: boolean
	readonly threshold: number
	readonly disabled?: boolean | undefined
}

export interface SnapResult {
	readonly x: number
	readonly y: number
	readonly guides: readonly SnapGuide[]
}

/**
 * Snap a moving bounding box against nearby elements (edges, centers, equal spacing)
 * and optionally to the board grid. Returns the adjusted `(x, y)` and visual alignment guides.
 */
export function computeSnappedPosition(
	movingRect: Rect,
	otherElements: readonly BoardElement[],
	opts: SnapOptions
): SnapResult {
	if (opts.disabled) {
		return { x: movingRect.x, y: movingRect.y, guides: [] }
	}

	let nextX = movingRect.x
	let nextY = movingRect.y
	const guides: SnapGuide[] = []

	const mLeft = movingRect.x
	const mCenterX = movingRect.x + movingRect.w / 2
	const mRight = movingRect.x + movingRect.w
	const mTop = movingRect.y
	const mCenterY = movingRect.y + movingRect.h / 2
	const mBottom = movingRect.y + movingRect.h

	let bestDx: { delta: number; abs: number; guide: SnapGuide } | null = null
	let bestDy: { delta: number; abs: number; guide: SnapGuide } | null = null

	if (opts.snapToElements) {
		const candidates = otherElements.filter((el) => el.type !== 'connector' && el.type !== 'stroke')

		for (const el of candidates) {
			const eLeft = el.x
			const eCenterX = el.x + el.w / 2
			const eRight = el.x + el.w
			const eTop = el.y
			const eCenterY = el.y + el.h / 2
			const eBottom = el.y + el.h

			const spanMinY = Math.min(mTop, eTop) - 16
			const spanMaxY = Math.max(mBottom, eBottom) + 16
			const spanMinX = Math.min(mLeft, eLeft) - 16
			const spanMaxX = Math.max(mRight, eRight) + 16

			const xPairs: Array<{ m: number; target: number; kind: 'edge' | 'center' }> = [
				{ m: mLeft, target: eLeft, kind: 'edge' },
				{ m: mLeft, target: eRight, kind: 'edge' },
				{ m: mRight, target: eRight, kind: 'edge' },
				{ m: mRight, target: eLeft, kind: 'edge' },
				{ m: mCenterX, target: eCenterX, kind: 'center' }
			]
			for (const pair of xPairs) {
				const delta = pair.target - pair.m
				const abs = Math.abs(delta)
				if (abs <= opts.threshold && (!bestDx || abs < bestDx.abs)) {
					bestDx = {
						delta,
						abs,
						guide: {
							axis: 'x',
							value: pair.target,
							start: spanMinY,
							end: spanMaxY,
							kind: pair.kind
						}
					}
				}
			}

			const yPairs: Array<{ m: number; target: number; kind: 'edge' | 'center' }> = [
				{ m: mTop, target: eTop, kind: 'edge' },
				{ m: mTop, target: eBottom, kind: 'edge' },
				{ m: mBottom, target: eBottom, kind: 'edge' },
				{ m: mBottom, target: eTop, kind: 'edge' },
				{ m: mCenterY, target: eCenterY, kind: 'center' }
			]
			for (const pair of yPairs) {
				const delta = pair.target - pair.m
				const abs = Math.abs(delta)
				if (abs <= opts.threshold && (!bestDy || abs < bestDy.abs)) {
					bestDy = {
						delta,
						abs,
						guide: {
							axis: 'y',
							value: pair.target,
							start: spanMinX,
							end: spanMaxX,
							kind: pair.kind
						}
					}
				}
			}
		}

		// Equal horizontal spacing check between pairs of elements sharing vertical overlap
		if (!bestDx && candidates.length >= 2) {
			const hRow = candidates.filter((el) => el.y + el.h >= mTop && el.y <= mBottom).sort((a, b) => a.x - b.x)
			for (let i = 0; i < hRow.length - 1; i++) {
				const a = hRow[i]!
				const b = hRow[i + 1]!
				const gap = b.x - (a.x + a.w)
				if (gap <= 8) continue
				const rightTargetX = b.x + b.w + gap
				const dRight = rightTargetX - mLeft
				if (Math.abs(dRight) <= opts.threshold) {
					bestDx = {
						delta: dRight,
						abs: Math.abs(dRight),
						guide: {
							axis: 'x',
							value: rightTargetX,
							start: Math.min(mTop, b.y) - 8,
							end: Math.max(mBottom, b.y + b.h) + 8,
							kind: 'spacing'
						}
					}
					break
				}
				const leftTargetX = a.x - gap - movingRect.w
				const dLeft = leftTargetX - mLeft
				if (Math.abs(dLeft) <= opts.threshold) {
					bestDx = {
						delta: dLeft,
						abs: Math.abs(dLeft),
						guide: {
							axis: 'x',
							value: a.x - gap,
							start: Math.min(mTop, a.y) - 8,
							end: Math.max(mBottom, a.y + a.h) + 8,
							kind: 'spacing'
						}
					}
					break
				}
			}
		}

		// Equal vertical spacing check
		if (!bestDy && candidates.length >= 2) {
			const vCol = candidates.filter((el) => el.x + el.w >= mLeft && el.x <= mRight).sort((a, b) => a.y - b.y)
			for (let i = 0; i < vCol.length - 1; i++) {
				const a = vCol[i]!
				const b = vCol[i + 1]!
				const gap = b.y - (a.y + a.h)
				if (gap <= 8) continue
				const bottomTargetY = b.y + b.h + gap
				const dBottom = bottomTargetY - mTop
				if (Math.abs(dBottom) <= opts.threshold) {
					bestDy = {
						delta: dBottom,
						abs: Math.abs(dBottom),
						guide: {
							axis: 'y',
							value: bottomTargetY,
							start: Math.min(mLeft, b.x) - 8,
							end: Math.max(mRight, b.x + b.w) + 8,
							kind: 'spacing'
						}
					}
					break
				}
				const topTargetY = a.y - gap - movingRect.h
				const dTop = topTargetY - mTop
				if (Math.abs(dTop) <= opts.threshold) {
					bestDy = {
						delta: dTop,
						abs: Math.abs(dTop),
						guide: {
							axis: 'y',
							value: a.y - gap,
							start: Math.min(mLeft, a.x) - 8,
							end: Math.max(mRight, a.x + a.w) + 8,
							kind: 'spacing'
						}
					}
					break
				}
			}
		}
	}

	if (bestDx) {
		nextX = movingRect.x + bestDx.delta
		guides.push(bestDx.guide)
	} else if (opts.snapToGrid && opts.gridSize > 0) {
		const snappedX = Math.round(movingRect.x / opts.gridSize) * opts.gridSize
		if (Math.abs(snappedX - movingRect.x) <= opts.threshold) {
			nextX = snappedX
		}
	}

	if (bestDy) {
		nextY = movingRect.y + bestDy.delta
		guides.push(bestDy.guide)
	} else if (opts.snapToGrid && opts.gridSize > 0) {
		const snappedY = Math.round(movingRect.y / opts.gridSize) * opts.gridSize
		if (Math.abs(snappedY - movingRect.y) <= opts.threshold) {
			nextY = snappedY
		}
	}

	return { x: nextX, y: nextY, guides }
}
