import type {
	ChatAttachmentDto,
	ChatChannelDto,
	ChatDraftDto,
	ChatPollDto,
	ChatSavedItemDto,
	WorkspaceEmojiDto
} from '@huriro/contracts'
import { applyComposerInsertion, type ComposerTrigger, formatByteSize } from './chat-state'

export const QUICK_CHAT_REACTIONS = ['👍', '❤️', '🚀', '👀', '🎉', '✅'] as const

export const QUICK_CHAT_EMOJIS = [
	'👍',
	'❤️',
	'😄',
	'🎉',
	'🚀',
	'👀',
	'✅',
	'🔥',
	'🙏',
	'💡',
	'📌',
	'👋'
] as const

export interface ChatSchedulePreset {
	readonly label: string
	readonly iso: string
}

export function getChatSchedulePresets(now: Date = new Date()): ChatSchedulePreset[] {
	const inOneHour = new Date(now.getTime() + 3_600_000)

	const tomorrow = new Date(now)
	tomorrow.setDate(tomorrow.getDate() + 1)
	tomorrow.setHours(9, 0, 0, 0)

	const nextMonday = new Date(now)
	const day = nextMonday.getDay()
	const daysUntilMon = day === 0 ? 1 : 8 - day
	nextMonday.setDate(nextMonday.getDate() + daysUntilMon)
	nextMonday.setHours(9, 0, 0, 0)

	return [
		{ label: 'In 1 hour', iso: inOneHour.toISOString() },
		{ label: 'Tomorrow 9:00 AM', iso: tomorrow.toISOString() },
		{ label: 'Next Monday 9:00 AM', iso: nextMonday.toISOString() }
	]
}

/** Parse a local `YYYY-MM-DD HH:MM` schedule input into a future ISO timestamp. */
export function parseChatCustomSchedule(input: string, now: Date = new Date()): string | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(input.trim())
	if (!match) return null
	const [, y, mo, d, h, mi] = match
	if (!y || !mo || !d || !h || !mi) return null
	const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), 0, 0)
	if (Number.isNaN(date.getTime())) return null
	if (date.getTime() <= now.getTime()) return null
	return date.toISOString()
}

/** Quick "remind me" presets used by saved items. */
export function resolveChatRemindPreset(kind: '1h' | 'tomorrow', now: Date = new Date()): string {
	if (kind === '1h') return new Date(now.getTime() + 3_600_000).toISOString()
	const tomorrow = new Date(now)
	tomorrow.setDate(tomorrow.getDate() + 1)
	tomorrow.setHours(9, 0, 0, 0)
	return tomorrow.toISOString()
}

export function resolveChatTypingNames(args: {
	readonly typingByChannel: Readonly<Record<string, Readonly<Record<string, number>>>>
	readonly channelId: string
	readonly nowMs: number
	readonly currentUserId: string
	readonly nameForUser: (userId: string) => string | undefined
}): string[] {
	const map = args.typingByChannel[args.channelId] ?? {}
	return Object.entries(map)
		.filter(([userId, until]) => userId !== args.currentUserId && until > args.nowMs)
		.map(([userId]) => args.nameForUser(userId) ?? 'Someone')
}

/** Returns the URL only when it is a safe http(s) link. */
export function safeHttpUrl(url: string | null | undefined): string | null {
	if (!url) return null
	return /^https?:\/\//i.test(url) ? url : null
}

export function isRenderableChatImageAttachment(
	att: Pick<ChatAttachmentDto, 'scanStatus' | 'contentType'>
): boolean {
	const safe = att.scanStatus === 'clean' || att.scanStatus === 'unscanned'
	return safe && att.contentType.toLowerCase().startsWith('image/')
}

export function buildChatMessagePermalink(channelId: string, messageId?: string | null): string {
	const base = `https://app.huriro.xyz/chat/${encodeURIComponent(channelId)}`
	return messageId ? `${base}?messageId=${encodeURIComponent(messageId)}` : base
}

