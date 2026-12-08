import { describe, expect, it } from 'bun:test'
import {
	alignElements,
	collectDragTargetIds,
	computeResizedBox,
	computeRotationAngle,
	createElement,
	createEmptyBoardYDoc,
	decodeStrokePoints,
	distributeElements,
	duplicateElements,
	getElementPlainText,
	hitTestPoint,
	hitTestSegment,
	hitTestTransformHandle,
	listBoardElements,
	moveElements,
	resizeElementsGroup,
	simplifyStrokePoints,
	toggleElementsLock
} from './index'

describe('Whiteboard UX enhancements (geometry, transform, mutations)', () => {
	it('computes rotation-aware resize handles, aspect lock, center-anchored resize, and 15-deg rotation snap', () => {
		const box = { x: 100, y: 100, w: 200, h: 100 }
		// Unrotated SE handle
		expect(hitTestTransformHandle(box, 0, { x: 300, y: 200 }, 1)).toBe('se')
		// Rotate handle is 24px above top-center (200, 76)
		expect(hitTestTransformHandle(box, 0, { x: 200, y: 76 }, 1)).toBe('rotate')
		// Rotated 90 deg: top-center (200, 76) rotates around (200, 150) to (274, 150)
		expect(hitTestTransformHandle(box, 90, { x: 274, y: 150 }, 1)).toBe('rotate')

		// Aspect-locked SE drag
		const aspectResized = computeResizedBox(box, 'se', { x: 100, y: 10 }, { keepAspect: true })
		expect(Math.round(aspectResized.w)).toBe(300)
		expect(Math.round(aspectResized.h)).toBe(150)
		expect(Math.round(aspectResized.x)).toBe(100)
		expect(Math.round(aspectResized.y)).toBe(100)

		// Center-anchored resize
		const centerResized = computeResizedBox(box, 'e', { x: 20, y: 0 }, { fromCenter: true })
		expect(Math.round(centerResized.x)).toBe(80)
		expect(Math.round(centerResized.w)).toBe(240)

		// Rotated resize keeps opposite edge anchored
		const rotResized = computeResizedBox(box, 'e', { x: 0, y: 40 }, { rotation: 90 })
		expect(Math.round(rotResized.w)).toBe(240)
		expect(Math.round(rotResized.h)).toBe(100)

		// Rotation angle calculation
		expect(computeRotationAngle({ x: 200, y: 150 }, { x: 250, y: 150 }, false)).toBe(90)
		expect(computeRotationAngle({ x: 200, y: 150 }, { x: 245, y: 140 }, true)).toBe(75)
	})

	it('simplifies dense stroke samples and hit-tests stroke ink accurately (not AABB corners)', () => {
		const raw = [
			[0, 0, 0.5],
			[0.3, 0.4, 0.5],
			[10, 10, 0.6],
			[10.2, 10.1, 0.6],
			[100, 100, 0.7]
		] as const
		const simplified = simplifyStrokePoints(raw, 2)
		expect(simplified).toHaveLength(3)

		const doc = createEmptyBoardYDoc()
		const strokeId = createElement(doc, {
			type: 'stroke',
			x: 0,
			y: 0,
			w: 100,
			h: 100,
			width: 4,
			points: [
				[0, 0, 0.5],
				[100, 100, 0.5]
			]
		})

		const elements = listBoardElements(doc)
		// Hit along the diagonal ink
		expect(hitTestPoint(elements, 50, 50, 6)?.id).toBe(strokeId)
		// Miss in empty corner of the AABB
		expect(hitTestPoint(elements, 95, 5, 4)).toBeNull()

		// Segment eraser sweep crosses diagonal stroke
		const swept = hitTestSegment(elements, { x: 0, y: 100 }, { x: 100, y: 0 }, 6)
		expect(swept.map((e) => e.id)).toEqual([strokeId])
		doc.destroy()
	})

	it('translates stroke points when moveElements moves a stroke', () => {
		const doc = createEmptyBoardYDoc()
		const id = createElement(doc, {
			type: 'stroke',
			x: 10,
			y: 20,
			w: 50,
			h: 50,
			points: [
				[10, 20, 0.5],
				[60, 70, 0.8]
			]
		})
		moveElements(doc, [{ id, x: 110, y: 70 }])
		const el = listBoardElements(doc).find((e) => e.id === id)!
		expect(el.type).toBe('stroke')
		if (el.type === 'stroke') {
			const pts = decodeStrokePoints(el.points)
			expect(Math.round(pts[0]![0])).toBe(110)
			expect(Math.round(pts[0]![1])).toBe(70)
			expect(Math.round(pts[1]![0])).toBe(160)
			expect(Math.round(pts[1]![1])).toBe(120)
		}
		doc.destroy()
	})

	it('expands frame children in collectDragTargetIds and duplicates diagrams with internal connectors', () => {
		const doc = createEmptyBoardYDoc()
		const frameId = createElement(doc, { type: 'frame', x: 0, y: 0, w: 500, h: 400, title: 'F1' })
		const s1 = createElement(doc, {
			type: 'sticky',
			x: 40,
			y: 40,
			w: 160,
			h: 120,
			parentId: frameId,
			text: 'First'
		})
		const s2 = createElement(doc, {
			type: 'shape',
			shape: 'diamond',
			x: 260,
			y: 40,
			w: 160,
			h: 120,
			parentId: frameId,
			text: 'Second'
		})
		const conn = createElement(doc, {
			type: 'connector',
			start: { elementId: s1, anchor: { x: 1, y: 0.5 } },
			end: { elementId: s2, anchor: { x: 0, y: 0.5 } }
		})

		const elements = listBoardElements(doc)
		const dragTargets = collectDragTargetIds(elements, [frameId])
		expect(new Set(dragTargets)).toEqual(new Set([frameId, s1, s2]))

		const cloned = duplicateElements(doc, [frameId, conn], { x: 40, y: 50 })
		expect(cloned).toHaveLength(2)
		const after = listBoardElements(doc)
		expect(after).toHaveLength(8)

		const clonedFrame = after.find((e) => e.id === cloned[0])!
		const clonedSticky = after.find((e) => e.type === 'sticky' && e.id !== s1)!
		const clonedShape = after.find((e) => e.type === 'shape' && e.id !== s2)!
		const clonedConn = after.find((e) => e.id === cloned[1])!

		expect(clonedFrame.x).toBe(40)
		expect(clonedSticky.parentId).toBe(clonedFrame.id)
		expect(getElementPlainText(doc, clonedSticky.id)).toBe('First')
		expect(clonedConn.type).toBe('connector')
		if (clonedConn.type === 'connector') {
			expect('elementId' in clonedConn.start && clonedConn.start.elementId).toBe(clonedSticky.id)
			expect('elementId' in clonedConn.end && clonedConn.end.elementId).toBe(clonedShape.id)
		}
		doc.destroy()
	})

	it('aligns, distributes, locks, and multi-resizes elements atomically', () => {
		const doc = createEmptyBoardYDoc()
		const a = createElement(doc, { type: 'shape', x: 0, y: 10, w: 100, h: 60 })
		const b = createElement(doc, { type: 'shape', x: 50, y: 80, w: 80, h: 60 })
		const c = createElement(doc, { type: 'shape', x: 300, y: 30, w: 120, h: 60 })

		alignElements(doc, [a, b, c], 'top')
		let els = new Map(listBoardElements(doc).map((e) => [e.id, e]))
		expect(els.get(a)!.y).toBe(10)
		expect(els.get(b)!.y).toBe(10)
		expect(els.get(c)!.y).toBe(10)

		distributeElements(doc, [a, b, c], 'horizontal')
		els = new Map(listBoardElements(doc).map((e) => [e.id, e]))
		// Span 0..420 = 420; total widths 100+80+120 = 300; gap = 60 => b.x = 100 + 60 = 160
		expect(Math.round(els.get(b)!.x)).toBe(160)

		toggleElementsLock(doc, [b], true)
		alignElements(doc, [a, b, c], 'bottom')
		els = new Map(listBoardElements(doc).map((e) => [e.id, e]))
		expect(els.get(b)!.locked).toBe(true)

		toggleElementsLock(doc, [b], false)
		resizeElementsGroup(
			doc,
			[
				{ id: a, orig: { x: 0, y: 10, w: 100, h: 60 } },
				{ id: c, orig: { x: 300, y: 10, w: 120, h: 60 } }
			],
			{ x: 0, y: 10, w: 420, h: 60 },
			{ x: 0, y: 10, w: 840, h: 120 }
		)
		els = new Map(listBoardElements(doc).map((e) => [e.id, e]))
		expect(Math.round(els.get(a)!.w)).toBe(200)
		expect(Math.round(els.get(c)!.x)).toBe(600)
		expect(Math.round(els.get(c)!.h)).toBe(120)
		doc.destroy()
	})
})
