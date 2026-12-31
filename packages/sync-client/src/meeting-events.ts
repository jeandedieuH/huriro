import type { MeetingChatMessageDto } from '@huriro/contracts'

/**
 * Shared strict allowlists and typed real-time custom event protocol for Huriro meetings
 * across web (`@huriro/platform`) and mobile (`@huriro/mobile`).
 *
 * Security invariant: remote reaction types and custom events are parsed and matched
 * against static allowlists before any data reaches the UI.
 */

export interface MeetingReactionSpec {
	readonly type: string
	readonly emoji: string
	readonly label: string
	readonly labelKey:
		| 'meetings.reactions.clap'
		| 'meetings.reactions.thumbs-up'
		| 'meetings.reactions.heart'
		| 'meetings.reactions.laugh'
		| 'meetings.reactions.celebrate'
		| 'meetings.reactions.fire'
		| 'meetings.reactions.mind-blown'
		| 'meetings.reactions.thinking'
		| 'meetings.reactions.eyes'
		| 'meetings.reactions.hundred'
		| 'meetings.reactions.rocket'
		| 'meetings.reactions.thumbs-down'
}

export const MEETING_REACTIONS: readonly MeetingReactionSpec[] = [
	{ type: 'clap', emoji: '👏', label: 'Clap', labelKey: 'meetings.reactions.clap' },
	{ type: 'thumbs_up', emoji: '👍', label: 'Thumbs up', labelKey: 'meetings.reactions.thumbs-up' },
	{ type: 'heart', emoji: '❤️', label: 'Love', labelKey: 'meetings.reactions.heart' },
	{ type: 'laugh', emoji: '😂', label: 'Laugh', labelKey: 'meetings.reactions.laugh' },
	{ type: 'celebrate', emoji: '🎉', label: 'Celebrate', labelKey: 'meetings.reactions.celebrate' },
	{ type: 'fire', emoji: '🔥', label: 'Fire', labelKey: 'meetings.reactions.fire' },
	{ type: 'mind_blown', emoji: '🤯', label: 'Mind blown', labelKey: 'meetings.reactions.mind-blown' },
	{ type: 'thinking', emoji: '🤔', label: 'Thinking', labelKey: 'meetings.reactions.thinking' },
	{ type: 'eyes', emoji: '👀', label: 'Eyes', labelKey: 'meetings.reactions.eyes' },
	{ type: 'hundred', emoji: '💯', label: '100%', labelKey: 'meetings.reactions.hundred' },
	{ type: 'rocket', emoji: '🚀', label: 'Rocket', labelKey: 'meetings.reactions.rocket' },
	{ type: 'thumbs_down', emoji: '👎', label: 'Thumbs down', labelKey: 'meetings.reactions.thumbs-down' }
] as const

const REACTION_BY_TYPE = new Map<string, MeetingReactionSpec>(
	MEETING_REACTIONS.map((item) => [item.type, item])
)

/** Returns the static reaction definition if `type` is allowlisted; otherwise null. */
export function resolveAllowedReaction(type: string | undefined): MeetingReactionSpec | null {
	if (!type) return null
	return REACTION_BY_TYPE.get(type) ?? null
}

export interface FloatingReaction {
	readonly id: string
	readonly type: string
	readonly emoji: string
	readonly senderUserId: string | null
	readonly senderName: string
	readonly offsetPct: number
}

export interface RaisedHandEntry {
	readonly userId: string
	readonly userName: string
	readonly raisedAt: number
}

export interface SharedWhiteboardSession {
	readonly pageId: string
	readonly title: string
	readonly startedByUserId: string
	readonly startedByName: string
}

export interface MeetingNotificationItem {
	readonly id: string
	readonly kind: 'chat' | 'hand' | 'whiteboard' | 'screen_share'
	readonly title: string
	readonly body?: string | undefined
	readonly action?: 'open_chat' | 'open_board' | undefined
}

export type MeetingCustomEvent =
	| {
			readonly type: 'huriro.hand.raise'
			readonly userId: string
			readonly userName: string
			readonly raisedAt: number
	  }
	| {
			readonly type: 'huriro.hand.lower'
			readonly userId: string
	  }
	| {
			readonly type: 'huriro.hand.lower_all'
			readonly byUserId: string
	  }
	| {
			readonly type: 'huriro.hand.lower_user'
			readonly targetUserId: string
			readonly byUserId: string
	  }
	| {
			readonly type: 'huriro.whiteboard.start'
			readonly pageId: string
			readonly title: string
			readonly startedByUserId: string
			readonly startedByName: string
	  }
	| {
			readonly type: 'huriro.whiteboard.select'
			readonly pageId: string
			readonly title: string
			readonly selectedByUserId: string
			readonly selectedByName: string
	  }
	| {
			readonly type: 'huriro.whiteboard.stop'
			readonly stoppedByUserId: string
			readonly stoppedByName: string
	  }
	| {
			readonly type: 'huriro.chat.new'
			readonly messageId: string
			readonly senderUserId: string | null
			readonly senderName: string
			readonly previewText: string
			readonly attachmentCount: number
	  }
	| {
			readonly type: 'huriro.state.request'
			readonly requesterId: string
	  }

function readShortString(value: unknown, maxLen = 160): string | null {
	if (typeof value !== 'string') return null
	const trimmed = value.trim()
	if (!trimmed) return null
	return trimmed.slice(0, maxLen)
}

