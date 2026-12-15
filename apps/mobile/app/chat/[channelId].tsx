import type { ChatMessageDto, ChatPinnedMessageDto, WorkspaceEmojiDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	buildVoiceNoteMessagePayload,
	generateUuidV7,
	isHuddleAvailableForChannel,
	useSyncEngine,
	useSyncInvalidation
} from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
	ArrowLeft,
	Bookmark,
	CheckSquare,
	FileEdit,
	FileText,
	Hash,
	Headphones,
	MessageSquare,
	PenTool,
	Pin
} from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { ChannelCanvasSheet } from '../../src/components/chat/channel-canvas-sheet'
import { ChatComposer } from '../../src/components/chat/chat-composer'
import { MessageBubble, QUICK_REACTIONS } from '../../src/components/chat/message-bubble'
import type { VoiceNoteSubmission } from '../../src/components/chat/voice-note-recorder'
import { EmptyStateView, FlashList, ModalSheet } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileMeetingsStore } from '../../src/stores/meetings-store'

interface ChatRoomViewProps {
	readonly channelId: string
	readonly channelName: string
	readonly embedded?: boolean
	readonly autoStartVoice?: boolean
}

export function ChatRoomView({
	channelId,
	channelName,
	embedded = false,
	autoStartVoice = false
}: ChatRoomViewProps) {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()

	const quota = useMobileMeetingsStore((s) => s.quota)
	const loadQuota = useMobileMeetingsStore((s) => s.loadQuota)

	const [messages, setMessages] = useState<ChatMessageDto[]>([])
	const [workspaceEmojis, setWorkspaceEmojis] = useState<WorkspaceEmojiDto[]>([])
	const [pins, setPins] = useState<ChatPinnedMessageDto[]>([])
	const [pinsOpen, setPinsOpen] = useState(false)
	const [canvasOpen, setCanvasOpen] = useState(false)
	const [initialDraft, setInitialDraft] = useState('')
	const [actionTarget, setActionTarget] = useState<ChatMessageDto | null>(null)
	const [statusToast, setStatusToast] = useState<string | null>(null)

	const huddlesAllowed = isHuddleAvailableForChannel({
		quota,
		isPreview: runtime?.isPreview ?? true
	})

	const showNotice = (msg: string) => {
		setStatusToast(msg)
		setTimeout(() => setStatusToast((prev) => (prev === msg ? null : prev)), 2500)
	}

	const loadRoom = useCallback(() => {
		if (!runtime || runtime.isPreview || !channelId) return
		void runtime.api
			.listMessages(channelId)
			.then((list) => {
				setMessages(list)
				const maxSeq = list.reduce((m, item) => Math.max(m, item.channelSeq ?? 0), 0)
				if (maxSeq > 0) void runtime.api.markChannelRead(channelId, maxSeq).catch(() => {})
			})
			.catch(() => {})
		void runtime.api
			.listWorkspaceEmojis()
			.then(setWorkspaceEmojis)
			.catch(() => {})
		void runtime.api
			.listDrafts()
			.then((drafts) => {
				const found = drafts.find((d) => d.channelId === channelId && d.threadParentId === null)
				if (found) setInitialDraft(found.bodyText)
			})
			.catch(() => {})
	}, [channelId, runtime])

	useEffect(() => {
		loadRoom()
		if (runtime && !runtime.isPreview && quota === null) {
			void loadQuota(runtime.api)
		}
	}, [loadQuota, loadRoom, quota, runtime])

	useSyncInvalidation((c) => c.entity === 'chat_channel' && c.id === channelId, loadRoom)

	const reversedMessages = useMemo(() => [...messages].reverse(), [messages])

	async function handleSend(text: string) {
		if (!runtime || runtime.isPreview) {
			const now = new Date().toISOString()
			const localMsg: ChatMessageDto = {
				id: generateUuidV7(),
				workspaceId: engine.workspaceId,
				channelId,
				channelSeq: messages.length + 1,
				threadSeq: null,
				rev: messages.length + 1,
				threadParentId: null,
				broadcastToChannel: false,
				replyToMessageId: null,
				messageKind: 'text',
				metadata: null,
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				authorType: 'user',
				authorId: engine.currentUserId,
				authorDisplayName: 'Owner',
				body: text,
				bodyText: text,
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
			setMessages((prev) => [...prev, localMsg])
			return
		}
		const sent = await runtime.api.sendMessage(channelId, {
			body: text,
			bodyText: text
		})
		setMessages((prev) => [...prev, sent])
	}

	async function handleSendVoiceNote(clip: VoiceNoteSubmission) {
		const payload = buildVoiceNoteMessagePayload(clip)
		if (!runtime || runtime.isPreview) {
			const now = new Date().toISOString()
			const localMsg: ChatMessageDto = {
				id: generateUuidV7(),
				workspaceId: engine.workspaceId,
				channelId,
				channelSeq: messages.length + 1,
				threadSeq: null,
				rev: messages.length + 1,
				threadParentId: null,
				broadcastToChannel: false,
				replyToMessageId: null,
				messageKind: 'text',
				metadata: payload.metadata,
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				authorType: 'user',
				authorId: engine.currentUserId,
				authorDisplayName: 'Owner',
				body: payload.body,
				bodyText: payload.bodyText,
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
			setMessages((prev) => [...prev, localMsg])
			return
		}
		const sent = await runtime.api.sendMessage(channelId, {
			body: payload.body,
			bodyText: payload.bodyText
		})
		setMessages((prev) => [...prev, sent])
	}

	function handleSaveDraft(text: string) {
		if (!runtime || runtime.isPreview) return
		void runtime.api.upsertDraft(channelId, { bodyText: text }).catch(() => {})
	}

	async function handleScheduleSend(text: string, scheduledFor: string) {
		if (runtime && !runtime.isPreview) {
			await runtime.api.scheduleMessage(channelId, {
				bodyText: text,
				scheduledFor
			})
		}
		showNotice(`Scheduled for ${scheduledFor.slice(0, 16).replace('T', ' ')}`)
	}

	async function handleToggleReaction(message: ChatMessageDto, emoji: string) {
		if (runtime && !runtime.isPreview) {
			const existing = message.reactions.find((r) => r.emoji === emoji)
			const updated = existing?.reactedByMe
				? await runtime.api.removeReaction(message.id, emoji)
				: await runtime.api.addReaction(message.id, { emoji })
			setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
			return
		}

		setMessages((prev) =>
			prev.map((m) => {
				if (m.id !== message.id) return m
				const existing = m.reactions.find((r) => r.emoji === emoji)
				if (existing?.reactedByMe) {
					const nextCount = existing.count - 1
					return {
						...m,
						reactions:
							nextCount <= 0
								? m.reactions.filter((r) => r.emoji !== emoji)
								: m.reactions.map((r) =>
										r.emoji === emoji ? { ...r, count: nextCount, reactedByMe: false } : r
									)
					}
				}
				if (existing) {
					return {
						...m,
						reactions: m.reactions.map((r) =>
							r.emoji === emoji ? { ...r, count: r.count + 1, reactedByMe: true } : r
						)
					}
				}
				return {
					...m,
					reactions: [...m.reactions, { emoji, count: 1, reactedByMe: true, userIds: [engine.currentUserId] }]
				}
			})
		)
	}

	// message → task targets the single active project silently, or asks
	// when several exist — never the first project's blind fallback.
	const [taskProjectPick, setTaskProjectPick] = useState<ChatMessageDto | null>(null)

	async function createTaskInProject(message: ChatMessageDto, projectId: string) {
		const title = message.bodyText.slice(0, 120)
		const created = await engine.createTask({
			projectId,
			title,
			descriptionText: `Created from #${channelName}:\n\n${message.bodyText}`,
			priority: 2
		})
		setActionTarget(null)
		void hapticSuccess()
		router.push(`/task/${created.id}` as never)
	}

	async function handleCreateTaskFromMessage(message: ChatMessageDto) {
		const activeProjects = engine.collections.projects.toArray.filter((proj) => proj.archivedAt === null)
		if (activeProjects.length === 0) return
		if (activeProjects.length > 1) {
			setActionTarget(null)
			setTaskProjectPick(message)
			return
		}
		const only = activeProjects[0]
		if (!only) return
		await createTaskInProject(message, only.id)
	}

	async function handleSaveMessage(message: ChatMessageDto) {
		if (runtime && !runtime.isPreview) {
			await runtime.api.saveMessage({ messageId: message.id }).catch(() => {})
		}
		setActionTarget(null)
		showNotice('Saved for later')
	}

	async function handlePinMessage(message: ChatMessageDto) {
		if (runtime && !runtime.isPreview) {
			await runtime.api.pinMessage(message.id).catch(() => {})
		}
		setActionTarget(null)
		showNotice('Pinned to channel')
	}

	function openPins() {
		setPinsOpen(true)
		if (runtime && !runtime.isPreview) {
			void runtime.api
				.listPinnedMessages(channelId)
				.then(setPins)
				.catch(() => {})
		}
	}

	return (
		<Container
			scroll={false}
			padding="none"
			edges={embedded ? [] : ['bottom']}
			header={
				<View
					className="flex-row items-center justify-between px-4 pb-2.5 border-b"
					style={{
						paddingTop: embedded ? 10 : Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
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
						<Hash size={17} color={colors.accent} />
						<Text
							numberOfLines={1}
							className="text-base font-bold flex-1"
							style={{ color: colors.foreground }}
						>
							{channelName}
						</Text>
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
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Channel whiteboard"
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
							onPress={() => {
								if (!runtime) return
								void hapticSelection()
								if (runtime.isPreview) {
									const existing = engine.collections.docPages.toArray.find(
										(p) => p.pageKind === 'whiteboard'
									)
									if (existing) {
										router.push(`/doc/${existing.slug}` as never)
										return
									}
									void engine
										.createDocPage({
											title: `#${channelName} Board`,
											pageKind: 'whiteboard'
										})
										.then((created) => router.push(`/doc/${created.slug}` as never))
										.catch((err) => showNotice(err instanceof Error ? err.message : 'Unable to open board'))
									return
								}
								void runtime.api
									.ensureChannelWhiteboard(channelId, `#${channelName} Board`)
									.then((board) => router.push(`/doc/${board.slug}` as never))
									.catch((err) => showNotice(err instanceof Error ? err.message : 'Unable to open board'))
							}}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<PenTool size={16} color={colors.foreground} />
						</Pressable>
						{huddlesAllowed ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Start or join channel huddle"
								hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
								onPress={() => {
									if (!runtime) return
									void hapticSelection()
									void useMobileMeetingsStore
										.getState()
										.startOrJoinChannelHuddle(runtime.api, {
											channelId,
											title: `#${channelName} huddle`,
											audioOnly: true,
											isPreview: runtime.isPreview
										})
										.catch((err) => {
											showNotice(err instanceof Error ? err.message : 'Unable to start huddle')
										})
								}}
								className="h-10 w-10 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<Headphones size={16} color={colors.accent} />
							</Pressable>
						) : null}
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Pinned messages"
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
							onPress={() => {
								void hapticSelection()
								openPins()
							}}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<Pin size={16} color={colors.foreground} />
						</Pressable>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Drafts and scheduled"
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
							onPress={() => {
								void hapticSelection()
								router.push('/chat/drafts' as never)
							}}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<FileEdit size={16} color={colors.foreground} />
						</Pressable>
					</View>
				</View>
			}
			footer={
				<ChatComposer
					channelName={channelName}
					initialDraft={initialDraft}
					autoStartVoice={autoStartVoice}
					onTyping={() => engine.sendTyping(channelId)}
					onSaveDraft={handleSaveDraft}
					onSend={handleSend}
					onSendVoiceNote={handleSendVoiceNote}
					onScheduleSend={handleScheduleSend}
				/>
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

			<FlashList
				data={reversedMessages}
				inverted
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4"
				renderItem={({ item }) => (
					<MessageBubble
						message={item}
						channelName={channelName}
						workspaceEmojis={workspaceEmojis}
						onToggleReaction={(m, emoji) => void handleToggleReaction(m, emoji)}
						onOpenThread={(m) =>
							router.push(
								`/chat/thread/${m.id}?channelId=${channelId}&channelName=${encodeURIComponent(channelName)}` as never
							)
						}
						onOpenActions={(m) => setActionTarget(m)}
					/>
				)}
				ListEmptyComponent={
					<View className="py-12">
						<EmptyStateView
							icon={<MessageSquare size={22} color={colors.muted} />}
							title={`#${channelName}`}
							description="Start the conversation below — supports synced drafts, threads, reactions, and scheduled send."
						/>
					</View>
				}
			/>

			{/* Message Action + Reaction Sheet */}
			<ModalSheet
				visible={Boolean(actionTarget)}
				title="Message Actions"
				subtitle={actionTarget?.bodyText.slice(0, 60)}
				onClose={() => setActionTarget(null)}
			>
				{actionTarget ? (
					<View className="gap-3">
						<View className="flex-row flex-wrap gap-2">
							{QUICK_REACTIONS.map((emoji) => (
								<Pressable
									key={emoji}
									accessibilityRole="button"
									accessibilityLabel={`React with ${emoji}`}
									onPress={() => {
										void handleToggleReaction(actionTarget, emoji)
										setActionTarget(null)
									}}
									className="h-11 w-11 rounded-2xl items-center justify-center border"
									style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
								>
									<Text className="text-lg">{emoji}</Text>
								</Pressable>
							))}
							{workspaceEmojis.slice(0, 4).map((custom) => (
								<Pressable
									key={custom.id}
									accessibilityRole="button"
									onPress={() => {
										void handleToggleReaction(actionTarget, `:${custom.shortcode}:`)
										setActionTarget(null)
									}}
									className="h-11 px-3 rounded-2xl items-center justify-center border"
									style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
								>
									<Text className="text-xs font-mono" style={{ color: colors.foreground }}>
										:{custom.shortcode}:
									</Text>
								</Pressable>
							))}
						</View>

						<Pressable
							accessibilityRole="button"
							onPress={() => {
								const msg = actionTarget
								setActionTarget(null)
								router.push(
									`/chat/thread/${msg.id}?channelId=${channelId}&channelName=${encodeURIComponent(channelName)}` as never
								)
							}}
							className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<MessageSquare size={17} color={colors.foreground} />
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								Reply in Thread
							</Text>
						</Pressable>

						<Pressable
							accessibilityRole="button"
							onPress={() => void handleCreateTaskFromMessage(actionTarget)}
							className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<CheckSquare size={17} color={colors.accent} />
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								Create Task from Message
							</Text>
						</Pressable>

						<Pressable
							accessibilityRole="button"
							onPress={() => void handleSaveMessage(actionTarget)}
							className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Bookmark size={17} color={colors.foreground} />
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								Save for Later
							</Text>
						</Pressable>

						<Pressable
							accessibilityRole="button"
							onPress={() => void handlePinMessage(actionTarget)}
							className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Pin size={17} color={colors.foreground} />
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								Pin to #{channelName}
							</Text>
						</Pressable>
					</View>
				) : null}
			</ModalSheet>

			<ModalSheet
				visible={taskProjectPick !== null}
				title={t('mobile.tasks.pick-project.title')}
				onClose={() => setTaskProjectPick(null)}
			>
				<View className="gap-2">
					{engine.collections.projects.toArray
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

			<ModalSheet visible={pinsOpen} title={`Pinned in #${channelName}`} onClose={() => setPinsOpen(false)}>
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
								className="rounded-2xl p-3.5 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-sm" style={{ color: colors.foreground }}>
									{p.bodyText}
								</Text>
							</View>
						))}
					</View>
				)}
			</ModalSheet>

			<ChannelCanvasSheet
				visible={canvasOpen}
				channelId={channelId}
				channelName={channelName}
				onClose={() => setCanvasOpen(false)}
			/>
		</Container>
	)
}

export default function ChatChannelScreen() {
	const { channelId, name, recordVoice } = useLocalSearchParams<{
		channelId: string
		name?: string
		recordVoice?: string
	}>()
	return (
		<ChatRoomView
			channelId={channelId ?? ''}
			channelName={name ?? 'general'}
			autoStartVoice={recordVoice === '1'}
		/>
	)
}
