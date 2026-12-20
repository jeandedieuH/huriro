/**
 * ADR-0037 Phase 4: unread count in the browser tab title and the installed
 * PWA's app badge. Count = unread notifications + total chat unread (muted
 * channels excluded, matching the sidebar). `navigator.setAppBadge` is only
 * available on installed PWAs in Chromium — everything degrades to no-op.
 */
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useEffect } from 'react'
import { selectTotalChatUnread, useChatStore } from '@/features/chat/store/chat-store'
import { setDesktopBadgeCount } from '@/lib/desktop-bridge'

const BADGE_CAP = 99

export function useUnreadBadge(baseTitle: string): void {
	const engine = useSyncEngine()
	const notifications = useCollectionItems(engine.collections.notifications)
	const chatUnread = useChatStore(selectTotalChatUnread)

	const unreadNotifications = notifications.filter((n) => n.readAt === null).length
	const total = Math.min(unreadNotifications + chatUnread, BADGE_CAP)

	useEffect(() => {
		document.title = total > 0 ? `(${total}) ${baseTitle}` : baseTitle
		setDesktopBadgeCount(total)
		// App badge: installed-PWA-only API, never throws but may be absent.
		const nav = navigator as Navigator & {
			setAppBadge?: (count: number) => Promise<void>
			clearAppBadge?: () => Promise<void>
		}
		if (total > 0) {
			void nav.setAppBadge?.(total).catch(() => {})
		} else {
			void nav.clearAppBadge?.().catch(() => {})
		}
	}, [total, baseTitle])
}
