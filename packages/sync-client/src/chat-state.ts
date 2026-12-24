import type { ChatChannelDto, ChatHuddleSessionDto, ChatMessageDto, ChatPollDto } from '@huriro/contracts'

export interface ChatThreadState {
	readonly parent: ChatMessageDto
	readonly replies: ChatMessageDto[]
}

export interface ChatChannelReadResult {
	readonly channelId: string
	readonly lastReadSeq: number
	readonly unreadCount: number
}

export interface ChatSignal {
	readonly channelId: string
	readonly rev: number
	readonly lastMsgSeq: number
}

export interface ChatTypingEvent {
	readonly channelId: string
	readonly userId: string
	readonly until: number
}

export function sortChatMessages(list: readonly ChatMessageDto[]): ChatMessageDto[] {
	return [...list].sort((a, b) => {
		const aSeq = a.channelSeq ?? 0
		const bSeq = b.channelSeq ?? 0
		if (aSeq !== bSeq) return aSeq - bSeq
		const byThread = (a.threadSeq ?? 0) - (b.threadSeq ?? 0)
		if (byThread !== 0) return byThread
		const byTime = a.createdAt.localeCompare(b.createdAt)
		if (byTime !== 0) return byTime
		return a.id.localeCompare(b.id)
	})
}

/** Merge one message into a channel timeline; deleted messages drop out. */
export function mergeChatMessageIntoList(
	list: readonly ChatMessageDto[],
	msg: ChatMessageDto
): ChatMessageDto[] {
	const idx = list.findIndex((m) => m.id === msg.id)
	if (msg.deletedAt !== null) {
		return idx >= 0 ? list.filter((m) => m.id !== msg.id) : [...list]
	}
	if (idx >= 0) {
		return list.map((m, i) => (i === idx ? msg : m))
	}
	return sortChatMessages([...list, msg])
}

/** Merge one message into a loaded thread (parent or reply). */
export function mergeChatMessageIntoThread(thread: ChatThreadState, msg: ChatMessageDto): ChatThreadState {
	if (thread.parent.id === msg.id) {
		return { ...thread, parent: msg }
	}
	const replies =
		msg.deletedAt !== null
			? thread.replies.filter((r) => r.id !== msg.id)
			: thread.replies.some((r) => r.id === msg.id)
				? thread.replies.map((r) => (r.id === msg.id ? msg : r))
				: [...thread.replies, msg].sort((a, b) => (a.threadSeq ?? 0) - (b.threadSeq ?? 0))
	return { ...thread, replies }
}

/**
 * Apply a per-channel delta (listChannelChanges) to the timeline and any loaded
 * threads. Mirrors web chat-store `syncChannelDelta` semantics.
 */
export function applyChatDeltaToMessages(args: {
	readonly topLevel: readonly ChatMessageDto[]
	readonly threadsByParent: Readonly<Record<string, ChatThreadState>>
	readonly changes: readonly ChatMessageDto[]
	readonly channelId: string
	readonly activeChannelId: string | null
	readonly channel: ChatChannelDto | undefined
	readonly deltaLastMsgSeq: number
	readonly deltaNextRev: number
}): {
	readonly topLevel: ChatMessageDto[]
	readonly threadsByParent: Record<string, ChatThreadState>
	readonly channelPatch: Partial<ChatChannelDto> | null
	readonly typingClearedAuthors: readonly string[]
} {
	const { changes, threadsByParent } = args
	let topLevel = [...args.topLevel]
	const nextThreads: Record<string, ChatThreadState> = { ...threadsByParent }
	const typingClearedAuthors: string[] = []

	for (const msg of changes) {
		if (msg.channelId !== args.channelId) continue
		if (msg.threadParentId === null || msg.broadcastToChannel) {
			topLevel = mergeChatMessageIntoList(topLevel, msg)
			const existingThread = nextThreads[msg.id]
			if (existingThread && existingThread.parent.id === msg.id) {
				nextThreads[msg.id] = { ...existingThread, parent: msg }
			}
		}
		if (msg.threadParentId !== null) {
			const entry = nextThreads[msg.threadParentId]
			if (entry) {
				nextThreads[msg.threadParentId] = mergeChatMessageIntoThread(entry, msg)
			}
			const parentIdx = topLevel.findIndex((m) => m.id === msg.threadParentId)
			const parent = parentIdx >= 0 ? topLevel[parentIdx] : undefined
			if (parent && parent.replyCount > 0) {
				// Reply counts are advisory here; server delta includes authoritative parent revs.
				topLevel = topLevel.map((m) =>
					m.id === msg.threadParentId && m.rev < msg.rev ? { ...m, lastReplyAt: msg.createdAt } : m
				)
			}
		}
		if (!typingClearedAuthors.includes(msg.authorId)) typingClearedAuthors.push(msg.authorId)
	}

	const channel = args.channel
	let channelPatch: Partial<ChatChannelDto> | null = null
	if (channel) {
		const isActive = args.activeChannelId === args.channelId
		const seqDelta = Math.max(0, args.deltaLastMsgSeq - channel.lastMsgSeq)
		channelPatch = {
			lastRev: Math.max(channel.lastRev, args.deltaNextRev),
			lastMsgSeq: Math.max(channel.lastMsgSeq, args.deltaLastMsgSeq),
			...(isActive
				? { unreadCount: 0, hasUnread: false }
				: {
						unreadCount: channel.unreadCount + seqDelta,
						hasUnread: args.deltaLastMsgSeq > channel.lastReadSeq
					})
		}
	}

	return { topLevel, threadsByParent: nextThreads, channelPatch, typingClearedAuthors }
}

