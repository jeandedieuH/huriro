import type {
	ContactDto,
	ContactOrganizationDto,
	MailAddress,
	MailConversationStatus,
	MailDraftDto,
	MailIdentityDto,
	MailMacroDto,
	MailMessageDto,
	MailTemplateDto,
	MailTimelineDto
} from '@huriro/contracts'
import {
	computeReplyRecipients,
	isPlausibleEmail,
	normalizeEmail,
	parseEmailAddressInput
} from '@huriro/domain'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
	ArrowLeft,
	Check,
	CheckSquare,
	ChevronDown,
	ChevronRight,
	Clock,
	FileText,
	ImageOff,
	Mail,
	RotateCcw,
	Send,
	ShieldAlert,
	ShieldCheck,
	Shuffle,
	Sparkles,
	StickyNote,
	User,
	Zap
} from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { resolveAssigneeWarning } from '../../src/components/availability/availability-helpers'
import { DelegateWarningBanner } from '../../src/components/availability/delegate-warning-banner'
import {
	computeSlaBadge,
	stripHtmlToReadable,
	summarizeMailAuth
} from '../../src/components/inbox/mail-helpers'
import {
	ContactContextSheet,
	ConvertToTaskSheet,
	MacroPickerSheet,
	SnippetPickerSheet
} from '../../src/components/inbox/mail-pickers'
import { EmptyStateView, ModalSheet, Pill, SkeletonList, StatusBadge } from '../../src/components/ui'
import { hapticLight, hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { resolveMobileAvailability, useMobileAvailabilityStore } from '../../src/stores/availability-store'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

function createPreviewTimeline(conversationId: string, workspaceId: string, userId: string): MailTimelineDto {
	const now = new Date().toISOString()
	const msgId = '0190a0b1-0000-7000-8000-000000000720'
	return {
		conversation: {
			id: conversationId,
			workspaceId,
			inboxId: '0190a0b1-0000-7000-8000-000000000702',
			accountId: '0190a0b1-0000-7000-8000-000000000703',
			subject: 'Enterprise SSO onboarding question',
			status: 'open',
			assigneeId: userId,
			assigneeName: 'Owner',
			snoozedUntil: null,
			mergedIntoId: null,
			lastMessageAt: now,
			firstReplyAt: null,
			customerEmail: 'customer@acme.example',
			contactId: null,
			followUpAt: null,
			followUpCondition: null,
			slaNextDueAt: new Date(Date.now() + 18 * 60_000).toISOString(),
			slaBreachedAt: null,
			priority: 'high',
			tagIds: [],
			snippet: 'Can we test SAML metadata upload on staging today?',
			messageCount: 1,
			createdAt: now,
			updatedAt: now,
			version: 1
		},
		messages: [
			{
				id: msgId,
				conversationId,
				direction: 'inbound',
				rfcMessageId: '<sso-1@acme.example>',
				fromAddr: { email: 'customer@acme.example', name: 'Jordan Lee' },
				toAddrs: [{ email: 'support@huriro.example', name: 'Support' }],
				ccAddrs: [],
				subject: 'Enterprise SSO onboarding question',
				snippet: 'Can we test SAML metadata upload on staging today?',
				sentAt: now,
				receivedAt: now,
				bodyHtml:
					'<p>Hi team, can we test SAML metadata upload on staging today before rollout?</p><blockquote>On Mon, Support wrote: Happy to help with your SSO rollout.</blockquote>',
				bodyText: 'Hi team, can we test SAML metadata upload on staging today before rollout?',
				attachments: [],
				authResults: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
				sendState: null,
				createdBy: null,
				createdAt: now
			}
		],
		notes: [
			{
				id: '0190a0b1-0000-7000-8000-000000000721',
				conversationId,
				authorId: userId,
				authorName: 'Owner',
				body: {},
				bodyText: 'Internal context: Acme is evaluating SAML 2.0 + SCIM provisioning.',
				mentions: [],
				createdAt: now
			}
		],
		events: [],
		drafts: [
			{
				id: '0190a0b1-0000-7000-8000-000000000722',
				conversationId,
				identityId: '0190a0b1-0000-7000-8000-000000000730',
				createdBy: userId,
				body: {},
				bodyText: 'Hi Jordan,\n\nYes — staging SSO metadata upload is enabled for your workspace.',
				recipients: { to: [{ email: 'customer@acme.example', name: 'Jordan Lee' }] },
				inReplyToId: msgId,
				scheduledSendAt: null,
				status: 'draft',
				lockedBy: null,
				lockedUntil: null,
				collabEnabled: true,
				reviewStatus: 'requested',
				reviewerId: userId,
				reviewedAt: null,
				reviewNote: 'Please verify staging URL before sending',
				metadata: {},
				version: 1,
				createdAt: now,
				updatedAt: now
			}
		],
		linkedTasks: [],
		linkedDocs: []
	}
}

function MailMessageCard({ message }: { readonly message: MailMessageDto }) {
	const colors = useHuriroColors()
	const [showQuoted, setShowQuoted] = useState(false)
	const [showRemoteImages, setShowRemoteImages] = useState(false)
	const readable = useMemo(
		() => stripHtmlToReadable(message.bodyHtml, message.bodyText),
		[message.bodyHtml, message.bodyText]
	)
	const authSummary = useMemo(
		() => (message.direction === 'inbound' ? summarizeMailAuth(message.authResults) : null),
		[message.authResults, message.direction]
	)

	return (
		<View
			className="rounded-2xl p-4 gap-2.5"
			style={{
				backgroundColor: colors.surface,
				borderWidth: StyleSheet.hairlineWidth,
				borderColor: colors.border
			}}
		>
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-1">
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }} numberOfLines={1}>
						{message.fromAddr.name || message.fromAddr.email}
					</Text>
					<Text className="text-[11px]" style={{ color: colors.muted }} numberOfLines={1}>
						{message.direction === 'inbound' ? 'Inbound' : 'Outbound'} · {message.fromAddr.email}
					</Text>
				</View>
				{authSummary ? (
					<StatusBadge
						label={authSummary.label}
						tone={
							authSummary.tone === 'success'
								? 'success'
								: authSummary.tone === 'warning'
									? 'warning'
									: 'default'
						}
						icon={
							authSummary.tone === 'warning' ? (
								<ShieldAlert size={11} color={colors.warning} />
							) : (
								<ShieldCheck
									size={11}
									color={authSummary.tone === 'success' ? colors.success : colors.muted}
								/>
							)
						}
					/>
				) : null}
			</View>

			{readable.hasBlockedImages && !showRemoteImages ? (
				<Pressable
					accessibilityRole="button"
					onPress={() => setShowRemoteImages(true)}
					className="flex-row items-center gap-2 rounded-xl px-3 py-2 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<ImageOff size={13} color={colors.muted} />
					<Text className="text-xs flex-1" style={{ color: colors.muted }}>
						Remote images hidden for privacy · Tap to trust sender
					</Text>
				</Pressable>
			) : null}

			<Text className="text-sm leading-6" style={{ color: colors.foreground }}>
				{readable.mainText || message.snippet}
			</Text>

			{readable.quotedText ? (
				<View className="pt-1">
					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void hapticSelection()
							setShowQuoted((v) => !v)
						}}
						className="flex-row items-center gap-1 self-start rounded-lg px-2 py-1"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						{showQuoted ? (
							<ChevronDown size={13} color={colors.muted} />
						) : (
							<ChevronRight size={13} color={colors.muted} />
						)}
						<Text className="text-xs font-medium" style={{ color: colors.muted }}>
							{showQuoted ? 'Hide quoted reply' : 'Show quoted reply'}
						</Text>
					</Pressable>
					{showQuoted ? (
						<Text
							className="text-xs leading-5 mt-2 ps-3 border-s"
							style={{ color: colors.muted, borderStartColor: colors.border }}
						>
							{readable.quotedText}
						</Text>
					) : null}
				</View>
			) : null}
		</View>
	)
}