export function findChatDraft(args: {
	readonly drafts: readonly ChatDraftDto[]
	readonly channelId: string
	readonly threadParentId?: string | null
}): ChatDraftDto | undefined {
	const target = args.threadParentId ?? null
	return args.drafts.find((d) => d.channelId === args.channelId && (d.threadParentId ?? null) === target)
}

export function buildChatDraftRoute(draft: ChatDraftDto, channelName: string): string {
	const name = encodeURIComponent(channelName)
	if (draft.threadParentId) {
		return `/chat/thread/${draft.threadParentId}?channelId=${draft.channelId}&channelName=${name}`
	}
	return `/chat/${draft.channelId}?name=${name}`
}

export function buildChatSavedItemRoute(
	item: Pick<ChatSavedItemDto, 'channelId' | 'messageId'>,
	channelName: string
): string | null {
	if (!item.channelId || !item.messageId) return null
	return `/chat/${item.channelId}?messageId=${item.messageId}&name=${encodeURIComponent(channelName)}`
}

/** Formats an ISO timestamp as a compact `YYYY-MM-DD HH:MM` label for schedules/reminders. */
export function formatChatTimestamp(iso: string): string {
	return iso.slice(0, 16).replace('T', ' ')
}

export function formatChatSavedStatusLabel(status: string): string {
	if (status === 'completed') return 'Completed'
	if (status === 'archived') return 'Archived'
	if (status === 'in_progress') return 'In progress'
	return 'Saved'
}

export function formatChatAttachmentStatus(att: Pick<ChatAttachmentDto, 'scanStatus' | 'byteSize'>): string {
	if (att.scanStatus === 'pending') return 'Scanning…'
	if (att.scanStatus === 'infected' || att.scanStatus === 'failed') return 'Blocked by quarantine'
	return formatByteSize(att.byteSize)
}

export function formatChatTypingLabel(names: readonly string[]): string {
	if (names.length === 0) return ''
	if (names.length === 1) return `${names[0] ?? 'Someone'} is typing…`
	if (names.length === 2) return `${names[0] ?? 'Someone'} and ${names[1] ?? 'someone'} are typing…`
	return 'Several people are typing…'
}

export interface ChatPollViewState {
	readonly isClosed: boolean
	readonly counts: Readonly<Record<string, number>>
	readonly totalVotes: number
	readonly myOptionIds: ReadonlySet<string>
	readonly isCreator: boolean
}

export function resolveChatPollViewState(poll: ChatPollDto, currentUserId: string): ChatPollViewState {
	const counts = poll.counts ?? {}
	const totalVotes = poll.totalVotes ?? Object.values(counts).reduce((sum, n) => sum + n, 0)
	return {
		isClosed: poll.status === 'closed',
		counts,
		totalVotes,
		myOptionIds: new Set(poll.voters?.find((v) => v.userId === currentUserId)?.optionIds ?? []),
		isCreator: poll.createdBy === currentUserId
	}
}

export function formatChatPollTotalLabel(totalVotes: number, isClosed: boolean): string {
	return `${totalVotes} ${totalVotes === 1 ? 'vote' : 'votes'}${isClosed ? ' · closed' : ''}`
}

export interface ChatChannelPartitions {
	readonly unread: ChatChannelDto[]
	readonly regular: ChatChannelDto[]
	readonly dms: ChatChannelDto[]
}

export function partitionChatChannels(channels: readonly ChatChannelDto[]): ChatChannelPartitions {
	return {
		unread: channels.filter((c) => c.archivedAt === null && (c.unreadCount > 0 || c.hasUnread)),
		regular: channels.filter((c) => c.kind !== 'dm' && c.archivedAt === null),
		dms: channels.filter((c) => c.kind === 'dm' && c.archivedAt === null)
	}
}

export interface ChatComposerSuggestion {
	readonly id: string
	readonly label: string
	readonly detail: string
}