/** Optimistic unread patch for a chat signal targeting a non-active channel. */
export function applyChatSignalToChannel(channel: ChatChannelDto, ev: ChatSignal): ChatChannelDto {
	const seqDelta = Math.max(0, ev.lastMsgSeq - channel.lastMsgSeq)
	return {
		...channel,
		lastRev: Math.max(channel.lastRev, ev.rev),
		lastMsgSeq: Math.max(channel.lastMsgSeq, ev.lastMsgSeq),
		unreadCount: channel.unreadCount + seqDelta,
		hasUnread: ev.lastMsgSeq > channel.lastReadSeq
	}
}

/** Patch channel read state from a markChannelRead API response. */
export function patchChannelRead(
	channels: readonly ChatChannelDto[],
	res: ChatChannelReadResult
): ChatChannelDto[] {
	return channels.map((c) =>
		c.id === res.channelId
			? {
					...c,
					lastReadSeq: Math.max(c.lastReadSeq, res.lastReadSeq),
					unreadCount: res.unreadCount,
					hasUnread: res.unreadCount > 0,
					mentionCount: res.unreadCount === 0 ? 0 : c.mentionCount
				}
			: c
	)
}

/** Patch channel with an optimistic clear (called immediately on opening). */
export function clearChannelUnreadInList(
	channels: readonly ChatChannelDto[],
	channelId: string
): ChatChannelDto[] {
	return channels.map((c) =>
		c.id === channelId ? { ...c, unreadCount: 0, hasUnread: false, mentionCount: 0 } : c
	)
}

export function replaceChannelInList(
	channels: readonly ChatChannelDto[],
	channel: ChatChannelDto
): ChatChannelDto[] {
	return channels.some((c) => c.id === channel.id)
		? channels.map((c) => (c.id === channel.id ? channel : c))
		: [...channels, channel]
}

export function formatChatChannelLabel(
	channel: Pick<ChatChannelDto, 'kind' | 'name' | 'members'>,
	currentUserId: string
): string {
	if (channel.kind === 'dm') {
		const others = (channel.members ?? []).filter((m) => m.principalId !== currentUserId)
		const labels = others.map((m) => m.displayName ?? m.email ?? m.principalId.slice(0, 8))
		return labels.join(', ') || channel.name || 'Direct message'
	}
	return channel.name ?? 'channel'
}

export function isSameChatDay(aIso: string, bIso: string): boolean {
	const a = new Date(aIso)
	const b = new Date(bIso)
	if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return aIso.slice(0, 10) === bIso.slice(0, 10)
	return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

const MONTH_LABELS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
] as const

export function formatChatDayLabel(iso: string, now: Date = new Date()): string {
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return iso.slice(0, 10)
	const sameDay = (a: Date, b: Date) =>
		a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
	if (sameDay(date, now)) return 'Today'
	const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
	if (sameDay(date, yesterday)) return 'Yesterday'
	const month = MONTH_LABELS[date.getMonth()] ?? ''
	const day = date.getDate()
	const year = date.getFullYear() === now.getFullYear() ? '' : `, ${date.getFullYear()}`
	return `${month} ${day}${year}`
}

export function shouldGroupChatMessages(
	prev: ChatMessageDto | undefined,
	msg: ChatMessageDto,
	isPinned = false
): boolean {
	if (!prev || isPinned) return false
	if (prev.authorId !== msg.authorId || prev.authorType !== msg.authorType) return false
	if (prev.deletedAt !== null || msg.deletedAt !== null) return false
	if (!isSameChatDay(prev.createdAt, msg.createdAt)) return false
	const prevMs = new Date(prev.createdAt).getTime()
	const msgMs = new Date(msg.createdAt).getTime()
	if (Number.isNaN(prevMs) || Number.isNaN(msgMs)) return false
	return msgMs - prevMs >= 0 && msgMs - prevMs < 5 * 60_000
}