export default function MailThreadScreen() {
	const { conversationId } = useLocalSearchParams<{ conversationId: string }>()
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const setActiveContextLabel = useMobileUiStore((s) => s.setActiveContextLabel)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)
	const projects = useCollectionItems(engine.collections.projects)

	const [timeline, setTimeline] = useState<MailTimelineDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [identities, setIdentities] = useState<MailIdentityDto[]>([])
	const [templates, setTemplates] = useState<MailTemplateDto[]>([])
	const [macros, setMacros] = useState<MailMacroDto[]>([])
	const [contact, setContact] = useState<ContactDto | null>(null)
	const [organization, setOrganization] = useState<ContactOrganizationDto | null>(null)

	const [composerMode, setComposerMode] = useState<'reply' | 'note'>('reply')
	const [draftText, setDraftText] = useState('')
	const [replyToEmail, setReplyToEmail] = useState('')
	const [activeDraft, setActiveDraft] = useState<MailDraftDto | null>(null)
	const [busy, setBusy] = useState(false)
	const [aiBusy, setAiBusy] = useState(false)
	const [undoDraftId, setUndoDraftId] = useState<string | null>(null)
	const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null)

	const [showSnippets, setShowSnippets] = useState(false)
	const [showMacros, setShowMacros] = useState(false)
	const [showContact, setShowContact] = useState(false)
	const [showConvertTask, setShowConvertTask] = useState(false)
	const [showAssigneeSheet, setShowAssigneeSheet] = useState(false)
	const [showScheduleSheet, setShowScheduleSheet] = useState(false)

	const loadThread = useCallback(async () => {
		if (!conversationId || !runtime) return
		setLoading(true)
		try {
			if (runtime.isPreview) {
				const preview = createPreviewTimeline(conversationId, engine.workspaceId, engine.currentUserId)
				setTimeline(preview)
				const previewDraft = preview.drafts[0] ?? null
				setActiveDraft(previewDraft)
				setDraftText(previewDraft?.bodyText ?? '')
				setReplyToEmail(preview.conversation.customerEmail ?? '')
				setTemplates([
					{
						id: 'tpl-1',
						inboxId: preview.conversation.inboxId,
						ownerUserId: null,
						name: 'SAML Staging Instructions',
						shortcut: ';saml',
						bodyText:
							'Hi {{contact.name}},\n\nPlease upload your IdP metadata XML in Workspace Settings -> Security.',
						body: {},
						bodyHtml: null,
						attachmentFileIds: [],
						mergeVariables: ['contact.name'],
						version: 1,
						createdAt: preview.conversation.createdAt,
						updatedAt: preview.conversation.createdAt
					}
				])
				setMacros([
					{
						id: 'mac-1',
						inboxId: preview.conversation.inboxId,
						name: 'Acknowledge & Follow Up in 2d',
						shortcut: 'ack-2d',
						steps: [
							{ action: 'set_status', value: 'pending' },
							{ action: 'set_follow_up', minutes: 2880 }
						],
						version: 1,
						createdAt: preview.conversation.createdAt,
						updatedAt: preview.conversation.createdAt
					}
				])
				return
			}

			const tl = await runtime.api.getMailTimeline(conversationId)
			setTimeline(tl)
			const latestDraft =
				[...tl.drafts]
					.filter((d) => d.status === 'draft')
					.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
					.at(-1) ?? null
			setActiveDraft(latestDraft)
			setDraftText(latestDraft?.bodyText ?? '')

			const [ids, tpls, macs] = await Promise.all([
				runtime.api.listMailIdentities(tl.conversation.accountId).catch(() => []),
				runtime.api.listMailTemplates({ inboxId: tl.conversation.inboxId }).catch(() => []),
				runtime.api.listMailMacros(tl.conversation.inboxId).catch(() => [])
			])
			setIdentities(ids)
			setTemplates(tpls)
			setMacros(macs)

			const ownAddresses = new Set(ids.map((i) => normalizeEmail(i.address)))
			const draftToRaw = latestDraft?.recipients['to']
			const draftToList: MailAddress[] = Array.isArray(draftToRaw)
				? draftToRaw
						.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
						.map((item) => ({
							email: typeof item['email'] === 'string' ? item['email'] : '',
							name: typeof item['name'] === 'string' ? item['name'] : null
						}))
						.filter((item) => isPlausibleEmail(normalizeEmail(item.email)))
				: []
			if (draftToList[0]) {
				setReplyToEmail(draftToList[0].email)
			} else {
				const computed = computeReplyRecipients({
					mode: 'reply',
					conversationCustomerEmail: tl.conversation.customerEmail,
					messages: tl.messages,
					ownAddresses
				})
				setReplyToEmail(computed.to[0]?.email ?? tl.conversation.customerEmail ?? '')
			}

			if (tl.conversation.customerEmail) {
				const customerNorm = normalizeEmail(tl.conversation.customerEmail)
				const [contacts, orgs] = await Promise.all([
					runtime.api.listMailContacts(tl.conversation.customerEmail).catch(() => []),
					runtime.api.listMailOrganizations().catch(() => [])
				])
				const matched = contacts.find((c) => normalizeEmail(c.email) === customerNorm) ?? contacts[0] ?? null
				setContact(matched)
				if (matched?.organizationId) {
					setOrganization(orgs.find((o) => o.id === matched.organizationId) ?? null)
				}
			}
		} finally {
			setLoading(false)
		}
	}, [conversationId, engine.currentUserId, engine.workspaceId, runtime])

	useEffect(() => {
		void loadThread()
	}, [loadThread])

	useEffect(() => {
		if (!timeline) return
		setActiveContextLabel(`Mail: ${timeline.conversation.subject}`)
		return () => setActiveContextLabel(null)
	}, [timeline, setActiveContextLabel])

	useEffect(() => {
		if (!undoDraftId) return
		const timer = setTimeout(() => setUndoDraftId(null), 5000)
		return () => clearTimeout(timer)
	}, [undoDraftId])

	const teammates = useMemo(() => Object.values(byUser), [byUser])

	async function handleToggleStatus() {
		if (!timeline) return
		const next: MailConversationStatus = timeline.conversation.status === 'closed' ? 'open' : 'closed'
		void hapticSelection()
		setTimeline((prev) => (prev ? { ...prev, conversation: { ...prev.conversation, status: next } } : prev))
		if (runtime && !runtime.isPreview) {
			await runtime.api
				.updateMailConversation(timeline.conversation.id, {
					status: next,
					expectedVersion: timeline.conversation.version
				})
				.catch(() => {})
			void loadThread()
		}
	}

	async function handleAssign(userId: string | null) {
		if (!timeline) return
		const profile = userId ? byUser[userId] : undefined
		const nextName = profile?.displayName ?? profile?.handle ?? null
		setTimeline((prev) =>
			prev
				? { ...prev, conversation: { ...prev.conversation, assigneeId: userId, assigneeName: nextName } }
				: prev
		)
		setShowAssigneeSheet(false)
		if (runtime && !runtime.isPreview) {
			await runtime.api
				.updateMailConversation(timeline.conversation.id, {
					assigneeId: userId,
					expectedVersion: timeline.conversation.version
				})
				.catch(() => {})
			void loadThread()
		}
	}

	async function handleRouteRoundRobin() {
		if (!timeline) return
		void hapticSelection()
		if (runtime && !runtime.isPreview) {
			const res = await runtime.api.routeConversationRoundRobin(timeline.conversation.id).catch(() => null)
			if (res?.assignedUserId) {
				setFeedbackBanner('Routed via round-robin availability')
				void loadThread()
			}
			return
		}
		setFeedbackBanner('Routed to next available teammate')
	}

	async function ensureDraftSaved(): Promise<MailDraftDto | null> {
		if (!timeline || !runtime) return null
		if (runtime.isPreview) {
			return activeDraft
		}
		const defaultIdentity = identities.find((i) => i.isDefault) ?? identities[0]
		const identityId =
			(activeDraft?.identityId && identities.some((i) => i.id === activeDraft.identityId)
				? activeDraft.identityId
				: null) ?? defaultIdentity?.id
		if (!identityId) {
			setFeedbackBanner('No sending identity configured for this account')
			return null
		}
		const ownAddresses = new Set(identities.map((i) => normalizeEmail(i.address)))
		const fallbackRecipients = computeReplyRecipients({
			mode: 'reply',
			conversationCustomerEmail: timeline.conversation.customerEmail,
			messages: timeline.messages,
			ownAddresses
		})
		const parsedInput = replyToEmail.trim() ? parseEmailAddressInput(replyToEmail) : null
		if (replyToEmail.trim() && !parsedInput) {
			setFeedbackBanner('Enter a valid recipient email address')
			return null
		}

		const parseExistingList = (raw: unknown): MailAddress[] =>
			Array.isArray(raw)
				? raw
						.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
						.map((item) => ({
							email: typeof item['email'] === 'string' ? item['email'] : '',
							name: typeof item['name'] === 'string' ? item['name'] : null
						}))
						.filter((item) => isPlausibleEmail(normalizeEmail(item.email)))
				: []

		const existingTo = activeDraft ? parseExistingList(activeDraft.recipients['to']) : []
		const existingCc = activeDraft ? parseExistingList(activeDraft.recipients['cc']) : []
		const existingBcc = activeDraft ? parseExistingList(activeDraft.recipients['bcc']) : []
		const primaryUnchanged =
			parsedInput !== null &&
			existingTo.length > 0 &&
			normalizeEmail(existingTo[0]?.email) === parsedInput.email
		const toList = primaryUnchanged
			? existingTo
			: parsedInput
				? [parsedInput]
				: existingTo.length > 0
					? existingTo
					: fallbackRecipients.to
		if (toList.length === 0) {
			setFeedbackBanner('Enter a valid recipient email address')
			return null
		}

		const payload = {
			identityId,
			bodyText: draftText.trim(),
			collabEnabled: activeDraft?.collabEnabled ?? true,
			recipients: {
				to: toList,
				...(existingCc.length > 0 ? { cc: existingCc } : {}),
				...(existingBcc.length > 0 ? { bcc: existingBcc } : {})
			}
		}
		const saved = activeDraft
			? await runtime.api.updateMailDraft(activeDraft.id, payload)
			: await runtime.api.upsertMailDraft(timeline.conversation.id, payload)
		setActiveDraft(saved)
		return saved
	}

	async function handleSendComposer(scheduledSendAt?: string) {
		const text = draftText.trim()
		if (!text || !timeline || busy) return
		setBusy(true)
		try {
			if (composerMode === 'note') {
				if (runtime && !runtime.isPreview) {
					await runtime.api.createMailNote(timeline.conversation.id, { bodyText: text })
					await loadThread()
				} else {
					const now = new Date().toISOString()
					setTimeline((prev) =>
						prev
							? {
									...prev,
									notes: [
										...prev.notes,
										{
											id: `note-${Date.now()}`,
											conversationId: prev.conversation.id,
											authorId: engine.currentUserId,
											authorName: 'Owner',
											body: {},
											bodyText: text,
											mentions: [],
											createdAt: now
										}
									]
								}
							: prev
					)
				}
				setDraftText('')
				void hapticSuccess()
				return
			}

			if (runtime && !runtime.isPreview) {
				const draft = await ensureDraftSaved()
				if (draft) {
					const sent = await runtime.api.sendMailDraft(draft.id, {
						undoSeconds: 5,
						...(scheduledSendAt ? { scheduledSendAt } : {}),
						expectedVersion: draft.version
					})
					setUndoDraftId(scheduledSendAt ? null : sent.id)
					setFeedbackBanner(scheduledSendAt ? 'Reply scheduled' : 'Reply queued (5s undo)')
					setActiveDraft(null)
					setDraftText('')
					await loadThread()
				}
			} else {
				const now = new Date().toISOString()
				setTimeline((prev) =>
					prev
						? {
								...prev,
								messages: [
									...prev.messages,
									{
										id: `msg-${Date.now()}`,
										conversationId: prev.conversation.id,
										direction: 'outbound',
										rfcMessageId: null,
										fromAddr: { email: 'support@huriro.example', name: 'Owner' },
										toAddrs: [{ email: prev.conversation.customerEmail ?? 'customer@acme.example' }],
										ccAddrs: [],
										subject: prev.conversation.subject,
										snippet: text.slice(0, 120),
										sentAt: now,
										receivedAt: now,
										bodyHtml: null,
										bodyText: text,
										attachments: [],
										authResults: null,
										sendState: scheduledSendAt ? 'scheduled' : 'sending',
										createdBy: engine.currentUserId,
										createdAt: now
									}
								]
							}
						: prev
				)
				setUndoDraftId(scheduledSendAt ? null : (activeDraft?.id ?? 'preview-draft'))
				setFeedbackBanner(scheduledSendAt ? 'Reply scheduled' : 'Reply queued (5s undo)')
				setDraftText('')
			}
			void hapticSuccess()
		} finally {
			setBusy(false)
			setShowScheduleSheet(false)
		}
	}

	async function handleUndoSend() {
		if (!undoDraftId) return
		const target = undoDraftId
		setUndoDraftId(null)
		if (runtime && !runtime.isPreview) {
			await runtime.api.undoMailDraft(target).catch(() => {})
			await loadThread()
		}
		setFeedbackBanner('Send canceled — returned to draft')
	}

	async function handleDraftReviewDecision(decision: 'approved' | 'changes_requested') {
		if (!activeDraft) return
		void hapticSelection()
		if (runtime && !runtime.isPreview) {
			const updated = await runtime.api.completeMailDraftReview(activeDraft.id, { decision })
			setActiveDraft(updated)
		} else {
			setActiveDraft((prev) => (prev ? { ...prev, reviewStatus: decision } : prev))
		}
	}

	async function handleRequestReview() {
		if (!activeDraft) return
		const reviewerId =
			teammates.find((u) => u.userId !== engine.currentUserId)?.userId ?? engine.currentUserId
		void hapticSelection()
		if (runtime && !runtime.isPreview) {
			const updated = await runtime.api.requestMailDraftReview(activeDraft.id, { reviewerId })
			setActiveDraft(updated)
		} else {
			setActiveDraft((prev) => (prev ? { ...prev, reviewStatus: 'requested', reviewerId } : prev))
		}
	}

	async function handleAiDraftReply() {
		if (!timeline || aiBusy) return
		setAiBusy(true)
		void hapticLight()
		try {
			if (runtime && !runtime.isPreview) {
				const res = await runtime.api.aiMailAssist({
					conversationId: timeline.conversation.id,
					mode: 'suggest_reply'
				})
				setComposerMode('reply')
				setDraftText(res.text)
			} else {
				setComposerMode('reply')
				setDraftText(
					`Hi ${contact?.displayName ?? 'there'},\n\nThanks for reaching out regarding "${timeline.conversation.subject}". We've verified your staging configuration and can walk through the SAML upload together today.`
				)
			}
		} finally {
			setAiBusy(false)
		}
	}

	async function handleConvertToTask(projectId: string, title: string) {
		if (!timeline || busy) return
		setBusy(true)
		try {
			if (runtime && !runtime.isPreview) {
				const res = await runtime.api.convertMailToTask(timeline.conversation.id, { projectId, title })
				setShowConvertTask(false)
				setFeedbackBanner(`Converted to ${res.identifier}`)
				await loadThread()
			} else {
				const created = await engine.createTask({
					projectId,
					title,
					descriptionText: `Converted from mail: ${timeline.conversation.subject}`,
					priority: 2
				})
				setShowConvertTask(false)
				setFeedbackBanner(`Created ${created.identifier}`)
				router.push(`/task/${created.id}` as never)
			}
			void hapticSuccess()
		} finally {
			setBusy(false)
		}
	}

	const slaBadge = timeline
		? computeSlaBadge(timeline.conversation.slaNextDueAt, timeline.conversation.slaBreachedAt)
		: null

	return (
		<KeyboardAvoidingView
			behavior="padding"
			className="flex-1"
			style={{ backgroundColor: colors.background }}
		>
			{/* Sticky Header */}
			<View
				className="border-b px-3 pb-3 gap-2"
				style={{
					paddingTop: Math.max(insets.top, 10) + 4,
					backgroundColor: colors.surface,
					borderBottomColor: colors.border
				}}
			>
				<View className="flex-row items-center gap-2">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
						onPress={() => router.back()}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ArrowLeft size={18} color={colors.foreground} />
					</Pressable>
					<Text
						className="text-base font-semibold flex-1"
						style={{ color: colors.foreground }}
						numberOfLines={1}
					>
						{timeline?.conversation.subject ?? 'Mail Thread'}
					</Text>
					{slaBadge ? (
						<StatusBadge
							label={slaBadge.label}
							tone={
								slaBadge.tone === 'danger' ? 'danger' : slaBadge.tone === 'warning' ? 'warning' : 'success'
							}
							icon={<Clock size={10} color={colors.warning} />}
						/>
					) : null}
				</View>

				{timeline ? (
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerClassName="gap-2 items-center"
					>
						<Pill
							label={timeline.conversation.status === 'closed' ? 'Closed' : 'Open · Tap to close'}
							active={timeline.conversation.status !== 'closed'}
							icon={
								<Check
									size={12}
									color={timeline.conversation.status !== 'closed' ? colors.accentForeground : colors.muted}
								/>
							}
							onPress={() => void handleToggleStatus()}
						/>
						<Pill
							label={timeline.conversation.assigneeName ?? 'Unassigned'}
							icon={<User size={12} color={colors.foreground} />}
							onPress={() => setShowAssigneeSheet(true)}
						/>
						<Pill
							label="Route"
							icon={<Shuffle size={12} color={colors.foreground} />}
							onPress={() => void handleRouteRoundRobin()}
						/>
						<Pill
							label="Contact"
							icon={<Mail size={12} color={colors.foreground} />}
							onPress={() => setShowContact(true)}
						/>
						<Pill
							label="Convert to Task"
							icon={<CheckSquare size={12} color={colors.accent} />}
							onPress={() => setShowConvertTask(true)}
						/>
					</ScrollView>
				) : null}
			</View>

			{/* Feedback / Undo Toast */}
			{undoDraftId || feedbackBanner ? (
				<View
					className="mx-4 mt-3 rounded-2xl px-3.5 py-2.5 flex-row items-center justify-between gap-2 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Text className="text-xs font-medium flex-1" style={{ color: colors.foreground }}>
						{feedbackBanner ?? 'Sent'}
					</Text>
					{undoDraftId ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => void handleUndoSend()}
							className="flex-row items-center gap-1 rounded-full px-3 py-1.5"
							style={{ backgroundColor: colors.accent }}
						>
							<RotateCcw size={12} color={colors.accentForeground} />
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								Undo
							</Text>
						</Pressable>
					) : null}
				</View>
			) : null}

			{/* Timeline */}
			{loading ? (
				<View className="p-4 flex-1">
					<SkeletonList rows={3} />
				</View>
			) : !timeline ? (
				<EmptyStateView
					icon={<Mail size={22} color={colors.muted} />}
					title="Conversation unavailable"
					description="This mail thread could not be loaded."
				/>
			) : (
				<ScrollView className="flex-1" contentContainerClassName="p-4 gap-3 pb-8">
					{timeline.messages.map((msg) => (
						<MailMessageCard key={msg.id} message={msg} />
					))}

					{timeline.notes.map((note) => (
						<View
							key={note.id}
							className="rounded-2xl p-4 gap-1.5 border"
							style={{
								backgroundColor: `${colors.warning}16`,
								borderColor: `${colors.warning}45`
							}}
						>
							<View className="flex-row items-center justify-between gap-2">
								<View className="flex-row items-center gap-1.5">
									<StickyNote size={13} color={colors.warning} />
									<Text className="text-xs font-semibold" style={{ color: colors.warning }}>
										Internal Note · Visible to team only
									</Text>
								</View>
								<Text className="text-[11px]" style={{ color: colors.muted }}>
									{note.authorName ?? 'Teammate'}
								</Text>
							</View>
							<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
								{note.bodyText}
							</Text>
						</View>
					))}

					{(timeline.linkedTasks.length > 0 || timeline.linkedDocs.length > 0) && (
						<View
							className="rounded-2xl p-3.5 gap-2 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Linked Workspace Items
							</Text>
							<View className="flex-row flex-wrap gap-2">
								{timeline.linkedTasks.map((tItem) => (
									<Pill
										key={tItem.taskId}
										label={tItem.identifier ?? tItem.title ?? 'Task'}
										icon={<CheckSquare size={12} color={colors.accent} />}
										onPress={() => router.push(`/task/${tItem.taskId}` as never)}
									/>
								))}
								{timeline.linkedDocs.map((dItem) => (
									<Pill
										key={dItem.pageId}
										label={dItem.title ?? dItem.slug ?? 'Doc'}
										icon={<FileText size={12} color={colors.foreground} />}
										onPress={() => {
											if (dItem.slug) router.push(`/doc/${dItem.slug}` as never)
										}}
									/>
								))}
							</View>
						</View>
					)}
				</ScrollView>
			)}

			{/* Draft Collaboration & Review Banner + Reply / Note Composer */}
			{timeline ? (
				<View
					className="border-t px-4 pt-2.5 gap-2"
					style={{
						paddingBottom: Math.max(insets.bottom, 12),
						backgroundColor: colors.surface,
						borderTopColor: colors.border
					}}
				>
					{composerMode === 'reply' && activeDraft ? (
						<View
							className="flex-row items-center justify-between gap-2 rounded-xl px-3 py-2 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs flex-1" style={{ color: colors.muted }} numberOfLines={1}>
								{activeDraft.reviewStatus === 'requested'
									? 'Draft pending review'
									: activeDraft.reviewStatus === 'approved'
										? 'Draft approved to send'
										: activeDraft.collabEnabled
											? 'Yjs collaborative draft active'
											: 'Draft'}
							</Text>
							{activeDraft.reviewStatus === 'requested' ? (
								<View className="flex-row items-center gap-1.5">
									<Pill
										label="Approve"
										tone="success"
										onPress={() => void handleDraftReviewDecision('approved')}
									/>
									<Pill
										label="Changes"
										tone="warning"
										onPress={() => void handleDraftReviewDecision('changes_requested')}
									/>
								</View>
							) : (
								<Pill label="Request Review" onPress={() => void handleRequestReview()} />
							)}
						</View>
					) : null}

					<View className="flex-row items-center justify-between gap-2">
						<View className="flex-row items-center gap-1.5">
							<Pill
								label="Reply"
								active={composerMode === 'reply'}
								onPress={() => setComposerMode('reply')}
							/>
							<Pill
								label="Internal Note"
								tone={composerMode === 'note' ? 'warning' : 'default'}
								active={composerMode === 'note'}
								onPress={() => setComposerMode('note')}
							/>
						</View>

						<ScrollView
							horizontal
							showsHorizontalScrollIndicator={false}
							contentContainerClassName="gap-1.5 items-center"
						>
							<Pill label=";Snippets" onPress={() => setShowSnippets(true)} />
							<Pill
								label="Macros"
								icon={<Zap size={11} color={colors.foreground} />}
								onPress={() => setShowMacros(true)}
							/>
							<Pill
								label={aiBusy ? 'Drafting…' : 'AI Draft'}
								tone="ai"
								icon={<Sparkles size={11} color={colors.ai} />}
								onPress={() => void handleAiDraftReply()}
							/>
						</ScrollView>
					</View>

					{composerMode === 'reply' ? (
						<View
							className="flex-row items-center gap-2 rounded-xl px-3 py-1.5 border"
							style={{
								backgroundColor: colors.surfaceSecondary,
								borderColor:
									replyToEmail.trim() && !parseEmailAddressInput(replyToEmail) ? colors.danger : colors.border
							}}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								To:
							</Text>
							<TextInput
								value={replyToEmail}
								onChangeText={setReplyToEmail}
								keyboardType="email-address"
								autoCapitalize="none"
								autoCorrect={false}
								placeholder="recipient@company.com"
								placeholderTextColor={colors.inkTertiary}
								accessibilityLabel="Reply recipient email"
								className="flex-1 text-xs py-1"
								style={{ color: colors.foreground }}
							/>
						</View>
					) : null}

					<View className="flex-row items-end gap-2">
						<TextInput
							multiline
							value={draftText}
							onChangeText={setDraftText}
							placeholder={
								composerMode === 'note'
									? 'Write internal team note (@mention teammates)...'
									: 'Write reply...'
							}
							placeholderTextColor={colors.inkTertiary}
							className="flex-1 rounded-2xl px-3.5 py-2.5 text-sm max-h-28 border"
							style={{
								color: colors.foreground,
								backgroundColor: composerMode === 'note' ? `${colors.warning}14` : colors.surfaceSecondary,
								borderColor: composerMode === 'note' ? `${colors.warning}45` : colors.border
							}}
						/>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={
								composerMode === 'note' ? 'Post note' : 'Send reply (long press to schedule)'
							}
							disabled={!draftText.trim() || busy}
							onPress={() => void handleSendComposer()}
							onLongPress={() => {
								if (composerMode === 'reply' && draftText.trim()) setShowScheduleSheet(true)
							}}
							className="h-11 px-4 rounded-2xl items-center justify-center flex-row gap-1.5"
							style={{
								backgroundColor: draftText.trim() && !busy ? colors.accent : colors.border
							}}
						>
							<Send size={15} color={colors.accentForeground} />
						</Pressable>
					</View>
				</View>
			) : null}

			{/* Sheets */}
			<SnippetPickerSheet
				visible={showSnippets}
				templates={templates}
				contactEmail={timeline?.conversation.customerEmail ?? null}
				contactName={contact?.displayName ?? null}
				onSelect={(text) => setDraftText((prev) => (prev ? `${prev}\n${text}` : text))}
				onClose={() => setShowSnippets(false)}
			/>

			<MacroPickerSheet
				visible={showMacros}
				macros={macros}
				onApply={(macro) => {
					if (!timeline) return
					if (runtime && !runtime.isPreview) {
						void runtime.api
							.applyMailMacro(macro.id, [timeline.conversation.id])
							.then(() => loadThread())
							.catch(() => {})
					}
					setFeedbackBanner(`Applied macro "${macro.name}"`)
				}}
				onClose={() => setShowMacros(false)}
			/>

			{timeline ? (
				<ContactContextSheet
					visible={showContact}
					customerEmail={timeline.conversation.customerEmail}
					contact={contact}
					organization={organization}
					linkedTasks={timeline.linkedTasks}
					linkedDocs={timeline.linkedDocs}
					onOpenTask={(id) => router.push(`/task/${id}` as never)}
					onOpenDoc={(slug) => router.push(`/doc/${slug}` as never)}
					onClose={() => setShowContact(false)}
				/>
			) : null}

			{timeline ? (
				<ConvertToTaskSheet
					visible={showConvertTask}
					defaultTitle={timeline.conversation.subject}
					projects={projects}
					busy={busy}
					onSubmit={(projectId, title) => void handleConvertToTask(projectId, title)}
					onClose={() => setShowConvertTask(false)}
				/>
			) : null}

			<ModalSheet
				visible={showAssigneeSheet}
				title="Assign Conversation"
				subtitle="Live teammate availability & OOO delegates"
				onClose={() => setShowAssigneeSheet(false)}
			>
				<View className="gap-2.5">
					<Pressable
						accessibilityRole="button"
						onPress={() => void handleAssign(null)}
						className="rounded-2xl px-4 py-3 border min-h-12 justify-center"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
							Unassigned
						</Text>
					</Pressable>

					{teammates.map((member) => {
						const warn = resolveAssigneeWarning(
							member,
							livePresence[member.userId]?.status ?? 'offline',
							new Date().toISOString(),
							(uid) => byUser[uid]?.displayName ?? byUser[uid]?.handle ?? 'Delegate'
						)
						return (
							<View key={member.userId} className="gap-1.5">
								<Pressable
									accessibilityRole="button"
									onPress={() => void handleAssign(member.userId)}
									className="flex-row items-center justify-between rounded-2xl px-4 py-3 border min-h-12"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
										{member.displayName ?? member.handle ?? member.userId.slice(0, 8)}
									</Text>
									<Text className="text-xs" style={{ color: colors.muted }}>
										{resolveMobileAvailability(member, livePresence[member.userId]?.status ?? 'offline')}
									</Text>
								</Pressable>
								{warn ? (
									<DelegateWarningBanner
										warning={warn}
										{...(warn.delegateUserId
											? { onAssignDelegate: (delegateId: string) => void handleAssign(delegateId) }
											: {})}
									/>
								) : null}
							</View>
						)
					})}
				</View>
			</ModalSheet>

			<ModalSheet
				visible={showScheduleSheet}
				title="Schedule Send"
				subtitle="Choose when this reply should go out"
				onClose={() => setShowScheduleSheet(false)}
			>
				<View className="gap-2.5">
					{[
						{ label: 'In 2 hours', iso: new Date(Date.now() + 2 * 3_600_000).toISOString() },
						{ label: 'Tomorrow 8:00 AM', iso: new Date(Date.now() + 24 * 3_600_000).toISOString() }
					].map((opt) => (
						<Pressable
							key={opt.label}
							accessibilityRole="button"
							onPress={() => void handleSendComposer(opt.iso)}
							className="rounded-2xl px-4 py-3.5 border min-h-12 justify-center"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								{opt.label}
							</Text>
						</Pressable>
					))}
				</View>
			</ModalSheet>
		</KeyboardAvoidingView>
	)
}
