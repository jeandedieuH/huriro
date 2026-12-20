/**
 * Pure notification route sanitization, OS capability detection, actionable
 * button resolution, and per-server pending reply/action queue
 * (desktop-app-plan.md §3.8, desktop-app-v2-plan.md §4.1).
 *
 * Electron-free so `bun test src` covers every branch directly.
 */
import type {
	DesktopNotificationActionButton,
	DesktopNotificationActionEvent,
	DesktopNotificationInput,
	DesktopNotificationReplyEvent
} from '@huriro/contracts/desktop'

export const MAX_NOTIFICATION_ACTIONS = 3
export const DEFAULT_NOTIFICATION_QUEUE_LIMIT = 50

export function sanitizeNotificationRoute(routePath?: string): string | null {
	if (!routePath) return null
	const trimmed = routePath.trim()
	if (!trimmed || trimmed.length > 512) return null
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null
	if (trimmed.includes('\\')) return null
	const pathname = trimmed.split(/[?#]/, 1)[0] ?? ''
	const segments = pathname.split('/')
	if (segments.some((seg) => seg === '..' || seg.toLowerCase() === '%2e%2e')) return null
	return trimmed
}

export interface NotificationCapabilities {
	readonly supportsInlineReply: boolean
	readonly supportsActions: boolean
}

/**
 * Feature matrix for native OS notification affordances.
 * Linux daemons vary widely, so inline reply degrades gracefully to buttons /
 * click-to-open routes.
 */
export function getNotificationCapabilities(platform: NodeJS.Platform): NotificationCapabilities {
	if (platform === 'darwin' || platform === 'win32') {
		return { supportsInlineReply: true, supportsActions: true }
	}
	return { supportsInlineReply: false, supportsActions: true }
}

const DEFAULT_CATEGORY_ACTIONS: Readonly<Record<string, readonly DesktopNotificationActionButton[]>> = {
	'r2-approval': [
		{ id: 'approve', label: 'Approve', destructive: true },
		{ id: 'deny', label: 'Deny' },
		{ id: 'review', label: 'Review' }
	],
	'waiting-room': [
		{ id: 'admit', label: 'Admit' },
		{ id: 'deny', label: 'Deny' },
		{ id: 'open', label: 'Open' }
	]
}

export interface NotificationSpec {
	readonly notificationId: string
	readonly title: string
	readonly body: string
	readonly silent: boolean
	readonly urgency: 'normal' | 'critical'
	readonly routePath: string | null
	readonly hasReply: boolean
	readonly replyPlaceholder?: string
	readonly actions: readonly DesktopNotificationActionButton[]
	readonly requireFocusForDestructive: boolean
}

let notificationSeq = 0

export function buildNotificationSpec(
	input: DesktopNotificationInput,
	platform: NodeJS.Platform
): NotificationSpec {
	const caps = getNotificationCapabilities(platform)
	const routePath = sanitizeNotificationRoute(input.routePath)
	const category = input.category ?? 'general'
	const notificationId = input.notificationId?.trim() || `notif-${Date.now()}-${++notificationSeq}`

	const rawActions = input.actions ?? DEFAULT_CATEGORY_ACTIONS[category] ?? []
	const actions = caps.supportsActions ? rawActions.slice(0, MAX_NOTIFICATION_ACTIONS) : []
	const hasReply = input.hasReply === true && caps.supportsInlineReply
	const replyPlaceholder = hasReply ? input.replyPlaceholder?.trim() || 'Write a reply…' : undefined

	return {
		notificationId,
		title: input.title,
		body: input.body,
		silent: input.silent ?? false,
		urgency: input.urgent ? 'critical' : 'normal',
		routePath,
		hasReply,
		...(replyPlaceholder !== undefined ? { replyPlaceholder } : {}),
		actions,
		requireFocusForDestructive: input.requireFocusForDestructive ?? category === 'r2-approval'
	}
}

/**
 * Determine whether clicking a notification action should focus the main window
 * before dispatching (always true for Review/Open, and optionally for destructive actions).
 */
export function shouldFocusBeforeNotificationAction(
	action: DesktopNotificationActionButton,
	requireFocusForDestructive: boolean
): boolean {
	if (action.id === 'review' || action.id === 'open') return true
	return requireFocusForDestructive && action.destructive === true
}

export type PendingNotificationItem =
	| { readonly kind: 'reply'; readonly payload: DesktopNotificationReplyEvent }
	| { readonly kind: 'action'; readonly payload: DesktopNotificationActionEvent }

export interface PendingNotificationQueue {
	enqueue(serverId: string, item: PendingNotificationItem): void
	drain(serverId: string): PendingNotificationItem[]
	count(serverId?: string): number
	clearServer(serverId: string): void
}

/**
 * Bounded per-server queue for notification replies/actions triggered while
 * the originating server's WebContentsView is hibernated or offline.
 */
export function createPendingNotificationQueue(
	maxPerServer = DEFAULT_NOTIFICATION_QUEUE_LIMIT
): PendingNotificationQueue {
	const buckets = new Map<string, PendingNotificationItem[]>()

	return {
		enqueue(serverId, item) {
			if (!serverId) return
			const list = buckets.get(serverId) ?? []
			if (list.length >= maxPerServer) {
				list.shift()
			}
			list.push(item)
			buckets.set(serverId, list)
		},
		drain(serverId) {
			const list = buckets.get(serverId)
			if (!list || list.length === 0) return []
			buckets.delete(serverId)
			return list
		},
		count(serverId) {
			if (serverId !== undefined) return buckets.get(serverId)?.length ?? 0
			let total = 0
			for (const list of buckets.values()) total += list.length
			return total
		},
		clearServer(serverId) {
			buckets.delete(serverId)
		}
	}
}
