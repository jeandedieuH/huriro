import type {
	CompleteDraftReviewBody,
	ContactDto,
	MailAddress,
	MailConversationEventDto,
	MailDraftDto,
	MailIdentityDto,
	MailMacroDto,
	MailMessageDto,
	MailNoteDto,
	MailTagBody,
	MailTagDto,
	MailTemplateDto,
	MailTimelineDto,
	RequestDraftReviewBody,
	UpsertMailDraftBody
} from '@huriro/contracts'
import { computeReplyRecipients, dedupeMailAddresses, normalizeEmail } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { AlertCircle, Clock, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { WorkspaceMemberSummary } from '@/lib/api-bridge'
import { useWorkspace } from '@/lib/workspace'
import { MailConversationScopedAiPanel } from './ai/conversation-scoped-ai'
import {
	clearMailConversationScopedSessions,
	type MailConversationScopedRun,
	mergeProposalIntoComposerText
} from './ai/scoped-mail-utils'
import { useMailScopedAiAvailability } from './ai/use-mail-scoped-ai-availability'
import { findInvalidRecipientTokens, resolveRecipientList } from './recipient-input'
import { MessageCard } from './thread/message-card'
import { type AttachedFileChip, ReplyComposer } from './thread/reply-composer'
import { ThreadHeader } from './thread/thread-header'
import { EventRow, NoteCard } from './thread/timeline-items'

export interface MailShortcutSignal {
	readonly kind: 'reply' | 'reply_all' | 'note' | 'snippet' | 'macro' | 'assign' | 'tag'
	readonly seq: number
}

/** One merged, time-ordered feed: inbound/outbound mail, internal notes, system events. */
type TimelineItem =
	| { readonly kind: 'message'; readonly at: string; readonly message: MailMessageDto }
	| { readonly kind: 'note'; readonly at: string; readonly note: MailNoteDto }
	| { readonly kind: 'event'; readonly at: string; readonly event: MailConversationEventDto }

function mergeTimeline(tl: MailTimelineDto): TimelineItem[] {
	const items: TimelineItem[] = [
		...tl.messages.map((message) => ({ kind: 'message' as const, at: message.createdAt, message })),
		...tl.notes.map((note) => ({ kind: 'note' as const, at: note.createdAt, note })),
		...tl.events.map((event) => ({ kind: 'event' as const, at: event.createdAt, event }))
	]
	return items.sort((a, b) => a.at.localeCompare(b.at))
}

function parseAddressArray(raw: unknown): MailAddress[] {
	if (!Array.isArray(raw)) return []
	return raw
		.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
		.map((item) => ({
			email: typeof item['email'] === 'string' ? item['email'] : '',
			name: typeof item['name'] === 'string' ? item['name'] : null
		}))
		.filter((addr) => addr.email.length > 0)
}

function addressListsEqual(a: readonly MailAddress[], b: readonly MailAddress[]): boolean {
	const normA = dedupeMailAddresses(a)
	const normB = dedupeMailAddresses(b)
	if (normA.length !== normB.length) return false
	return normA.every((item, idx) => item.email === normB[idx]?.email && item.name === normB[idx]?.name)
}

function draftMatchesComposer(args: {
	readonly draft: MailDraftDto
	readonly text: string
	readonly identityId: string
	readonly collabActive: boolean
	readonly to: readonly MailAddress[]
	readonly cc: readonly MailAddress[]
	readonly bcc: readonly MailAddress[]
	readonly attachmentIds: readonly string[]
}): boolean {
	const meta =
		args.draft.metadata && typeof args.draft.metadata === 'object' && !Array.isArray(args.draft.metadata)
			? (args.draft.metadata as Record<string, unknown>)
			: {}
	const existingAttIds = Array.isArray(meta['attachmentFileIds'])
		? meta['attachmentFileIds'].filter((id): id is string => typeof id === 'string')
		: []
	const attachmentsMatch =
		existingAttIds.length === args.attachmentIds.length &&
		existingAttIds.every((id, idx) => id === args.attachmentIds[idx])

	return (
		args.draft.bodyText.trim() === args.text &&
		args.draft.identityId === args.identityId &&
		args.draft.collabEnabled === args.collabActive &&
		attachmentsMatch &&
		addressListsEqual(parseAddressArray(args.draft.recipients['to']), args.to) &&
		addressListsEqual(parseAddressArray(args.draft.recipients['cc']), args.cc) &&
		addressListsEqual(parseAddressArray(args.draft.recipients['bcc']), args.bcc)
	)
}

function pickLatestDraft(drafts: readonly MailDraftDto[] | undefined): MailDraftDto | null {
	if (!drafts) return null
	let best: MailDraftDto | null = null
	for (const d of drafts) {
		if (d.status !== 'draft') continue
		if (!best || d.updatedAt >= best.updatedAt) {
			best = d
		}
	}
	return best
}

export interface ConversationViewProps {
	readonly timeline: MailTimelineDto | null
	readonly loading: boolean
	readonly identities: readonly MailIdentityDto[]
	readonly currentUserId: string
	readonly lastSentDraftId: string | null
	readonly lastSentAt: number | null
	readonly undoWindowSeconds: number
	readonly tags?: readonly MailTagDto[] | undefined
	readonly availableTags?: readonly MailTagDto[] | undefined
	readonly templates?: readonly MailTemplateDto[] | undefined
	readonly macros?: readonly MailMacroDto[] | undefined
	readonly members?: readonly WorkspaceMemberSummary[] | undefined
	readonly contacts?: readonly ContactDto[] | undefined
	readonly availableTasks?:
		| readonly { readonly id: string; readonly identifier: string; readonly title: string }[]
		| undefined
	readonly availableDocs?:
		| readonly { readonly id: string; readonly slug: string; readonly title: string }[]
		| undefined
	readonly shortcutSignal?: MailShortcutSignal | null | undefined
	readonly contactSidebarOpen?: boolean | undefined
	readonly onPatch: (
		body: Parameters<ReturnType<typeof useWorkspace>['api']['updateMailConversation']>[1]
	) => Promise<void>
	readonly onAddNote: (bodyText: string) => Promise<void>
	readonly onSaveReplyDraft: (body: UpsertMailDraftBody) => Promise<MailDraftDto>
	readonly onUpdateReplyDraft?:
		| ((draftId: string, body: UpsertMailDraftBody) => Promise<MailDraftDto>)
		| undefined
	readonly onSendDraft: (draftId: string) => Promise<void>
	readonly onScheduleSend?:
		| ((draftId: string, scheduledSendAt: string, expectedVersion?: number) => Promise<void>)
		| undefined
	readonly onUndoSend: (draftId: string) => Promise<void>
	readonly onConvertToTask: (projectId: string) => Promise<void>
	readonly onLinkTask?: ((taskId: string) => Promise<void>) | undefined
	readonly onLinkDoc?: ((pageId: string) => Promise<void>) | undefined
	readonly onUnlinkTask?: ((taskId: string) => Promise<void>) | undefined
	readonly onUnlinkDoc?: ((pageId: string) => Promise<void>) | undefined
	readonly onOpenTask?: ((taskId: string) => void) | undefined
	readonly onOpenDoc?: ((pageId: string, slug: string | null) => void) | undefined
	readonly onToggleTag?: ((tagId: string) => Promise<void>) | undefined
	readonly onCreateTag?: ((body: MailTagBody) => Promise<MailTagDto>) | undefined
	readonly onRenderTemplate?:
		| ((templateId: string, variables?: Record<string, string>) => Promise<string>)
		| undefined
	readonly onApplyMacro?: ((macroId: string) => Promise<void>) | undefined
	readonly onOpenForward?: (() => void) | undefined
	readonly onSplitMessage?: ((messageId: string) => Promise<void>) | undefined
	readonly onRouteRoundRobin?: (() => Promise<void>) | undefined
	readonly onToggleContactSidebar?: (() => void) | undefined
	readonly onRequestDraftReview?:
		| ((draftId: string, body: RequestDraftReviewBody) => Promise<void>)
		| undefined
	readonly onCompleteDraftReview?:
		| ((draftId: string, body: CompleteDraftReviewBody) => Promise<void>)
		| undefined
	readonly projects: readonly { id: string; name: string }[]
}

const UNDO_FALLBACK_SECONDS = 10

export function ConversationView({
	timeline,
	loading,
	identities,
	currentUserId,
	lastSentDraftId,
	lastSentAt,
	undoWindowSeconds = UNDO_FALLBACK_SECONDS,
	tags = [],
	availableTags = [],
	templates = [],
	macros = [],
	members = [],
	contacts = [],
	availableTasks = [],
	availableDocs = [],
	shortcutSignal = null,
	contactSidebarOpen = false,
	onPatch,
	onAddNote,
	onSaveReplyDraft,
	onUpdateReplyDraft,
	onSendDraft,
	onScheduleSend,
	onUndoSend,
	onConvertToTask,
	onLinkTask,
	onLinkDoc,
	onUnlinkTask,
	onUnlinkDoc,
	onOpenTask,
	onOpenDoc,
	onToggleTag,
	onCreateTag,
	onRenderTemplate,
	onApplyMacro,
	onOpenForward,
	onSplitMessage,
	onRouteRoundRobin,
	onToggleContactSidebar,
	onRequestDraftReview,
	onCompleteDraftReview,
	projects
}: ConversationViewProps) {
	const { api, isPreview, userDisplayName, workspaceId } = useWorkspace()
	const composerWrapRef = useRef<HTMLDivElement | null>(null)
	const assignWrapRef = useRef<HTMLSpanElement | null>(null)
	const fileInputRef = useRef<HTMLInputElement | null>(null)
	const previousConversationIdRef = useRef<string | null>(null)

	const [composerTab, setComposerTab] = useState<'reply' | 'note'>('reply')
	const [replyMode, setReplyMode] = useState<'reply' | 'reply_all'>('reply')
	const [composerText, setComposerText] = useState('')
	const [identityId, setIdentityId] = useState<string>('')
	const [showCcBcc, setShowCcBcc] = useState(false)
	const [toRecipients, setToRecipients] = useState<MailAddress[]>([])
	const [toDraft, setToDraft] = useState('')
	const [toDirty, setToDirty] = useState(false)
	const [ccRecipients, setCcRecipients] = useState<MailAddress[]>([])
	const [ccDraft, setCcDraft] = useState('')
	const [bccRecipients, setBccRecipients] = useState<MailAddress[]>([])
	const [bccDraft, setBccDraft] = useState('')
	const [attachments, setAttachments] = useState<AttachedFileChip[]>([])
	const [uploading, setUploading] = useState(false)
	const [collabActive, setCollabActive] = useState(false)
	const [scopedRun, setScopedRun] = useState<MailConversationScopedRun | null>(null)
	const [snippetsSignal, setSnippetsSignal] = useState(0)
	const [macrosSignal, setMacrosSignal] = useState(0)
	const [tagsSignal, setTagsSignal] = useState(0)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const scopedAiAvailability = useMailScopedAiAvailability()

	const items = useMemo(() => (timeline ? mergeTimeline(timeline) : []), [timeline])
	const conversation = timeline?.conversation ?? null
	// Replies must leave from the conversation's own account; other identities
	// are valid for new mail but not for this thread.
	const conversationIdentities = useMemo(
		() => (conversation ? identities.filter((i) => i.accountId === conversation.accountId) : []),
		[conversation, identities]
	)
	const defaultIdentity = conversationIdentities.find((i) => i.isDefault) ?? conversationIdentities[0] ?? null
	const effectiveIdentityId =
		identityId && conversationIdentities.some((i) => i.id === identityId)
			? identityId
			: (defaultIdentity?.id ?? '')
	const ownAddresses = useMemo(() => new Set(identities.map((i) => normalizeEmail(i.address))), [identities])
	const defaultReplyTargets = useMemo(
		() =>
			conversation
				? computeReplyRecipients({
						mode: 'reply',
						conversationCustomerEmail: conversation.customerEmail,
						messages: timeline?.messages ?? [],
						ownAddresses
					})
				: { to: [], cc: [] },
		[conversation, ownAddresses, timeline?.messages]
	)
	const lastMessageId = timeline?.messages.at(-1)?.id ?? null
	const messageIndexById = useMemo(
		() => new Map((timeline?.messages ?? []).map((m, idx) => [m.id, idx])),
		[timeline?.messages]
	)
	const messageCount = timeline?.messages.length ?? 0
	const hasMultipleMessages = messageCount > 1
	// Never render a previous conversation's proposal against the newly opened conversation.
	const activeScopedRun = scopedRun?.conversationId === conversation?.id ? scopedRun : null
	const activeDraft = useMemo(() => pickLatestDraft(timeline?.drafts), [timeline?.drafts])
	const scheduledDraft =
		timeline?.drafts.find(
			(d) => d.status === 'sending' && Boolean(d.scheduledSendAt) && d.id !== lastSentDraftId
		) ?? null
	const reviewBlocked = activeDraft?.reviewStatus === 'requested'
	const [syncedDraftId, setSyncedDraftId] = useState<string | null>(null)
	const [syncedDraftConvId, setSyncedDraftConvId] = useState<string | null>(null)

	// Reset composer state cleanly whenever switching conversations so unsent
	// text, recipients, or attachments never bleed across customer threads.
	useEffect(() => {
		const nextConversationId = conversation?.id ?? null
		const previousConversationId = previousConversationIdRef.current
		if (previousConversationId && previousConversationId !== nextConversationId) {
			clearMailConversationScopedSessions({
				workspaceId,
				userId: currentUserId,
				conversationId: previousConversationId
			})
			setScopedRun(null)
			setComposerTab('reply')
			setReplyMode('reply')
			setIdentityId('')
			setComposerText('')
			setShowCcBcc(false)
			setToRecipients(defaultReplyTargets.to)
			setToDraft('')
			setToDirty(false)
			setCcRecipients([])
			setCcDraft('')
			setBccRecipients([])
			setBccDraft('')
			setAttachments([])
			setCollabActive(false)
			setError(null)
			setSyncedDraftId(null)
			setSyncedDraftConvId(nextConversationId)
		}
		previousConversationIdRef.current = nextConversationId
	}, [conversation?.id, currentUserId, defaultReplyTargets.to, workspaceId])

	const activeDraftId = activeDraft?.id ?? null
	const activeConvId = conversation?.id ?? null
	if (activeConvId && (activeDraftId !== syncedDraftId || activeConvId !== syncedDraftConvId)) {
		setSyncedDraftId(activeDraftId)
		setSyncedDraftConvId(activeConvId)
		if (activeDraft) {
			if (activeDraft.bodyText && (activeConvId !== syncedDraftConvId || composerText === '')) {
				setComposerText(activeDraft.bodyText)
			}
			const parsedTo = parseAddressArray(activeDraft.recipients['to'])
			const parsedCc = parseAddressArray(activeDraft.recipients['cc'])
			const parsedBcc = parseAddressArray(activeDraft.recipients['bcc'])
			setToRecipients(parsedTo.length > 0 ? parsedTo : defaultReplyTargets.to)
			setToDraft('')
			setToDirty(false)
			setCcRecipients(parsedCc)
			setCcDraft('')
			setBccRecipients(parsedBcc)
			setBccDraft('')
			setShowCcBcc(parsedCc.length > 0 || parsedBcc.length > 0)
			if (conversationIdentities.some((i) => i.id === activeDraft.identityId)) {
				setIdentityId(activeDraft.identityId)
			}
			setCollabActive(activeDraft.collabEnabled)
		} else {
			setToRecipients(defaultReplyTargets.to)
			setToDraft('')
			setToDirty(false)
			setCcRecipients([])
			setCcDraft('')
			setBccRecipients([])
			setBccDraft('')
			setShowCcBcc(false)
			setReplyMode('reply')
			setCollabActive(false)
		}
	}

	// Keep default To synchronized when identities finish loading on a fresh reply.
	useEffect(() => {
		if (!conversation || activeDraft || toDirty || replyMode !== 'reply') return
		setToRecipients((prev) =>
			addressListsEqual(prev, defaultReplyTargets.to) ? prev : defaultReplyTargets.to
		)
	}, [activeDraft, conversation, defaultReplyTargets.to, replyMode, toDirty])

	// React to keyboard shortcut triggers dispatched from MailWorkspace (§6.6).
	useEffect(() => {
		if (!shortcutSignal || !timeline?.conversation) return
		const conv = timeline.conversation
		const focusComposer = () => {
			window.setTimeout(() => {
				composerWrapRef.current?.querySelector('textarea')?.focus()
			}, 0)
		}
		if (shortcutSignal.kind === 'reply') {
			const targets = computeReplyRecipients({
				mode: 'reply',
				conversationCustomerEmail: conv.customerEmail,
				messages: timeline.messages,
				ownAddresses
			})
			setComposerTab('reply')
			setReplyMode('reply')
			setToRecipients(targets.to)
			setToDraft('')
			setToDirty(false)
			setCcRecipients([])
			setCcDraft('')
			setShowCcBcc((prev) => (bccRecipients.length > 0 || bccDraft.trim().length > 0 ? prev : false))
			focusComposer()
		} else if (shortcutSignal.kind === 'reply_all') {
			const targets = computeReplyRecipients({
				mode: 'reply_all',
				conversationCustomerEmail: conv.customerEmail,
				messages: timeline.messages,
				ownAddresses
			})
			setComposerTab('reply')
			setReplyMode('reply_all')
			setToRecipients(targets.to)
			setToDraft('')
			setToDirty(false)
			setCcRecipients(targets.cc)
			setCcDraft('')
			setShowCcBcc(true)
			focusComposer()
		} else if (shortcutSignal.kind === 'note') {
			setComposerTab('note')
			focusComposer()
		} else if (shortcutSignal.kind === 'snippet') {
			setComposerTab('reply')
			setSnippetsSignal((n) => n + 1)
		} else if (shortcutSignal.kind === 'macro') {
			setComposerTab('reply')
			setMacrosSignal((n) => n + 1)
		} else if (shortcutSignal.kind === 'assign') {
			assignWrapRef.current?.querySelector('button')?.focus()
		} else if (shortcutSignal.kind === 'tag') {
			setTagsSignal((n) => n + 1)
		}
	}, [bccDraft, bccRecipients.length, ownAddresses, shortcutSignal, timeline])

	// Undo-send window countdown (§14.5).
	const undoRemaining = useMemo(() => {
		if (!lastSentDraftId || !lastSentAt) return 0
		const elapsed = (Date.now() - lastSentAt) / 1000
		return Math.max(0, Math.ceil(undoWindowSeconds - elapsed))
	}, [lastSentDraftId, lastSentAt, undoWindowSeconds])
	const [, forceTick] = useState(0)
	useEffect(() => {
		if (!lastSentDraftId) return
		const tId = setInterval(() => forceTick((n) => n + 1), 500)
		return () => clearInterval(tId)
	}, [lastSentDraftId])

	const inlineSnippetToken = useMemo(() => {
		if (composerTab !== 'reply') return null
		const match = /(?:^|\s)(;[a-z0-9_-]*)$/i.exec(composerText)
		return match?.[1] ?? null
	}, [composerTab, composerText])

	const inlineSnippetMatches = useMemo(() => {
		if (!inlineSnippetToken) return []
		const needle = inlineSnippetToken.toLowerCase()
		return templates.filter((tpl) => tpl.shortcut.toLowerCase().startsWith(needle)).slice(0, 6)
	}, [inlineSnippetToken, templates])

	if (loading) {
		return (
			<div className="space-y-3 p-6" aria-busy>
				<Skeleton className="h-7 w-1/2" />
				<Skeleton className="h-40 w-full rounded-xl" />
				<Skeleton className="h-28 w-5/6 rounded-xl" />
			</div>
		)
	}
	if (!timeline || !conversation) {
		return null
	}

	const resolvedToList = resolveRecipientList(toRecipients, toDraft)
	const resolvedCcList = resolveRecipientList(ccRecipients, ccDraft)
	const resolvedBccList = resolveRecipientList(bccRecipients, bccDraft)
	const hasToRecipients = resolvedToList.length > 0

	const buildRecipients = () => {
		const invalid = [
			...findInvalidRecipientTokens(toDraft),
			...findInvalidRecipientTokens(ccDraft),
			...findInvalidRecipientTokens(bccDraft)
		]
		if (invalid.length > 0) {
			throw new Error(t('mail.compose.invalid-recipient', { value: invalid[0] ?? '' }))
		}
		if (resolvedToList.length === 0) {
			throw new Error(t('mail.compose.invalid-recipient', { value: toDraft.trim() || '' }))
		}
		return {
			to: resolvedToList,
			...(resolvedCcList.length > 0 ? { cc: resolvedCcList } : {}),
			...(resolvedBccList.length > 0 ? { bcc: resolvedBccList } : {})
		}
	}

	const buildDraftPayload = (
		text: string,
		overrides?: Partial<UpsertMailDraftBody>
	): UpsertMailDraftBody => ({
		identityId: effectiveIdentityId,
		inReplyToId: lastMessageId,
		bodyText: text,
		recipients: buildRecipients(),
		collabEnabled: collabActive,
		...(attachments.length > 0 ? { attachmentFileIds: attachments.map((a) => a.id) } : {}),
		...overrides
	})

	const persistDraft = async (
		text: string,
		overrides?: Partial<UpsertMailDraftBody>
	): Promise<MailDraftDto> => {
		const payload = buildDraftPayload(text, overrides)
		if (activeDraft && activeDraft.status === 'draft' && onUpdateReplyDraft) {
			return onUpdateReplyDraft(activeDraft.id, payload)
		}
		return onSaveReplyDraft(payload)
	}

	const resetAfterSend = () => {
		setComposerText('')
		setAttachments([])
		setToRecipients(defaultReplyTargets.to)
		setToDraft('')
		setToDirty(false)
		setCcRecipients([])
		setCcDraft('')
		setBccRecipients([])
		setBccDraft('')
		setShowCcBcc(false)
		setReplyMode('reply')
		setCollabActive(false)
	}

	const run = async (fn: () => Promise<void>) => {
		setBusy(true)
		setError(null)
		try {
			await fn()
		} catch (err) {
			setError(err instanceof Error ? err.message : t('mail.error.send'))
		} finally {
			setBusy(false)
		}
	}

	const insertTemplateInline = async (tpl: MailTemplateDto) => {
		if (!inlineSnippetToken) return
		let expanded = tpl.bodyText
		if (onRenderTemplate) {
			const vars: Record<string, string> = {}
			for (const variable of tpl.mergeVariables) {
				if (variable === 'customer') vars[variable] = conversation.customerEmail || 'there'
			}
			expanded = await onRenderTemplate(tpl.id, vars)
		}
		setComposerText((prev) => {
			const idx = prev.lastIndexOf(inlineSnippetToken)
			if (idx < 0) return prev
			return `${prev.slice(0, idx)}${expanded}`
		})
	}

	const handleUploadFiles = async (files: FileList | null) => {
		if (!files || files.length === 0 || uploading) return
		setUploading(true)
		try {
			const uploaded: AttachedFileChip[] = []
			for (const file of Array.from(files)) {
				const dto = await api.uploadFile(file)
				uploaded.push({ id: dto.id, filename: dto.filename })
			}
			setAttachments((prev) => [...prev, ...uploaded])
		} finally {
			setUploading(false)
			if (fileInputRef.current) fileInputRef.current.value = ''
		}
	}

	const saveDraftOnly = async () => {
		const text = composerText.trim()
		if (!text || !effectiveIdentityId || !hasToRecipients) return
		await run(async () => {
			await persistDraft(text)
		})
	}

	const toggleCollabDraft = async () => {
		const next = !collabActive
		setCollabActive(next)
		if (effectiveIdentityId && hasToRecipients) {
			await run(async () => {
				await persistDraft(composerText.trim() || ' ', { collabEnabled: next })
			})
		}
	}

	const handleReplyModeSwitch = (mode: 'reply' | 'reply_all') => {
		setComposerTab('reply')
		setReplyMode(mode)
		const targets = computeReplyRecipients({
			mode,
			conversationCustomerEmail: conversation.customerEmail,
			messages: timeline.messages,
			ownAddresses
		})
		setToRecipients(targets.to)
		setToDraft('')
		setToDirty(false)
		if (mode === 'reply_all') {
			setShowCcBcc(true)
			setCcRecipients(targets.cc)
			setCcDraft('')
		} else {
			setCcRecipients([])
			setCcDraft('')
			if (bccRecipients.length === 0 && bccDraft.trim().length === 0) {
				setShowCcBcc(false)
			}
		}
	}

	const submitComposer = async () => {
		const text = composerText.trim()
		if (!text) return
		if (composerTab === 'note') {
			await run(async () => {
				await onAddNote(text)
				setComposerText('')
			})
			return
		}
		if (reviewBlocked || !effectiveIdentityId || !hasToRecipients) return
		await run(async () => {
			const recipients = buildRecipients()
			const attachmentIds = attachments.map((a) => a.id)
			const canSendDirectly =
				activeDraft !== null &&
				draftMatchesComposer({
					draft: activeDraft,
					text,
					identityId: effectiveIdentityId,
					collabActive,
					to: recipients.to,
					cc: recipients.cc ?? [],
					bcc: recipients.bcc ?? [],
					attachmentIds
				})
			const draft = canSendDirectly ? activeDraft : await persistDraft(text, { recipients })
			await onSendDraft(draft.id)
			resetAfterSend()
		})
	}

	const handleScheduleLater = async (isoDateTime: string) => {
		const text = composerText.trim()
		if (!text || reviewBlocked || !effectiveIdentityId || !hasToRecipients || !onScheduleSend) {
			return
		}
		await run(async () => {
			const draft = await persistDraft(text)
			await onScheduleSend(draft.id, isoDateTime, draft.version)
			resetAfterSend()
		})
	}

	return (
		<section className="flex h-full flex-col bg-muted/15">
			<ThreadHeader
				conversation={conversation}
				linkedTasks={timeline.linkedTasks}
				linkedDocs={timeline.linkedDocs}
				currentUserId={currentUserId}
				busy={busy}
				scopedAiDisabled={scopedAiAvailability.actionsDisabled}
				assignWrapRef={assignWrapRef}
				tags={tags}
				availableTags={availableTags}
				tagsSignal={tagsSignal}
				projects={projects}
				availableTasks={availableTasks}
				availableDocs={availableDocs}
				contactSidebarOpen={contactSidebarOpen}
				onPatch={(body) => run(() => onPatch(body))}
				onScopedAiAction={(action) => setScopedRun({ action, conversationId: conversation.id })}
				onRouteRoundRobin={onRouteRoundRobin ? () => run(onRouteRoundRobin) : undefined}
				onOpenForward={onOpenForward}
				onToggleContactSidebar={onToggleContactSidebar}
				onToggleTag={onToggleTag}
				onCreateTag={onCreateTag}
				onConvertToTask={(pid) => run(() => onConvertToTask(pid))}
				onLinkTask={onLinkTask ? (tid) => run(() => onLinkTask(tid)) : undefined}
				onLinkDoc={onLinkDoc ? (pid) => run(() => onLinkDoc(pid)) : undefined}
				onUnlinkTask={onUnlinkTask ? (tid) => run(() => onUnlinkTask(tid)) : undefined}
				onUnlinkDoc={onUnlinkDoc ? (pid) => run(() => onUnlinkDoc(pid)) : undefined}
				onOpenTask={onOpenTask}
				onOpenDoc={onOpenDoc}
			/>

			{activeScopedRun ? (
				<div className="border-b border-border bg-background px-4 py-3">
					<MailConversationScopedAiPanel
						key={`${activeScopedRun.action}:${activeScopedRun.conversationId}`}
						run={activeScopedRun}
						conversation={conversation}
						isSharedDraft={collabActive || activeDraft?.collabEnabled === true}
						unavailableReason={scopedAiAvailability.unavailableReason}
						onInsertCustomerReply={(text) => {
							setComposerTab('reply')
							setComposerText((current) => mergeProposalIntoComposerText(current, text))
						}}
						onInsertInternalNote={(text) => {
							setComposerTab('note')
							setComposerText((current) => mergeProposalIntoComposerText(current, text))
						}}
						onDismiss={() => setScopedRun(null)}
					/>
				</div>
			) : null}

			<div className="flex-1 overflow-y-auto px-4 py-5">
				<div className="mx-auto flex max-w-4xl flex-col gap-4">
					{items.map((item) =>
						item.kind === 'message' ? (
							<MessageCard
								key={item.message.id}
								message={item.message}
								collapsible={hasMultipleMessages}
								defaultExpanded={
									messageCount <= 2 || (messageIndexById.get(item.message.id) ?? 0) >= messageCount - 2
								}
								onSplit={onSplitMessage}
							/>
						) : item.kind === 'note' ? (
							<NoteCard key={item.note.id} note={item.note} />
						) : (
							<EventRow key={item.event.id} event={item.event} />
						)
					)}
				</div>
			</div>

			{error ? (
				<div
					role="alert"
					className="flex items-center justify-between gap-2 border-t border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive"
				>
					<span className="inline-flex items-center gap-1.5">
						<AlertCircle className="size-3.5 shrink-0" aria-hidden />
						<span>{error}</span>
					</span>
					<button
						type="button"
						aria-label={t('mail.error.dismiss')}
						onClick={() => setError(null)}
						className="rounded p-0.5 hover:bg-destructive/15"
					>
						<X className="size-3.5" aria-hidden />
					</button>
				</div>
			) : null}

			{lastSentDraftId && undoRemaining > 0 ? (
				<div className="flex items-center justify-between border-t border-border bg-accent/40 px-4 py-2">
					<span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
						<Clock className="size-3.5" aria-hidden />
						{undoRemaining}s
					</span>
					<Button size="sm" tone="outline" onClick={() => void run(() => onUndoSend(lastSentDraftId))}>
						<Undo2 className="size-3.5" aria-hidden />
						{t('mail.composer.undo')}
					</Button>
				</div>
			) : null}

			{scheduledDraft?.scheduledSendAt ? (
				<div
					className="flex items-center justify-between border-t border-border bg-accent/30 px-4 py-2"
					data-testid="scheduled-send-banner"
				>
					<span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
						<Clock className="size-3.5 text-primary" aria-hidden />
						{t('mail.send-later.scheduled-badge', {
							date: new Date(scheduledDraft.scheduledSendAt).toLocaleString()
						})}
					</span>
					<Button
						size="sm"
						tone="outline"
						type="button"
						onClick={() => void run(() => onUndoSend(scheduledDraft.id))}
					>
						<Undo2 className="size-3.5" aria-hidden />
						{t('mail.send-later.cancel-schedule')}
					</Button>
				</div>
			) : null}

			<ReplyComposer
				conversation={conversation}
				activeDraft={activeDraft}
				identities={conversationIdentities}
				effectiveIdentityId={effectiveIdentityId}
				members={members}
				contacts={contacts}
				templates={templates}
				macros={macros}
				currentUserId={currentUserId}
				userDisplayName={userDisplayName}
				isPreview={isPreview}
				api={api}
				composerWrapRef={composerWrapRef}
				fileInputRef={fileInputRef}
				composerTab={composerTab}
				replyMode={replyMode}
				composerText={composerText}
				showCcBcc={showCcBcc}
				toRecipients={toRecipients}
				toDraft={toDraft}
				ccRecipients={ccRecipients}
				ccDraft={ccDraft}
				bccRecipients={bccRecipients}
				bccDraft={bccDraft}
				hasToRecipients={hasToRecipients}
				attachments={attachments}
				uploading={uploading}
				collabActive={collabActive}
				reviewBlocked={reviewBlocked}
				busy={busy}
				snippetsSignal={snippetsSignal}
				macrosSignal={macrosSignal}
				inlineSnippetMatches={inlineSnippetMatches}
				onSetComposerTab={setComposerTab}
				onReplyModeSwitch={handleReplyModeSwitch}
				onSetComposerText={setComposerText}
				onSetIdentityId={setIdentityId}
				onToggleCcBcc={() => setShowCcBcc((v) => !v)}
				onSetToRecipients={(next) => {
					setToDirty(true)
					setToRecipients(next)
				}}
				onSetToDraft={(next) => {
					setToDirty(true)
					setToDraft(next)
				}}
				onSetCcRecipients={setCcRecipients}
				onSetCcDraft={setCcDraft}
				onSetBccRecipients={setBccRecipients}
				onSetBccDraft={setBccDraft}
				onToggleCollabDraft={() => void toggleCollabDraft()}
				onInsertTemplateInline={insertTemplateInline}
				onRenderTemplate={onRenderTemplate}
				onApplyMacro={onApplyMacro}
				onUploadFiles={handleUploadFiles}
				onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((item) => item.id !== id))}
				onSaveDraft={saveDraftOnly}
				onScheduleSend={onScheduleSend ? handleScheduleLater : undefined}
				onSubmit={submitComposer}
				onRequestDraftReview={onRequestDraftReview}
				onCompleteDraftReview={onCompleteDraftReview}
			/>
		</section>
	)
}
