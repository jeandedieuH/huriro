import { describe, expect, test } from 'bun:test'
import { createEmptyBoardYDoc } from './schema/board-doc'
import {
	clearBoardSummon,
	clearBoardTimer,
	pauseBoardTimer,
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

	test('summon state round-trips and can be cleared after clients converge', () => {
		const doc = createEmptyBoardYDoc()
		writeBoardSummon(doc, {
			userId: 'user-1',
			viewport: { x: 120, y: -40, zoom: 1.5 },
			at: 123_456
		})

		expect(readBoardSummon(doc)).toEqual({
			userId: 'user-1',
			viewport: { x: 120, y: -40, zoom: 1.5 },
			at: 123_456
		})

		clearBoardSummon(doc)
		expect(readBoardSummon(doc)).toBeNull()
		doc.destroy()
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
