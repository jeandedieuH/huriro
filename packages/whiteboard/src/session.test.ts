import { describe, expect, test } from 'bun:test'
import { createEmptyBoardYDoc } from './schema/board-doc'
import {
	clearBoardSummon,
	clearBoardTimer,
	pauseBoardTimer,
	projectViewportForViewer,
	readBoardSummon,
	readBoardTimer,
	resumeBoardTimer,
	startBoardTimer,
	writeBoardSummon
} from './schema/session'

describe('board session facilitation state', () => {
	test('timer state round-trips through the shared session map and survives pause/resume', () => {
		const doc = createEmptyBoardYDoc()
		startBoardTimer(doc, { durationMs: 5 * 60_000, by: 'user-1', now: 10_000 })

		expect(readBoardTimer(doc)).toEqual({
			startedAt: 10_000,
			durationMs: 300_000,
			by: 'user-1',
			pausedAt: null
		})

		pauseBoardTimer(doc, 70_000)
		expect(readBoardTimer(doc)?.pausedAt).toBe(70_000)

		resumeBoardTimer(doc, 100_000)
		const timer = readBoardTimer(doc)
		expect(timer?.pausedAt).toBeNull()
		// Thirty elapsed seconds are shifted out of startedAt so remaining time stays correct.
		expect(timer?.startedAt).toBe(40_000)

		clearBoardTimer(doc)
		expect(readBoardTimer(doc)).toBeNull()
		doc.destroy()
	})

	test('summon state round-trips optional viewport dimensions and can be cleared after clients converge', () => {
		const doc = createEmptyBoardYDoc()
		writeBoardSummon(doc, {
			userId: 'user-1',
			viewport: { x: 120, y: -40, zoom: 1.5, width: 1440, height: 900 },
			at: 123_456
		})

		expect(readBoardSummon(doc)).toEqual({
			userId: 'user-1',
			viewport: { x: 120, y: -40, zoom: 1.5, width: 1440, height: 900 },
			at: 123_456
		})

		clearBoardSummon(doc)
		expect(readBoardSummon(doc)).toBeNull()
		doc.destroy()
	})

	test('projectViewportForViewer preserves world center, clamps scale factor, and falls back when dimensions are missing', () => {
		// Remote 1000x800 centered on world (200, 150) at zoom 1 -> x = 300, y = 250
		const projected = projectViewportForViewer(
			{ x: 300, y: 250, zoom: 1, width: 1000, height: 800 },
			{ width: 500, height: 400 }
		)
		// Scale factor is 0.5 -> zoom 0.5, world center stays (200, 150)
		expect(projected.zoom).toBeCloseTo(0.5, 6)
		expect((500 / 2 - projected.x) / projected.zoom).toBeCloseTo(200, 6)
		expect((400 / 2 - projected.y) / projected.zoom).toBeCloseTo(150, 6)

		// Extreme downscale clamps scaleFactor at 0.5
		const downClamped = projectViewportForViewer(
			{ x: 0, y: 0, zoom: 2, width: 2000, height: 1000 },
			{ width: 400, height: 200 }
		)
		expect(downClamped.zoom).toBeCloseTo(1, 6)

		// Extreme upscale clamps scaleFactor at 1.5
		const upClamped = projectViewportForViewer(
			{ x: 0, y: 0, zoom: 1, width: 400, height: 300 },
			{ width: 2000, height: 1500 }
		)
		expect(upClamped.zoom).toBeCloseTo(1.5, 6)

		// Missing dimensions fall back to raw x/y with clamped zoom
		expect(projectViewportForViewer({ x: 42, y: -12, zoom: 99 }, { width: 1280, height: 800 })).toEqual({
			x: 42,
			y: -12,
			zoom: 4
		})
	})

	test('malformed or legacy session payloads fail closed instead of throwing', () => {
		const doc = createEmptyBoardYDoc()
		doc.getMap('session').set('timer', 'not-a-timer')
		doc.getMap('session').set('summon', { userId: 42 })
		expect(readBoardTimer(doc)).toBeNull()
		expect(readBoardSummon(doc)).toBeNull()
		doc.destroy()
	})
})
