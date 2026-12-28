import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
	createElement,
	encodeStrokePoints,
	getElementPlainText,
	getStrokeElementPoints,
	listBoardElements
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import {
	applyRemoteBoardOps,
	buildGridPaths,
	clampMobileZoom,
	decodeBase64ToBytes,
	encodeBytesToBase64,
	hydrateBoardYDoc,
	MOBILE_DEFAULT_STICKY_COLOR,
	MOBILE_STICKY_COLORS,
	pointsToPath,
	resolveStickyColors
} from '../components/whiteboard/board-helpers'

describe('Mobile whiteboard W5 helpers & isolation', () => {
	it('hydrates an empty board and round-trips Y.Doc updates via base64', () => {
		const doc = new Y.Doc()
		hydrateBoardYDoc(doc, '')
		expect(listBoardElements(doc)).toHaveLength(0)

		const stickyId = createElement(
			doc,
			{
				type: 'sticky',
				x: 40,
				y: 60,
				w: 200,
				h: 160,
				colorToken: MOBILE_DEFAULT_STICKY_COLOR,
				text: 'Offline note'
			},
			'mobile:test'
		)
		const encoded = encodeBytesToBase64(Y.encodeStateAsUpdate(doc))
		expect(encoded.length).toBeGreaterThan(10)

		const restored = new Y.Doc()
		hydrateBoardYDoc(restored, encoded)
		const items = listBoardElements(restored)
		expect(items).toHaveLength(1)
		expect(items[0]?.id).toBe(stickyId)
		expect(getElementPlainText(restored, stickyId)).toBe('Offline note')

		doc.destroy()
		restored.destroy()
	})

	it('applies sticky, Apple Pencil pressure stroke, and move ops consistently', () => {
		const doc = new Y.Doc()
		hydrateBoardYDoc(doc)
		const encodedPoints = encodeBytesToBase64(
			encodeStrokePoints([
				[0, 0, 0.25],
				[24, 18, 0.72],
				[48, 30, 0.9]
			])
		)

		applyRemoteBoardOps(doc, [
			{
				op: 'create',
				element: {
					id: 'mob-sticky-1',
					type: 'sticky',
					x: 100,
					y: 120,
					w: 200,
					h: 160,
					colorToken: MOBILE_STICKY_COLORS[1]
				},
				text: 'Tap sticky'
			},
			{
				op: 'create',
				element: {
					id: 'mob-stroke-1',
					type: 'stroke',
					tool: 'pen',
					x: 10,
					y: 20,
					w: 48,
					h: 30,
					color: '#2563eb',
					width: 4,
					pointsBase64: encodedPoints
				}
			},
			{
				op: 'update',
				id: 'mob-sticky-1',
				patch: { x: 160, y: 180 },
				text: 'Moved sticky'
			}
		])

		const els = listBoardElements(doc)
		expect(els).toHaveLength(2)
		const sticky = els.find((e) => e.id === 'mob-sticky-1')
		expect(sticky?.x).toBe(160)
		expect(sticky?.y).toBe(180)
		expect(getElementPlainText(doc, 'mob-sticky-1')).toBe('Moved sticky')

		const stroke = els.find((e) => e.id === 'mob-stroke-1')
		expect(stroke?.type).toBe('stroke')
		if (stroke?.type === 'stroke') {
			const pts = getStrokeElementPoints(stroke)
			expect(pts.length).toBe(3)
			expect(pts[2]?.[2] ?? 0).toBeGreaterThan(0.8)
		}

		doc.destroy()
	})

	it('clamps zoom bounds and resolves sticky palette colors in light and dark modes', () => {
		expect(clampMobileZoom(0.05)).toBe(0.2)
		expect(clampMobileZoom(9)).toBe(4)
		expect(clampMobileZoom(1.5)).toBe(1.5)

		const light = resolveStickyColors(MOBILE_DEFAULT_STICKY_COLOR, false)
		const dark = resolveStickyColors(MOBILE_DEFAULT_STICKY_COLOR, true)
		expect(light.fill).not.toBe(dark.fill)
		expect(light.text).not.toBe(dark.text)

		expect(decodeBase64ToBytes('')).toEqual(new Uint8Array())
	})

	it('builds Skia path strings for strokes, grids and empty boards', () => {
		expect(pointsToPath([], true)).toBe('')
		expect(
			pointsToPath(
				[
					[0, 0],
					[10, 5]
				],
				false,
				4,
				6
			)
		).toBe('M4.0,6.0L14.0,11.0')
		expect(
			pointsToPath(
				[
					[0, 0],
					[10, 5]
				],
				true
			)
		).toBe('M0.0,0.0L10.0,5.0Z')

		const dots = buildGridPaths('dots', 20, { x: 0, y: 0, zoom: 1 }, 100, 80)
		expect(dots.dots.length).toBeGreaterThan(0)
		expect(dots.lines).toBe('')
		expect(dots.dots.match(/h0\.01/g)?.length).toBe(30)
		expect(buildGridPaths('grid', 20, { x: 0, y: 0, zoom: 1 }, 100, 80).lines).toContain('M0.0,0V80.0')
		expect(buildGridPaths('none', 20, { x: 0, y: 0, zoom: 1 }, 100, 80)).toEqual({ dots: '', lines: '' })
		expect(buildGridPaths('dots', 20, { x: 0, y: 0, zoom: 0.2 }, 100, 80)).toEqual({ dots: '', lines: '' })
	})

	it('never imports pixi.js or apps/platform inside native mobile whiteboard files', () => {
		const root = join(import.meta.dir, '../components/whiteboard')
		for (const file of [
			'board-helpers.ts',
			'board-skia-view.tsx',
			'board-sqlite-cache.ts',
			'mobile-board-screen.tsx'
		]) {
			const src = readFileSync(join(root, file), 'utf8')
			expect(src).not.toContain('pixi.js')
			expect(src).not.toContain('apps/platform')
			expect(src).not.toContain('@huriro/platform')
			expect(src).not.toContain("'use dom'")
		}
	})

	it('keeps horizontal ScrollView content containers unconstrained so the tool dock scrolls', () => {
		const src = readFileSync(
			join(import.meta.dir, '../components/whiteboard/mobile-board-screen.tsx'),
			'utf8'
		)
		// flex-1 on contentContainerClassName clamps a horizontal ScrollView to its viewport width
		expect(src).not.toMatch(/contentContainerClassName="[^"]*\bflex-1\b[^"]*"/)
		expect(src).toMatch(/<ScrollView[\s\S]*?horizontal[\s\S]*?className="flex-1 min-w-0"/)
	})
})
