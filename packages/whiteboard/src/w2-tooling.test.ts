import { describe, expect, test } from 'bun:test'
import { comparePositions, isValidPositionKey } from '@huriro/domain'
import {
	applyBoardOps,
	applyBoardTemplate,
	BUILTIN_BOARD_TEMPLATES,
	boardToSvg,
	bringForward,
	bringToFront,
	computeArrowheadPolygon,
	computeConnectorPath,
	computeSnappedPosition,
	createElement,
	createEmptyBoardYDoc,
	deleteElements,
	findEnclosingFrame,
	findNearestAnchor,
	getBuiltinBoardTemplate,
	getElementAnchors,
	getGroupMemberIds,
	getShapeGeometry,
	groupElements,
	hitTestPoint,
	isElementEffectivelyLocked,
	listBoardElements,
	repairBoardInvariants,
	sendBackward,
	sendToBack,
	sortElementsInReadingOrder,
	toggleFrameLock,
	ungroupElements
} from './index'

describe('W2 pro tooling core', () => {
	test('connectors: anchor discovery, straight/elbow/curve routing, obstacle avoidance, arrowheads & hit testing', () => {
		const doc = createEmptyBoardYDoc()
		const a = createElement(doc, { id: 'a', type: 'shape', x: 100, y: 100, w: 120, h: 80 })
		const b = createElement(doc, { id: 'b', type: 'shape', x: 460, y: 100, w: 120, h: 80 })
		const obstacle = createElement(doc, { id: 'obs', type: 'shape', x: 290, y: 70, w: 100, h: 140 })
		const connId = createElement(doc, {
			id: 'c1',
			type: 'connector',
			route: 'elbow',
			start: { elementId: a, anchor: { x: 1, y: 0.5 } },
			end: { elementId: b, anchor: { x: 0, y: 0.5 } },
			startArrow: 'dot',
			endArrow: 'triangle',
			text: 'Flows to'
		})

		const elements = listBoardElements(doc)
		const byId = new Map(elements.map((el) => [el.id, el]))

		const anchors = getElementAnchors(byId.get(a)!)
		expect(anchors.length).toBe(5)
		const nearest = findNearestAnchor(elements, { x: 222, y: 140 }, 16)
		expect(nearest?.elementId).toBe(a)
		expect(nearest?.anchor).toEqual({ x: 1, y: 0.5 })

		const conn = byId.get(connId)!
		expect(conn.type).toBe('connector')
		if (conn.type !== 'connector') throw new Error('expected connector')

		const elbow = computeConnectorPath(conn, byId, elements)
		expect(elbow.points.length).toBeGreaterThanOrEqual(4)
		// Elbow detour should avoid the center of `obs` (290..390, 70..210)
		const passesThroughObs = elbow.points.some((p) => p.x > 300 && p.x < 380 && p.y > 80 && p.y < 200)
		expect(passesThroughObs).toBe(false)

		const hitElbow = hitTestPoint(elements, elbow.points[2]!.x, elbow.points[2]!.y, 8)
		expect(hitElbow?.id).toBe(connId)

		const curve = computeConnectorPath({ ...conn, route: 'curve' }, byId)
		expect(curve.curveControls).toBeDefined()
		expect(curve.points.length).toBeGreaterThan(10)

		const straight = computeConnectorPath({ ...conn, route: 'straight' }, byId)
		expect(straight.points.length).toBe(2)

		const head = computeArrowheadPolygon(elbow.points.at(-1)!, elbow.endAngle, 'triangle', 12)
		expect(head.closed).toBe(true)
		expect(head.points.length).toBe(3)

		// Deleting target detaches connector to world point
		deleteElements(doc, [b])
		const afterDelete = listBoardElements(doc).find((el) => el.id === connId)
		expect(afterDelete?.type).toBe('connector')
		if (afterDelete?.type === 'connector') {
			expect('elementId' in afterDelete.end).toBe(false)
		}
		void obstacle
		doc.destroy()
	})

	test('snapping: aligns edges, centers, equal spacing, grid, and disables when Alt is held', () => {
		const doc = createEmptyBoardYDoc()
		createElement(doc, { id: 'e1', type: 'shape', x: 100, y: 100, w: 100, h: 80 })
		createElement(doc, { id: 'e2', type: 'shape', x: 240, y: 100, w: 100, h: 80 })
		const others = listBoardElements(doc)

		// Near e1 left edge (100) and top edge (100)
		const edgeSnap = computeSnappedPosition({ x: 104, y: 210, w: 100, h: 80 }, others, {
			gridSize: 24,
			snapToGrid: true,
			snapToElements: true,
			threshold: 8
		})
		expect(edgeSnap.x).toBe(100)
		expect(edgeSnap.guides.some((g) => g.axis === 'x' && g.kind === 'edge' && g.value === 100)).toBe(true)

		// Equal horizontal spacing: gap between e1 (100..200) and e2 (240..340) is 40 -> next at 380
		const spacingSnap = computeSnappedPosition({ x: 376, y: 102, w: 100, h: 80 }, others, {
			gridSize: 24,
			snapToGrid: false,
			snapToElements: true,
			threshold: 8
		})
		expect(spacingSnap.x).toBe(380)
		expect(spacingSnap.y).toBe(100)

		// Alt disables snapping
		const disabledSnap = computeSnappedPosition({ x: 104, y: 213, w: 100, h: 80 }, others, {
			gridSize: 24,
			snapToGrid: true,
			snapToElements: true,
			threshold: 8,
			disabled: true
		})
		expect(disabledSnap).toEqual({ x: 104, y: 213, guides: [] })
		doc.destroy()
	})

	test('grouping, nested groups, z-order, frame lock inheritance, and enclosing frame lookup', () => {
		const doc = createEmptyBoardYDoc()
		const f1 = createElement(doc, { id: 'f1', type: 'frame', x: 0, y: 0, w: 500, h: 400, title: 'Sprint' })
		const s1 = createElement(doc, { id: 's1', type: 'sticky', x: 40, y: 60, w: 120, h: 120, parentId: f1 })
		const s2 = createElement(doc, { id: 's2', type: 'sticky', x: 200, y: 60, w: 120, h: 120, parentId: f1 })
		const s3 = createElement(doc, { id: 's3', type: 'sticky', x: 600, y: 60, w: 120, h: 120 })

		const g1 = groupElements(doc, [s1, s2], 'local', 'grp-1')
		expect(g1).toBe('grp-1')
		const g2 = groupElements(doc, [s1, s2, s3], 'local', 'grp-2')
		expect(g2).toBe('grp-2')

		let els = listBoardElements(doc)
		expect(getGroupMemberIds(els, s1).sort()).toEqual([s1, s2, s3])

		ungroupElements(doc, [s1])
		els = listBoardElements(doc)
		expect(getGroupMemberIds(els, s1).sort()).toEqual([s1, s2])

		// Z-order helpers
		bringToFront(doc, s1)
		expect(listBoardElements(doc).at(-1)?.id).toBe(s1)
		sendToBack(doc, s1)
		expect(listBoardElements(doc)[0]?.id).toBe(s1)
		bringForward(doc, s1)
		expect(listBoardElements(doc)[1]?.id).toBe(s1)
		sendBackward(doc, s1)
		expect(listBoardElements(doc)[0]?.id).toBe(s1)

		// Frame lock propagates to descendants
		toggleFrameLock(doc, f1, true)
		const byId = new Map(listBoardElements(doc).map((el) => [el.id, el]))
		expect(isElementEffectivelyLocked(byId.get(f1)!, byId)).toBe(true)
		expect(isElementEffectivelyLocked(byId.get(s1)!, byId)).toBe(true)
		expect(isElementEffectivelyLocked(byId.get(s3)!, byId)).toBe(false)

		// Op-based group/ungroup
		applyBoardOps(doc, [{ op: 'group', ids: [s3, 'missing'], groupId: 'noop' }])
		expect(findEnclosingFrame(listBoardElements(doc), { x: 80, y: 80, w: 40, h: 40 })?.id).toBe(f1)
		doc.destroy()
	})

	test('all 10 built-in templates instantiate cleanly with valid unique z-keys and pass invariants', () => {
		expect(BUILTIN_BOARD_TEMPLATES.length).toBe(10)
		for (const tpl of BUILTIN_BOARD_TEMPLATES) {
			expect(getBuiltinBoardTemplate(tpl.id)?.id).toBe(tpl.id)
			const doc = createEmptyBoardYDoc()
			const ids = applyBoardTemplate(doc, tpl.id)
			expect(ids.length).toBe(tpl.elements.length)
			const els = listBoardElements(doc)
			expect(els.length).toBe(tpl.elements.length)

			const zKeys = new Set<string>()
			for (let i = 0; i < els.length; i++) {
				const el = els[i]!
				expect(isValidPositionKey(el.z)).toBe(true)
				expect(zKeys.has(el.z)).toBe(false)
				zKeys.add(el.z)
				if (i > 0) {
					expect(comparePositions(els[i - 1]!.z, el.z)).toBeLessThan(0)
				}
			}

			repairBoardInvariants(doc)
			expect(listBoardElements(doc).length).toBe(tpl.elements.length)
			doc.destroy()
		}
	})

	test('reading order & enhanced SVG export render all 13 shapes, connectors, and scope filtering', () => {
		const doc = createEmptyBoardYDoc()
		const f1 = createElement(doc, {
			id: 'f1',
			type: 'frame',
			x: 500,
			y: 40,
			w: 300,
			h: 300,
			title: 'Right Frame',
			locked: true
		})
		const f2 = createElement(doc, {
			id: 'f2',
			type: 'frame',
			x: 20,
			y: 40,
			w: 400,
			h: 300,
			title: 'Left Frame'
		})
		const cLeft = createElement(doc, {
			id: 'c-left',
			type: 'shape',
			shape: 'star',
			x: 40,
			y: 80,
			w: 100,
			h: 100,
			parentId: f2,
			text: 'Star'
		})
		const cRight = createElement(doc, {
			id: 'c-right',
			type: 'shape',
			shape: 'cylinder',
			x: 540,
			y: 80,
			w: 100,
			h: 100,
			parentId: f1,
			text: 'DB'
		})
		const free = createElement(doc, {
			id: 'free',
			type: 'sticky',
			x: 100,
			y: 420,
			w: 140,
			h: 140,
			text: 'Loose'
		})
		createElement(doc, {
			id: 'conn',
			type: 'connector',
			route: 'curve',
			start: { elementId: cLeft, anchor: { x: 1, y: 0.5 } },
			end: { elementId: cRight, anchor: { x: 0, y: 0.5 } },
			endArrow: 'diamond',
			text: 'Sync'
		})

		const ordered = sortElementsInReadingOrder(listBoardElements(doc))
		expect(ordered.map((e) => e.id)).toEqual([f2, cLeft, f1, cRight, 'conn', free])

		const shapes = [
			'rectangle',
			'rounded',
			'ellipse',
			'diamond',
			'triangle',
			'hexagon',
			'parallelogram',
			'cylinder',
			'star',
			'cloud',
			'arrow-left',
			'arrow-right',
			'speech'
		] as const
		for (const kind of shapes) {
			const geom = getShapeGeometry(kind, 10, 20, 120, 80)
			expect(geom.svgPath.startsWith('M')).toBe(true)
		}

		const fullSvg = boardToSvg(doc, { transparent: true })
		expect(fullSvg).toContain('style="background:transparent"')
		expect(fullSvg).toContain('[Locked]')
		expect(fullSvg).toContain('Sync')

		const frameOnlySvg = boardToSvg(doc, { scope: 'frame', frameId: f2 })
		expect(frameOnlySvg).toContain('Left Frame')
		expect(frameOnlySvg).not.toContain('Right Frame')
		doc.destroy()
	})
})
