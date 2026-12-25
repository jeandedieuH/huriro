import {
	type ChatMessageDto,
	type MeetingQuotaDto,
	type NotificationDto,
	PUSH_CATEGORY_IDS,
	resolvePushCategoryAndChannel,
	type TaskDto
} from '@huriro/contracts'
import {
	type HuriroDeepLinkTarget,
	type PushNotificationHintPayload,
	resolvePushHintTarget
} from './deep-links'

// ---------------------------------------------------------------------------
// Voice Notes (Metadata, Waveform & Playback Helpers)
// ---------------------------------------------------------------------------

export type VoicePlaybackSpeed = 1 | 1.5 | 2

export interface VoiceNoteMetadata {
	readonly kind: 'voice_note'
	readonly audioUrl: string
	readonly durationSec: number
	readonly waveform: readonly number[]
	readonly transcript: string | null
	readonly mimeType: string
}

const DEFAULT_WAVEFORM = [
	0.25, 0.45, 0.72, 0.56, 0.88, 0.64, 0.4, 0.75, 0.92, 0.54, 0.36, 0.68, 0.82, 0.48, 0.3, 0.62, 0.78, 0.52,
	0.42, 0.7, 0.58, 0.38, 0.46, 0.28
] as const

export function normalizeWaveformSamples(samples: readonly number[], barCount = 24): number[] {
	const count = Math.max(4, Math.min(64, Math.floor(barCount)))
	if (samples.length === 0) {
		return Array.from({ length: count }, (_, idx) => DEFAULT_WAVEFORM[idx % DEFAULT_WAVEFORM.length] ?? 0.4)
	}
	const result: number[] = []
	for (let i = 0; i < count; i++) {
		const startIdx = Math.floor((i * samples.length) / count)
		const endIdx = Math.max(startIdx + 1, Math.floor(((i + 1) * samples.length) / count))
		let sum = 0
		let n = 0
		for (let j = startIdx; j < endIdx && j < samples.length; j++) {
			const val = samples[j]
			if (typeof val === 'number' && Number.isFinite(val)) {
				sum += Math.max(0, Math.min(1, val))
				n += 1
			}
		}
		const avg = n > 0 ? sum / n : 0.35
		result.push(Math.round(Math.max(0.12, Math.min(1, avg)) * 100) / 100)
	}
	return result
}

export function formatAudioDuration(seconds: number): string {
	const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
	const mins = Math.floor(safe / 60)
	const secs = safe % 60
	return `${mins}:${secs < 10 ? '0' : ''}${secs}`
}

export function nextPlaybackSpeed(current: VoicePlaybackSpeed): VoicePlaybackSpeed {
	if (current === 1) return 1.5
	if (current === 1.5) return 2
	return 1
}

function parseVoiceMetaObject(raw: unknown): VoiceNoteMetadata | null {
	if (!raw || typeof raw !== 'object') return null
	const obj = raw as Record<string, unknown>
	const marker = obj['kind'] ?? obj['type']
	if (marker !== 'voice_note') return null
	const audioUrl = typeof obj['audioUrl'] === 'string' ? obj['audioUrl'].trim() : ''
	if (!audioUrl) return null
	const rawDuration = typeof obj['durationSec'] === 'number' ? obj['durationSec'] : 0
	const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 1
	const rawWave = Array.isArray(obj['waveform'])
		? obj['waveform'].filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
		: []
	const transcript =
		typeof obj['transcript'] === 'string' && obj['transcript'].trim() ? obj['transcript'].trim() : null
	const mimeType = typeof obj['mimeType'] === 'string' && obj['mimeType'] ? obj['mimeType'] : 'audio/m4a'
	return {
		kind: 'voice_note',
		audioUrl,
		durationSec,
		waveform: normalizeWaveformSamples(rawWave, 24),
		transcript,
		mimeType
	}
}

export function extractVoiceNoteMetadata(
	message: Pick<ChatMessageDto, 'metadata' | 'attachments' | 'bodyText'> & { readonly body?: unknown }
): VoiceNoteMetadata | null {
	const fromMeta = parseVoiceMetaObject(message.metadata)
	if (fromMeta) return fromMeta
	const fromBody = parseVoiceMetaObject(message.body)
	if (fromBody) return fromBody

	const audioAttachment = message.attachments.find((att) =>
		att.contentType.toLowerCase().startsWith('audio/')
	)
	if (audioAttachment) {
		return {
			kind: 'voice_note',
			audioUrl: audioAttachment.downloadUrl,
			durationSec: 12,
			waveform: normalizeWaveformSamples([], 24),
			transcript: message.bodyText.trim() || null,
			mimeType: audioAttachment.contentType
		}
	}
	return null
}

