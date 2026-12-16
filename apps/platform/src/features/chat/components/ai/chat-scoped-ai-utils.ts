import type { ChatChannelDto, ChatMessageDto } from '@huriro/contracts'
import { getChatChannelUnreadBaseline } from '../../chat-unread-baseline'
import type { ChatScopedAiScopeCapture } from './chat-scoped-ai-store'

/** The normal channel page is bounded to 50 messages; never silently widen beyond what the user had in front of them. */
export const CHAT_SCOPED_AI_LOADED_RANGE_LIMIT = 50

function sortedChannelSequences(messages: readonly ChatMessageDto[]): number[] {
	return [
		...new Set(
			messages
				.map((message) => message.channelSeq)
				.filter((seq): seq is number => typeof seq === 'number' && Number.isInteger(seq) && seq >= 1)
		)
	].sort((a, b) => a - b)
}

/**
 * Captures the channel evidence bounds at the instant the user chooses an AI action.
 *
 * Read state is only inspected here — this helper must never call mark-read or
 * mutate channel state. When the product has already marked the active channel
 * read, the memory-only pre-open baseline supplies the original unread lower
 * bound. Without that provenance the fallback is explicitly the bounded latest
 * range currently loaded in the chat pane.
 */
export function captureChatChannelScope(
	channel: ChatChannelDto,
	loadedMessages: readonly ChatMessageDto[]
): ChatScopedAiScopeCapture | null {
	const baseline = getChatChannelUnreadBaseline(channel.id)
	const unreadLowerBound = baseline?.lastReadSeq ?? channel.lastReadSeq
	if (channel.lastMsgSeq > unreadLowerBound) {
		const fromSeq = unreadLowerBound + 1
		const toSeq = channel.lastMsgSeq
		return {
			scope: { type: 'chat_channel', channelId: channel.id, fromSeq, toSeq },
			rangeKind: 'unread',
			rangeCount: channel.unreadCount > 0 ? channel.unreadCount : toSeq - fromSeq + 1
		}
	}

	const sequences = sortedChannelSequences(loadedMessages).slice(-CHAT_SCOPED_AI_LOADED_RANGE_LIMIT)
	const fromSeq = sequences[0]
	const toSeq = sequences.at(-1)
	if (!fromSeq || !toSeq) return null
	return {
		scope: { type: 'chat_channel', channelId: channel.id, fromSeq, toSeq },
		rangeKind: 'loaded',
		rangeCount: sequences.length
	}
}

/** Cheap presence check for disabling empty-channel actions without consuming the one-time capture. */
export function hasChatChannelScope(
	channel: ChatChannelDto,
	loadedMessages: readonly ChatMessageDto[]
): boolean {
	const baseline = getChatChannelUnreadBaseline(channel.id)
	return (
		channel.lastMsgSeq > (baseline?.lastReadSeq ?? channel.lastReadSeq) ||
		sortedChannelSequences(loadedMessages).length > 0
	)
}

export function captureChatThreadScope(parentMessageId: string): ChatScopedAiScopeCapture {
	return {
		scope: { type: 'chat_thread', parentMessageId },
		rangeKind: 'thread'
	}
}
