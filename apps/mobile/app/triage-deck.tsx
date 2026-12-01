import type { NotificationDto } from '@huriro/contracts'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { CheckCircle2, RotateCcw, X } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TriageDeckCard } from '../src/components/inbox/triage-deck-card'
import { EmptyStateView, ModalSheet } from '../src/components/ui'
import { hapticSelection, hapticSuccess } from '../src/lib/haptics'
import { resolvePushHintTarget } from '../src/lib/push'
import { useMobileRuntime } from '../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../src/lib/theme'

export default function TriageDeckScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()

	const notifications = useCollectionItems(engine.collections.notifications).filter(
		(n) => n.archivedAt === null
	)
	const [dismissedIds, setDismissedIds] = useState<string[]>([])
	const [skippedIds, setSkippedIds] = useState<string[]>([])
	const [snoozeTarget, setSnoozeTarget] = useState<NotificationDto | null>(null)

	const queue = useMemo(() => {
		const dismissed = new Set(dismissedIds)
		const active = notifications.filter((n) => !dismissed.has(n.id))
		const skippedSet = new Set(skippedIds)
		const head = active.filter((n) => !skippedSet.has(n.id))
		const tail = skippedIds
			.map((id) => active.find((n) => n.id === id))
			.filter((n): n is NotificationDto => Boolean(n))
		return [...head, ...tail]
	}, [dismissedIds, notifications, skippedIds])

	const current = queue[0] ?? null

	async function markDone(item: NotificationDto) {
		setDismissedIds((prev) => [...prev, item.id])
		await engine.markNotificationRead(item.id)
		if (runtime && !runtime.isPreview) {
			await runtime.api.archiveNotification(item.id).catch(() => {})
		}
		if (queue.length <= 1) {
			void hapticSuccess()
		}
	}

	function skipItem(item: NotificationDto) {
		setSkippedIds((prev) => [...prev.filter((id) => id !== item.id), item.id])
	}

	function undoLast() {
		void hapticSelection()
		setDismissedIds((prev) => prev.slice(0, -1))
	}

	return (
		<View
			className="flex-1 px-4"
			style={{
				backgroundColor: colors.background,
				paddingTop: Math.max(insets.top, 12) + 4,
				paddingBottom: Math.max(insets.bottom, 16)
			}}
		>
			{/* Header */}
			<View className="flex-row items-center justify-between pb-4">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Close triage deck"
					hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
					onPress={() => router.back()}
					className="h-11 w-11 rounded-full items-center justify-center border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<X size={18} color={colors.foreground} />
				</Pressable>

				<View className="items-center">
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						Triage Deck
					</Text>
					<Text className="text-xs" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{queue.length} remaining
					</Text>
				</View>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Undo last action"
					disabled={dismissedIds.length === 0}
					hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
					onPress={undoLast}
					className="h-11 px-3.5 rounded-full flex-row items-center gap-1.5 border"
					style={{
						backgroundColor: colors.surface,
						borderColor: colors.border,
						opacity: dismissedIds.length === 0 ? 0.45 : 1
					}}
				>
					<RotateCcw size={14} color={colors.foreground} />
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						Undo
					</Text>
				</Pressable>
			</View>

			{current ? (
				<TriageDeckCard
					notification={current}
					onDone={() => void markDone(current)}
					onSnooze={() => setSnoozeTarget(current)}
					onSkip={() => skipItem(current)}
					onOpen={() => {
						const target = resolvePushHintTarget({
							entityType: current.entityType,
							entityId: current.entityId
						})
						if (target) {
							router.back()
							router.push(target.href as never)
						}
					}}
				/>
			) : (
				<View className="flex-1 justify-center">
					<EmptyStateView
						icon={<CheckCircle2 size={24} color={colors.success} />}
						title="Inbox Zero reached"
						description="You cleared every item in your personal triage deck."
						actionLabel="Back to Inbox"
						onAction={() => router.back()}
					/>
				</View>
			)}

			<ModalSheet
				visible={Boolean(snoozeTarget)}
				title="Snooze until"
				subtitle={snoozeTarget?.title}
				onClose={() => setSnoozeTarget(null)}
			>
				<View className="gap-2.5">
					{(['Later today', 'Tomorrow 9:00 AM', 'Next week'] as const).map((preset) => (
						<Pressable
							key={preset}
							accessibilityRole="button"
							onPress={() => {
								if (snoozeTarget) {
									setDismissedIds((prev) => [...prev, snoozeTarget.id])
								}
								setSnoozeTarget(null)
							}}
							className="rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								{preset}
							</Text>
						</Pressable>
					))}
				</View>
			</ModalSheet>
		</View>
	)
}