export function buildVoiceNoteMessagePayload(input: {
	readonly audioUrl: string
	readonly durationSec: number
	readonly waveform: readonly number[]
	readonly transcript?: string | null | undefined
	readonly mimeType?: string | undefined
}): {
	readonly body: Record<string, unknown>
	readonly bodyText: string
	readonly metadata: VoiceNoteMetadata
} {
	const cleanTranscript =
		typeof input.transcript === 'string' && input.transcript.trim() ? input.transcript.trim() : null
	const durationSec = Math.max(1, Math.round(input.durationSec))
	const metadata: VoiceNoteMetadata = {
		kind: 'voice_note',
		audioUrl: input.audioUrl,
		durationSec,
		waveform: normalizeWaveformSamples(input.waveform, 24),
		transcript: cleanTranscript,
		mimeType: input.mimeType ?? 'audio/m4a'
	}
	const label = formatAudioDuration(durationSec)
	const bodyText = cleanTranscript ? `Voice note (${label}): ${cleanTranscript}` : `Voice note (${label})`
	return {
		body: { ...metadata, type: 'voice_note' },
		bodyText,
		metadata
	}
}

// ---------------------------------------------------------------------------
// Interactive Push Notification Categories & Dispatcher
// ---------------------------------------------------------------------------

export { PUSH_CATEGORY_IDS, resolvePushCategoryAndChannel }

export const PUSH_ACTION_IDS = {
	QUICK_REPLY: 'QUICK_REPLY',
	MARK_READ: 'MARK_READ',
	SNOOZE_1H: 'SNOOZE_1H',
	INSPECT_APPROVAL: 'INSPECT_APPROVAL',
	APPROVE_R2: 'APPROVE_R2'
} as const

export interface PushCategoryActionDescriptor {
	readonly identifier: string
	readonly buttonTitle: string
	readonly opensAppToForeground: boolean
	readonly isDestructive?: boolean
	readonly isAuthenticationRequired?: boolean
	readonly textInput?: {
		readonly submitButtonTitle: string
		readonly placeholder: string
	}
}

export interface PushCategoryDescriptor {
	readonly identifier: string
	readonly actions: readonly PushCategoryActionDescriptor[]
}

export const MOBILE_PUSH_CATEGORIES: readonly PushCategoryDescriptor[] = [
	{
		identifier: PUSH_CATEGORY_IDS.CHAT_MESSAGE,
		actions: [
			{
				identifier: PUSH_ACTION_IDS.QUICK_REPLY,
				buttonTitle: 'Reply',
				opensAppToForeground: false,
				textInput: {
					submitButtonTitle: 'Send',
					placeholder: 'Reply…'
				}
			},
			{
				identifier: PUSH_ACTION_IDS.MARK_READ,
				buttonTitle: 'Mark read',
				opensAppToForeground: false
			}
		]
	},
	{
		identifier: PUSH_CATEGORY_IDS.INBOX_ITEM,
		actions: [
			{
				identifier: PUSH_ACTION_IDS.MARK_READ,
				buttonTitle: 'Mark read',
				opensAppToForeground: false
			},
			{
				identifier: PUSH_ACTION_IDS.SNOOZE_1H,
				buttonTitle: 'Snooze 1h',
				opensAppToForeground: false
			}
		]
	},
	{
		identifier: PUSH_CATEGORY_IDS.AGENT_APPROVAL,
		actions: [
			{
				identifier: PUSH_ACTION_IDS.INSPECT_APPROVAL,
				buttonTitle: 'Inspect',
				opensAppToForeground: true
			},
			{
				identifier: PUSH_ACTION_IDS.APPROVE_R2,
				buttonTitle: 'Approve',
				opensAppToForeground: true,
				isAuthenticationRequired: true
			}
		]
	}
]

