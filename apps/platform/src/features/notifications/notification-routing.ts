/**
 * Shared notification routing & classification helpers for Web and Desktop
 * (InboxView, HomeView, arrival toasts, Electron native notifications, SW clicks).
 */
import { type NotificationDto, URGENT_NOTIFICATION_KINDS } from '@huriro/contracts'
import type { DesktopNotificationCategory } from '@huriro/contracts/desktop'
import type { HuriroSyncEngine } from '@huriro/sync-client'
import {
	navigateToAppPath,
	navigateToChat,
	navigateToDestination,
	navigateToDoc,
	navigateToMail,
	navigateToProject
} from '@/lib/navigation'
import { useUiStore } from '@/stores/ui-store'

/** Kinds worth an immediate toast / OS alert — everything else stays silent in the inbox. */
export const ARRIVAL_ALERT_KINDS: ReadonlySet<string> = new Set([
	'task.assigned',
	'task.mentioned',
	'task.commented',
	'doc.mentioned',
	'doc.commented',
	'doc.suggestion_created',
	'chat.mentioned',
	'chat.dm',
	'chat.reply',
	'chat.message',
	'chat.keyword_match',
	'chat.reminder_due',
	'mail.assigned',
	'mail.mentioned',
	'mail.reply_needed',
	'mail.review_requested',
	'mail.follow_up_due',
	'mail.sla_breached',
	'approval.requested',
	'meeting.reminder_due',
	'meeting.waiting_room_knock'
])

export function isUrgentNotification(n: Pick<NotificationDto, 'kind'>): boolean {
	return URGENT_NOTIFICATION_KINDS.has(n.kind)
}

export function desktopCategoryForNotification(
	n: Pick<NotificationDto, 'kind' | 'entityType'>
): DesktopNotificationCategory {
	if (n.kind === 'approval.requested' || n.entityType === 'agent_approval') return 'r2-approval'
	if (n.kind === 'meeting.waiting_room_knock' || n.entityType === 'meeting_guest_request') {
		return 'waiting-room'
	}
	if (n.kind.startsWith('chat.') || n.entityType === 'channel' || n.entityType === 'chat_channel') {
		return 'chat'
	}
	return 'general'
}

export function notificationChatChannelId(
	n: Pick<NotificationDto, 'entityType' | 'entityId' | 'metadata'>
): string | null {
	if (n.entityType === 'channel' || n.entityType === 'chat_channel') return n.entityId
	const metaChannel = n.metadata?.['channelId']
	return typeof metaChannel === 'string' && metaChannel.trim() ? metaChannel.trim() : null
}

export function notificationRoutePath(
	n: Pick<NotificationDto, 'entityType' | 'entityId' | 'metadata'>,
	engine?: HuriroSyncEngine
): string {
	const meta = n.metadata ?? {}
	if (n.entityType === 'task') {
		return `/tasks?task=${encodeURIComponent(n.entityId)}`
	}
	if (n.entityType === 'doc_page') {
		const deepLink = typeof meta['deepLink'] === 'string' ? meta['deepLink'] : null
		if ((deepLink?.startsWith('/docs/') || deepLink?.startsWith('/chat')) && !deepLink.startsWith('//')) {
			return deepLink
		}
		const channelId = typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : null
		if (channelId) {
			const view = meta['pageKind'] === 'whiteboard' ? 'board' : 'canvas'
			return `/chat?channel=${encodeURIComponent(channelId)}&view=${view}`
		}
		const slug =
			typeof meta['slug'] === 'string' && meta['slug']
				? meta['slug']
				: engine?.collections.docPages.get(n.entityId)?.slug
		return slug ? `/docs/${encodeURIComponent(slug)}` : '/docs'
	}
	if (n.entityType === 'channel' || n.entityType === 'chat_channel') {
		return `/chat?channel=${encodeURIComponent(n.entityId)}`
	}
	if (n.entityType === 'chat_message') {
		const channelId = typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : null
		const messageId =
			typeof meta['messageId'] === 'string' && meta['messageId'] ? meta['messageId'] : n.entityId
		return channelId
			? `/chat?channel=${encodeURIComponent(channelId)}&message=${encodeURIComponent(messageId)}`
			: '/chat'
	}
	if (n.entityType === 'chat_saved_item') {
		const channelId = typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : null
		return channelId ? `/chat?channel=${encodeURIComponent(channelId)}` : '/chat'
	}
	if (n.entityType === 'mail_conversation') {
		return `/mail?conversation=${encodeURIComponent(n.entityId)}`
	}
	if (n.entityType === 'mail_draft') {
		const conversationId =
			typeof meta['conversationId'] === 'string' && meta['conversationId'] ? meta['conversationId'] : null
		return conversationId ? `/mail?conversation=${encodeURIComponent(conversationId)}` : '/mail'
	}
	if (n.entityType === 'agent_approval') {
		return `/approvals/${encodeURIComponent(n.entityId)}`
	}
	if (n.entityType === 'meeting' || n.entityType === 'chat_huddle') {
		return `/meetings?meeting=${encodeURIComponent(n.entityId)}`
	}
	if (n.entityType === 'meeting_guest_request') {
		const meetingId = typeof meta['meetingId'] === 'string' && meta['meetingId'] ? meta['meetingId'] : null
		return meetingId ? `/meetings?meeting=${encodeURIComponent(meetingId)}` : '/meetings'
	}
	if (n.entityType === 'project') {
		const projectKey =
			typeof meta['projectKey'] === 'string' && meta['projectKey'] ? meta['projectKey'] : null
		return projectKey ? `/projects/${encodeURIComponent(projectKey.toUpperCase())}` : '/tasks'
	}
	return '/inbox'
}

