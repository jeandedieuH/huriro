import type { ChatMessageDto, ChatReactionSummaryDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { API_BASE } from '@/lib/http'

export const QUICK_REACTIONS = ['👍', '🎉', '❤️', '👀', '🚀'] as const
export const DOCK_QUICK_REACTIONS = ['👍', '🎉', '❤️'] as const
export const MESSAGE_GROUP_WINDOW_MS = 5 * 60 * 1000

const AVATAR_TONES = [
	'bg-primary/12 text-foreground ring-primary/25',
	'bg-info/14 text-foreground ring-info/25',
	'bg-success/14 text-foreground ring-success/25',
	'bg-warning/16 text-foreground ring-warning/30',
	'bg-secondary text-foreground ring-border'
] as const

export function asRecord(val: unknown): Record<string, unknown> | null {
	return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null
}

/** Extract up to two uppercase initials for squircle author avatars. */
export function getAuthorInitials(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
	const joined = parts.map((part) => part[0]?.toUpperCase() ?? '').join('')
	return joined || '?'
}

/** Deterministic, WCAG-safe semantic well tone keyed by author identifier. */
export function getAuthorAvatarTone(authorId: string): string {
	let hash = 0
	for (let i = 0; i < authorId.length; i++) {
		hash = (hash * 31 + authorId.charCodeAt(i)) >>> 0
	}
	return AVATAR_TONES[hash % AVATAR_TONES.length] ?? AVATAR_TONES[0]
}

export function isSameCalendarDay(aIso: string, bIso: string): boolean {
	const a = new Date(aIso)
	const b = new Date(bIso)
	if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return false
	return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** Group consecutive plain messages from the same author within 5 minutes on the same day. */
export function shouldGroupMessages(
	prev: ChatMessageDto | undefined,
	curr: ChatMessageDto,
	pinnedMessageIds?: ReadonlySet<string>
): boolean {
	if (!prev) return false
	if (prev.deletedAt !== null || curr.deletedAt !== null) return false
	if (prev.authorId !== curr.authorId || prev.authorType !== curr.authorType) return false
	if (prev.messageKind !== 'text' || curr.messageKind !== 'text') return false
	if (curr.replyToMessageId || curr.broadcastToChannel) return false

	const currMeta = asRecord(curr.metadata)
	if (asRecord(currMeta?.['forwardedFrom'])) return false
	if (pinnedMessageIds?.has(curr.id)) return false
	if (!isSameCalendarDay(prev.createdAt, curr.createdAt)) return false

	const prevMs = Date.parse(prev.createdAt)
	const currMs = Date.parse(curr.createdAt)
	if (!Number.isFinite(prevMs) || !Number.isFinite(currMs)) return false

	const diff = currMs - prevMs
	return diff >= 0 && diff <= MESSAGE_GROUP_WINDOW_MS
}

export function formatMessageTime(iso: string): string {
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return ''
	return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function formatMessageFullDateTime(iso: string): string {
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return iso
	return date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

export function formatDayDividerLabel(iso: string, now = new Date()): string {
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return iso
	if (isSameCalendarDay(iso, now.toISOString())) {
		return t('chat.message.day-today')
	}
	const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
	if (
		date.getFullYear() === yesterday.getFullYear() &&
		date.getMonth() === yesterday.getMonth() &&
		date.getDate() === yesterday.getDate()
	) {
		return t('chat.message.day-yesterday')
	}
	return date.toLocaleDateString([], {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {})
	})
}

export function formatByteSize(bytes: number): string {
	// Coerce numeric strings defensively (e.g. cached bigint payloads from older sync entries).
	const numeric = Number(bytes)
	if (!Number.isFinite(numeric) || numeric <= 0) return '0 B'
	if (numeric < 1024) return `${Math.round(numeric)} B`
	if (numeric < 1024 * 1024) return `${(numeric / 1024).toFixed(1).replace(/\.0$/, '')} KB`
	if (numeric < 1024 * 1024 * 1024) return `${(numeric / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
	return `${(numeric / (1024 * 1024 * 1024)).toFixed(1).replace(/\.0$/, '')} GB`
}

export interface ResolveAttachmentUrlOptions {
	readonly workspaceId?: string | undefined
	readonly inline?: boolean | undefined
}

/**
 * Resolves a workspace file attachment URL for browser media elements (`<audio>`,
 * `<video>`, `<img>`) and download links. Appends `workspaceId` (because native HTML
 * elements cannot send `X-Workspace-Id` headers) and `inline=1` for inline streaming
 * when requested, while leaving `blob:`, `data:`, and external URLs untouched.
 */
export function resolveChatAttachmentUrl(downloadUrl: string, options?: ResolveAttachmentUrlOptions): string {
	if (!downloadUrl) return downloadUrl
	if (/^(blob|data):/i.test(downloadUrl)) return downloadUrl

	const isRelativeApiPath = downloadUrl.startsWith('/')
	if (!isRelativeApiPath && !/^https?:\/\//i.test(downloadUrl)) {
		return downloadUrl
	}

	const base = isRelativeApiPath && API_BASE ? `${API_BASE.replace(/\/$/, '')}${downloadUrl}` : downloadUrl
	const isAbsolute = /^https?:\/\//i.test(base)

	try {
		const parsed = new URL(base, 'http://huriro.local')
		const isFileDownloadPath = parsed.pathname.includes('/api/v1/files/')
		if (isFileDownloadPath) {
			if (options?.workspaceId && !parsed.searchParams.has('workspaceId')) {
				parsed.searchParams.set('workspaceId', options.workspaceId)
			}
			if (options?.inline && !parsed.searchParams.has('inline')) {
				parsed.searchParams.set('inline', '1')
			}
		}
		return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`
	} catch {
		return base
	}
}

export function formatReactionTooltip(
	rx: ChatReactionSummaryDto,
	currentUserId: string,
	memberNamesById?: ReadonlyMap<string, string>
): string {
	const mapped = rx.userIds.map((uid) =>
		uid === currentUserId ? t('chat.message.you') : (memberNamesById?.get(uid) ?? uid.slice(0, 8))
	)
	const names =
		mapped.length === 0
			? String(rx.count)
			: mapped.length > 4
				? `${mapped.slice(0, 4).join(', ')} +${mapped.length - 4}`
				: mapped.join(', ')
	return t('chat.message.reacted-by', { names, emoji: rx.emoji })
}