export type InteractivePushResolution =
	| {
			readonly kind: 'quick_reply'
			readonly channelId: string
			readonly notificationId: string | null
			readonly threadParentId: string | null
			readonly text: string
			readonly workspaceId: string | null
	  }
	| {
			readonly kind: 'mark_read'
			readonly notificationId: string | null
			readonly entityType: string
			readonly entityId: string
			readonly workspaceId: string | null
	  }
	| {
			readonly kind: 'snooze'
			readonly notificationId: string | null
			readonly entityType: string
			readonly entityId: string
			readonly snoozeUntilIso: string
			readonly workspaceId: string | null
	  }
	| {
			readonly kind: 'approve_r2'
			readonly approvalId: string
			readonly requireBiometric: true
			readonly workspaceId: string | null
	  }
	| {
			readonly kind: 'navigate'
			readonly target: HuriroDeepLinkTarget
			readonly workspaceId: string | null
	  }

export function resolveInteractivePushAction(input: {
	readonly actionIdentifier: string
	readonly userText?: string | null | undefined
	readonly payload: PushNotificationHintPayload | null | undefined
	readonly nowMs?: number | undefined
}): InteractivePushResolution | null {
	const payload = input.payload
	if (!payload || typeof payload !== 'object') return null

	const workspaceId =
		typeof payload.workspaceId === 'string' && payload.workspaceId.trim() ? payload.workspaceId.trim() : null
	const notificationId =
		typeof payload.notificationId === 'string' && payload.notificationId.trim()
			? payload.notificationId.trim()
			: null
	const entityType = typeof payload.entityType === 'string' ? payload.entityType.trim() : ''
	const entityId = typeof payload.entityId === 'string' ? payload.entityId.trim() : ''

	const meta = payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : undefined
	if (input.actionIdentifier === PUSH_ACTION_IDS.QUICK_REPLY) {
		const trimmed = typeof input.userText === 'string' ? input.userText.trim() : ''
		const isChatEntity =
			entityType === 'channel' || entityType === 'chat_channel' || entityType === 'chat_message'
		const resolvedChannelId =
			entityType === 'chat_message'
				? typeof meta?.['channelId'] === 'string' && meta['channelId'].trim()
					? (meta['channelId'] as string).trim()
					: entityId
				: entityId
		const threadParentId =
			typeof meta?.['threadParentId'] === 'string' && meta['threadParentId'].trim()
				? (meta['threadParentId'] as string).trim()
				: null
		if (trimmed && resolvedChannelId && isChatEntity) {
			return {
				kind: 'quick_reply',
				channelId: resolvedChannelId,
				notificationId,
				threadParentId,
				text: trimmed,
				workspaceId
			}
		}
	}

	if (input.actionIdentifier === PUSH_ACTION_IDS.MARK_READ) {
		if (notificationId || entityId) {
			return {
				kind: 'mark_read',
				notificationId,
				entityType,
				entityId,
				workspaceId
			}
		}
	}

	if (input.actionIdentifier === PUSH_ACTION_IDS.SNOOZE_1H) {
		if (notificationId || entityId) {
			const nowMs = input.nowMs ?? Date.now()
			return {
				kind: 'snooze',
				notificationId,
				entityType,
				entityId,
				snoozeUntilIso: new Date(nowMs + 3_600_000).toISOString(),
				workspaceId
			}
		}
	}

	if (input.actionIdentifier === PUSH_ACTION_IDS.APPROVE_R2 && entityId) {
		return {
			kind: 'approve_r2',
			approvalId: entityId,
			requireBiometric: true,
			workspaceId
		}
	}

	const target = resolvePushHintTarget(payload)
	if (!target) return null
	return { kind: 'navigate', target, workspaceId }
}

// ---------------------------------------------------------------------------
// App Icon Quick Actions (§6.5)
// ---------------------------------------------------------------------------

export type MobileQuickActionId = 'new_task' | 'search' | 'voice_note' | 'toggle_dnd'

export interface MobileQuickActionDescriptor {
	readonly id: MobileQuickActionId
	readonly title: string
	readonly subtitle: string
	readonly icon: string
}

export const MOBILE_QUICK_ACTIONS: readonly MobileQuickActionDescriptor[] = [
	{ id: 'new_task', title: 'New Task', subtitle: 'Capture a task offline or online', icon: 'compose' },
	{ id: 'search', title: 'Search', subtitle: 'Find tasks, docs, mail & chat', icon: 'search' },
	{ id: 'voice_note', title: 'Record Voice Note', subtitle: 'Send an async audio clip', icon: 'audio' },
	{ id: 'toggle_dnd', title: 'Toggle DND', subtitle: 'Switch Do Not Disturb mode', icon: 'prohibit' }
]

export type QuickActionResolution =
	| { readonly kind: 'open_sheet'; readonly sheet: 'quick-capture' | 'search' }
	| { readonly kind: 'navigate'; readonly href: '/(tabs)/chat?recordVoice=1' }
	| { readonly kind: 'toggle_dnd' }

