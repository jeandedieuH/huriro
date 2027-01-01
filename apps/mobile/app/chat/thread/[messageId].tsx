import type { ChatHuddleSessionDto, ChatMessageDto, ChatRichLinkDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	buildChatMessagePermalink,
	buildVoiceNoteMessagePayload,
	findChatDraft,
	formatChatChannelLabel,
	resolveChatTypingNames
} from '@huriro/sync-client'
import type { FlashListRef } from '@shopify/flash-list'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { ArrowLeft, MessageSquare } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Clipboard, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../../src/components/app/container'
import { ChatComposer, type ChatComposerSendOptions } from '../../../src/components/chat/chat-composer'
import { MessageActionsSheet } from '../../../src/components/chat/message-actions-sheet'
import { MessageBubble } from '../../../src/components/chat/message-bubble'
import { TypingIndicator } from '../../../src/components/chat/typing-indicator'
import type { VoiceNoteSubmission } from '../../../src/components/chat/voice-note-recorder'
import {
	EmptyStateView,
	ErrorStateView,
	FlashList,
	ModalSheet,
	SkeletonList
} from '../../../src/components/ui'
import type { MobileWorkspaceMemberSummary } from '../../../src/lib/api-client'
import { pickAndUploadAttachment } from '../../../src/lib/attachments'
import { useMobileChatState } from '../../../src/lib/chat-hooks'
import { parseHuriroDeepLink } from '../../../src/lib/deep-links'
import { hapticSelection, hapticSuccess } from '../../../src/lib/haptics'
import { useMobileRuntime } from '../../../src/lib/runtime-context'
import { useHuriroColors } from '../../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../../src/stores/availability-store'
import { useMobileMeetingsStore } from '../../../src/stores/meetings-store'

