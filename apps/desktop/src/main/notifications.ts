/**
 * Native OS notifications with click-to-focus, inline quick reply, and
 * one-click approval/waiting-room actions
 * (desktop-app-plan.md §3.8, desktop-app-v2-plan.md §4.1).
 */
import type {
	DesktopNotificationActionEvent,
	DesktopNotificationInput,
	DesktopNotificationReplyEvent
} from '@huriro/contracts/desktop'
import { Notification } from 'electron'
import { redactNotificationWhenLocked } from './app-lock-policy'
import { buildNotificationSpec, shouldFocusBeforeNotificationAction } from './notifications-policy'

export interface NativeNotificationDeps {
	readonly serverId: string | undefined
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
	const notification = new Notification({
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

	if (input.urgent) {
		deps.onUrgent()
	}

	notification.on('click', () => {
		deps.onActivate({ serverId: deps.serverId, routePath: spec.routePath })
	})

	if (spec.hasReply && deps.onReply) {
		const onReply = deps.onReply
		notification.on('reply', (details) => {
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