export function resolveQuickAction(id: string): QuickActionResolution | null {
	if (id === 'new_task') return { kind: 'open_sheet', sheet: 'quick-capture' }
	if (id === 'search') return { kind: 'open_sheet', sheet: 'search' }
	if (id === 'voice_note') return { kind: 'navigate', href: '/(tabs)/chat?recordVoice=1' }
	if (id === 'toggle_dnd') return { kind: 'toggle_dnd' }
	return null
}

// ---------------------------------------------------------------------------
// OS Share Sheet Intake (§6.5)
// ---------------------------------------------------------------------------

export type ShareTargetKind = 'task' | 'doc' | 'chat'

export interface SharedContentPayload {
	readonly title?: string | null | undefined
	readonly text?: string | null | undefined
	readonly url?: string | null | undefined
	readonly fileName?: string | null | undefined
	readonly mimeType?: string | null | undefined
}

export interface NormalizedSharedContent {
	readonly title: string
	readonly url: string | null
	readonly text: string
	readonly fileName: string | null
	readonly mimeType: string | null
	readonly suggestedTarget: ShareTargetKind
	readonly markdownBody: string
}

function sanitizeSharedWebUrl(raw: string | null | undefined): string | null {
	if (!raw || typeof raw !== 'string') return null
	const trimmed = raw.trim()
	if (!trimmed) return null
	try {
		const parsed = new URL(trimmed)
		if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
			return parsed.toString()
		}
	} catch {
		return null
	}
	return null
}

function slugifyShareTitle(title: string): string {
	const base = title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 60)
	return base || 'shared-clip'
}

export function normalizeSharedPayload(raw: SharedContentPayload): NormalizedSharedContent {
	const cleanUrl = sanitizeSharedWebUrl(raw.url)
	const cleanText = typeof raw.text === 'string' ? raw.text.trim() : ''
	const cleanFile = typeof raw.fileName === 'string' && raw.fileName.trim() ? raw.fileName.trim() : null
	const cleanMime = typeof raw.mimeType === 'string' && raw.mimeType.trim() ? raw.mimeType.trim() : null
	const rawTitle = typeof raw.title === 'string' ? raw.title.trim() : ''

	let derivedTitle = rawTitle
	if (!derivedTitle && cleanFile) derivedTitle = cleanFile
	if (!derivedTitle && cleanUrl) {
		try {
			derivedTitle = new URL(cleanUrl).hostname
		} catch {
			derivedTitle = 'Shared link'
		}
	}
	if (!derivedTitle && cleanText) {
		derivedTitle = cleanText.split(/\r?\n/)[0]?.slice(0, 90) ?? 'Shared note'
	}
	if (!derivedTitle) derivedTitle = 'Shared item'

	const parts: string[] = []
	if (cleanText) parts.push(cleanText)
	if (cleanUrl) parts.push(`Source: ${cleanUrl}`)
	if (cleanFile) parts.push(`Attachment: ${cleanFile}${cleanMime ? ` (${cleanMime})` : ''}`)

	const suggestedTarget: ShareTargetKind = cleanUrl && !cleanFile ? 'doc' : cleanFile ? 'chat' : 'task'

	return {
		title: derivedTitle.slice(0, 160),
		url: cleanUrl,
		text: cleanText,
		fileName: cleanFile,
		mimeType: cleanMime,
		suggestedTarget,
		markdownBody: parts.join('\n\n') || derivedTitle
	}
}

export type ShareDestinationDraft =
	| { readonly kind: 'task'; readonly title: string; readonly descriptionText: string }
	| { readonly kind: 'doc'; readonly title: string; readonly slug: string; readonly markdown: string }
	| { readonly kind: 'chat'; readonly bodyText: string }

export function buildShareDestinationDraft(
	normalized: NormalizedSharedContent,
	target: ShareTargetKind,
	overrides?: { readonly title?: string | undefined; readonly body?: string | undefined }
): ShareDestinationDraft {
	const title = overrides?.title?.trim() || normalized.title
	const body = overrides?.body?.trim() || normalized.markdownBody

	if (target === 'doc') {
		return {
			kind: 'doc',
			title,
			slug: `${slugifyShareTitle(title)}-${Date.now().toString(36).slice(-4)}`,
			markdown: `# ${title}\n\n${body}`
		}
	}
	if (target === 'chat') {
		const message = title && body && title !== body ? `${title}\n${body}` : body || title
		return {
			kind: 'chat',
			bodyText: message
		}
	}
	return {
		kind: 'task',
		title,
		descriptionText: body
	}
}