export function openNotificationTarget(
	n: Pick<NotificationDto, 'entityType' | 'entityId' | 'metadata'>,
	engine?: HuriroSyncEngine
): void {
	const meta = n.metadata ?? {}
	if (n.entityType === 'task') {
		navigateToDestination('tasks')
		useUiStore.getState().selectTask(n.entityId, true)
		return
	}
	if (n.entityType === 'doc_page') {
		const deepLink = typeof meta['deepLink'] === 'string' ? meta['deepLink'] : null
		if (deepLink?.startsWith('/chat') && !deepLink.startsWith('//')) {
			const url = new URL(deepLink, 'http://localhost')
			const chan = url.searchParams.get('channel') ?? undefined
			const msgId = url.searchParams.get('message') ?? undefined
			const rawView = url.searchParams.get('view')
			const view =
				rawView === 'canvas' || rawView === 'board' || rawView === 'split' || rawView === 'messages'
					? rawView
					: undefined
			navigateToChat(chan, msgId, view)
			return
		}
		const channelId = typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : null
		if (channelId) {
			navigateToChat(channelId, undefined, meta['pageKind'] === 'whiteboard' ? 'board' : 'canvas')
			return
		}
		if (deepLink?.startsWith('/docs/') && !deepLink.startsWith('//')) {
			const [slug, hash] = deepLink.slice('/docs/'.length).split('#', 2)
			if (slug) {
				navigateToDoc(slug, hash)
				return
			}
		}
		const slug =
			typeof meta['slug'] === 'string' && meta['slug']
				? meta['slug']
				: engine?.collections.docPages.get(n.entityId)?.slug
		if (slug) navigateToDoc(slug)
		else navigateToDestination('docs')
		return
	}
	if (n.entityType === 'channel' || n.entityType === 'chat_channel') {
		navigateToChat(n.entityId)
		return
	}
	if (n.entityType === 'chat_message') {
		const channelId =
			typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : undefined
		const messageId =
			typeof meta['messageId'] === 'string' && meta['messageId'] ? meta['messageId'] : n.entityId
		navigateToChat(channelId, messageId)
		return
	}
	if (n.entityType === 'chat_saved_item') {
		const channelId =
			typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : undefined
		navigateToChat(channelId)
		return
	}
	if (n.entityType === 'mail_conversation') {
		navigateToMail(n.entityId)
		return
	}
	if (n.entityType === 'mail_draft') {
		const conversationId =
			typeof meta['conversationId'] === 'string' && meta['conversationId']
				? meta['conversationId']
				: undefined
		navigateToMail(conversationId)
		return
	}
	if (n.entityType === 'agent_approval') {
		navigateToAppPath(`/approvals/${encodeURIComponent(n.entityId)}`)
		return
	}
	if (n.entityType === 'meeting' || n.entityType === 'chat_huddle') {
		navigateToAppPath(`/meetings?meeting=${encodeURIComponent(n.entityId)}`)
		return
	}
	if (n.entityType === 'meeting_guest_request') {
		const meetingId = typeof meta['meetingId'] === 'string' && meta['meetingId'] ? meta['meetingId'] : null
		navigateToAppPath(meetingId ? `/meetings?meeting=${encodeURIComponent(meetingId)}` : '/meetings')
		return
	}
	if (n.entityType === 'project') {
		const projectKey =
			typeof meta['projectKey'] === 'string' && meta['projectKey'] ? meta['projectKey'] : null
		if (projectKey) navigateToProject(projectKey)
		else navigateToDestination('tasks')
		return
	}
	navigateToDestination('inbox')
}
