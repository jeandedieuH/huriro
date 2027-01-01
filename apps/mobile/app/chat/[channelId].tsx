import type {
	ChatChannelDto,
	ChatHuddleSessionDto,
	ChatMessageDto,
	ChatRichLinkDto,
	ChatSavedItemDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	buildChatMessagePermalink,
	buildVoiceNoteMessagePayload,
	findChatDraft,
	formatChatChannelLabel,
	formatChatDayLabel,
	isHuddleAvailableForChannel,
	isSameChatDay,
	resolveChatTypingNames,
	safeHttpUrl,
	shouldGroupChatMessages
} from '@huriro/sync-client'
import type { FlashListRef } from '@shopify/flash-list'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import {
	ArrowLeft,
	Bell,
	Bookmark,
	FileEdit,
	FileText,
	Hash,
	Headphones,
	Lock,
	MessageSquare,
	MoreHorizontal,
	PenTool,
	Pin,
	PinOff,
	Users,
	Video
} from 'lucide-react-native'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Clipboard, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { ChannelCanvasSheet } from '../../src/components/chat/channel-canvas-sheet'
import { ChatComposer, type ChatComposerSendOptions } from '../../src/components/chat/chat-composer'
import { MessageActionsSheet } from '../../src/components/chat/message-actions-sheet'
import { MessageBubble } from '../../src/components/chat/message-bubble'
import { TypingIndicator } from '../../src/components/chat/typing-indicator'
import type { VoiceNoteSubmission } from '../../src/components/chat/voice-note-recorder'
import {
	EmptyStateView,
	ErrorStateView,
	FlashList,
	ModalSheet,
	Pill,
	SkeletonList
} from '../../src/components/ui'
import type { MobileWorkspaceMemberSummary } from '../../src/lib/api-client'
import { pickAndUploadAttachment } from '../../src/lib/attachments'
import { useMobileChatState } from '../../src/lib/chat-hooks'
import { parseHuriroDeepLink } from '../../src/lib/deep-links'
import { hapticLight, hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../src/stores/availability-store'
import { useMobileMeetingsStore } from '../../src/stores/meetings-store'

interface ChatRoomViewProps {
	readonly channelId: string
	readonly channelName: string
	readonly embedded?: boolean
	readonly autoStartVoice?: boolean
	readonly highlightedMessageId?: string | undefined
}

type NotifyLevel = 'default' | 'all' | 'mentions' | 'none'

export function ChatRoomView({
	channelId,
	channelName,
	embedded = false,
	autoStartVoice = false,
	highlightedMessageId
}: ChatRoomViewProps) {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const chatState = useMobileChatState()
	const session = runtime?.chat ?? null
	const api = runtime?.api ?? null
	const byUser = useMobileAvailabilityStore((s) => s.byUser)

	const quota = useMobileMeetingsStore((s) => s.quota)
	const loadQuota = useMobileMeetingsStore((s) => s.loadQuota)

	const [actionTarget, setActionTarget] = useState<ChatMessageDto | null>(null)
	const [quotingMessage, setQuotingMessage] = useState<ChatMessageDto | null>(null)
	const [statusToast, setStatusToast] = useState<string | null>(null)
	const [canvasOpen, setCanvasOpen] = useState(false)
	const [moreOpen, setMoreOpen] = useState(false)
	const [pinsOpen, setPinsOpen] = useState(false)
	const [membersOpen, setMembersOpen] = useState(false)
	const [bookmarksOpen, setBookmarksOpen] = useState(false)
	const [settingsOpen, setSettingsOpen] = useState(false)
	const [taskProjectPick, setTaskProjectPick] = useState<ChatMessageDto | null>(null)
	const [members, setMembers] = useState<MobileWorkspaceMemberSummary[]>([])
	const [highlightedId, setHighlightedId] = useState<string | null>(highlightedMessageId ?? null)
	const [nowMs, setNowMs] = useState(() => Date.now())
	const [editName, setEditName] = useState('')
	const [editTopic, setEditTopic] = useState('')
	const [bookmarkTitle, setBookmarkTitle] = useState('')
	const [bookmarkUrl, setBookmarkUrl] = useState('')
	const [membersBusy, setMembersBusy] = useState(false)
	const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const listRef = useRef<FlashListRef<ChatMessageDto>>(null)

	const showNotice = useCallback((msg: string) => {
		setStatusToast(msg)
		if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
		toastTimerRef.current = setTimeout(() => {
			setStatusToast((prev) => (prev === msg ? null : prev))
		}, 2500)
	}, [])

	useEffect(() => {
		return () => {
			if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
		}
	}, [])

	// Select channel once per channelId; session handles detail, first page, read receipts, extras.
	useEffect(() => {
		if (!session || !api || !channelId) return
		setQuotingMessage(null)
		void session.selectChannel(channelId)
		if (session.getState().workspaceEmojis.length === 0) void session.loadWorkspaceEmojis()
		return () => {
			session.clearActiveChannel(channelId)
		}
	}, [api, channelId, session])

	useFocusEffect(
		useCallback(() => {
			if (session && channelId) session.setActiveChannel(channelId)
		}, [channelId, session])
	)

	useEffect(() => {
		setHighlightedId(highlightedMessageId ?? null)
	}, [highlightedMessageId])

	useEffect(() => {
		if (!api) return
		void api
			.listMembers()
			.then(setMembers)
			.catch(() => {})
	}, [api])

	useEffect(() => {
		if (!api || runtime?.isPreview || quota !== null) return
		void loadQuota(api)
	}, [api, loadQuota, quota, runtime?.isPreview])

	useEffect(() => {
		if (chatState.loadingMessages || !highlightedId) return
		const list = chatState.messagesByChannel[channelId] ?? []
		const idx = list.findIndex((m) => m.id === highlightedId)
		if (idx < 0) return
		const timer = setTimeout(() => {
			try {
				listRef.current?.scrollToIndex({ index: list.length - 1 - idx, animated: true })
			} catch {
				// Older message might not be in the current window
			}
		}, 200)
		return () => clearTimeout(timer)
	}, [channelId, chatState.loadingMessages, chatState.messagesByChannel, highlightedId])

	// 1s ticker only while someone is actually typing in this channel.
	const typingMap = chatState.typingByChannel[channelId] ?? {}
	const hasTypingCandidates = Object.keys(typingMap).length > 0
	useEffect(() => {
		if (!hasTypingCandidates) return
		const id = setInterval(() => setNowMs(Date.now()), 1000)
		return () => clearInterval(id)
	}, [hasTypingCandidates])

	const channel: ChatChannelDto | undefined = chatState.channels.find((c) => c.id === channelId)
	const displayName = channel
		? formatChatChannelLabel(channel, session?.currentUserIdValue ?? '')
		: channelName
	const messages = chatState.messagesByChannel[channelId] ?? []
	const messagesById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])
	const reversedMessages = useMemo(() => [...messages].reverse(), [messages])
	const pins = chatState.pinsByChannel[channelId] ?? []
	const bookmarks = chatState.bookmarksByChannel[channelId] ?? []
	const pinnedIds = useMemo(() => new Set(pins.map((p) => p.messageId)), [pins])
	const savedMessageIds = useMemo(
		() => new Set(chatState.savedItems.map((s) => s.messageId).filter((id): id is string => Boolean(id))),
		[chatState.savedItems]
	)
	const activeHuddle: ChatHuddleSessionDto | null = chatState.activeHuddleByChannel[channelId] ?? null
	const pageMeta = chatState.pagesByChannel[channelId]
	const loadingOlder = chatState.loadingOlderByChannel[channelId] ?? false
	const messageError = chatState.messageErrorsByChannel[channelId] ?? null
	const initialDraft = useMemo(
		() => findChatDraft({ drafts: chatState.drafts, channelId })?.bodyText ?? '',
		[channelId, chatState.drafts]
	)
	const huddlesAllowed = isHuddleAvailableForChannel({
		quota,
		isPreview: runtime?.isPreview ?? true
	})

	const typingNames = useMemo(
		() =>
			resolveChatTypingNames({
				typingByChannel: chatState.typingByChannel,
				channelId,
				nowMs,
				currentUserId: session?.currentUserIdValue ?? '',
				nameForUser: (userId) =>
					members.find((m) => m.userId === userId)?.displayName ?? byUser[userId]?.displayName ?? undefined
			}),
		[byUser, channelId, chatState.typingByChannel, members, nowMs, session?.currentUserIdValue]
	)

	const channelMembers = channel?.members ?? []
	const addableMembers = members.filter(
		(m) =>
			!channelMembers.some((cm) => cm.principalId === m.userId) &&
			m.userId !== (session?.currentUserIdValue ?? '')
	)

	function jumpToMessage(messageId: string) {
		const idx = messages.findIndex((m) => m.id === messageId)
		if (idx < 0) {
			showNotice('Message is outside the loaded history')
			return
		}
		setHighlightedId(messageId)
		try {
			listRef.current?.scrollToIndex({ index: messages.length - 1 - idx, animated: true })
		} catch {
			// Best-effort scroll
		}
		setTimeout(() => setHighlightedId((prev) => (prev === messageId ? null : prev)), 2500)
	}

	async function handleToggleReaction(message: ChatMessageDto, emoji: string) {
		if (!session) return
		const reacted = message.reactions.find((r) => r.emoji === emoji)?.reactedByMe ?? false
		try {
			await session.toggleReaction(message.id, emoji, reacted)
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to update reaction')
		}
	}

	function handleReplyInThread(message: ChatMessageDto) {
		router.push(
			`/chat/thread/${message.id}?channelId=${channelId}&channelName=${encodeURIComponent(displayName)}` as never
		)
	}

	async function handleQuote(message: ChatMessageDto) {
		setQuotingMessage(message)
	}

	async function handleEdit(message: ChatMessageDto, bodyText: string) {
		if (!session) return
		await session.editMessage(message.id, { bodyText, body: bodyText, version: message.version })
	}

	async function handleDelete(message: ChatMessageDto) {
		if (!session) return
		await session.deleteMessage(message.id)
	}

	async function handleCopyText(message: ChatMessageDto) {
		Clipboard.setString(message.bodyText)
		showNotice('Copied message text')
	}

	async function handleCopyLink(message: ChatMessageDto) {
		Clipboard.setString(buildChatMessagePermalink(channelId, message.id))
		showNotice('Copied message link')
	}

	async function handleToggleSave(message: ChatMessageDto) {
		if (!session) return
		const existing = chatState.savedItems.find((s) => s.messageId === message.id && s.status !== 'archived')
		if (existing) {
			await session.removeSavedItem(existing.id)
			showNotice('Removed from saved')
			return
		}
		await session.saveItem({ messageId: message.id })
		showNotice('Saved for later')
	}

	async function handlePin(message: ChatMessageDto) {
		if (!session) return
		await session.pinMessage(channelId, message.id)
		showNotice('Pinned to channel')
	}

	async function handleUnpin(message: ChatMessageDto) {
		if (!session) return
		await session.unpinMessage(channelId, message.id)
		showNotice('Unpinned from channel')
	}

	async function handleForward(message: ChatMessageDto, targetChannelId: string, note: string) {
		if (!session) return
		await session.forwardMessage(message.id, {
			targetChannelId,
			...(note ? { bodyText: note } : {})
		})
		showNotice('Message forwarded')
	}

	async function handleAddToCanvas(message: ChatMessageDto) {
		if (!session) return
		try {
			await session.appendMessageToCanvas(
				channelId,
				`> ${message.bodyText}\n\n— ${message.authorDisplayName ?? 'Workspace Member'}`
			)
			showNotice('Added to channel canvas')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to add to canvas')
		}
	}

	function handleMarkUnread(message: ChatMessageDto) {
		if (!session || !message.channelSeq) return
		session.markUnreadFromMessage(channelId, message.channelSeq)
		router.back()
	}

	async function handleCreateTaskFromMessage(message: ChatMessageDto) {
		if (!runtime) return
		const activeProjects = runtime.engine.collections.projects.toArray.filter(
			(proj) => proj.archivedAt === null
		)
		if (activeProjects.length === 0) return
		if (activeProjects.length > 1) {
			setTaskProjectPick(message)
			return
		}
		const only = activeProjects[0]
		if (only) await createTaskInProject(message, only.id)
	}

	async function createTaskInProject(message: ChatMessageDto, projectId: string) {
		if (!runtime) return
		const title = message.bodyText.slice(0, 120)
		const created = await runtime.engine.createTask({
			projectId,
			title,
			descriptionText: `Created from #${displayName}:\n\n${message.bodyText}`,
			priority: 2
		})
		void hapticSuccess()
		router.push(`/task/${created.id}` as never)
	}

	function handleOpenRichLink(link: ChatRichLinkDto) {
		if (link.kind === 'task') {
			router.push(`/task/${link.entityId ?? link.ref}` as never)
		} else if (link.kind === 'doc_page') {
			if (link.deepLink?.startsWith('/chat')) {
				const target = parseHuriroDeepLink(link.deepLink)
				if (target) {
					router.push(target.href as never)
					return
				}
			}
			router.push(`/doc/${link.ref}` as never)
		} else {
			router.push(`/mail/${link.entityId ?? link.ref}` as never)
		}
	}

	function handlePressChannel(name: string) {
		const target = chatState.channels.find((c) => c.kind !== 'dm' && c.name === name)
		if (!target) {
			showNotice(`Channel #${name} not found`)
			return
		}
		router.push(`/chat/${target.id}?name=${encodeURIComponent(target.name ?? 'channel')}` as never)
	}

	const handleSaveDraft = useCallback(
		(text: string) => {
			if (!session) return Promise.resolve(null)
			return session.saveDraft(channelId, { bodyText: text })
		},
		[channelId, session]
	)

	async function handleSend(text: string, opts?: ChatComposerSendOptions) {
		if (!session) return
		await session.sendMessage(channelId, {
			body: text,
			bodyText: text,
			...(opts?.attachmentFileIds ? { attachmentFileIds: opts.attachmentFileIds } : {}),
			...(opts?.replyToMessageId ? { replyToMessageId: opts.replyToMessageId } : {})
		})
		setQuotingMessage(null)
	}

	async function handleSendVoiceNote(clip: VoiceNoteSubmission) {
		if (!session || !runtime) return
		if (runtime.isPreview) {
			const payload = buildVoiceNoteMessagePayload({
				audioUrl: clip.audioUrl,
				durationSec: clip.durationSec,
				waveform: clip.waveform,
				transcript: clip.transcript,
				mimeType: clip.mimeType
			})
			await session.sendMessage(channelId, { body: payload.body, bodyText: payload.bodyText })
			return
		}
		const uploaded = await runtime.api.uploadFile({
			uri: clip.audioUrl,
			name: `voice-note-${Date.now()}.m4a`,
			contentType: clip.mimeType || 'audio/m4a'
		})
		const payload = buildVoiceNoteMessagePayload({
			audioUrl: `/api/v1/files/${encodeURIComponent(uploaded.id)}/download`,
			durationSec: clip.durationSec,
			waveform: clip.waveform,
			transcript: clip.transcript,
			mimeType: clip.mimeType || uploaded.contentType
		})
		await session.sendMessage(channelId, {
			body: payload.body,
			bodyText: payload.bodyText,
			attachmentFileIds: [uploaded.id]
		})
	}

	async function handleScheduleSend(text: string, scheduledForIso: string, opts?: ChatComposerSendOptions) {
		if (!session) return
		await session.scheduleMessage(channelId, {
			bodyText: text,
			scheduledFor: scheduledForIso,
			...(opts?.attachmentFileIds ? { attachmentFileIds: opts.attachmentFileIds } : {})
		})
		setQuotingMessage(null)
		showNotice(`Scheduled for ${scheduledForIso.slice(0, 16).replace('T', ' ')}`)
	}

	async function handleCreatePoll(question: string, options: string[], multiChoice: boolean) {
		if (!session) return
		await session.createPoll(channelId, {
			question,
			options: options.map((label, idx) => ({ id: `opt-${idx + 1}`, label })),
			multiChoice
		})
		showNotice('Poll posted')
	}

	async function handleVotePoll(pollId: string, optionIds: readonly string[]) {
		if (!session) return
		try {
			await session.votePoll(pollId, optionIds)
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to vote')
		}
	}

	async function handleClosePoll(pollId: string) {
		if (!session) return
		try {
			await session.closePoll(pollId)
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to close poll')
		}
	}

	async function handleJoinHuddle(huddle: ChatHuddleSessionDto) {
		if (!runtime) return
		try {
			await hapticSelection()
			await useMobileMeetingsStore.getState().joinChannelHuddleById(runtime.api, {
				huddleId: huddle.id,
				title: `#${displayName} huddle`,
				channelId,
				tier: huddle.tier ?? 'voice',
				isPreview: runtime.isPreview
			})
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to join huddle')
		}
	}

	async function handleEndHuddle(huddle: ChatHuddleSessionDto) {
		if (!session) return
		try {
			await session.endHuddle(channelId, huddle.id)
			showNotice('Huddle ended')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to end huddle')
		}
	}

	async function handleStartHuddle(tier: 'voice' | 'video') {
		if (!runtime || !session) return
		try {
			await hapticSelection()
			const created = await session.startHuddle(channelId, tier)
			await useMobileMeetingsStore.getState().joinChannelHuddleById(runtime.api, {
				huddleId: created.id,
				title: `#${displayName} huddle`,
				channelId,
				tier: created.tier ?? tier,
				isPreview: runtime.isPreview
			})
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to start huddle')
		}
	}

	async function handleHuddleButton() {
		if (activeHuddle) {
			await handleJoinHuddle(activeHuddle)
			return
		}
		await handleStartHuddle('voice')
	}

	function openWhiteboard() {
		if (!runtime) return
		setMoreOpen(false)
		void hapticSelection()
		const title = `#${displayName} Board`
		if (runtime.isPreview) {
			// Keep preview channel boards strictly scoped to Chat — never insert into engine.collections.docPages.
			router.push(
				`/doc/board-${encodeURIComponent(channelId)}?fromChannel=${encodeURIComponent(channelId)}&boardKind=whiteboard&title=${encodeURIComponent(title)}` as never
			)
			return
		}
		void runtime.api
			.ensureChannelWhiteboard(channelId, title)
			.then((board) =>
				router.push(
					`/doc/${encodeURIComponent(board.slug)}?fromChannel=${encodeURIComponent(channelId)}` as never
				)
			)
			.catch((err) => showNotice(err instanceof Error ? err.message : 'Unable to open board'))
	}

	function openSettingsSheet() {
		setMoreOpen(false)
		if (channel) {
			setEditName(channel.name ?? '')
			setEditTopic(channel.topic ?? '')
		}
		setSettingsOpen(true)
	}

	async function handleSaveChannelInfo() {
		if (!session || !channel) return
		const trimmedName = editName.trim().toLowerCase()
		if (!trimmedName) return
		try {
			await session.updateChannel(channelId, {
				name: trimmedName,
				topic: editTopic.trim(),
				version: channel.version
			})
			setSettingsOpen(false)
			showNotice('Channel updated')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to update channel')
		}
	}

	async function handleArchiveToggle() {
		if (!session || !channel) return
		try {
			await session.updateChannel(channelId, {
				archived: channel.archivedAt === null,
				version: channel.version
			})
			setSettingsOpen(false)
			showNotice(channel.archivedAt === null ? 'Channel archived' : 'Channel restored')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to archive channel')
		}
	}

	async function handleNotifyLevel(level: NotifyLevel) {
		if (!session) return
		try {
			await session.toggleMute(channelId, level === 'none', { notifyLevel: level })
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to update notifications')
		}
	}

	async function handleAddMember(userId: string) {
		if (!session || membersBusy) return
		setMembersBusy(true)
		try {
			await session.addChannelMember(channelId, { principalId: userId })
			showNotice('Member added')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to add member')
		} finally {
			setMembersBusy(false)
		}
	}

	async function handleRemoveMember(principalId: string) {
		if (!session || membersBusy) return
		setMembersBusy(true)
		try {
			await session.removeChannelMember(channelId, principalId)
			showNotice('Member removed')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to remove member')
		} finally {
			setMembersBusy(false)
		}
	}

	async function handleAddBookmark() {
		if (!session || !bookmarkTitle.trim() || !bookmarkUrl.trim()) return
		try {
			await session.addBookmark(channelId, {
				targetType: 'external_url',
				title: bookmarkTitle.trim(),
				url: bookmarkUrl.trim()
			})
			setBookmarkTitle('')
			setBookmarkUrl('')
			showNotice('Bookmark added')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to add bookmark')
		}
	}

	function openBookmarkUrl(url: string | null) {
		const safeUrl = safeHttpUrl(url)
		if (!safeUrl) {
			showNotice('Only http(s) links can be opened')
			return
		}
		void Linking.openURL(safeUrl).catch(() => {})
	}

	const header = (
		<View style={{ backgroundColor: colors.surface, borderBottomColor: colors.border }} className="border-b">
			<View
				className="flex-row items-center justify-between px-4 pb-2.5"
				style={{ paddingTop: embedded ? 10 : Math.max(insets.top, 10) + 4 }}
			>
				<View className="flex-row items-center gap-2.5 flex-1">
					{!embedded ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Back to channels"
							hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
							onPress={() => router.back()}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<ArrowLeft size={17} color={colors.foreground} />
						</Pressable>
					) : null}
					{channel?.kind === 'private' ? (
						<Lock size={16} color={colors.accent} />
					) : (
						<Hash size={17} color={colors.accent} />
					)}
					<View className="flex-1">
						<View className="flex-row items-center gap-2">
							<Text numberOfLines={1} className="text-base font-bold" style={{ color: colors.foreground }}>
								{displayName}
							</Text>
							{channel?.archivedAt ? (
								<Text className="text-[10px] font-semibold" style={{ color: colors.warning }}>
									Archived
								</Text>
							) : null}
							{channel?.muted ? (
								<Text className="text-[10px]" style={{ color: colors.muted }}>
									Muted
								</Text>
							) : null}
						</View>
						{channel?.topic ? (
							<Text numberOfLines={1} className="text-[11px]" style={{ color: colors.muted }}>
								{channel.topic}
							</Text>
						) : channel ? (
							<Text className="text-[11px]" style={{ color: colors.muted }}>
								{channel.memberCount} {channel.memberCount === 1 ? 'member' : 'members'}
							</Text>
						) : null}
					</View>
				</View>

				<View className="flex-row items-center gap-1.5">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Channel canvas"
						hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
						onPress={() => {
							void hapticSelection()
							setCanvasOpen(true)
						}}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<FileText size={16} color={colors.foreground} />
					</Pressable>
					{huddlesAllowed ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={activeHuddle ? 'Join channel huddle' : 'Start channel huddle'}
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
							onPress={() => void handleHuddleButton()}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<Headphones size={16} color={activeHuddle ? colors.success : colors.accent} />
						</Pressable>
					) : null}
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Channel menu"
						hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
						onPress={() => {
							void hapticSelection()
							setMoreOpen(true)
						}}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<MoreHorizontal size={17} color={colors.foreground} />
					</Pressable>
				</View>
			</View>

			{bookmarks.length > 0 ? (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}
				>
					{bookmarks.map((bookmark) => (
						<Pressable
							key={bookmark.id}
							accessibilityRole="button"
							onPress={() => {
								if (bookmark.targetType === 'task' && bookmark.targetId) {
									router.push(`/task/${bookmark.targetId}` as never)
								} else if (bookmark.targetType === 'doc_page' && bookmark.url) {
									const target = bookmark.url.startsWith('/chat') ? parseHuriroDeepLink(bookmark.url) : null
									if (target) {
										router.push(target.href as never)
									} else {
										router.push(
											(bookmark.url.startsWith('/') ? bookmark.url : `/doc/${bookmark.url}`) as never
										)
									}
								} else {
									openBookmarkUrl(bookmark.url)
								}
							}}
							className="flex-row items-center gap-1.5 rounded-full border px-3 py-1.5"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Bookmark size={11} color={colors.accent} />
							<Text numberOfLines={1} className="text-xs font-medium" style={{ color: colors.foreground }}>
								{bookmark.title}
							</Text>
						</Pressable>
					))}
				</ScrollView>
			) : null}
		</View>
	)

	const footer = channel?.archivedAt ? (
		<View
			className="px-4 py-3 border-t"
			style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
		>
			<Text className="text-xs text-center" style={{ color: colors.muted }}>
				This channel is archived. Restore it from the channel menu to send messages.
			</Text>
		</View>
	) : (
		<View style={{ backgroundColor: colors.surface }}>
			<TypingIndicator names={typingNames} />
			<ChatComposer
				key={channelId}
				channelName={displayName}
				channelKey={`${channelId}:root`}
				initialDraft={initialDraft}
				autoStartVoice={autoStartVoice}
				disabled={!runtime}
				members={members}
				channels={chatState.channels}
				workspaceEmojis={chatState.workspaceEmojis}
				quotingMessage={quotingMessage}
				onCancelQuote={() => setQuotingMessage(null)}
				onTyping={() => runtime?.engine.sendTyping(channelId)}
				onSaveDraft={handleSaveDraft}
				onSend={handleSend}
				onSendVoiceNote={handleSendVoiceNote}
				onScheduleSend={handleScheduleSend}
				onCreatePoll={handleCreatePoll}
				{...(runtime && !runtime.isPreview
					? { onPickAttachment: () => pickAndUploadAttachment(runtime.api) }
					: {})}
			/>
		</View>
	)

	const actionTargetPin = actionTarget ? pinnedIds.has(actionTarget.id) : false
	const actionTargetSaved = actionTarget
		? chatState.savedItems.some(
				(s: ChatSavedItemDto) => s.messageId === actionTarget.id && s.status !== 'archived'
			)
		: false

	return (
		<Container
			scroll={false}
			padding="none"
			edges={embedded ? [] : ['bottom']}
			header={header}
			footer={footer}
		>
			{statusToast ? (
				<View
					className="mx-4 mt-2 rounded-full px-3.5 py-1.5 self-center"
					style={{ backgroundColor: colors.accent }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
						{statusToast}
					</Text>
				</View>
			) : null}

			{chatState.loadingMessages && messages.length === 0 && !messageError ? (
				<SkeletonList rows={5} />
			) : messageError && messages.length === 0 ? (
				<View className="p-4">
					<ErrorStateView
						title="Could not load messages"
						message={messageError}
						onRetry={() => {
							if (session) void session.selectChannel(channelId)
						}}
					/>
				</View>
			) : (
				<FlashList
					ref={listRef}
					data={reversedMessages}
					inverted
					keyExtractor={(item) => item.id}
					contentContainerStyle={{ padding: 16 }}
					renderItem={({ item, index }) => {
						const older = reversedMessages[index + 1]
						const showDateDivider = !older || !isSameChatDay(older.createdAt, item.createdAt)
						const grouped = shouldGroupChatMessages(older, item, pinnedIds.has(item.id))
						return (
							<View>
								{showDateDivider ? (
									<View className="flex-row items-center gap-3 my-2">
										<View className="flex-1 h-px" style={{ backgroundColor: colors.border }} />
										<Text className="text-[10px] font-semibold" style={{ color: colors.muted }}>
											{formatChatDayLabel(item.createdAt)}
										</Text>
										<View className="flex-1 h-px" style={{ backgroundColor: colors.border }} />
									</View>
								) : null}
								<MessageBubble
									message={item}
									messagesById={messagesById}
									channelName={displayName}
									channelKind={channel?.kind}
									isPinned={pinnedIds.has(item.id)}
									isSaved={savedMessageIds.has(item.id)}
									isHighlighted={highlightedId === item.id}
									grouped={grouped}
									onToggleReaction={(m, emoji) => void handleToggleReaction(m, emoji)}
									onOpenThread={handleReplyInThread}
									onOpenActions={(m) => setActionTarget(m)}
									onVotePoll={(pollId, optionIds) => void handleVotePoll(pollId, optionIds)}
									onClosePoll={(pollId) => void handleClosePoll(pollId)}
									onPressChannel={handlePressChannel}
									onOpenRichLink={handleOpenRichLink}
									onJoinHuddle={(huddle) => void handleJoinHuddle(huddle)}
									onEndHuddle={(huddle) => void handleEndHuddle(huddle)}
								/>
							</View>
						)
					}}
					ListFooterComponent={
						pageMeta?.hasMore ? (
							<View className="py-3 items-center">
								<Pressable
									accessibilityRole="button"
									disabled={loadingOlder}
									onPress={() => {
										if (session) void session.loadOlderMessages(channelId)
									}}
									className="rounded-full px-4 py-2.5 min-h-11 justify-center border"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
										{loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}
									</Text>
								</Pressable>
							</View>
						) : null
					}
					ListEmptyComponent={
						<View className="py-12">
							<EmptyStateView
								icon={<MessageSquare size={22} color={colors.muted} />}
								title={`#${displayName}`}
								description="Start the conversation below — supports synced drafts, threads, reactions, polls, and scheduled send."
							/>
						</View>
					}
				/>
			)}

			{/* Channel menu */}
			<ModalSheet
				visible={moreOpen}
				title={`#${displayName}`}
				subtitle={channel?.topic || undefined}
				onClose={() => setMoreOpen(false)}
			>
				<View className="gap-2">
					<MenuRow
						icon={<Pin size={17} color={colors.foreground} />}
						label={`Pinned messages${pins.length > 0 ? ` (${pins.length})` : ''}`}
						onPress={() => {
							setMoreOpen(false)
							setPinsOpen(true)
						}}
					/>
					<MenuRow
						icon={<Users size={17} color={colors.foreground} />}
						label={`Channel members (${channel?.memberCount ?? channelMembers.length})`}
						onPress={() => {
							setMoreOpen(false)
							setMembersOpen(true)
						}}
					/>
					<MenuRow
						icon={<Bookmark size={17} color={colors.foreground} />}
						label={`Channel bookmarks (${bookmarks.length})`}
						onPress={() => {
							setMoreOpen(false)
							setBookmarksOpen(true)
						}}
					/>
					<MenuRow
						icon={<Bell size={17} color={colors.foreground} />}
						label="Notifications & channel settings"
						onPress={openSettingsSheet}
					/>
					<MenuRow
						icon={<FileEdit size={17} color={colors.foreground} />}
						label="Drafts & scheduled"
						onPress={() => {
							setMoreOpen(false)
							router.push('/chat/drafts' as never)
						}}
					/>
					<MenuRow
						icon={<PenTool size={17} color={colors.accent} />}
						label="Open channel whiteboard"
						onPress={openWhiteboard}
					/>
					{activeHuddle ? (
						<MenuRow
							icon={<Headphones size={17} color={colors.success} />}
							label="End active huddle"
							onPress={() => {
								setMoreOpen(false)
								void handleEndHuddle(activeHuddle)
							}}
						/>
					) : huddlesAllowed ? (
						<MenuRow
							icon={<Video size={17} color={colors.accent} />}
							label="Start video huddle"
							onPress={() => {
								setMoreOpen(false)
								void handleStartHuddle('video')
							}}
						/>
					) : null}
				</View>
			</ModalSheet>

			{/* Pins sheet */}
			<ModalSheet visible={pinsOpen} title={`Pinned in #${displayName}`} onClose={() => setPinsOpen(false)}>
				{pins.length === 0 ? (
					<EmptyStateView
						icon={<Pin size={20} color={colors.muted} />}
						title="No pinned messages"
						description="Long-press any message to pin important decisions here."
					/>
				) : (
					<View className="gap-2">
						{pins.map((p) => (
							<View
								key={p.messageId}
								className="rounded-2xl p-3.5 gap-2 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-sm" style={{ color: colors.foreground }}>
									{p.bodyText}
								</Text>
								<View className="flex-row items-center gap-2">
									<Pressable
										accessibilityRole="button"
										onPress={() => {
											setPinsOpen(false)
											jumpToMessage(p.messageId)
										}}
										className="rounded-xl px-3 py-2 min-h-10 justify-center border"
										style={{ backgroundColor: colors.surface, borderColor: colors.border }}
									>
										<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
											Jump to message
										</Text>
									</Pressable>
									<Pressable
										accessibilityRole="button"
										onPress={() => {
											if (!session) return
											void session
												.unpinMessage(channelId, p.messageId)
												.then(() => showNotice('Unpinned'))
												.catch((err) => showNotice(err instanceof Error ? err.message : 'Unable to unpin'))
										}}
										className="rounded-xl px-3 py-2 min-h-10 flex-row items-center gap-1 border"
										style={{ backgroundColor: colors.surface, borderColor: colors.border }}
									>
										<PinOff size={13} color={colors.danger} />
										<Text className="text-[11px] font-semibold" style={{ color: colors.danger }}>
											Unpin
										</Text>
									</Pressable>
								</View>
							</View>
						))}
					</View>
				)}
			</ModalSheet>

			{/* Members sheet */}
			<ModalSheet
				visible={membersOpen}
				title={`Members of #${displayName}`}
				subtitle={`${channel?.memberCount ?? channelMembers.length} members`}
				onClose={() => setMembersOpen(false)}
			>
				<View className="gap-2.5">
					{channelMembers.map((member) => (
						<View
							key={member.principalId}
							className="flex-row items-center justify-between gap-3 rounded-2xl px-4 py-3 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<View className="flex-1">
								<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
									{member.displayName ?? member.email ?? member.principalId.slice(0, 8)}
								</Text>
								<Text className="text-[11px]" style={{ color: colors.muted }}>
									{member.role}
								</Text>
							</View>
							{member.principalId !== (session?.currentUserIdValue ?? '') ? (
								<Pressable
									accessibilityRole="button"
									disabled={membersBusy}
									onPress={() => void handleRemoveMember(member.principalId)}
									className="rounded-xl px-3 py-2 min-h-10 justify-center border"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<Text className="text-[11px] font-semibold" style={{ color: colors.danger }}>
										Remove
									</Text>
								</Pressable>
							) : null}
						</View>
					))}
					{addableMembers.length > 0 ? (
						<>
							<Text className="text-xs font-semibold mt-2" style={{ color: colors.muted }}>
								Add workspace member
							</Text>
							{addableMembers.map((member) => (
								<Pressable
									key={member.userId}
									accessibilityRole="button"
									disabled={membersBusy}
									onPress={() => void handleAddMember(member.userId)}
									className="flex-row items-center justify-between gap-3 rounded-2xl px-4 py-3 min-h-12 border"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<View className="flex-1">
										<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
											{member.displayName}
										</Text>
										<Text className="text-[11px]" style={{ color: colors.muted }}>
											{member.email}
										</Text>
									</View>
									<Text className="text-[11px] font-semibold" style={{ color: colors.accent }}>
										Add
									</Text>
								</Pressable>
							))}
						</>
					) : null}
				</View>
			</ModalSheet>

			{/* Bookmarks sheet */}
			<ModalSheet
				visible={bookmarksOpen}
				title={`Bookmarks in #${displayName}`}
				onClose={() => setBookmarksOpen(false)}
			>
				<View className="gap-2.5">
					<TextInput
						value={bookmarkTitle}
						onChangeText={setBookmarkTitle}
						placeholder="Title"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-3 rounded-2xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<TextInput
						value={bookmarkUrl}
						onChangeText={setBookmarkUrl}
						placeholder="https://example.com/runbook"
						placeholderTextColor={colors.inkTertiary}
						autoCapitalize="none"
						className="text-sm px-3.5 py-3 rounded-2xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={!bookmarkTitle.trim() || !bookmarkUrl.trim()}
						onPress={() => void handleAddBookmark()}
						className="h-11 rounded-2xl items-center justify-center"
						style={{
							backgroundColor: bookmarkTitle.trim() && bookmarkUrl.trim() ? colors.accent : colors.border
						}}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							Add bookmark
						</Text>
					</Pressable>
					{bookmarks.length === 0 ? (
						<EmptyStateView
							icon={<Bookmark size={20} color={colors.muted} />}
							title="No bookmarks yet"
							description="Pin important links and runbooks to this channel's header."
						/>
					) : (
						bookmarks.map((bookmark) => (
							<View
								key={bookmark.id}
								className="flex-row items-center justify-between gap-2 rounded-2xl px-4 py-3 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Pressable
									accessibilityRole="button"
									onPress={() => openBookmarkUrl(bookmark.url)}
									className="flex-1"
								>
									<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
										{bookmark.title}
									</Text>
									{bookmark.url ? (
										<Text numberOfLines={1} className="text-[11px]" style={{ color: colors.muted }}>
											{bookmark.url}
										</Text>
									) : null}
								</Pressable>
								<Pressable
									accessibilityRole="button"
									accessibilityLabel={`Remove bookmark ${bookmark.title}`}
									onPress={() => {
										if (!session) return
										void session
											.removeBookmark(channelId, bookmark.id)
											.catch((err) =>
												showNotice(err instanceof Error ? err.message : 'Unable to remove bookmark')
											)
									}}
									className="h-9 w-9 rounded-full items-center justify-center"
									style={{ backgroundColor: colors.surface }}
								>
									<Text className="text-sm" style={{ color: colors.danger }}>
										×
									</Text>
								</Pressable>
							</View>
						))
					)}
				</View>
			</ModalSheet>

			{/* Channel settings sheet */}
			<ModalSheet
				visible={settingsOpen}
				title="Channel settings"
				subtitle={`#${displayName}`}
				onClose={() => setSettingsOpen(false)}
			>
				<View className="gap-3">
					{channel && channel.kind !== 'dm' ? (
						<>
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Channel name
							</Text>
							<TextInput
								value={editName}
								onChangeText={setEditName}
								autoCapitalize="none"
								className="text-sm px-3.5 py-3 rounded-2xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surfaceSecondary,
									borderColor: colors.border
								}}
							/>
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Topic
							</Text>
							<TextInput
								value={editTopic}
								onChangeText={setEditTopic}
								placeholder="What is this channel about?"
								placeholderTextColor={colors.inkTertiary}
								className="text-sm px-3.5 py-3 rounded-2xl border"
								style={{
									color: colors.foreground,
									backgroundColor: colors.surfaceSecondary,
									borderColor: colors.border
								}}
							/>
							<Pressable
								accessibilityRole="button"
								disabled={!editName.trim()}
								onPress={() => void handleSaveChannelInfo()}
								className="h-11 rounded-2xl items-center justify-center"
								style={{ backgroundColor: editName.trim() ? colors.accent : colors.border }}
							>
								<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
									Save channel details
								</Text>
							</Pressable>
						</>
					) : null}

					<Text className="text-xs font-semibold mt-1" style={{ color: colors.muted }}>
						Notifications
					</Text>
					<View className="flex-row flex-wrap gap-2">
						{(['default', 'all', 'mentions', 'none'] as const).map((level) => {
							const active = (channel?.notifyLevel ?? (channel?.muted ? 'none' : 'default')) === level
							const label =
								level === 'default'
									? 'Workspace default'
									: level === 'all'
										? 'All messages'
										: level === 'mentions'
											? 'Mentions only'
											: 'Muted'
							return (
								<Pill
									key={level}
									label={label}
									active={active}
									onPress={() => void handleNotifyLevel(level)}
								/>
							)
						})}
					</View>

					{channel && channel.kind !== 'dm' ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => void handleArchiveToggle()}
							className="h-11 rounded-2xl items-center justify-center border mt-2"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.danger }}>
								{channel.archivedAt ? 'Restore channel' : 'Archive channel'}
							</Text>
						</Pressable>
					) : null}
				</View>
			</ModalSheet>

			{/* Message actions sheet */}
			<MessageActionsSheet
				visible={Boolean(actionTarget)}
				message={actionTarget}
				currentUserId={session?.currentUserIdValue ?? ''}
				isPinned={actionTargetPin}
				isSaved={actionTargetSaved}
				workspaceEmojis={chatState.workspaceEmojis}
				channels={chatState.channels}
				onClose={() => setActionTarget(null)}
				onToggleReaction={handleToggleReaction}
				onReply={handleReplyInThread}
				onQuote={handleQuote}
				onEdit={handleEdit}
				onDelete={handleDelete}
				onCopyText={handleCopyText}
				onCopyLink={handleCopyLink}
				onCreateTask={handleCreateTaskFromMessage}
				onToggleSave={handleToggleSave}
				onPin={handlePin}
				onUnpin={handleUnpin}
				onForward={handleForward}
				onAddToCanvas={handleAddToCanvas}
				onMarkUnreadFromHere={handleMarkUnread}
			/>

			{/* Task project picker */}
			<ModalSheet
				visible={taskProjectPick !== null}
				title={t('mobile.tasks.pick-project.title')}
				onClose={() => setTaskProjectPick(null)}
			>
				<View className="gap-2">
					{runtime?.engine.collections.projects.toArray
						.filter((proj) => proj.archivedAt === null)
						.map((proj) => (
							<Pressable
								key={proj.id}
								accessibilityRole="button"
								onPress={() => {
									const message = taskProjectPick
									setTaskProjectPick(null)
									if (message) void createTaskInProject(message, proj.id)
								}}
								className="rounded-2xl px-4 py-3.5 min-h-12 border justify-center"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
									{proj.name}
								</Text>
							</Pressable>
						))}
				</View>
			</ModalSheet>

			<ChannelCanvasSheet
				visible={canvasOpen}
				channelId={channelId}
				channelName={displayName}
				onClose={() => setCanvasOpen(false)}
			/>
		</Container>
	)
}

function MenuRow({
	icon,
	label,
	onPress
}: {
	readonly icon: ReactNode
	readonly label: string
	readonly onPress: () => void
}) {
	const colors = useHuriroColors()
	return (
		<Pressable
			accessibilityRole="button"
			onPress={() => {
				void hapticLight()
				onPress()
			}}
			className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 min-h-12 border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
		>
			{icon}
			<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
				{label}
			</Text>
		</Pressable>
	)
}

export default function ChatChannelScreen() {
	const { channelId, name, recordVoice, messageId } = useLocalSearchParams<{
		channelId: string
		name?: string
		recordVoice?: string
		messageId?: string
	}>()
	return (
		<ChatRoomView
			channelId={channelId ?? ''}
			channelName={name ?? 'general'}
			autoStartVoice={recordVoice === '1'}
			highlightedMessageId={messageId}
		/>
	)
}
