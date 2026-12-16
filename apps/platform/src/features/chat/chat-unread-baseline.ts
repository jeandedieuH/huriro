interface ChatUnreadBaseline {
	readonly lastReadSeq: number
	readonly capturedAt: number
}

// Memory-only provenance captured immediately before the chat store's automatic
// open-channel read receipt. It is never persisted and only supplies the lower
// bound for a user-invoked scoped catch-up; the upper bound is frozen at click time.
const unreadBaselines = new Map<string, ChatUnreadBaseline>()

export function recordChatChannelUnreadBaseline(
	channelId: string,
	lastReadSeq: number,
	lastMsgSeq: number,
	options?: { readonly replace?: boolean }
): void {
	if (!Number.isInteger(lastReadSeq) || !Number.isInteger(lastMsgSeq) || lastMsgSeq <= lastReadSeq) return
	// Automatic read receipts must not erase the original pre-open backlog during
	// reconnect refreshes. Only an explicit user re-mark replaces that boundary.
	if (!options?.replace && unreadBaselines.has(channelId)) return
	unreadBaselines.set(channelId, { lastReadSeq, capturedAt: Date.now() })
}

export function getChatChannelUnreadBaseline(channelId: string): ChatUnreadBaseline | null {
	const baseline = unreadBaselines.get(channelId)
	if (!baseline) return null
	// Provenance is only a transition aid for catch-up, not a durable unread cursor.
	// Expiring it prevents an old pre-open boundary from silently widening later runs.
	if (Date.now() - baseline.capturedAt > 30 * 60 * 1000) {
		unreadBaselines.delete(channelId)
		return null
	}
	return baseline
}

export function clearChatChannelUnreadBaseline(channelId: string): void {
	unreadBaselines.delete(channelId)
}
