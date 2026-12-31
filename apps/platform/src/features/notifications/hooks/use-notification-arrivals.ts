/**
 * ADR-0037 Phase 4: arrival feedback for notifications.
 *
 * Subscribes to the sync engine's entity-change bus instead of diffing
 * `useCollectionItems` so initial hydration and 410 resyncs (`batch.resync`)
 * never trigger a toast storm. Suppresses alerts when:
 *   - the notification is already read/archived or self-authored
 *   - the user is actively viewing that open chat channel in a focused tab
 *   - the user's availability state is DND or OOO (honoring urgent overrides
 *     except suppressing OOO windows)
 */
import type { NotificationDto } from '@huriro/contracts'
import { evaluateNotificationSuppression, resolveEffectiveAvailability } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import { useEffect, useRef } from 'react'
import { useChatStore } from '@/features/chat/store/chat-store'
import {
	ARRIVAL_ALERT_KINDS,
	desktopCategoryForNotification,
	isUrgentNotification,
	notificationChatChannelId,
	notificationRoutePath,
	openNotificationTarget
} from '@/features/notifications/notification-routing'
import { getDesktopBridge, showDesktopNotificationViaBridge } from '@/lib/desktop-bridge'
import { useWorkspace } from '@/lib/workspace'
import { isDesktopNotificationsEnabled } from '@/stores/desktop-notifications-store'
import { useUiStore } from '@/stores/ui-store'

const MAX_SEEN_KEYS = 500
const MAX_DESKTOP_TITLE_LEN = 140
const MAX_DESKTOP_BODY_LEN = 500
const MAX_DESKTOP_ROUTE_LEN = 512
const MAX_DESKTOP_NOTIF_ID_LEN = 128

function trackSeenKey(seen: Set<string>, key: string): boolean {
	if (seen.has(key)) return false
	seen.add(key)
	if (seen.size > MAX_SEEN_KEYS) {
		const oldest = seen.values().next().value
		if (oldest !== undefined) seen.delete(oldest)
	}
	return true
}

function isActivelyViewingNotificationChannel(n: NotificationDto): boolean {
	if (typeof window === 'undefined' || typeof document === 'undefined') return false
	if (document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus())) return false
	const channelId = notificationChatChannelId(n)
	if (!channelId) return false
	return window.location.pathname === '/chat' && useChatStore.getState().activeChannelId === channelId
}

export function useNotificationArrivals(): void {
	const { currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const seenKeysRef = useRef<Set<string>>(new Set())

	useEffect(() => {
		const unsub = engine.subscribeEntityChanges((batch) => {
			// Skip full/410 resyncs & initial snapshot hydration completely.
			if (batch.resync) return

			for (const change of batch.changes) {
				if (change.entity !== 'notification' || change.action !== 'upsert') continue
				const n = engine.collections.notifications.get(change.id)
				if (!n || n.readAt !== null || n.archivedAt !== null) continue
				if (!ARRIVAL_ALERT_KINDS.has(n.kind)) continue
				if (n.actorId !== null && n.actorId === currentUserId) continue

				const dedupeKey = `${n.id}:${String(n.metadata['collapsedCount'] ?? 1)}`
				if (!trackSeenKey(seenKeysRef.current, dedupeKey)) continue

				if (isActivelyViewingNotificationChannel(n)) continue

				const myAvail = engine.collections.userAvailability.get(currentUserId)
				if (myAvail) {
					const resolved = resolveEffectiveAvailability({
						profile: myAvail,
						livePresence: 'online',
						nowUtcIso: new Date().toISOString()
					})
					const suppressed = evaluateNotificationSuppression({
						availability: {
							state: resolved.state,
							isAcceptingNotifications: resolved.isAcceptingNotifications
						},
						nowUtcIso: new Date().toISOString(),
						allowUrgentOverride: myAvail.allowUrgentOverride,
						isUrgent: isUrgentNotification(n)
					})
					if (suppressed) continue
				}

				const routePath = notificationRoutePath(n, engine)
				const onOpen = () => openNotificationTarget(n, engine)
				const isDesktop = getDesktopBridge() !== null
				const isUnfocused =
					document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus())
				const desktopOptIn = isDesktopNotificationsEnabled()
				const urgent = isUrgentNotification(n)

				const pushArrivalToast = () => {
					useUiStore.getState().pushToast({
						tone: urgent ? 'warning' : 'default',
						title: n.title,
						description: n.body || undefined,
						actionLabel: t('notifications.arrival.open'),
						onAction: onOpen
					})
				}

				// Electron desktop: route through native OS Notification when hidden or unfocused.
				// Clamp fields to DesktopNotificationInputSchema bounds so IPC validation never drops alerts.
				if (isDesktop && isUnfocused && desktopOptIn) {
					const category = desktopCategoryForNotification(n)
					const hasReply = category === 'chat' && notificationChatChannelId(n) !== null
					const safeTitle = n.title.trim().slice(0, MAX_DESKTOP_TITLE_LEN) || 'Huriro'
					const safeBody = (n.body ?? '').slice(0, MAX_DESKTOP_BODY_LEN)
					const safeRoutePath = routePath.length <= MAX_DESKTOP_ROUTE_LEN ? routePath : undefined
					const safeNotificationId = n.id.trim().slice(0, MAX_DESKTOP_NOTIF_ID_LEN) || undefined
					void showDesktopNotificationViaBridge({
						...(safeNotificationId ? { notificationId: safeNotificationId } : {}),
						title: safeTitle,
						body: safeBody,
						...(safeRoutePath ? { routePath: safeRoutePath } : {}),
						urgent,
						category,
						...(hasReply ? { hasReply: true, replyPlaceholder: 'Reply…' } : {})
					}).then((delivered) => {
						if (!delivered) pushArrivalToast()
					})
					continue
				}

				// Hidden browser tab + user opted in → system notification via SW (preferred)
				// so clicking focuses the tab and opens `data.url`.
				if (document.hidden && desktopOptIn) {
					void showBrowserNotification(n, routePath, urgent, onOpen)
					continue
				}

				pushArrivalToast()
			}
		})

		return () => {
			unsub()
		}
	}, [currentUserId, engine])
}

/**
 * Show a system notification for an arrival. Prefers the service-worker
 * registration (required on Android Chrome, better tab-dedupe behavior) and
 * falls back to the plain Notification constructor.
 */
async function showBrowserNotification(
	n: NotificationDto,
	routePath: string,
	urgent: boolean,
	onOpen: (() => void) | undefined
): Promise<void> {
	if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
	const options: NotificationOptions = {
		body: n.body,
		tag: `${n.kind}:${n.entityId}`,
		icon: '/images/icon.png',
		badge: '/images/icon.png',
		requireInteraction: urgent,
		data: { url: routePath, notificationId: n.id }
	}
	try {
		const reg = await navigator.serviceWorker?.getRegistration()
		if (reg) {
			await reg.showNotification(n.title, options)
			return
		}
	} catch {
		// Fall through to the plain constructor.
	}
	try {
		const notification = new Notification(n.title, options)
		notification.onclick = () => {
			window.focus()
			onOpen?.()
			notification.close()
		}
	} catch {
		// Some platforms (iOS Safari) expose Notification but throw on construction.
	}
}
