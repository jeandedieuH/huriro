/**
 * Native OS notifications with click-to-focus and safe route activation
 * (desktop-app-plan.md §3.8).
 */
import type { DesktopNotificationInput } from '@huriro/contracts/desktop'
import { Notification } from 'electron'
import { sanitizeNotificationRoute } from './notifications-policy'

export interface NativeNotificationDeps {
	readonly onActivate: (target: {
		readonly serverId: string | undefined
		readonly routePath: string | null
	}) => void
	readonly onUrgent: () => void
}

export function showNativeNotification(input: DesktopNotificationInput, deps: NativeNotificationDeps): void {
	if (!Notification.isSupported()) return

	const routePath = sanitizeNotificationRoute(input.routePath)
	const notification = new Notification({
		title: input.title,
		body: input.body,
		silent: input.silent ?? false,
		urgency: input.urgent ? 'critical' : 'normal'
	})

	if (input.urgent) {
		deps.onUrgent()
	}

	notification.on('click', () => {
		deps.onActivate({ serverId: input.serverId, routePath })
	})

	notification.show()
}
