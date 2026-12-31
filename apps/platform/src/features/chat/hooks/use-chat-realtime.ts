/**
 * ADR-0037: live chat METADATA. Chat messages ride the per-channel seq feed;
 * this hook covers everything else — channel create/rename/archive, membership
 * changes, pins, bookmarks — delivered as `chat_channel` change-feed hints.
 */
import { useSyncInvalidation } from '@huriro/sync-client'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { mergeChannelSummaries, useChatStore } from '../store/chat-store'

export function useChatRealtime(api: TaskApiBridge): void {
	useSyncInvalidation(
		(change) => change.entity === 'chat_channel',
		() => {
			const s = useChatStore.getState()
			// Channel list covers create/rename/archive/membership. If the active
			// channel was archived or we were removed, it disappears here — the
			// store's existing guards handle the empty-active case.
			void api
				.listChannels()
				.then((channels) => {
					const current = useChatStore.getState()
					useChatStore.setState({ channels: mergeChannelSummaries(current.channels, channels) })
					// Drop the active channel if we lost access (removed as member or
					// archived) — the hint filter already excluded non-members, so an
					// absent channel after refetch means we can no longer see it.
					const active = current.activeChannelId
					if (active && !channels.some((c) => c.id === active)) {
						useChatStore.setState({ activeChannelId: null, activeThreadParentId: null })
					} else if (active && current.membersDialogOpen) {
						void current.refreshChannelDetail(api, active).catch(() => {})
					}
				})
				.catch(() => {})
			// Pins/bookmarks of the open channel render in headers — refresh them.
			if (s.activeChannelId) {
				void s.loadPins(api, s.activeChannelId)
				void s.loadBookmarks(api, s.activeChannelId)
			}
		},
		{ debounceMs: 400 }
	)
}
