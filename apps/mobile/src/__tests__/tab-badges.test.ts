import { describe, expect, test } from 'bun:test'
import type { ChatChannelDto, ChatThreadSummaryDto, NotificationDto } from '@huriro/contracts'
import {
	computeChatTabBadges,
	computeInboxTabBadges,
	formatTabBadgeLabel
} from '../components/shell/tab-badges'

const WS_ID = '0190a0b1-0000-7000-8000-000000000001'
const USER_ID = '0190a0b1-0000-7000-8000-000000000002'

function makeNotification(overrides: Partial<NotificationDto> = {}): NotificationDto {
	const now = '2026-12-28T10:00:00.000Z'
	return {
		id: '0190a0b1-0000-7000-8000-000000000100',
		workspaceId: WS_ID,
		recipientUserId: USER_ID,
		actorType: 'user',
		actorId: '0190a0b1-0000-7000-8000-000000000003',
		kind: 'task.commented',
		entityType: 'task',
		entityId: '0190a0b1-0000-7000-8000-000000000200',
		title: 'Notification',
		body: '',
		metadata: {},
		readAt: null,
		archivedAt: null,
		createdAt: now,
		...overrides
	}
}

function makeChannel(overrides: Partial<ChatChannelDto> = {}): ChatChannelDto {
	const now = '2026-12-28T10:00:00.000Z'
	return {
		id: '0190a0b1-0000-7000-8000-000000000300',
		workspaceId: WS_ID,
		kind: 'public',
		name: 'general',
		topic: '',
		lastMsgSeq: 10,
		lastRev: 10,
		createdBy: USER_ID,
		archivedAt: null,
		createdAt: now,
		updatedAt: now,
		version: 1,
		unreadCount: 0,
		hasUnread: false,
		mentionCount: 0,
		muted: false,
		lastReadSeq: 10,
		isMember: true,
		memberCount: 2,
		...overrides
	}
}

