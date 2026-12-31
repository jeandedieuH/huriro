import type { ChatChannelDto, ChatThreadSummaryDto } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { formatChatChannelLabel, partitionChatChannels } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
	BellOff,
	Bookmark,
	ChevronDown,
	ChevronRight,
	FileEdit,
	Hash,
	Lock,
	MessageSquare,
	Plus,
	Video
} from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import {
	CountBadge,
	EmptyStateView,
	ErrorStateView,
	ModalSheet,
	Pill,
	SkeletonList,
	UserAvatar
} from '../../src/components/ui'
import type { MobileWorkspaceMemberSummary } from '../../src/lib/api-client'
import { useMobileChatState } from '../../src/lib/chat-hooks'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../src/stores/availability-store'
import { ChatRoomView } from '../chat/[channelId]'

export default function ChatTabScreen() {
	const router = useRouter()
	const { recordVoice } = useLocalSearchParams<{ recordVoice?: string }>()
	const { runtime } = useMobileRuntime()
	const chatState = useMobileChatState()
	const session = runtime?.chat ?? null
	const colors = useHuriroColors()
	const { width } = useWindowDimensions()
	const isTablet = width >= 768
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)
	const currentUserId = session?.currentUserIdValue ?? runtime?.engine.currentUserId ?? ''

	const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null)
	const [threadsOpen, setThreadsOpen] = useState(false)
	const [unreadsCollapsed, setUnreadsCollapsed] = useState(false)
	const [channelsCollapsed, setChannelsCollapsed] = useState(false)
	const [dmsCollapsed, setDmsCollapsed] = useState(false)
	const [createOpen, setCreateOpen] = useState(false)
	const [newName, setNewName] = useState('')
	const [newTopic, setNewTopic] = useState('')
	const [newKind, setNewKind] = useState<'public' | 'private'>('public')
	const [createMemberIds, setCreateMemberIds] = useState<string[]>([])
	const [creating, setCreating] = useState(false)
	const [createError, setCreateError] = useState<string | null>(null)
	const [dmOpen, setDmOpen] = useState(false)
	const [dmMemberIds, setDmMemberIds] = useState<string[]>([])
	const [dmCreating, setDmCreating] = useState(false)
	const [dmError, setDmError] = useState<string | null>(null)
	const [members, setMembers] = useState<MobileWorkspaceMemberSummary[]>([])
	const voiceNavigationStartedRef = useRef(false)

	// Hydrate session lists if the realtime bridge hasn't already.
	useEffect(() => {
		if (!session) return
		const state = session.getState()
		if (!state.channelsLoaded && !state.loading) void session.loadChannels()
		if (!state.metadataLoaded) void session.loadChatV2Metadata()
		if (!state.threadsLoaded) void session.loadSubscribedThreads()
	}, [session])

	useEffect(() => {
		if (!runtime) return
		let cancelled = false
		void runtime.api
			.listMembers()
			.then((list) => {
				if (!cancelled) setMembers(list)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	const channels = chatState.channels
	const threads = chatState.subscribedThreads

	useEffect(() => {
		if (recordVoice !== '1') {
			voiceNavigationStartedRef.current = false
			return
		}
		if (isTablet || !channels[0] || voiceNavigationStartedRef.current) return
		voiceNavigationStartedRef.current = true
		const first = channels[0]
		router.push(
			`/chat/${first.id}?name=${encodeURIComponent(formatChatChannelLabel(first, currentUserId))}&recordVoice=1` as never
		)
	}, [channels, currentUserId, isTablet, recordVoice, router])

	// Keep tablet selection valid as channels load/change.
	useEffect(() => {
		if (!isTablet) return
		setSelectedChannelId((prev) => {
			if (prev && channels.some((c) => c.id === prev)) return prev
			return channels[0]?.id ?? null
		})
	}, [channels, isTablet])

	const refreshAll = useCallback(async () => {
		if (!session) return
		await Promise.all([session.loadChannels(), session.loadChatV2Metadata(), session.loadSubscribedThreads()])
	}, [session])

	const {
		unread: unreadChannels,
		regular: regularChannels,
		dms: dmChannels
	} = useMemo(() => partitionChatChannels(channels), [channels])
	const unreadThreadReplies = useMemo(
		() => threads.reduce((sum, item) => sum + item.unreadReplyCount, 0),
		[threads]
	)

	const loading = chatState.loading && !chatState.channelsLoaded

	function openChannel(channel: ChatChannelDto) {
		void hapticSelection()
		if (isTablet) {
			setSelectedChannelId(channel.id)
		} else {
			const label = formatChatChannelLabel(channel, currentUserId)
			router.push(`/chat/${channel.id}?name=${encodeURIComponent(label)}` as never)
		}
	}

	function toggleMemberSelection(
		userId: string,
		selected: readonly string[],
		setSelected: (next: string[]) => void,
		max = 200
	) {
		if (selected.includes(userId)) {
			setSelected(selected.filter((id) => id !== userId))
		} else if (selected.length < max) {
			setSelected([...selected, userId])
		}
	}

	async function handleCreateChannel() {
		const slug = newName
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9-_]+/g, '-')
			.replace(/^-+|-+$/g, '')
		if (!slug || creating || !session) return
		setCreating(true)
		setCreateError(null)
		try {
			const created = await session.createChannel({
				name: slug,
				kind: newKind,
				...(newTopic.trim() ? { topic: newTopic.trim() } : {}),
				...(createMemberIds.length > 0 ? { memberIds: createMemberIds } : {})
			})
			setNewName('')
			setNewTopic('')
			setCreateMemberIds([])
			setNewKind('public')
			setCreateOpen(false)
			void hapticSuccess()
			openChannel(created)
		} catch (err) {
			setCreateError(err instanceof Error && err.message ? err.message : 'Unable to create channel')
		} finally {
			setCreating(false)
		}
	}

	async function handleCreateDm() {
		if (dmMemberIds.length === 0 || dmCreating || !session) return
		setDmCreating(true)
		setDmError(null)
		try {
			const dm = await session.createDm({ memberIds: dmMemberIds })
			setDmMemberIds([])
			setDmOpen(false)
			void hapticSuccess()
			openChannel(dm)
		} catch (err) {
			setDmError(err instanceof Error && err.message ? err.message : 'Unable to start direct message')
		} finally {
			setDmCreating(false)
		}
	}

	const jumpList = (
		<Container
			scroll
			padding="md"
			gap={14}
			onRefresh={refreshAll}
			header={
				<View className="px-4 pt-2.5 pb-2 gap-2.5 border-b" style={{ borderBottomColor: colors.border }}>
					<View className="flex-row items-center justify-between gap-2">
						<ScrollView
							horizontal
							showsHorizontalScrollIndicator={false}
							contentContainerClassName="gap-2 items-center"
						>
							<Pill
								label="Threads"
								icon={<MessageSquare size={12} color={colors.foreground} />}
								trailingIcon={
									unreadThreadReplies > 0 ? <CountBadge count={unreadThreadReplies} /> : undefined
								}
								onPress={() => setThreadsOpen(true)}
							/>
							<Pill
								label={t('chat.saved.filter')}
								icon={<Bookmark size={12} color={colors.foreground} />}
								onPress={() => router.push('/chat/later' as never)}
							/>
							<Pill
								label="Drafts"
								icon={<FileEdit size={12} color={colors.foreground} />}
								onPress={() => router.push('/chat/drafts' as never)}
							/>
							<Pill
								label="Groups"
								icon={<MessageSquare size={12} color={colors.foreground} />}
								onPress={() => router.push('/chat/groups' as never)}
							/>
							<Pill
								label="Meetings"
								icon={<Video size={12} color={colors.accent} />}
								onPress={() => router.push('/meetings' as never)}
							/>
						</ScrollView>

						<View className="flex-row items-center gap-1.5">
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="New direct message"
								hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
								onPress={() => {
									void hapticSelection()
									setDmError(null)
									setDmOpen(true)
								}}
								className="h-9 w-9 rounded-full items-center justify-center border"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<MessageSquare size={15} color={colors.foreground} />
							</Pressable>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="New channel"
								hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
								onPress={() => {
									void hapticSelection()
									setCreateError(null)
									setCreateOpen(true)
								}}
								className="h-9 w-9 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.accent }}
							>
								<Plus size={16} color={colors.accentForeground} />
							</Pressable>
						</View>
					</View>
				</View>
			}
		>
			{loading ? (
				<SkeletonList rows={4} />
			) : chatState.error && channels.length === 0 ? (
				<ErrorStateView
					title="Could not load chat"
					message={chatState.error}
					onRetry={() => void refreshAll()}
				/>
			) : chatState.channelsLoaded && channels.length === 0 ? (
				<EmptyStateView
					icon={<MessageSquare size={22} color={colors.muted} />}
					title="No channels yet"
					description="Create a channel or start a direct message to begin the conversation."
					actionLabel="Create channel"
					onAction={() => setCreateOpen(true)}
				/>
			) : (
				<>
					{/* Collapsible Unreads & Mentions Strip */}
					{unreadChannels.length > 0 ? (
						<View className="gap-2">
							<Pressable
								accessibilityRole="button"
								onPress={() => setUnreadsCollapsed((p) => !p)}
								className="flex-row items-center justify-between px-1 py-1"
							>
								<View className="flex-row items-center gap-1.5">
									{unreadsCollapsed ? (
										<ChevronRight size={14} color={colors.accent} />
									) : (
										<ChevronDown size={14} color={colors.accent} />
									)}
									<Text
										className="text-xs font-bold uppercase tracking-wider"
										style={{ color: colors.accent }}
									>
										Unreads & Mentions ({unreadChannels.length})
									</Text>
								</View>
							</Pressable>

							{!unreadsCollapsed
								? unreadChannels.map((ch) => (
										<Pressable
											key={`unread-${ch.id}`}
											accessibilityRole="button"
											onPress={() => openChannel(ch)}
											className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 min-h-12 border"
											style={{
												backgroundColor: `${colors.accent}0e`,
												borderColor: `${colors.accent}40`
											}}
										>
											<View className="flex-row items-center gap-2.5 flex-1">
												{ch.kind === 'dm' ? (
													<MessageSquare size={15} color={colors.accent} />
												) : ch.kind === 'private' ? (
													<Lock size={15} color={colors.accent} />
												) : (
													<Hash size={15} color={colors.accent} />
												)}
												<Text
													numberOfLines={1}
													className="text-sm font-bold flex-1"
													style={{ color: colors.foreground }}
												>
													{formatChatChannelLabel(ch, currentUserId)}
												</Text>
												{ch.mentionCount > 0 ? (
													<Text className="text-[10px] font-semibold" style={{ color: colors.accent }}>
														@{ch.mentionCount}
													</Text>
												) : null}
											</View>
											<CountBadge count={ch.unreadCount || 1} />
										</Pressable>
									))
								: null}
						</View>
					) : null}

					{/* Channels Section */}
					<View className="gap-1.5">
						<Pressable
							accessibilityRole="button"
							onPress={() => setChannelsCollapsed((p) => !p)}
							className="flex-row items-center justify-between px-1 py-1"
						>
							<View className="flex-row items-center gap-1.5">
								{channelsCollapsed ? (
									<ChevronRight size={14} color={colors.muted} />
								) : (
									<ChevronDown size={14} color={colors.muted} />
								)}
								<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
									Channels ({regularChannels.length})
								</Text>
							</View>
						</Pressable>

						{!channelsCollapsed ? (
							regularChannels.length === 0 ? (
								<Text className="text-xs px-2 py-2" style={{ color: colors.muted }}>
									No channels yet — tap + to create the first one.
								</Text>
							) : (
								regularChannels.map((ch) => {
									const active = isTablet && ch.id === selectedChannelId
									return (
										<Pressable
											key={ch.id}
											accessibilityRole="button"
											accessibilityLabel={ch.name ?? 'channel'}
											onPress={() => openChannel(ch)}
											className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 min-h-12"
											style={{
												backgroundColor: active ? `${colors.accent}14` : colors.surface,
												borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
												borderColor: active ? colors.accent : colors.border
											}}
										>
											<View className="flex-row items-center gap-2.5 flex-1">
												{ch.kind === 'private' ? (
													<Lock size={15} color={active ? colors.accent : colors.muted} />
												) : (
													<Hash size={15} color={active ? colors.accent : colors.muted} />
												)}
												<View className="flex-1">
													<View className="flex-row items-center gap-1.5">
														<Text
															numberOfLines={1}
															className={ch.hasUnread ? 'text-sm font-bold' : 'text-sm font-medium'}
															style={{ color: colors.foreground }}
														>
															{ch.name ?? 'channel'}
														</Text>
														{ch.muted ? <BellOff size={11} color={colors.muted} /> : null}
													</View>
													{ch.topic ? (
														<Text numberOfLines={1} className="text-[11px]" style={{ color: colors.muted }}>
															{ch.topic}
														</Text>
													) : null}
												</View>
											</View>
											<View className="flex-row items-center gap-2">
												{ch.mentionCount > 0 ? (
													<Text className="text-[10px] font-semibold" style={{ color: colors.accent }}>
														@{ch.mentionCount}
													</Text>
												) : null}
												{ch.unreadCount > 0 ? (
													<CountBadge count={ch.unreadCount} />
												) : (
													<Text
														className="text-[11px] font-mono"
														style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
													>
														{ch.memberCount}
													</Text>
												)}
											</View>
										</Pressable>
									)
								})
							)
						) : null}
					</View>

					{/* Direct Messages Section */}
					<View className="gap-1.5 pb-20">
						<Pressable
							accessibilityRole="button"
							onPress={() => setDmsCollapsed((p) => !p)}
							className="flex-row items-center justify-between px-1 py-1"
						>
							<View className="flex-row items-center gap-1.5">
								{dmsCollapsed ? (
									<ChevronRight size={14} color={colors.muted} />
								) : (
									<ChevronDown size={14} color={colors.muted} />
								)}
								<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
									Direct Messages ({dmChannels.length})
								</Text>
							</View>
						</Pressable>

						{!dmsCollapsed ? (
							dmChannels.length === 0 ? (
								<Text className="text-xs px-2 py-2" style={{ color: colors.muted }}>
									Tap the message button above or any teammate avatar to start a DM.
								</Text>
							) : (
								dmChannels.map((dm) => {
									const active = isTablet && dm.id === selectedChannelId
									const peerId = dm.members?.find(
										(member) => member.principalId !== currentUserId
									)?.principalId
									const peerProfile = peerId ? byUser[peerId] : undefined
									const peerAvailability = peerProfile
										? resolveEffectiveAvailability({
												profile: peerProfile,
												windows: peerProfile.windows,
												livePresence: peerId ? (livePresence[peerId]?.status ?? 'offline') : 'offline',
												nowUtcIso: new Date().toISOString()
											}).state
										: undefined
									const label = formatChatChannelLabel(dm, currentUserId)
									return (
										<Pressable
											key={dm.id}
											accessibilityRole="button"
											onPress={() => openChannel(dm)}
											className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 min-h-12"
											style={{
												backgroundColor: active ? `${colors.accent}14` : colors.surface,
												borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
												borderColor: active ? colors.accent : colors.border
											}}
										>
											<View className="flex-row items-center gap-2.5 flex-1">
												<UserAvatar
													name={label}
													userId={peerId}
													avatarUrl={peerProfile?.avatarUrl}
													size={28}
													availability={peerAvailability}
												/>
												<Text
													numberOfLines={1}
													className={
														dm.hasUnread ? 'text-sm font-semibold flex-1' : 'text-sm font-medium flex-1'
													}
													style={{ color: colors.foreground }}
												>
													{label}
												</Text>
											</View>
											<View className="flex-row items-center gap-2">
												{dm.mentionCount > 0 ? (
													<Text className="text-[10px] font-semibold" style={{ color: colors.accent }}>
														@{dm.mentionCount}
													</Text>
												) : null}
												{dm.unreadCount > 0 ? <CountBadge count={dm.unreadCount} /> : null}
											</View>
										</Pressable>
									)
								})
							)
						) : null}
					</View>
				</>
			)}

			{/* Threads Modal Sheet */}
			<ModalSheet
				visible={threadsOpen}
				title="Subscribed Threads"
				subtitle="Recent conversations"
				onClose={() => setThreadsOpen(false)}
			>
				{threads.length === 0 ? (
					<EmptyStateView
						icon={<MessageSquare size={20} color={colors.muted} />}
						title="No active threads"
						description="Reply in a thread on any message to track conversations here."
					/>
				) : (
					<View className="gap-2">
						{threads.map((item: ChatThreadSummaryDto) => (
							<Pressable
								key={item.parentMessage.id}
								accessibilityRole="button"
								onPress={() => {
									setThreadsOpen(false)
									router.push(
										`/chat/thread/${item.parentMessage.id}?channelId=${item.channelId}&channelName=${encodeURIComponent(item.channelName ?? 'channel')}` as never
									)
								}}
								className="rounded-2xl p-3.5 gap-1 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<View className="flex-row items-center justify-between">
									<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
										#{item.channelName ?? 'dm'}
									</Text>
									{item.unreadReplyCount > 0 ? <CountBadge count={item.unreadReplyCount} /> : null}
								</View>
								<Text numberOfLines={2} className="text-sm font-medium" style={{ color: colors.foreground }}>
									{item.parentMessage.bodyText}
								</Text>
								<Text className="text-[11px]" style={{ color: colors.muted }}>
									{item.parentMessage.replyCount} {item.parentMessage.replyCount === 1 ? 'reply' : 'replies'}
									{item.latestReplies.length > 0
										? ` · ${item.latestReplies[item.latestReplies.length - 1]?.bodyText.slice(0, 60) ?? ''}`
										: ''}
								</Text>
							</Pressable>
						))}
					</View>
				)}
			</ModalSheet>

			{/* New Channel Sheet */}
			<ModalSheet
				visible={createOpen}
				title="Create Channel"
				subtitle="Public or private conversation"
				onClose={() => setCreateOpen(false)}
			>
				<View className="gap-3.5">
					{createError ? (
						<View
							className="rounded-xl px-3 py-2 border"
							style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
						>
							<Text className="text-xs" style={{ color: colors.danger }}>
								{createError}
							</Text>
						</View>
					) : null}
					<View className="flex-row gap-2">
						<Pill label="Public #" active={newKind === 'public'} onPress={() => setNewKind('public')} />
						<Pill label="Private 🔒" active={newKind === 'private'} onPress={() => setNewKind('private')} />
					</View>
					<TextInput
						value={newName}
						onChangeText={setNewName}
						placeholder="channel-name"
						placeholderTextColor={colors.inkTertiary}
						autoCapitalize="none"
						className="text-sm px-3.5 py-3 rounded-2xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<TextInput
						value={newTopic}
						onChangeText={setNewTopic}
						placeholder="Topic (optional)"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-3 rounded-2xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					{members.length > 0 ? (
						<View className="gap-1.5">
							<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
								Add members ({createMemberIds.length})
							</Text>
							{members.map((member) => {
								const selected = createMemberIds.includes(member.userId)
								return (
									<Pressable
										key={member.userId}
										accessibilityRole="checkbox"
										accessibilityState={{ checked: selected }}
										onPress={() => toggleMemberSelection(member.userId, createMemberIds, setCreateMemberIds)}
										className="flex-row items-center justify-between rounded-2xl px-3.5 py-2.5 min-h-11 border"
										style={{
											backgroundColor: selected ? `${colors.accent}12` : colors.surfaceSecondary,
											borderColor: selected ? colors.accent : colors.border
										}}
									>
										<Text className="text-sm" style={{ color: colors.foreground }}>
											{member.displayName}
										</Text>
										<Text className="text-[11px]" style={{ color: colors.muted }}>
											{member.email}
										</Text>
									</Pressable>
								)
							})}
						</View>
					) : null}
					<Pressable
						accessibilityRole="button"
						disabled={!newName.trim() || creating}
						onPress={() => void handleCreateChannel()}
						className="rounded-2xl py-3.5 min-h-11 items-center justify-center"
						style={{ backgroundColor: newName.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{creating ? 'Creating…' : 'Create Channel'}
						</Text>
					</Pressable>
				</View>
			</ModalSheet>

			{/* New DM Sheet */}
			<ModalSheet
				visible={dmOpen}
				title="Start Direct Message"
				subtitle="Select up to 7 workspace members"
				onClose={() => setDmOpen(false)}
			>
				<View className="gap-2.5">
					{dmError ? (
						<View
							className="rounded-xl px-3 py-2 border"
							style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
						>
							<Text className="text-xs" style={{ color: colors.danger }}>
								{dmError}
							</Text>
						</View>
					) : null}
					{members.filter((m) => m.userId !== currentUserId).length === 0 ? (
						<Text className="text-xs" style={{ color: colors.muted }}>
							No other workspace members found.
						</Text>
					) : (
						members
							.filter((m) => m.userId !== currentUserId)
							.map((member) => {
								const selected = dmMemberIds.includes(member.userId)
								return (
									<Pressable
										key={member.userId}
										accessibilityRole="checkbox"
										accessibilityState={{ checked: selected }}
										onPress={() => toggleMemberSelection(member.userId, dmMemberIds, setDmMemberIds, 7)}
										className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
										style={{
											backgroundColor: selected ? `${colors.accent}12` : colors.surfaceSecondary,
											borderColor: selected ? colors.accent : colors.border
										}}
									>
										<View className="flex-1">
											<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
												{member.displayName}
											</Text>
											<Text className="text-[11px]" style={{ color: colors.muted }}>
												{member.email}
											</Text>
										</View>
										{selected ? (
											<Text className="text-[11px] font-semibold" style={{ color: colors.accent }}>
												Selected
											</Text>
										) : null}
									</Pressable>
								)
							})
					)}
					<Pressable
						accessibilityRole="button"
						disabled={dmMemberIds.length === 0 || dmCreating}
						onPress={() => void handleCreateDm()}
						className="rounded-2xl py-3.5 min-h-11 items-center justify-center"
						style={{ backgroundColor: dmMemberIds.length > 0 ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{dmCreating ? 'Opening…' : 'Open conversation'}
						</Text>
					</Pressable>
				</View>
			</ModalSheet>
		</Container>
	)

	if (isTablet) {
		const selectedChannel = channels.find((c) => c.id === selectedChannelId) ?? channels[0]
		const selectedName = selectedChannel ? formatChatChannelLabel(selectedChannel, currentUserId) : 'general'
		return (
			<View className="flex-1 flex-row" style={{ backgroundColor: colors.background }}>
				<View className="w-[330px] border-e" style={{ borderEndColor: colors.border }}>
					{jumpList}
				</View>
				<View className="flex-1">
					{selectedChannel ? (
						<ChatRoomView
							key={selectedChannel.id}
							channelId={selectedChannel.id}
							channelName={selectedName}
							embedded
							autoStartVoice={recordVoice === '1'}
						/>
					) : (
						<View className="flex-1 items-center justify-center p-8">
							<EmptyStateView
								icon={<MessageSquare size={22} color={colors.muted} />}
								title="No channel selected"
								description="Create a channel or direct message to start chatting."
							/>
						</View>
					)}
				</View>
			</View>
		)
	}

	return jumpList
}
