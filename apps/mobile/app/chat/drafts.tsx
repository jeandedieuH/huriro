import type { ChatDraftDto, ChatScheduledMessageDto } from '@huriro/contracts'
import { useRouter } from 'expo-router'
import { ArrowLeft, CalendarClock, FileEdit, Trash2, X } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { EmptyStateView, FlashList, Pill } from '../../src/components/ui'
import { hapticLight, hapticSelection } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

export default function ChatDraftsScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()

	const [tab, setTab] = useState<'drafts' | 'scheduled'>('drafts')
	const [drafts, setDrafts] = useState<ChatDraftDto[]>([])
	const [scheduled, setScheduled] = useState<ChatScheduledMessageDto[]>([])

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listDrafts()
			.then((rows) => {
				if (!cancelled) setDrafts(rows)
			})
			.catch(() => {})
		void runtime.api
			.listScheduledMessages()
			.then((rows) => {
				if (!cancelled) setScheduled(rows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	async function handleDeleteDraft(id: string) {
		void hapticLight()
		setDrafts((prev) => prev.filter((d) => d.id !== id))
		if (runtime && !runtime.isPreview) {
			await runtime.api.deleteDraft(id).catch(() => {})
		}
	}

	async function handleCancelScheduled(item: ChatScheduledMessageDto) {
		void hapticLight()
		setScheduled((prev) => prev.filter((s) => s.id !== item.id))
		if (runtime && !runtime.isPreview) {
			await runtime.api.cancelScheduledMessage(item.id, item.version).catch(() => {})
		}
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
							onPress={() => setTab('drafts')}
						/>
						<Pill
							label={`Scheduled (${scheduled.length})`}
							tabularNums
							active={tab === 'scheduled'}
							onPress={() => setTab('scheduled')}
						/>
					</View>
				</View>
			}
		>
			{tab === 'drafts' ? (
				<FlashList
					data={drafts}
					keyExtractor={(item) => item.id}
					contentContainerClassName="p-4"
					renderItem={({ item }) => (
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								router.push(`/chat/${item.channelId}` as never)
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
									{item.createdAt.slice(0, 16).replace('T', ' ')}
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
					contentContainerClassName="p-4"
					renderItem={({ item }) => (
						<View
							className="mb-2.5 rounded-2xl p-4 flex-row items-center justify-between gap-3"
							style={{
								backgroundColor: colors.surface,
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: colors.border
							}}
						>
							<View className="flex-1 gap-1">
								<Text numberOfLines={2} className="text-sm font-medium" style={{ color: colors.foreground }}>
									{item.bodyText}
								</Text>
								<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.accent }]}>
									Sends {item.scheduledFor.slice(0, 16).replace('T', ' ')}
								</Text>
							</View>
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
						</View>
					)}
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
