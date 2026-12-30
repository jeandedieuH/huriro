import { describe, expect, test } from 'bun:test'
import * as Y from 'yjs'
import {
	applyBoardOps,
	applyBoardTemplate,
	BOARD_THUMBNAIL_MAX_BYTES,
	BoardSpatialIndex,
	boardToSvg,
	computeStrokeOutline,
	countBoardElements,
	createElement,
	createEmptyBoardYDoc,
	decodeStrokePoints,
	deleteElements,
	encodeStrokePoints,
	extractBoardText,
	getElementPlainText,
	hitTestMarquee,
	hitTestPoint,
	isBoardYDoc,
	isBoundConnectorEnd,
	listBoardElements,
	moveElements,
	readBoardMeta,
	renderBoardThumbnailSvg,
	reorderElement,
	replaceBoardContent,
	type StrokePoint,
	updateElement,
	upgradeBoard
} from './index'

describe('@huriro/whiteboard core', () => {
	test('stroke delta codec round-trips coordinates and pressure within quantization bounds', () => {
		const input: StrokePoint[] = [
			[10.2, 20.4, 0.25],
			[15.6, 25.1, 0.5],
			[40.9, 12.0, 0.85],
			[-12.3, 100.7, 1.0]
		]
		const encoded = encodeStrokePoints(input)
		expect(encoded).toBeInstanceOf(Uint8Array)
		const decoded = decodeStrokePoints(encoded)
		expect(decoded).toHaveLength(input.length)
		for (let i = 0; i < input.length; i++) {
			expect(decoded[i]![0]).toBeCloseTo(input[i]![0], 1)
			expect(decoded[i]![1]).toBeCloseTo(input[i]![1], 1)
			expect(decoded[i]![2]).toBeCloseTo(input[i]![2], 1)
		}

		const outline = computeStrokeOutline(decoded, { size: 4 })
		expect(outline.length).toBeGreaterThan(4)
	})

	test('create, move, reorder, update, delete detaching connectors, and spatial index', () => {
		const doc = createEmptyBoardYDoc({ background: 'grid' })
		expect(isBoardYDoc(doc)).toBe(true)
		expect(readBoardMeta(doc).background).toBe('grid')

		const frameId = createElement(doc, {
			id: 'frame-1',
			type: 'frame',
			x: 0,
			y: 0,
			w: 600,
			h: 400,
			title: 'Architecture'
		})
		const shapeId = createElement(doc, {
			id: 'shape-1',
			type: 'shape',
			shape: 'rounded',
			x: 40,
			y: 60,
			w: 180,
			h: 90,
			parentId: frameId,
			text: 'API Gateway'
		})
		const stickyId = createElement(doc, {
			id: 'sticky-1',
			type: 'sticky',
			colorToken: 'sticky-blue',
			x: 300,
			y: 80,
			w: 200,
			h: 200,
			parentId: frameId,
			text: 'Verify rate limits'
		})
		const connId = createElement(doc, {
			id: 'conn-1',
			type: 'connector',
			start: { elementId: shapeId, anchor: { x: 1, y: 0.5 } },
			end: { elementId: stickyId, anchor: { x: 0, y: 0.5 } }
		})

		expect(countBoardElements(doc)).toBe(4)

		// Prevent cyclic parentId
		updateElement(doc, frameId, { parentId: shapeId })
		const afterCycle = listBoardElements(doc).find((el) => el.id === frameId)
		expect(afterCycle?.parentId).toBeNull()

		// Reorder sticky below shape
		reorderElement(doc, stickyId, shapeId, frameId)
		const ordered = listBoardElements(doc)
		expect(ordered.findIndex((e) => e.id === stickyId)).toBeLessThan(
			ordered.findIndex((e) => e.id === shapeId)
		)

		// Spatial index & hit testing
		const index = new BoardSpatialIndex()
		index.load(ordered)
		expect(index.queryViewport({ x: 0, y: 0, w: 250, h: 250 })).toContain(shapeId)
		expect(hitTestPoint(ordered, 100, 100)?.id).toBe(shapeId)
		expect(hitTestMarquee(ordered, { x: 20, y: 20, w: 500, h: 300 }).length).toBeGreaterThanOrEqual(3)

		// Move shape
		moveElements(doc, [{ id: shapeId, x: 60, y: 80 }])
		expect(listBoardElements(doc).find((e) => e.id === shapeId)?.x).toBe(60)

		// Deleting target element detaches connector into free coordinates
		deleteElements(doc, [shapeId])
		const connAfterDelete = listBoardElements(doc).find((e) => e.id === connId)
		expect(connAfterDelete?.type).toBe('connector')
		if (connAfterDelete?.type === 'connector') {
			expect(isBoundConnectorEnd(connAfterDelete.start)).toBe(false)
			expect(isBoundConnectorEnd(connAfterDelete.end)).toBe(true)
		}
	})

	test('extractBoardText, renderBoardThumbnailSvg, boardToSvg, replaceBoardContent, and upgradeBoard', () => {
		const doc = new Y.Doc()
		upgradeBoard(doc)
		expect(readBoardMeta(doc).schemaVersion).toBe(1)

		applyBoardOps(doc, [
			{
				op: 'create',
				element: { id: 'f1', type: 'frame', x: 0, y: 0, w: 500, h: 400, title: 'Sprint Goals' }
			},
			{
				op: 'create',
				element: { id: 's1', type: 'sticky', x: 20, y: 40, w: 200, h: 200, parentId: 'f1' },
				text: 'Ship W1 whiteboards'
			},
			{
				op: 'create',
				element: {
					id: 'ec1',
					type: 'entity_card',
					x: 240,
					y: 40,
					w: 220,
					h: 120,
					entityType: 'task',
					entityId: '00000000-0000-7000-8000-000000000001'
				}
			}
		])

		const extracted = extractBoardText(doc)
		expect(extracted.headings).toHaveLength(1)
		expect(extracted.headings[0]?.text).toBe('Sprint Goals')
		expect(extracted.plainText).toContain('Ship W1 whiteboards')
		expect(getElementPlainText(doc, 's1')).toBe('Ship W1 whiteboards')

		const thumb = renderBoardThumbnailSvg(doc)
		expect(thumb.startsWith('<svg')).toBe(true)
		expect(thumb).not.toContain('Ship W1 whiteboards')
		expect(Buffer.byteLength(thumb, 'utf8')).toBeLessThanOrEqual(BOARD_THUMBNAIL_MAX_BYTES)

		// Private entity cards never leak titles unless resolver grants access
		const svgPrivate = boardToSvg(doc)
		expect(svgPrivate).toContain('Private item')
		expect(svgPrivate).toContain('Ship W1 whiteboards')

		// Restore snapshot into a modified doc
		const snapBytes = Y.encodeStateAsUpdate(doc)
		deleteElements(doc, ['s1'])
		expect(countBoardElements(doc)).toBe(2)

		replaceBoardContent(doc, snapBytes)
		expect(countBoardElements(doc)).toBe(3)
		expect(getElementPlainText(doc, 's1')).toBe('Ship W1 whiteboards')
	})

	test('boardToSvg renders sticky notes, banner text, inside-frame headers, word-wrapping, and dark-mode contrast', () => {
		const doc = createEmptyBoardYDoc({ background: 'dots' })
		applyBoardTemplate(doc, 'affinity-map')

		const lightSvg = boardToSvg(doc, { dark: false })
		expect(lightSvg).toContain('preserveAspectRatio="xMidYMid meet"')
		expect(lightSvg).toContain('Brainstorm &amp; Affinity Map')
		expect(lightSvg).toContain('Inbox (Unsorted)')
		expect(lightSvg).toContain('Theme A: Onboarding')
		expect(lightSvg).toContain('Theme B: Performance')
		expect(lightSvg).toContain('Add sample dates to DBs')
		expect(lightSvg).toContain('Show formula tooltips')
		expect(lightSvg).toContain('Interactive empty states')
		expect(lightSvg).toContain('Lazy-load gallery chunk')
		// Frame custom colors & inside-frame header placement (y = 86 + 21 = 107)
		expect(lightSvg).toContain('fill="#fefce8"')
		expect(lightSvg).toContain('y="107.0"')

		// Dark mode adapts light-mode #0f172a banner text so it stays visible on #0f172a background
		const darkSvg = boardToSvg(doc, { dark: true })
		expect(darkSvg).toContain('style="background:#0f172a"')
		expect(darkSvg).toContain('fill="#f8fafc"')
		expect(darkSvg).not.toMatch(/<text[^>]*fill="#0f172a"/)

		// Long sticky note text wraps into multiple tspans instead of overflowing horizontally
		applyBoardOps(doc, [
			{
				op: 'create',
				element: { id: 'long-sticky', type: 'sticky', x: 40, y: 520, w: 180, h: 120 },
				text: 'Earlier design handoff before sprint kickoff with full wrap coverage'
			}
		])
		const wrappedSvg = boardToSvg(doc)
		expect(wrappedSvg).toContain('Earlier design handoff')
		expect(wrappedSvg).toContain('dy="20.3"')
		doc.destroy()
	})
})
