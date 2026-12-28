import type { ChatChannelDto, ChatThreadSummaryDto, NotificationDto } from '@huriro/contracts'

export const MAX_TAB_BADGE_COUNT = 99

export type TabBadgeTone = 'primary' | 'ai'

export interface InboxTabBadgeSummary {
	readonly unreadCount: number
	readonly mentionCount: number
	readonly commentCount: number
	readonly assignedCount: number
	readonly approvalNotifCount: number
	readonly pendingApprovalsCount: number
	readonly totalCount: number
	readonly label: string | undefined
	readonly tone: TabBadgeTone
	readonly accessibilityLabel: string
}

export interface ChatTabBadgeSummary {
	readonly channelUnreadCount: number
	readonly mentionCount: number
	readonly unreadThreadReplies: number
	readonly totalCount: number
	readonly label: string | undefined
	readonly tone: TabBadgeTone
	readonly accessibilityLabel: string
}

/**
 * Formats a badge count for React Navigation tab bars (which do not cap raw numbers).
 */
export function formatTabBadgeLabel(count: number, max = MAX_TAB_BADGE_COUNT): string | undefined {
	if (!Number.isFinite(count) || count <= 0) return undefined
	const safeCount = Math.floor(count)
	return safeCount > max ? `${max}+` : String(safeCount)
}

function pluralize(count: number, singular: string, plural: string): string {
	return `${count} ${count === 1 ? singular : plural}`
}

function buildAccessibilityLabel(baseLabel: string, parts: readonly string[]): string {
	if (parts.length === 0) return baseLabel
	return `${baseLabel}, ${parts.join(', ')}`
}

/**
 * Computes Inbox tab badge count, tone, and breakdown from synced notifications
 * plus separately fetched pending agent approvals.
 */
export function computeInboxTabBadges(
	notifications: readonly NotificationDto[],
	pendingApprovalsCount = 0,
	baseLabel = 'Inbox'
): InboxTabBadgeSummary {
	let unreadCount = 0
	let mentionCount = 0
	let commentCount = 0
	let assignedCount = 0
	let approvalNotifCount = 0

	for (const n of notifications) {
		if (n.archivedAt !== null || n.readAt !== null) continue
		unreadCount += 1
		if (n.kind.includes('mention')) mentionCount += 1
		if (n.kind === 'task.commented' || n.kind === 'doc.commented') commentCount += 1
		if (n.kind.includes('assigned')) assignedCount += 1
		if (n.kind === 'approval.requested') approvalNotifCount += 1
	}

	const safeApprovals = Number.isFinite(pendingApprovalsCount)
		? Math.max(0, Math.floor(pendingApprovalsCount))
		: 0
	// `agents.approval.requested.v1` also emits an `approval.requested` notification,
	// so only add approvals that do not already have an unread notification row.
	const extraApprovals = Math.max(0, safeApprovals - approvalNotifCount)
	const totalCount = unreadCount + extraApprovals
	const tone: TabBadgeTone = unreadCount === 0 && safeApprovals > 0 ? 'ai' : 'primary'

	const parts: string[] = []
	if (unreadCount > 0) parts.push(`${unreadCount} unread`)
	if (mentionCount > 0) parts.push(pluralize(mentionCount, 'mention', 'mentions'))
	if (commentCount > 0) parts.push(pluralize(commentCount, 'comment', 'comments'))
	if (safeApprovals > 0) parts.push(pluralize(safeApprovals, 'pending approval', 'pending approvals'))

	return {
		unreadCount,
		mentionCount,
		commentCount,
		assignedCount,
		approvalNotifCount,
		pendingApprovalsCount: safeApprovals,
		totalCount,
		label: formatTabBadgeLabel(totalCount),
		tone,
		accessibilityLabel: buildAccessibilityLabel(baseLabel, parts)
	}
}

/**
 * Computes Chat tab badge count and breakdown matching the web sidebar rules:
 * - Muted channels contribute only mentions (mentions survive muting; plain unreads do not).
 * - Subscribed thread replies do not move channel unreadCount (ADR-0037), so add them cleanly.
 */
export function computeChatTabBadges(
	channels: readonly ChatChannelDto[],
	subscribedThreads: readonly ChatThreadSummaryDto[],
	baseLabel = 'Chat'
): ChatTabBadgeSummary {
	let channelUnreadCount = 0
	let mentionCount = 0

	for (const ch of channels) {
		if (ch.archivedAt !== null) continue
		const safeMentions = Math.max(0, Math.floor(ch.mentionCount))
		const safeUnread = ch.unreadCount > 0 ? Math.floor(ch.unreadCount) : ch.hasUnread ? 1 : 0
		mentionCount += safeMentions
		channelUnreadCount += ch.muted ? safeMentions : safeUnread
	}

	let unreadThreadReplies = 0
	for (const th of subscribedThreads) {
		if (th.unreadReplyCount > 0) unreadThreadReplies += Math.floor(th.unreadReplyCount)
	}

	const totalCount = channelUnreadCount + unreadThreadReplies
	const parts: string[] = []
	if (channelUnreadCount > 0) parts.push(`${channelUnreadCount} unread`)
	if (mentionCount > 0) parts.push(pluralize(mentionCount, 'mention', 'mentions'))
	if (unreadThreadReplies > 0) {
		parts.push(pluralize(unreadThreadReplies, 'thread reply', 'thread replies'))
	}

	return {
		channelUnreadCount,
		mentionCount,
		unreadThreadReplies,
		totalCount,
		label: formatTabBadgeLabel(totalCount),
		tone: 'primary',
		accessibilityLabel: buildAccessibilityLabel(baseLabel, parts)
	}
}