export function formatByteSize(byteSize: number): string {
	if (!Number.isFinite(byteSize) || byteSize < 0) return '0 B'
	if (byteSize < 1024) return `${Math.round(byteSize)} B`
	const kb = byteSize / 1024
	if (kb < 1024) return `${kb >= 10 ? Math.round(kb) : kb.toFixed(1)} KB`
	const mb = kb / 1024
	return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null
}

export function extractPollIdFromMessage(message: Pick<ChatMessageDto, 'metadata'>): string | null {
	const meta = asRecord(message.metadata)
	return meta && typeof meta['pollId'] === 'string' ? meta['pollId'] : null
}

export interface ChatForwardedFromMeta {
	readonly messageId: string | null
	readonly channelId: string | null
	readonly snapshot: boolean
}

export function extractQuoteOfMessageId(metadata: unknown): string | null {
	const meta = asRecord(metadata)
	const raw = meta?.['quoteOf']
	return typeof raw === 'string' ? raw : null
}

export function extractForwardedFrom(
	message: Pick<ChatMessageDto, 'metadata'>
): ChatForwardedFromMeta | null {
	const meta = asRecord(message.metadata)
	const forwarded = meta ? asRecord(meta['forwardedFrom']) : null
	if (!forwarded) return null
	return {
		messageId: typeof forwarded['messageId'] === 'string' ? forwarded['messageId'] : null,
		channelId: typeof forwarded['channelId'] === 'string' ? forwarded['channelId'] : null,
		snapshot: forwarded['snapshot'] === true
	}
}

export function extractHuddleMeta(message: Pick<ChatMessageDto, 'metadata'>): {
	readonly huddleId: string | null
	readonly active: boolean
} {
	const meta = asRecord(message.metadata)
	if (!meta) return { huddleId: null, active: false }
	const huddleId = typeof meta['huddleId'] === 'string' ? meta['huddleId'] : null
	const active = meta['status'] === 'active' && meta['ended'] !== true
	return { huddleId, active }
}

export function resolvePollForMessage(
	message: Pick<ChatMessageDto, 'metadata' | 'messageKind'>,
	polls: readonly ChatPollDto[] | undefined
): ChatPollDto | null {
	if (!polls || polls.length === 0) return null
	const pollId = extractPollIdFromMessage(message)
	if (pollId) return polls.find((p) => p.id === pollId) ?? null
	return null
}

export function mergedHuddleForMessage(
	message: Pick<ChatMessageDto, 'metadata'>,
	activeHuddle: ChatHuddleSessionDto | null | undefined
): ChatHuddleSessionDto | null {
	const meta = extractHuddleMeta(message)
	if (!activeHuddle) return null
	if (meta.huddleId && activeHuddle.id === meta.huddleId) return activeHuddle
	return null
}

// ---------------------------------------------------------------------------
// Inline message body tokenizer (markdown-lite, mentions, channels, emoji)
// ---------------------------------------------------------------------------

export type ChatBodyToken =
	| { readonly kind: 'text'; readonly text: string }
	| { readonly kind: 'bold'; readonly text: string }
	| { readonly kind: 'italic'; readonly text: string }
	| { readonly kind: 'strike'; readonly text: string }
	| { readonly kind: 'inline_code'; readonly text: string }
	| { readonly kind: 'custom_emoji'; readonly shortcode: string; readonly raw: string }
	| { readonly kind: 'mention'; readonly raw: string }
	| { readonly kind: 'channel'; readonly name: string; readonly raw: string }

