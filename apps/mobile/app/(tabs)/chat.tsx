import type { ChatChannelDto, ChatThreadSummaryDto } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { generateUuidV7, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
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
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { CountBadge, EmptyStateView, ModalSheet, Pill, UserAvatar } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { useMobileAvailabilityStore } from '../../src/stores/availability-store'
import { ChatRoomView } from '../chat/[channelId]'

function makePreviewChannel(workspaceId: string, userId: string): ChatChannelDto {
	const now = new Date().toISOString()
	return {
		id: '0190a0b1-0000-7000-8000-000000000501',
		workspaceId,
		kind: 'public',
		name: 'general',
		topic: 'General workspace updates',
		archivedAt: null,
		createdBy: userId,
		lastMsgSeq: 1,
		lastRev: 1,
		unreadCount: 0,
		hasUnread: false,
		mentionCount: 0,
		lastReadSeq: 1,
		isMember: true,
		memberCount: 2,
		muted: false,
		version: 1,
		createdAt: now,
		updatedAt: now
	}
}

export default function ChatTabScreen() {
	const router = useRouter()
	const { recordVoice } = useLocalSearchParams<{ recordVoice?: string }>()
	const { runtime } = useMobileRuntime()
	const engine = useSyncEngine()
	const colors = useHuriroColors()
	const { width } = useWindowDimensions()
	const isTablet = width >= 768
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const [channels, setChannels] = useState<ChatChannelDto[]>(() => [
		makePreviewChannel(engine.workspaceId, engine.currentUserId)
	])
	const [selectedChannelId, setSelectedChannelId] = useState('0190a0b1-0000-7000-8000-000000000501')
	const [threads, setThreads] = useState<ChatThreadSummaryDto[]>([])
	const [threadsOpen, setThreadsOpen] = useState(false)
	const [unreadsCollapsed, setUnreadsCollapsed] = useState(false)
	const [channelsCollapsed, setChannelsCollapsed] = useState(false)
	const [dmsCollapsed, setDmsCollapsed] = useState(false)
	const [createOpen, setCreateOpen] = useState(false)
	const [newName, setNewName] = useState('')
	const [newKind, setNewKind] = useState<'public' | 'private'>('public')
	const [creating, setCreating] = useState(false)

	const loadChannels = useCallback(() => {
		if (!runtime || runtime.isPreview) return
		void runtime.api
			.listChannels()
			.then((list) => {
				if (list.length > 0) {
					setChannels(list)
					setSelectedChannelId((prev) => (list.some((c) => c.id === prev) ? prev : (list[0]?.id ?? prev)))
				}
			})
			.catch(() => {})
		void runtime.api
			.listThreads()
			.then(setThreads)
			.catch(() => {})
	}, [runtime])

	useEffect(() => {
		loadChannels()
	}, [loadChannels])

	useEffect(() => {
		if (recordVoice === '1' && !isTablet && channels[0]) {
			router.push(
				`/chat/${channels[0].id}?name=${encodeURIComponent(channels[0].name ?? 'general')}&recordVoice=1` as never
			)
		}
	}, [channels, isTablet, recordVoice, router])

	useSyncInvalidation((change) => change.entity === 'chat_channel', loadChannels)

	const unreadChannels = useMemo(() => channels.filter((c) => c.unreadCount > 0 || c.hasUnread), [channels])
	const regularChannels = useMemo(
		() => channels.filter((c) => c.kind !== 'dm' && c.archivedAt === null),
		[channels]
	)
	const dmChannels = useMemo(
		() => channels.filter((c) => c.kind === 'dm' && c.archivedAt === null),
		[channels]
	)
	const unreadThreadReplies = useMemo(
		() => threads.reduce((sum, item) => sum + item.unreadReplyCount, 0),
		[threads]
	)

	function openChannel(channel: ChatChannelDto) {
		void hapticSelection()
		if (isTablet) {
			setSelectedChannelId(channel.id)
		} else {
			router.push(`/chat/${channel.id}?name=${encodeURIComponent(channel.name ?? 'general')}` as never)
		}
	}

	async function handleCreateChannel() {
		const slug = newName
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9-_]+/g, '-')
			.replace(/^-+|-+$/g, '')
		if (!slug || creating) return
		setCreating(true)
		try {
			let created: ChatChannelDto
			if (runtime && !runtime.isPreview) {
				created = await runtime.api.createChannel({ name: slug, kind: newKind })
			} else {
				const now = new Date().toISOString()
				created = {
					...makePreviewChannel(engine.workspaceId, engine.currentUserId),
					id: generateUuidV7(),
					name: slug,
					kind: newKind,
					createdAt: now,
					updatedAt: now
				}
			}
			setChannels((prev) => [...prev, created])
			setNewName('')
			setCreateOpen(false)
			void hapticSuccess()
			openChannel(created)
		} finally {
			setCreating(false)
		}
	}

	const jumpList = (
		<Container
			scroll
			padding="md"
			gap={14}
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
								label="Meetings"
								icon={<Video size={12} color={colors.accent} />}
								onPress={() => router.push('/meetings' as never)}
							/>
						</ScrollView>

						<Pressable
							accessibilityRole="button"
							accessibilityLabel="New channel"
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
							onPress={() => {
								void hapticSelection()
								setCreateOpen(true)
							}}
							className="h-9 w-9 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.accent }}
						>
							<Plus size={16} color={colors.accentForeground} />
						</Pressable>
					</View>
				</View>
			}
		>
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
							<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.accent }}>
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
										<Hash size={15} color={colors.accent} />
										<Text
											numberOfLines={1}
											className="text-sm font-bold flex-1"
											style={{ color: colors.foreground }}
										>
											{ch.name ?? 'direct'}
										</Text>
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

				{!channelsCollapsed
					? regularChannels.map((ch) => {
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
											<Text
												numberOfLines={1}
												className={ch.hasUnread ? 'text-sm font-bold' : 'text-sm font-medium'}
												style={{ color: colors.foreground }}
											>
												{ch.name ?? 'general'}
											</Text>
											{ch.topic ? (
												<Text numberOfLines={1} className="text-[11px]" style={{ color: colors.muted }}>
													{ch.topic}
												</Text>
											) : null}
										</View>
									</View>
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
								</Pressable>
							)
						})
					: null}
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
							Tap any teammate avatar across Huriro to start a DM.
						</Text>
					) : (
						dmChannels.map((dm) => {
							const active = isTablet && dm.id === selectedChannelId
							const peerId = dm.members?.find(
								(member) => member.principalId !== engine.currentUserId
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
										<UserAvatar name={dm.name ?? 'DM'} size={28} availability={peerAvailability} />
										<Text
											numberOfLines={1}
											className="text-sm font-medium flex-1"
											style={{ color: colors.foreground }}
										>
											{dm.name ?? 'Direct Message'}
										</Text>
									</View>
									{dm.unreadCount > 0 ? <CountBadge count={dm.unreadCount} /> : null}
								</Pressable>
							)
						})
					)
				) : null}
			</View>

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
						{threads.map((item) => (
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
							</Pressable>
						))}
					</View>
				)}
			</ModalSheet>

			{/* New Channel Sheet */}
			<ModalSheet visible={createOpen} title="Create Channel" onClose={() => setCreateOpen(false)}>
				<View className="gap-3.5">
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
					<Pressable
						accessibilityRole="button"
						disabled={!newName.trim() || creating}
						onPress={() => void handleCreateChannel()}
						className="rounded-2xl py-3.5 min-h-11 items-center justify-center"
						style={{ backgroundColor: newName.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							Create Channel
						</Text>
					</Pressable>
				</View>
			</ModalSheet>
		</Container>
	)

	if (isTablet) {
		const selectedChannel = channels.find((c) => c.id === selectedChannelId) ?? channels[0]
		return (
			<View className="flex-1 flex-row" style={{ backgroundColor: colors.background }}>
				<View className="w-[330px] border-e" style={{ borderEndColor: colors.border }}>
					{jumpList}
				</View>
				<View className="flex-1">
					{selectedChannel ? (
						<ChatRoomView
							channelId={selectedChannel.id}
							channelName={selectedChannel.name ?? 'general'}
							embedded
							autoStartVoice={recordVoice === '1'}
						/>
					) : null}
				</View>
			</View>
		)
	}

	return jumpList
}
