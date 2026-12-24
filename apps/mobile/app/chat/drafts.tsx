import type { ChatDraftDto, ChatScheduledMessageDto } from '@huriro/contracts'
import { buildChatDraftRoute, formatChatChannelLabel, formatChatTimestamp } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { ArrowLeft, CalendarClock, FileEdit, Trash2, X } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { EmptyStateView, ErrorStateView, FlashList, Pill, SkeletonList } from '../../src/components/ui'
import { useMobileChatState } from '../../src/lib/chat-hooks'
import { hapticLight, hapticSelection } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

export default function ChatDraftsScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const chatState = useMobileChatState()
	const session = runtime?.chat ?? null

	const [tab, setTab] = useState<'drafts' | 'scheduled'>('drafts')
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		if (!session) {
			setLoading(false)
			return
		}
		let cancelled = false
		setLoading(true)
		void session.loadChatV2Metadata().finally(() => {
			if (!cancelled) setLoading(false)
		})
		return () => {
			cancelled = true
		}
	}, [session])

	const drafts = chatState.drafts
	const scheduled = chatState.scheduledMessages

	function channelLabel(channelId: string): string {
		const channel = chatState.channels.find((c) => c.id === channelId)
		return channel ? formatChatChannelLabel(channel, session?.currentUserIdValue ?? '') : 'channel'
	}

	async function handleDeleteDraft(id: string) {
		void hapticLight()
		if (!session) return
		setError(null)
		try {
			await session.discardDraft(id)
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Unable to discard draft')
		}
	}

	async function handleCancelScheduled(item: ChatScheduledMessageDto) {
		void hapticLight()
		if (!session) return
		setError(null)
		try {
			await session.cancelScheduledMessage(item.id, item.version)
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Unable to cancel scheduled message')
		}
	}

	function resumeDraft(draft: ChatDraftDto) {
		router.push(buildChatDraftRoute(draft, channelLabel(draft.channelId)) as never)
	}

	return (
		<Container
			scroll={false}
			padding="none"
			edges={['bottom']}
			header={
				<View
					className="px-4 pb-2.5 gap-2.5 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<View className="flex-row items-center gap-3">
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
						<Text className="text-base font-bold" style={{ color: colors.foreground }}>
							Drafts & Scheduled
						</Text>
					</View>

					<View className="flex-row gap-2">
						<Pill
							label={`Drafts (${drafts.length})`}
							tabularNums
							active={tab === 'drafts'}
							onPress={() => {
								void hapticSelection()
								setTab('drafts')
							}}
						/>
						<Pill
							label={`Scheduled (${scheduled.length})`}
							tabularNums
							active={tab === 'scheduled'}
							onPress={() => {
								void hapticSelection()
								setTab('scheduled')
							}}
						/>
					</View>
				</View>
			}
		>
			{error ? (
				<View className="px-4 pt-3">
					<ErrorStateView title="Action failed" message={error} />
				</View>
			) : null}
			{loading && drafts.length === 0 && scheduled.length === 0 ? (
				<SkeletonList rows={4} />
			) : tab === 'drafts' ? (
				<FlashList
					data={drafts}
					keyExtractor={(item) => item.id}
					contentContainerStyle={{ padding: 16 }}
					renderItem={({ item }) => (
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								resumeDraft(item)
							}}
							className="mb-2.5 rounded-2xl p-4 flex-row items-center justify-between gap-3"
							style={{
								backgroundColor: colors.surface,
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: colors.border
							}}
						>
							<View className="flex-1 gap-1">
								<Text numberOfLines={2} className="text-sm font-medium" style={{ color: colors.foreground }}>
									{item.bodyText || 'Empty draft'}
								</Text>
								<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{channelLabel(item.channelId)}
									{item.threadParentId ? ' · thread' : ''} ·{' '}
									{formatChatTimestamp(item.updatedAt ?? item.createdAt)}
								</Text>
							</View>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Delete draft"
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
								onPress={() => void handleDeleteDraft(item.id)}
								className="h-10 w-10 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<Trash2 size={15} color={colors.danger} />
							</Pressable>
						</Pressable>
					)}
					ListEmptyComponent={
						<EmptyStateView
							icon={<FileEdit size={22} color={colors.muted} />}
							title="No synced drafts"
							description="Drafts you start typing in any channel sync across web, desktop, and mobile."
						/>
					}
				/>
			) : (
				<FlashList
					data={scheduled}
					keyExtractor={(item) => item.id}
					contentContainerStyle={{ padding: 16 }}
					renderItem={({ item }) => {
						const canCancel = item.status === 'scheduled'
						return (
							<View
								className="mb-2.5 rounded-2xl p-4 gap-2 border"
								style={{
									backgroundColor: colors.surface,
									borderWidth: StyleSheet.hairlineWidth,
									borderColor: colors.border,
									opacity: item.status === 'cancelled' || item.status === 'sent' ? 0.65 : 1
								}}
							>
								<View className="flex-row items-center justify-between gap-3">
									<View className="flex-1 gap-1">
										<Text
											numberOfLines={2}
											className="text-sm font-medium"
											style={{ color: colors.foreground }}
										>
											{item.bodyText}
										</Text>
										<Text
											className="text-xs font-mono"
											style={[TABULAR_NUMS_STYLE, { color: colors.accent }]}
										>
											Sends {formatChatTimestamp(item.scheduledFor)}
										</Text>
										<Text className="text-[11px]" style={{ color: colors.muted }}>
											{channelLabel(item.channelId)}
											{item.threadParentId ? ' · thread' : ''} · {item.status}
										</Text>
									</View>
									{canCancel ? (
										<Pressable
											accessibilityRole="button"
											accessibilityLabel="Cancel scheduled message"
											hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
											onPress={() => void handleCancelScheduled(item)}
											className="h-10 px-3 rounded-xl flex-row items-center gap-1 border"
											style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
										>
											<X size={14} color={colors.danger} />
											<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
												Cancel
											</Text>
										</Pressable>
									) : null}
								</View>
							</View>
						)
					}}
					ListEmptyComponent={
						<EmptyStateView
							icon={<CalendarClock size={22} color={colors.muted} />}
							title="No scheduled messages"
							description="Long-press Send or tap the clock icon in any chat room to schedule a message."
						/>
					}
				/>
			)}
		</Container>
	)
}