/** Parses and validates an incoming Stream custom event payload into a typed Huriro event. */
export function parseMeetingCustomEvent(
	raw: unknown,
	fallbackUser?: { readonly id?: string | undefined; readonly name?: string | undefined }
): MeetingCustomEvent | null {
	if (!raw || typeof raw !== 'object') return null
	const record = raw as Record<string, unknown>
	const type = record['type']
	if (typeof type !== 'string') return null

	switch (type) {
		case 'huriro.hand.raise': {
			const userId = readShortString(record['userId']) ?? readShortString(fallbackUser?.id)
			if (!userId) return null
			const userName =
				readShortString(record['userName'], 80) ?? readShortString(fallbackUser?.name, 80) ?? userId
			const raisedAt =
				typeof record['raisedAt'] === 'number' && Number.isFinite(record['raisedAt'])
					? record['raisedAt']
					: Date.now()
			return { type, userId, userName, raisedAt }
		}
		case 'huriro.hand.lower': {
			const userId = readShortString(record['userId']) ?? readShortString(fallbackUser?.id)
			if (!userId) return null
			return { type, userId }
		}
		case 'huriro.hand.lower_all': {
			const byUserId = readShortString(record['byUserId']) ?? readShortString(fallbackUser?.id) ?? ''
			return { type, byUserId }
		}
		case 'huriro.hand.lower_user': {
			const targetUserId = readShortString(record['targetUserId'])
			if (!targetUserId) return null
			const byUserId = readShortString(record['byUserId']) ?? readShortString(fallbackUser?.id) ?? ''
			return { type, targetUserId, byUserId }
		}
		case 'huriro.whiteboard.start': {
			const pageId = readShortString(record['pageId'], 64)
			if (!pageId) return null
			const title = readShortString(record['title'], 200) ?? 'Whiteboard'
			const startedByUserId =
				readShortString(record['startedByUserId']) ?? readShortString(fallbackUser?.id) ?? ''
			const startedByName =
				readShortString(record['startedByName'], 80) ??
				readShortString(fallbackUser?.name, 80) ??
				'Participant'
			return { type, pageId, title, startedByUserId, startedByName }
		}
		case 'huriro.whiteboard.select': {
			const pageId = readShortString(record['pageId'], 64)
			if (!pageId) return null
			const title = readShortString(record['title'], 200) ?? 'Whiteboard'
			const selectedByUserId =
				readShortString(record['selectedByUserId']) ?? readShortString(fallbackUser?.id) ?? ''
			const selectedByName =
				readShortString(record['selectedByName'], 80) ??
				readShortString(fallbackUser?.name, 80) ??
				'Participant'
			return { type, pageId, title, selectedByUserId, selectedByName }
		}
		case 'huriro.whiteboard.stop': {
			const stoppedByUserId =
				readShortString(record['stoppedByUserId']) ?? readShortString(fallbackUser?.id) ?? ''
			const stoppedByName =
				readShortString(record['stoppedByName'], 80) ??
				readShortString(fallbackUser?.name, 80) ??
				'Participant'
			return { type, stoppedByUserId, stoppedByName }
		}
		case 'huriro.chat.new': {
			const messageId = readShortString(record['messageId'], 64)
			if (!messageId) return null
			const senderName =
				readShortString(record['senderName'], 80) ?? readShortString(fallbackUser?.name, 80) ?? 'Participant'
			const senderUserId =
				readShortString(record['senderUserId']) ?? readShortString(fallbackUser?.id) ?? null
			const previewText = typeof record['previewText'] === 'string' ? record['previewText'].slice(0, 160) : ''
			const attachmentCount =
				typeof record['attachmentCount'] === 'number' && Number.isFinite(record['attachmentCount'])
					? Math.max(0, Math.min(20, Math.floor(record['attachmentCount'])))
					: 0
			return { type, messageId, senderUserId, senderName, previewText, attachmentCount }
		}
		case 'huriro.state.request': {
			const requesterId = readShortString(record['requesterId']) ?? readShortString(fallbackUser?.id)
			if (!requesterId) return null
			return { type, requesterId }
		}
		default:
			return null
	}
}

/** Inserts or updates a participant in the FIFO raised-hands queue (oldest first). */
export function upsertRaisedHand(list: readonly RaisedHandEntry[], next: RaisedHandEntry): RaisedHandEntry[] {
	const existing = list.find((entry) => entry.userId === next.userId)
	if (existing) {
		return list
			.map((entry) =>
				entry.userId === next.userId
					? { ...entry, userName: next.userName, raisedAt: Math.min(entry.raisedAt, next.raisedAt) }
					: entry
			)
			.sort((a, b) => a.raisedAt - b.raisedAt)
	}
	return [...list, next].sort((a, b) => a.raisedAt - b.raisedAt)
}

/** Deduplicates and chronologically sorts meeting chat messages across polls and optimistic sends. */
export function mergeMeetingChatMessages(
	existing: readonly MeetingChatMessageDto[],
	incoming: readonly MeetingChatMessageDto[]
): MeetingChatMessageDto[] {
	const byId = new Map<string, MeetingChatMessageDto>()
	for (const msg of existing) byId.set(msg.id, msg)
	for (const msg of incoming) byId.set(msg.id, msg)
	return [...byId.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
}
