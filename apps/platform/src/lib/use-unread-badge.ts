/**
 * ADR-0037 Phase 4: unread count in the browser tab title and the installed
 * PWA's app badge. Avoids double-counting chat unreads (which appear in both
 * chat channel counters and `chat.*` notification rows) and ignores archived rows.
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

	let nonChatUnread = 0
	let chatNotifUnread = 0
	for (const n of notifications) {
		if (n.archivedAt !== null || n.readAt !== null) continue
		if (n.kind.startsWith('chat.')) chatNotifUnread += 1
		else nonChatUnread += 1
	}
	const total = Math.min(nonChatUnread + Math.max(chatUnread, chatNotifUnread), BADGE_CAP)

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