const INLINE_TOKEN_RE =
	/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|~~[^~\n]+~~|`[^`\n]+`|:[a-zA-Z0-9_+-]+:|(?:^|\s)(?:@[a-zA-Z0-9_.-]+|#[a-z0-9-]+))/g

export function tokenizeChatBody(text: string): ChatBodyToken[] {
	const tokens: ChatBodyToken[] = []
	let lastIndex = 0
	for (const match of text.matchAll(INLINE_TOKEN_RE)) {
		const idx = match.index ?? 0
		if (idx > lastIndex) tokens.push({ kind: 'text', text: text.slice(lastIndex, idx) })
		let token = match[0]
		if (
			!token.startsWith('*') &&
			!token.startsWith('~') &&
			!token.startsWith('`') &&
			!token.startsWith(':')
		) {
			// mention/channel match may carry a leading whitespace character
			if (token.startsWith(' ')) {
				tokens.push({ kind: 'text', text: ' ' })
				token = token.slice(1)
			}
		}
		if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
			tokens.push({ kind: 'bold', text: token.slice(2, -2) })
		} else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
			tokens.push({ kind: 'italic', text: token.slice(1, -1) })
		} else if (token.startsWith('~~') && token.endsWith('~~') && token.length > 4) {
			tokens.push({ kind: 'strike', text: token.slice(2, -2) })
		} else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
			tokens.push({ kind: 'inline_code', text: token.slice(1, -1) })
		} else if (token.startsWith(':') && token.endsWith(':') && token.length > 2) {
			tokens.push({ kind: 'custom_emoji', shortcode: token.slice(1, -1), raw: token })
		} else if (token.startsWith('@')) {
			tokens.push({ kind: 'mention', raw: token })
		} else if (token.startsWith('#')) {
			tokens.push({ kind: 'channel', name: token.slice(1), raw: token })
		} else {
			tokens.push({ kind: 'text', text: token })
		}
		lastIndex = idx + match[0].length
	}
	if (lastIndex < text.length) tokens.push({ kind: 'text', text: text.slice(lastIndex) })
	return tokens
}

export interface ChatCodeSegment {
	readonly kind: 'text' | 'code'
	readonly content: string
}

export function splitChatCodeBlocks(text: string): ChatCodeSegment[] {
	const segments: ChatCodeSegment[] = []
	const fence = /```(?:[a-z0-9_-]*\n)?([\s\S]*?)```/gi
	let cursor = 0
	for (const match of text.matchAll(fence)) {
		const idx = match.index ?? 0
		if (idx > cursor) segments.push({ kind: 'text', content: text.slice(cursor, idx) })
		segments.push({ kind: 'code', content: (match[1] ?? '').replace(/\n$/, '') })
		cursor = idx + match[0].length
	}
	if (cursor < text.length) segments.push({ kind: 'text', content: text.slice(cursor) })
	return segments
}

// ---------------------------------------------------------------------------
// Composer autocomplete + markdown insertion helpers
// ---------------------------------------------------------------------------

export type ComposerTriggerKind = 'mention' | 'channel' | 'emoji' | 'command'

export interface ComposerTrigger {
	readonly kind: ComposerTriggerKind
	readonly query: string
	readonly startIndex: number
	readonly endIndex: number
}

export function detectComposerTrigger(text: string, cursor: number): ComposerTrigger | null {
	const safeCursor = Math.max(0, Math.min(text.length, cursor))
	// Slash commands only trigger when the whole message starts with "/".
	if (text.startsWith('/')) {
		const match = /^\/([a-zA-Z0-9_-]*)$/.exec(text)
		if (match) {
			return {
				kind: 'command',
				query: match[1] ?? '',
				startIndex: 0,
				endIndex: text.length
			}
		}
	}
	const before = text.slice(0, safeCursor)
	const match = /(^|\s)([@#:])([a-zA-Z0-9_.+-]*)$/.exec(before)
	if (!match) return null
	const sigil = match[2]
	const query = match[3] ?? ''
	const startIndex = safeCursor - query.length - 1
	if (sigil === '@') return { kind: 'mention', query, startIndex, endIndex: safeCursor }
	if (sigil === '#') return { kind: 'channel', query, startIndex, endIndex: safeCursor }
	if (sigil === ':') return { kind: 'emoji', query, startIndex, endIndex: safeCursor }
	return null
}

export function applyComposerInsertion(
	text: string,
	start: number,
	end: number,
	insertion: string
): { readonly text: string; readonly cursor: number } {
	const safeStart = Math.max(0, Math.min(text.length, start))
	const safeEnd = Math.max(safeStart, Math.min(text.length, end))
	const next = `${text.slice(0, safeStart)}${insertion}${text.slice(safeEnd)}`
	return { text: next, cursor: safeStart + insertion.length }
}

export function wrapComposerSelection(
	text: string,
	start: number,
	end: number,
	prefix: string,
	suffix: string
): { readonly text: string; readonly cursor: number } {
	const safeStart = Math.max(0, Math.min(text.length, start))
	const safeEnd = Math.max(safeStart, Math.min(text.length, end))
	const selected = text.slice(safeStart, safeEnd)
	if (start === end) {
		const insertion = `${prefix}${suffix}`
		return applyComposerInsertion(text, start, end, insertion)
	}
	const next = `${text.slice(0, safeStart)}${prefix}${selected}${suffix}${text.slice(safeEnd)}`
	return { text: next, cursor: safeStart + prefix.length + selected.length + suffix.length }
}
