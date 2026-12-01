import type { NotificationDto } from '@huriro/contracts'
import { Check, Clock, ExternalLink, SkipForward } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { AccessibilityInfo, Pressable, Text, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Reanimated, {
	runOnJS,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming
} from 'react-native-reanimated'
import { hapticLight, hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'

interface TriageDeckCardProps {
	readonly notification: NotificationDto
	readonly onDone: () => void
	readonly onSnooze: () => void
	readonly onSkip: () => void
	readonly onOpen: () => void
}

const SWIPE_THRESHOLD_X = 96
const SWIPE_THRESHOLD_Y = 96

/**
 * Interactive swipeable Triage Deck card (Right = Done, Left = Snooze, Down = Skip)
 * paired with an anchored WCAG 2.5.7 button bar and Reduce Motion fallback.
 */
export function TriageDeckCard({ notification, onDone, onSnooze, onSkip, onOpen }: TriageDeckCardProps) {
	const colors = useHuriroColors()
	const [reduceMotion, setReduceMotion] = useState(false)
	const translateX = useSharedValue(0)
	const translateY = useSharedValue(0)
	const opacity = useSharedValue(1)

	useEffect(() => {
		let mounted = true
		void AccessibilityInfo.isReduceMotionEnabled()
			.then((enabled) => {
				if (mounted) setReduceMotion(enabled)
			})
			.catch(() => {})
		return () => {
			mounted = false
		}
	}, [])

	// biome-ignore lint/correctness/useExhaustiveDependencies: reset Reanimated shared values whenever top card changes
	useEffect(() => {
		translateX.value = 0
		translateY.value = 0
		opacity.value = 1
	}, [notification.id, opacity, translateX, translateY])

	const resetCard = () => {
		if (reduceMotion) {
			translateX.value = withTiming(0, { duration: 100 })
			translateY.value = withTiming(0, { duration: 100 })
		} else {
			translateX.value = withSpring(0)
			translateY.value = withSpring(0)
		}
	}

	const panGesture = Gesture.Pan()
		.onUpdate((e) => {
			translateX.value = e.translationX
			translateY.value = Math.max(e.translationY, 0)
		})
		.onEnd((e) => {
			if (e.translationX > SWIPE_THRESHOLD_X) {
				runOnJS(hapticLight)()
				runOnJS(onDone)()
				return
			}
			if (e.translationX < -SWIPE_THRESHOLD_X) {
				runOnJS(hapticSelection)()
				runOnJS(onSnooze)()
				return
			}
			if (e.translationY > SWIPE_THRESHOLD_Y) {
				runOnJS(hapticSelection)()
				runOnJS(onSkip)()
				return
			}
			runOnJS(resetCard)()
		})

	const animatedStyle = useAnimatedStyle(() => ({
		opacity: opacity.value,
		transform: [
			{ translateX: translateX.value },
			{ translateY: translateY.value },
			{ rotate: reduceMotion ? '0deg' : `${(translateX.value / 24).toFixed(2)}deg` }
		]
	}))

	return (
		<View className="flex-1 justify-between gap-5">
			<GestureDetector gesture={panGesture}>
				<Reanimated.View
					className="flex-1 rounded-3xl p-6 justify-between border"
					style={[
						{
							backgroundColor: colors.surface,
							borderColor: colors.border
						},
						animatedStyle
					]}
				>
					<View className="gap-3">
						<View className="flex-row items-center justify-between">
							<Text
								className="text-xs font-semibold uppercase tracking-wider"
								style={{ color: colors.accent }}
							>
								{notification.kind.replace('.', ' · ')}
							</Text>
							<Text className="text-xs font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
								{notification.createdAt.slice(0, 16).replace('T', ' ')}
							</Text>
						</View>

						<Text className="text-xl font-bold leading-7" style={{ color: colors.foreground }}>
							{notification.title}
						</Text>

						<Text className="text-sm leading-6" style={{ color: colors.muted }}>
							{notification.body || 'Tap Open to inspect the full item context.'}
						</Text>
					</View>

					<View
						className="rounded-2xl p-3 flex-row items-center justify-between"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<Text className="text-[11px]" style={{ color: colors.muted }}>
							← Snooze
						</Text>
						<Text className="text-[11px]" style={{ color: colors.muted }}>
							↓ Skip
						</Text>
						<Text className="text-[11px]" style={{ color: colors.muted }}>
							Done →
						</Text>
					</View>
				</Reanimated.View>
			</GestureDetector>

			{/* Accessible Action Bar (WCAG 2.5.7 button twin) */}
			<View className="flex-row items-center gap-2">
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						onSnooze()
					}}
					className="flex-1 items-center justify-center gap-1 rounded-2xl py-3 min-h-12 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Clock size={16} color={colors.warning} />
					<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
						Snooze
					</Text>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						onSkip()
					}}
					className="flex-1 items-center justify-center gap-1 rounded-2xl py-3 min-h-12 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<SkipForward size={16} color={colors.muted} />
					<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
						Skip
					</Text>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						onOpen()
					}}
					className="flex-1 items-center justify-center gap-1 rounded-2xl py-3 min-h-12 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<ExternalLink size={16} color={colors.foreground} />
					<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
						Open
					</Text>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticLight()
						onDone()
					}}
					className="flex-1 items-center justify-center gap-1 rounded-2xl py-3 min-h-12"
					style={{ backgroundColor: colors.accent }}
				>
					<Check size={16} color={colors.accentForeground} />
					<Text className="text-[11px] font-semibold" style={{ color: colors.accentForeground }}>
						Done
					</Text>
				</Pressable>
			</View>
		</View>
	)
}
