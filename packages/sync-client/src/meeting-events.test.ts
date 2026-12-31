import { describe, expect, test } from 'bun:test'
import {
	MEETING_REACTIONS,
	mergeMeetingChatMessages,
	parseMeetingCustomEvent,
	resolveAllowedReaction,
	upsertRaisedHand
} from './meeting-events'

describe('Shared meeting collaboration protocol', () => {
	test('resolves only allowlisted reactions and rejects arbitrary payloads', () => {
		expect(MEETING_REACTIONS).toHaveLength(12)
		expect(resolveAllowedReaction('clap')?.emoji).toBe('👏')
		expect(resolveAllowedReaction('rocket')?.emoji).toBe('🚀')
		expect(resolveAllowedReaction('<script>alert(1)</script>')).toBeNull()
		expect(resolveAllowedReaction(undefined)).toBeNull()
	})

	test('parses hand raising, whiteboard session, chat sync, and state request events safely', () => {
		expect(
			parseMeetingCustomEvent(
				{ type: 'huriro.hand.raise', userId: 'u-1', userName: 'Ada', raisedAt: 1000 },
				undefined
			)
		).toEqual({
			type: 'huriro.hand.raise',
			userId: 'u-1',
			userName: 'Ada',
			raisedAt: 1000
		})

		expect(
			parseMeetingCustomEvent(
				{ type: 'huriro.whiteboard.start', pageId: 'board-1', title: 'Sprint Board' },
				{ id: 'u-2', name: 'Rae' }
			)
		).toEqual({
			type: 'huriro.whiteboard.start',
			pageId: 'board-1',
			title: 'Sprint Board',
			startedByUserId: 'u-2',
			startedByName: 'Rae'
		})

		expect(
			parseMeetingCustomEvent({
				type: 'huriro.chat.new',
				messageId: 'm-1',
				senderName: 'Rae',
				previewText: 'Shared spec',
				attachmentCount: 2
			})
		).toMatchObject({
			type: 'huriro.chat.new',
			messageId: 'm-1',
			attachmentCount: 2
		})

		expect(parseMeetingCustomEvent({ type: 'unknown.event' })).toBeNull()
		expect(parseMeetingCustomEvent(null)).toBeNull()
	})

	test('maintains FIFO raised-hand queue ordering and deduplicates updates', () => {
		let queue = upsertRaisedHand([], { userId: 'u-2', userName: 'Bob', raisedAt: 200 })
		queue = upsertRaisedHand(queue, { userId: 'u-1', userName: 'Ada', raisedAt: 100 })
		queue = upsertRaisedHand(queue, { userId: 'u-1', userName: 'Ada L.', raisedAt: 300 })
		expect(queue.map((e) => e.userId)).toEqual(['u-1', 'u-2'])
		expect(queue[0]?.raisedAt).toBe(100)
		expect(queue[0]?.userName).toBe('Ada L.')
	})

	test('deduplicates and chronologically sorts meeting chat messages', () => {
		const m1 = {
			id: 'm-1',
			meetingId: 'mt-1',
			senderName: 'Ada',
			bodyText: 'First',
			createdAt: '2026-12-31T10:00:00.000Z'
		}
		const m2 = {
			id: 'm-2',
			meetingId: 'mt-1',
			senderName: 'Rae',
			bodyText: 'Second',
			createdAt: '2026-12-31T10:01:00.000Z'
		}
		const merged = mergeMeetingChatMessages([m2, m1], [m1])
		expect(merged.map((m) => m.id)).toEqual(['m-1', 'm-2'])
	})
})