export default function ChatThreadScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const chatState = useMobileChatState()
	const session = runtime?.chat ?? null
	const api = runtime?.api ?? null
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const { messageId, channelId, channelName } = useLocalSearchParams<{
		messageId: string
		channelId?: string
		channelName?: string
	}>()

	const [actionTarget, setActionTarget] = useState<ChatMessageDto | null>(null)
	const [quotingMessage, setQuotingMessage] = useState<ChatMessageDto | null>(null)
	const [statusToast, setStatusToast] = useState<string | null>(null)
	const [taskProjectPick, setTaskProjectPick] = useState<ChatMessageDto | null>(null)
	const [members, setMembers] = useState<MobileWorkspaceMemberSummary[]>([])
	const [nowMs, setNowMs] = useState(() => Date.now())
	const listRef = useRef<FlashListRef<ChatMessageDto>>(null)
	const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	const thread = messageId ? chatState.threadsByParent[messageId] : undefined
	const resolvedChannelId = thread?.parent.channelId ?? channelId ?? ''
	const channel = chatState.channels.find((c) => c.id === resolvedChannelId)
	const labelName = channel
		? formatChatChannelLabel(channel, session?.currentUserIdValue ?? '')
		: (channelName ?? 'general')
	const parent = thread?.parent ?? null
	const replies = thread?.replies ?? []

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
			if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
		}
	}, [])

	// Mark this channel active while focused so chat signals sync delta + thread replies live.
	useFocusEffect(
		useCallback(() => {
			if (!session || !resolvedChannelId) return
			session.setActiveChannel(resolvedChannelId)
			if (session.getState().workspaceEmojis.length === 0) void session.loadWorkspaceEmojis()
			return () => {
				session.closeThread()
				session.clearActiveChannel(resolvedChannelId)
			}
		}, [resolvedChannelId, session])
	)

	useEffect(() => {
		if (!session || !messageId) return
		setQuotingMessage(null)
		void session.openThread(messageId)
	}, [messageId, session])

	useEffect(() => {
		if (!api) return
		void api
			.listMembers()
			.then(setMembers)
			.catch(() => {})
	}, [api])

	const hasTypingCandidates = Object.keys(chatState.typingByChannel[resolvedChannelId] ?? {}).length > 0
	useEffect(() => {
		if (!hasTypingCandidates) return
		const id = setInterval(() => setNowMs(Date.now()), 1000)
		return () => clearInterval(id)
	}, [hasTypingCandidates])

	const typingNames = useMemo(
		() =>
			resolveChatTypingNames({
				typingByChannel: chatState.typingByChannel,
				channelId: resolvedChannelId,
				nowMs,
				currentUserId: session?.currentUserIdValue ?? '',
				nameForUser: (userId) =>
					members.find((m) => m.userId === userId)?.displayName ?? byUser[userId]?.displayName ?? undefined
			}),
		[byUser, chatState.typingByChannel, members, nowMs, resolvedChannelId, session?.currentUserIdValue]
	)

	const messagesById = useMemo(() => {
		const map = new Map<string, ChatMessageDto>()
		if (parent) map.set(parent.id, parent)
		for (const reply of replies) map.set(reply.id, reply)
		return map
	}, [parent, replies])

	const pinnedIds = useMemo(
		() => new Set((chatState.pinsByChannel[resolvedChannelId] ?? []).map((p) => p.messageId)),
		[chatState.pinsByChannel, resolvedChannelId]
	)
	const savedMessageIds = useMemo(
		() => new Set(chatState.savedItems.map((s) => s.messageId).filter((id): id is string => Boolean(id))),
		[chatState.savedItems]
	)

	useEffect(() => {
		if (replies.length === 0) return
		if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
		scrollTimerRef.current = setTimeout(() => {
			try {
				listRef.current?.scrollToEnd({ animated: true })
			} catch {
				// Best-effort scroll
			}
		}, 120)
	}, [replies.length])

	const initialDraft = useMemo(() => {
		if (!messageId) return ''
		return (
			findChatDraft({
				drafts: chatState.drafts,
				channelId: resolvedChannelId,
				threadParentId: messageId
			})?.bodyText ?? ''
		)
	}, [chatState.drafts, messageId, resolvedChannelId])

	async function handleToggleReaction(message: ChatMessageDto, emoji: string) {
		if (!session) return
		const reacted = message.reactions.find((r) => r.emoji === emoji)?.reactedByMe ?? false
		try {
			await session.toggleReaction(message.id, emoji, reacted)
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to update reaction')
		}
	}

	async function handleEdit(message: ChatMessageDto, bodyText: string) {
		if (!session) return
		await session.editMessage(message.id, { bodyText, body: bodyText, version: message.version })
	}

	async function handleDelete(message: ChatMessageDto) {
		if (!session) return
		await session.deleteMessage(message.id)
		if (message.id === messageId) router.back()
	}

	async function handleCopyText(message: ChatMessageDto) {
		Clipboard.setString(message.bodyText)
		showNotice('Copied message text')
	}

	async function handleCopyLink(message: ChatMessageDto) {
		Clipboard.setString(buildChatMessagePermalink(resolvedChannelId, message.id))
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
		await session.pinMessage(resolvedChannelId, message.id)
		showNotice('Pinned to channel')
	}

	async function handleUnpin(message: ChatMessageDto) {
		if (!session) return
		await session.unpinMessage(resolvedChannelId, message.id)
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
				resolvedChannelId,
				`> ${message.bodyText}\n\n— ${message.authorDisplayName ?? 'Workspace Member'}`
			)
			showNotice('Added to channel canvas')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to add to canvas')
		}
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
		const created = await runtime.engine.createTask({
			projectId,
			title: message.bodyText.slice(0, 120),
			descriptionText: `Created from #${labelName} thread:\n\n${message.bodyText}`,
			priority: 2
		})
		void hapticSuccess()
		router.push(`/task/${created.id}` as never)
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
				title: `#${labelName} huddle`,
				channelId: resolvedChannelId,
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
			await session.endHuddle(resolvedChannelId, huddle.id)
			showNotice('Huddle ended')
		} catch (err) {
			showNotice(err instanceof Error && err.message ? err.message : 'Unable to end huddle')
		}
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

	const handleSaveDraft = useCallback(
		(text: string) => {
			if (!session || !messageId) return Promise.resolve(null)
			return session.saveDraft(resolvedChannelId, {
				threadParentId: messageId,
				bodyText: text
			})
		},
		[messageId, resolvedChannelId, session]
	)

	async function handleSendReply(text: string, opts?: ChatComposerSendOptions) {
		if (!session || !messageId) return
		await session.sendMessage(resolvedChannelId, {
			body: text,
			bodyText: text,
			threadParentId: messageId,
			...(opts?.broadcastToChannel ? { broadcastToChannel: true } : {}),
			...(opts?.attachmentFileIds ? { attachmentFileIds: opts.attachmentFileIds } : {}),
			...(opts?.replyToMessageId ? { replyToMessageId: opts.replyToMessageId } : {})
		})
		setQuotingMessage(null)
	}

	async function handleSendVoiceNote(clip: VoiceNoteSubmission) {
		if (!session || !runtime || !messageId) return
		if (runtime.isPreview) {
			const payload = buildVoiceNoteMessagePayload({
				audioUrl: clip.audioUrl,
				durationSec: clip.durationSec,
				waveform: clip.waveform,
				transcript: clip.transcript,
				mimeType: clip.mimeType
			})
			await session.sendMessage(resolvedChannelId, {
				body: payload.body,
				bodyText: payload.bodyText,
				threadParentId: messageId
			})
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
		await session.sendMessage(resolvedChannelId, {
			body: payload.body,
			bodyText: payload.bodyText,
			threadParentId: messageId,
			attachmentFileIds: [uploaded.id]
		})
	}

	async function handleScheduleSend(text: string, scheduledForIso: string, opts?: ChatComposerSendOptions) {
		if (!session || !messageId) return
		await session.scheduleMessage(resolvedChannelId, {
			threadParentId: messageId,
			bodyText: text,
			scheduledFor: scheduledForIso,
			...(opts?.attachmentFileIds ? { attachmentFileIds: opts.attachmentFileIds } : {})
		})
		setQuotingMessage(null)
		showNotice(`Scheduled for ${scheduledForIso.slice(0, 16).replace('T', ' ')}`)
	}

	async function handleCreatePoll(question: string, options: string[], multiChoice: boolean) {
		if (!session || !messageId) return
		await session.createPoll(resolvedChannelId, {
			question,
			options: options.map((label, idx) => ({ id: `opt-${idx + 1}`, label })),
			multiChoice,
			threadParentId: messageId
		})
		showNotice('Poll posted')
	}

	const actionTargetPin = actionTarget ? pinnedIds.has(actionTarget.id) : false
	const actionTargetSaved = actionTarget
		? chatState.savedItems.some((s) => s.messageId === actionTarget.id && s.status !== 'archived')
		: false
	const isArchived = Boolean(channel?.archivedAt)

	return (
		<Container
			scroll={false}
			padding="none"
			edges={['bottom']}
			header={
				<View
					className="flex-row items-center gap-3 px-4 pb-2.5 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
						onPress={() => router.back()}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ArrowLeft size={17} color={colors.foreground} />
					</Pressable>
					<View className="flex-1">
						<Text className="text-base font-bold" style={{ color: colors.foreground }}>
							Thread
						</Text>
						<Text className="text-xs" style={{ color: colors.muted }}>
							#{labelName}
							{parent ? ` · ${parent.replyCount} ${parent.replyCount === 1 ? 'reply' : 'replies'}` : ''}
						</Text>
					</View>
				</View>
			}
			footer={
				isArchived ? (
					<View
						className="px-4 py-3 border-t"
						style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
					>
						<Text className="text-xs text-center" style={{ color: colors.muted }}>
							This channel is archived. Replies are disabled.
						</Text>
					</View>
				) : (
					<View style={{ backgroundColor: colors.surface }}>
						<TypingIndicator names={typingNames} />
						<ChatComposer
							key={`${resolvedChannelId}:thread:${messageId ?? ''}`}
							channelName={labelName}
							channelKey={`${resolvedChannelId}:thread:${messageId ?? ''}`}
							initialDraft={initialDraft}
							placeholder="Reply in thread…"
							showBroadcastToggle
							disabled={!runtime || !messageId}
							members={members}
							channels={chatState.channels}
							workspaceEmojis={chatState.workspaceEmojis}
							quotingMessage={quotingMessage}
							onCancelQuote={() => setQuotingMessage(null)}
							onTyping={() => {
								if (runtime && resolvedChannelId) runtime.engine.sendTyping(resolvedChannelId)
							}}
							onSaveDraft={handleSaveDraft}
							onSend={handleSendReply}
							onSendVoiceNote={handleSendVoiceNote}
							onScheduleSend={handleScheduleSend}
							onCreatePoll={handleCreatePoll}
							{...(runtime && !runtime.isPreview
								? { onPickAttachment: () => pickAndUploadAttachment(runtime.api) }
								: {})}
						/>
					</View>
				)
			}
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

			{chatState.loadingThread && !thread ? (
				<SkeletonList rows={4} />
			) : chatState.threadError && !thread ? (
				<View className="p-4">
					<ErrorStateView
						title="Could not load thread"
						message={chatState.threadError}
						onRetry={() => {
							if (session && messageId) void session.openThread(messageId)
						}}
					/>
				</View>
			) : (
				<FlashList
					ref={listRef}
					data={replies}
					keyExtractor={(item) => item.id}
					contentContainerStyle={{ padding: 16 }}
					ListHeaderComponent={
						parent ? (
							<View className="mb-3 pb-3 border-b" style={{ borderBottomColor: colors.border }}>
								<MessageBubble
									message={parent}
									messagesById={messagesById}
									channelName={labelName}
									channelKind={channel?.kind}
									isPinned={pinnedIds.has(parent.id)}
									isSaved={savedMessageIds.has(parent.id)}
									showThreadLink={false}
									onToggleReaction={(m, emoji) => void handleToggleReaction(m, emoji)}
									onOpenActions={(m) => setActionTarget(m)}
									onVotePoll={(pollId, optionIds) => void handleVotePoll(pollId, optionIds)}
									onClosePoll={(pollId) => void handleClosePoll(pollId)}
									onOpenRichLink={handleOpenRichLink}
									onJoinHuddle={(huddle) => void handleJoinHuddle(huddle)}
									onEndHuddle={(huddle) => void handleEndHuddle(huddle)}
								/>
							</View>
						) : null
					}
					renderItem={({ item }) => (
						<MessageBubble
							message={item}
							messagesById={messagesById}
							channelName={labelName}
							channelKind={channel?.kind}
							isPinned={pinnedIds.has(item.id)}
							isSaved={savedMessageIds.has(item.id)}
							showThreadLink={false}
							onToggleReaction={(m, emoji) => void handleToggleReaction(m, emoji)}
							onOpenActions={(m) => setActionTarget(m)}
							onVotePoll={(pollId, optionIds) => void handleVotePoll(pollId, optionIds)}
							onClosePoll={(pollId) => void handleClosePoll(pollId)}
							onOpenRichLink={handleOpenRichLink}
							onJoinHuddle={(huddle) => void handleJoinHuddle(huddle)}
							onEndHuddle={(huddle) => void handleEndHuddle(huddle)}
						/>
					)}
					ListEmptyComponent={
						<View className="py-6">
							<EmptyStateView
								icon={<MessageSquare size={20} color={colors.muted} />}
								title="No replies yet"
								description="Reply below or check Also send to channel to broadcast."
							/>
						</View>
					}
				/>
			)}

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
				onQuote={(message) => {
					setQuotingMessage(message)
				}}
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
			/>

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
		</Container>
	)
}
