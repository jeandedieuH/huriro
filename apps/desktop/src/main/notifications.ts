/**
 * Native OS notifications with click-to-focus, inline quick reply, and
 * one-click approval/waiting-room actions
 * (desktop-app-plan.md §3.8, desktop-app-v2-plan.md §4.1).
 *
 * Active `Notification` instances are retained in a Map until `'close'`,
 * `'failed'`, or a safety TTL so V8 never garbage-collects event listeners
 * before the user clicks/replies. If the OS rejects rich toast options
 * (e.g. inline reply or group headers on Windows), we log the failure and
 * retry once with a minimal click-to-focus notification so alerts are never
 * silently dropped.
 */
import type {
	DesktopNotificationActionEvent,
	DesktopNotificationInput,
	DesktopNotificationReplyEvent
} from '@huriro/contracts/desktop'
import { Notification } from 'electron'
import { redactNotificationWhenLocked } from './app-lock-policy'
import {
	buildElectronNotificationOptions,
	buildFallbackNotificationOptions,
	buildNotificationSpec,
	hasRichNotificationOptions,
	shouldFocusBeforeNotificationAction
} from './notifications-policy'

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
	readonly onFailed?: (error: string) => void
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

	if (input.urgent) {
		deps.onUrgent()
	}

	function present(fallbackOnly: boolean): void {
		const primaryOptions = buildElectronNotificationOptions(
			spec,
			{ serverId: deps.serverId, serverLabel: deps.serverLabel },
			process.platform
		)
		const canFallback = !fallbackOnly && hasRichNotificationOptions(primaryOptions)

		let notification: Notification
		try {
			notification = new Notification(
				fallbackOnly
					? buildFallbackNotificationOptions(spec)
					: {
							...primaryOptions,
							...(primaryOptions.actions ? { actions: [...primaryOptions.actions] } : {})
						}
			)
		} catch (err) {
			deps.onFailed?.(err instanceof Error ? err.message : String(err))
			if (canFallback) present(true)
			return
		}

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
		notification.on('failed', (_event, error) => {
			releaseNotification(spec.notificationId, notification)
			deps.onFailed?.(error || 'unknown OS notification failure')
			if (canFallback) {
				present(true)
			}
		})

		notification.on('click', () => {
			releaseNotification(spec.notificationId, notification)
			deps.onActivate({ serverId: deps.serverId, routePath: spec.routePath })
		})

		if (!fallbackOnly && spec.hasReply && deps.onReply) {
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

		if (!fallbackOnly && spec.actions.length > 0 && deps.onAction) {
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

		try {
			notification.show()
		} catch (err) {
			releaseNotification(spec.notificationId, notification)
			deps.onFailed?.(err instanceof Error ? err.message : String(err))
			if (canFallback) present(true)
		}
	}

	present(false)
}
