/**
 * ADR-0037: live mail updates. The server writes permission-filtered
 * `mail_conversation`/`mail_inbox` change-feed hints; this hook translates
 * them into debounced store refreshes:
 * - conversation list refreshes IN PLACE (scroll + selection survive);
 * - inbox list reloads (open-count badges);
 * - the open timeline reloads only when the hint targets it.
 */
import { useSyncInvalidation } from '@huriro/sync-client'
import type { TaskApiBridge } from '@/lib/api-bridge'
import { useMailStore } from '../store/mail-store'

export function useMailRealtime(api: TaskApiBridge): void {
	useSyncInvalidation(
		(change) => change.entity === 'mail_conversation' || change.entity === 'mail_inbox',
		() => {
			const s = useMailStore.getState()
			void s.refreshInPlace(api)
			void s.loadInboxes(api)
			// The hint payload carries the conversationId — but the debounced
			// callback only knows THAT something changed. Refreshing the open
			// timeline on any mail hint is cheap (one fetch) and always correct,
			// so we don't need per-id matching here.
			if (s.activeConversationId) void s.refreshTimeline(api)
		},
		{ debounceMs: 400 }
	)
}
