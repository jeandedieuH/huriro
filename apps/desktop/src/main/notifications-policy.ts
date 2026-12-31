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
/** WinRT `ToastNotification.Tag` and `Group` reject strings longer than 64 characters. */
export const MAX_WINDOWS_TOAST_IDENTIFIER_LEN = 64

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

export interface ElectronNotificationOptionsSpec {
	readonly id?: string
	readonly groupId?: string
	readonly groupTitle?: string
	readonly title: string
	readonly body: string
	readonly silent: boolean
	readonly urgency: 'normal' | 'critical'
	readonly hasReply?: boolean
	readonly replyPlaceholder?: string
	readonly actions?: ReadonlyArray<{ readonly type: 'button'; readonly text: string }>
}

function clampWindowsToastIdentifier(
	value: string | undefined,
	platform: NodeJS.Platform
): string | undefined {
	if (!value) return undefined
	const trimmed = value.trim()
	if (!trimmed) return undefined
	if (platform === 'win32') {
		return trimmed.slice(0, MAX_WINDOWS_TOAST_IDENTIFIER_LEN)
	}
	return trimmed
}

/**
 * Build platform-safe `Electron.NotificationConstructorOptions` from a resolved spec.
 * Clamps Windows WinRT `Tag`/`Group` identifiers to 64 chars so `show()` never fails
 * with `E_INVALIDARG` on long notification IDs.
 */
export function buildElectronNotificationOptions(
	spec: NotificationSpec,
	meta: { readonly serverId?: string | undefined; readonly serverLabel?: string | undefined },
	platform: NodeJS.Platform
): ElectronNotificationOptionsSpec {
	const id = clampWindowsToastIdentifier(spec.notificationId, platform)
	const groupId = clampWindowsToastIdentifier(meta.serverId, platform)
	const groupTitle = groupId && meta.serverLabel ? meta.serverLabel.trim().slice(0, 120) : undefined
	return {
		...(id ? { id } : {}),
		...(groupId ? { groupId } : {}),
		...(groupTitle ? { groupTitle } : {}),
		title: spec.title,
		body: spec.body,
		silent: spec.silent,
		urgency: spec.urgency,
		...(spec.hasReply ? { hasReply: true, replyPlaceholder: spec.replyPlaceholder } : {}),
		...(spec.actions.length > 0
			? {
					actions: spec.actions.map((action) => ({
						type: 'button' as const,
						text: action.label
					}))
				}
			: {})
	}
}

/**
 * Minimal fallback options used when the OS rejects rich interactive toast
 * properties (`hasReply`, `actions`, `groupId`, or `id`).
 */
export function buildFallbackNotificationOptions(spec: NotificationSpec): {
	readonly title: string
	readonly body: string
	readonly silent: boolean
} {
	return {
		title: spec.title,
		body: spec.body,
		silent: spec.silent
	}
}

export function hasRichNotificationOptions(options: ElectronNotificationOptionsSpec): boolean {
	return Boolean(
		options.id ||
			options.groupId ||
			options.groupTitle ||
			options.hasReply ||
			(options.actions && options.actions.length > 0)
	)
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