function makeThreadSummary(unreadReplyCount: number): ChatThreadSummaryDto {
	const now = '2026-12-28T10:00:00.000Z'
	return {
		parentMessage: {
			id: '0190a0b1-0000-7000-8000-000000000400',
			workspaceId: WS_ID,
			channelId: '0190a0b1-0000-7000-8000-000000000300',
			channelSeq: 1,
			threadSeq: null,
			rev: 1,
			authorType: 'user',
			authorId: USER_ID,
			threadParentId: null,
			broadcastToChannel: false,
			replyToMessageId: null,
			messageKind: 'text',
			metadata: {},
			replyCount: unreadReplyCount,
			lastReplyAt: null,
			clientId: null,
			body: 'Thread parent',
			bodyText: 'Thread parent',
			reactions: [],
			attachments: [],
			linkPreviews: [],
			richLinks: [],
			editedAt: null,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		channelId: '0190a0b1-0000-7000-8000-000000000300',
		channelName: 'general',
		channelKind: 'public',
		lastReadThreadSeq: 0,
		unreadReplyCount,
		latestReplies: []
	}
}

describe('mobile tab badge helpers', () => {
	test('formatTabBadgeLabel omits non-positive counts and caps at 99+', () => {
		expect(formatTabBadgeLabel(0)).toBeUndefined()
		expect(formatTabBadgeLabel(-3)).toBeUndefined()
		expect(formatTabBadgeLabel(Number.NaN)).toBeUndefined()
		expect(formatTabBadgeLabel(1)).toBe('1')
		expect(formatTabBadgeLabel(99)).toBe('99')
		expect(formatTabBadgeLabel(100)).toBe('99+')
		expect(formatTabBadgeLabel(240)).toBe('99+')
	})

	test('computeInboxTabBadges summarizes unread kinds and avoids double-counting approvals', () => {
		const notifications = [
			makeNotification({ id: 'n1', kind: 'task.mentioned' }),
			makeNotification({ id: 'n2', kind: 'doc.commented' }),
			makeNotification({ id: 'n3', kind: 'task.assigned' }),
			makeNotification({ id: 'n4', kind: 'approval.requested', entityType: 'agent_approval' }),
			makeNotification({ id: 'n5', kind: 'chat.mentioned', readAt: '2026-12-28T10:05:00.000Z' }),
			makeNotification({ id: 'n6', kind: 'mail.mentioned', archivedAt: '2026-12-28T10:05:00.000Z' })
		]

		const summary = computeInboxTabBadges(notifications, 1, 'Inbox')
		expect(summary.unreadCount).toBe(4)
		expect(summary.mentionCount).toBe(1)
		expect(summary.commentCount).toBe(1)
		expect(summary.assignedCount).toBe(1)
		expect(summary.approvalNotifCount).toBe(1)
		expect(summary.totalCount).toBe(4)
		expect(summary.label).toBe('4')
		expect(summary.tone).toBe('primary')
		expect(summary.accessibilityLabel).toBe('Inbox, 4 unread, 1 mention, 1 comment, 1 pending approval')

		// Additional pending approval without an unread notification row still increments total.
		const withExtra = computeInboxTabBadges(notifications, 2, 'Inbox')
		expect(withExtra.totalCount).toBe(5)
		expect(withExtra.label).toBe('5')
	})

	test('computeInboxTabBadges switches to AI tone when only pending approvals remain', () => {
		const summary = computeInboxTabBadges(
			[makeNotification({ kind: 'approval.requested', readAt: '2026-12-28T10:05:00.000Z' })],
			2,
			'Inbox'
		)
		expect(summary.unreadCount).toBe(0)
		expect(summary.totalCount).toBe(2)
		expect(summary.label).toBe('2')
		expect(summary.tone).toBe('ai')
		expect(summary.accessibilityLabel).toBe('Inbox, 2 pending approvals')
	})

	test('computeInboxTabBadges caps labels at 99+', () => {
		const notifications = Array.from({ length: 105 }, (_, i) =>
			makeNotification({ id: `n-${i}`, kind: 'task.commented' })
		)
		const summary = computeInboxTabBadges(notifications, 0, 'Inbox')
		expect(summary.totalCount).toBe(105)
		expect(summary.label).toBe('99+')
	})

	test('computeChatTabBadges respects muting, fallback hasUnread, archives, and thread replies', () => {
		const channels = [
			makeChannel({ id: 'c1', unreadCount: 3, mentionCount: 1, hasUnread: true }),
			makeChannel({ id: 'c2', unreadCount: 0, mentionCount: 0, hasUnread: true }),
			makeChannel({ id: 'c3', muted: true, unreadCount: 12, mentionCount: 2, hasUnread: true }),
			makeChannel({ id: 'c4', muted: true, unreadCount: 8, mentionCount: 0, hasUnread: true }),
			makeChannel({ id: 'c5', archivedAt: '2026-12-28T09:00:00.000Z', unreadCount: 5, mentionCount: 5 })
		]
		const threads = [makeThreadSummary(2), makeThreadSummary(1)]

		const summary = computeChatTabBadges(channels, threads, 'Chat')
		// c1 (3) + c2 (1 fallback) + c3 (2 mentions only) + c4 (0 muted) + c5 (0 archived) = 6
		expect(summary.channelUnreadCount).toBe(6)
		// c1 (1) + c3 (2) = 3
		expect(summary.mentionCount).toBe(3)
		// threads: 2 + 1 = 3
		expect(summary.unreadThreadReplies).toBe(3)
		expect(summary.totalCount).toBe(9)
		expect(summary.label).toBe('9')
		expect(summary.tone).toBe('primary')
		expect(summary.accessibilityLabel).toBe('Chat, 6 unread, 3 mentions, 3 thread replies')
	})

	test('computeChatTabBadges caps labels at 99+ and stays clean when zero', () => {
		const empty = computeChatTabBadges([makeChannel()], [], 'Chat')
		expect(empty.totalCount).toBe(0)
		expect(empty.label).toBeUndefined()
		expect(empty.accessibilityLabel).toBe('Chat')

		const high = computeChatTabBadges([makeChannel({ unreadCount: 95 })], [makeThreadSummary(10)], 'Chat')
		expect(high.totalCount).toBe(105)
		expect(high.label).toBe('99+')
	})
})