export interface ChatComposerSuggestionInput {
	readonly trigger: ComposerTrigger | null
	readonly members: readonly {
		readonly userId: string
		readonly displayName: string
		readonly email?: string | undefined
	}[]
	readonly channels: readonly ChatChannelDto[]
	readonly workspaceEmojis: readonly WorkspaceEmojiDto[]
	readonly canCreatePoll: boolean
	readonly canSchedule: boolean
}

/** Shared @mention / #channel / :emoji: / slash-command suggestion builder. */
export function buildChatComposerSuggestions(args: ChatComposerSuggestionInput): ChatComposerSuggestion[] {
	const { trigger } = args
	if (!trigger) return []
	const q = trigger.query.toLowerCase()
	if (trigger.kind === 'command') {
		return [
			...(args.canCreatePoll ? [{ id: 'poll', label: '/poll', detail: 'Create a poll' }] : []),
			...(args.canSchedule ? [{ id: 'schedule', label: '/schedule', detail: 'Schedule send' }] : []),
			{ id: 'shrug', label: '/shrug', detail: 'Append ¯\\_(ツ)_/¯' }
		].filter((s) => q.length === 0 || s.label.toLowerCase().includes(q))
	}
	if (trigger.kind === 'mention') {
		return args.members
			.filter((m) => {
				const name = m.displayName.toLowerCase()
				const email = (m.email ?? '').toLowerCase()
				return q.length === 0 || name.includes(q) || email.includes(q)
			})
			.slice(0, 8)
			.map((m) => ({
				id: m.userId,
				label: `@${m.displayName.replace(/[^a-zA-Z0-9_.-]/g, '')}`,
				detail: m.email ?? ''
			}))
	}
	if (trigger.kind === 'channel') {
		return args.channels
			.filter((c) => c.kind !== 'dm' && (c.name ?? '').toLowerCase().includes(q))
			.slice(0, 8)
			.map((c) => ({ id: c.id, label: `#${c.name ?? 'channel'}`, detail: '' }))
	}
	return args.workspaceEmojis
		.filter((e) => q.length === 0 || e.shortcode.toLowerCase().includes(q))
		.slice(0, 8)
		.map((e) => ({ id: e.id, label: `:${e.shortcode}:`, detail: 'Custom emoji' }))
}

/**
 * Computes the next poll vote selection; returns null when the change is a
 * no-op (deselecting the final option of a multi-choice poll).
 */
export function resolveChatPollVoteOptions(args: {
	readonly multiChoice: boolean
	readonly optionId: string
	readonly selectedOptionIds: Iterable<string>
}): string[] | null {
	if (!args.multiChoice) return [args.optionId]
	const next = new Set(args.selectedOptionIds)
	if (next.has(args.optionId)) next.delete(args.optionId)
	else next.add(args.optionId)
	if (next.size === 0) return null
	return [...next]
}

export type AppliedChatComposerSuggestion =
	| { readonly action: 'open-poll' }
	| { readonly action: 'open-schedule' }
	| { readonly action: 'insert'; readonly text: string; readonly cursor: number }

/** Applies a suggestion from {@link buildChatComposerSuggestions} to the composer text. */
export function applyChatComposerSuggestion(args: {
	readonly text: string
	readonly trigger: ComposerTrigger
	readonly suggestion: ChatComposerSuggestion
}): AppliedChatComposerSuggestion {
	const { text, trigger, suggestion } = args
	if (trigger.kind === 'command') {
		if (suggestion.id === 'poll') return { action: 'open-poll' }
		if (suggestion.id === 'schedule') return { action: 'open-schedule' }
		const next = `${text.slice(0, trigger.startIndex)}${text.slice(trigger.endIndex)} ¯\\_(ツ)_/¯`
		return { action: 'insert', text: next, cursor: next.length }
	}
	const applied = applyComposerInsertion(text, trigger.startIndex, trigger.endIndex, `${suggestion.label} `)
	return { action: 'insert', text: applied.text, cursor: applied.cursor }
}