// ---------------------------------------------------------------------------
// Home Screen Widget Snapshot Builders (Sanitized Replica Summaries)
// ---------------------------------------------------------------------------

export const WIDGET_SNAPSHOT_KEYS = {
	myWork: 'huriro:widget:my_work_today_v1',
	inboxApprovals: 'huriro:widget:inbox_approvals_v1'
} as const

export interface MyWorkWidgetItem {
	readonly id: string
	readonly identifier: string
	readonly title: string
	readonly priority: number
	readonly dueDate: string | null
}

export interface MyWorkWidgetSnapshot {
	readonly kind: 'my_work_today'
	readonly workspaceName: string
	readonly totalAssignedOpen: number
	readonly items: readonly MyWorkWidgetItem[]
	readonly updatedAt: string
}

export interface InboxApprovalsWidgetSnapshot {
	readonly kind: 'inbox_approvals'
	readonly workspaceName: string
	readonly unreadCount: number
	readonly pendingApprovalsCount: number
	readonly topItemTitle: string | null
	readonly updatedAt: string
}

function priorityRank(priority: number): number {
	// 1 = Urgent .. 4 = Low; 0 = No priority sorts last.
	return priority >= 1 && priority <= 4 ? priority : 99
}

export function buildMyWorkWidgetSnapshot(input: {
	readonly tasks: readonly TaskDto[]
	readonly currentUserId: string
	readonly workspaceName: string
	readonly nowIso?: string | undefined
}): MyWorkWidgetSnapshot {
	const openMine = input.tasks.filter(
		(task) =>
			task.deletedAt === null &&
			task.closedAt === null &&
			task.triageStatus !== 'declined' &&
			task.assigneeId === input.currentUserId
	)

	const sorted = [...openMine].sort((a, b) => {
		const pDiff = priorityRank(a.priority) - priorityRank(b.priority)
		if (pDiff !== 0) return pDiff
		const aDue = a.dueDate ?? '9999-12-31'
		const bDue = b.dueDate ?? '9999-12-31'
		return aDue.localeCompare(bDue)
	})

	return {
		kind: 'my_work_today',
		workspaceName: input.workspaceName,
		totalAssignedOpen: openMine.length,
		items: sorted.slice(0, 3).map((task) => ({
			id: task.id,
			identifier: task.identifier,
			title: task.title.slice(0, 80),
			priority: task.priority,
			dueDate: task.dueDate
		})),
		updatedAt: input.nowIso ?? new Date().toISOString()
	}
}

export function buildInboxApprovalsWidgetSnapshot(input: {
	readonly notifications: readonly NotificationDto[]
	readonly pendingApprovalsCount: number
	readonly workspaceName: string
	readonly nowIso?: string | undefined
}): InboxApprovalsWidgetSnapshot {
	const unread = input.notifications.filter((n) => n.archivedAt === null && n.readAt === null)
	const sorted = [...unread].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
	return {
		kind: 'inbox_approvals',
		workspaceName: input.workspaceName,
		unreadCount: unread.length,
		pendingApprovalsCount: Math.max(0, Math.floor(input.pendingApprovalsCount)),
		topItemTitle: sorted[0]?.title.slice(0, 80) ?? null,
		updatedAt: input.nowIso ?? new Date().toISOString()
	}
}

// ---------------------------------------------------------------------------
// Biometric Lock & Conditional Huddle Helpers
// ---------------------------------------------------------------------------

export function shouldRequireBiometricUnlock(input: {
	readonly enabled: boolean
	readonly timeoutMode: 'immediate' | '1m' | '5m'
	readonly backgroundedAtMs: number | null
	readonly nowMs?: number | undefined
}): boolean {
	if (!input.enabled) return false
	if (input.backgroundedAtMs === null) return false
	if (input.timeoutMode === 'immediate') return true
	const nowMs = input.nowMs ?? Date.now()
	const thresholdMs = input.timeoutMode === '1m' ? 60_000 : 300_000
	return nowMs - input.backgroundedAtMs >= thresholdMs
}

export function isHuddleAvailableForChannel(input: {
	readonly quota: MeetingQuotaDto | null
	readonly isPreview: boolean
}): boolean {
	if (input.isPreview) return true
	return input.quota?.canStartVoice === true
}
