/**
 * Native OS notifications with click-to-focus, inline quick reply, and
 * one-click approval/waiting-room actions
 * (desktop-app-plan.md §3.8, desktop-app-v2-plan.md §4.1).
 *
 * Active `Notification` instances are retained in a Map until `'close'`,
 * `'failed'`, or a safety TTL so V8 never garbage-collects event listeners
 * before the user clicks/replies.
 */
import type {
	DesktopNotificationActionEvent,
	DesktopNotificationInput,
	DesktopNotificationReplyEvent
} from '@huriro/contracts/desktop'
import { Notification } from 'electron'
import { redactNotificationWhenLocked } from './app-lock-policy'
import { buildNotificationSpec, shouldFocusBeforeNotificationAction } from './notifications-policy'

const ACTIVE_NOTIFICATION_TTL_MS = 10 * 60_000

const activeNotifications = new Map<
	string,
	{ readonly instance: Notification; readonly timer: ReturnType<typeof setTimeout> }
>()

function releaseNotification(id: string, instance?: Notification): void {
	const entry = activeNotifications.get(id)
	if (!entry) return
	if (instance && entry.instance !== instance) return
	clearTimeout(entry.timer)
	activeNotifications.delete(id)
}

export interface NativeNotificationDeps {
	readonly serverId: string | undefined
	readonly serverLabel?: string | undefined
	readonly isAppLocked?: boolean
	readonly onActivate: (target: {
		readonly serverId: string | undefined
		readonly routePath: string | null
	}) => void
	readonly onReply?: (event: DesktopNotificationReplyEvent) => void
	readonly onAction?: (target: {
		readonly event: DesktopNotificationActionEvent
		readonly requireFocus: boolean
	}) => void
	readonly onUrgent: () => void
}

export function showNativeNotification(input: DesktopNotificationInput, deps: NativeNotificationDeps): void {
	if (!Notification.isSupported()) return

	const effectiveInput = redactNotificationWhenLocked(input, deps.isAppLocked === true)
	const spec = buildNotificationSpec(effectiveInput, process.platform)

	// Replace any existing toast with the same notificationId cleanly.
	const prev = activeNotifications.get(spec.notificationId)
	if (prev) {
		releaseNotification(spec.notificationId, prev.instance)
		try {
			prev.instance.close()
		} catch {
			// Ignore already-dismissed native notification handles.
		}
	}

	const notification = new Notification({
		id: spec.notificationId,
		...(deps.serverId ? { groupId: deps.serverId } : {}),
		...(deps.serverLabel ? { groupTitle: deps.serverLabel } : {}),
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
	})

	const timer = setTimeout(() => {
		releaseNotification(spec.notificationId, notification)
	}, ACTIVE_NOTIFICATION_TTL_MS)
	if (typeof timer === 'object' && 'unref' in timer) {
		timer.unref()
	}
	activeNotifications.set(spec.notificationId, { instance: notification, timer })

	notification.on('close', () => {
		releaseNotification(spec.notificationId, notification)
	})
	notification.on('failed', () => {
		releaseNotification(spec.notificationId, notification)
	})

	if (input.urgent) {
		deps.onUrgent()
	}

	notification.on('click', () => {
		releaseNotification(spec.notificationId, notification)
		deps.onActivate({ serverId: deps.serverId, routePath: spec.routePath })
	})

	if (spec.hasReply && deps.onReply) {
		const onReply = deps.onReply
		notification.on('reply', (details) => {
			releaseNotification(spec.notificationId, notification)
			const replyText = details.reply?.trim().slice(0, 2000) ?? ''
			if (!replyText || !deps.serverId) return
			onReply({
				notificationId: spec.notificationId,
				serverId: deps.serverId,
				targetPath: spec.routePath,
				replyText
			})
		})
	}

	if (spec.actions.length > 0 && deps.onAction) {
		const onAction = deps.onAction
		notification.on('action', (details) => {
			releaseNotification(spec.notificationId, notification)
			const action = spec.actions[details.actionIndex]
			if (!action || !deps.serverId) return
			const requireFocus = shouldFocusBeforeNotificationAction(action, spec.requireFocusForDestructive)
			onAction({
				event: {
					notificationId: spec.notificationId,
					serverId: deps.serverId,
					actionId: action.id,
					targetPath: spec.routePath
				},
				requireFocus
			})
		})
	}

	notification.show()
}
