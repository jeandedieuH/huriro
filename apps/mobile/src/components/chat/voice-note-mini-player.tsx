import { formatAudioDuration } from '@huriro/sync-client'
import { Mic, Pause, Play, X } from 'lucide-react-native'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticLight, hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAudioStore } from '../../stores/audio-store'
import { useMobileMeetingsStore } from '../../stores/meetings-store'

/**
 * Persistent Voice Note mini-player anchored above the bottom tab bar (§4.2, Phase 3).
 * Automatically stacks cleanly above MobileHuddleMiniBar when both are active.
 */
export function VoiceNoteMiniPlayer() {
	const colors = useHuriroColors()
	const activeClip = useMobileAudioStore((s) => s.activeClip)
	const isPlaying = useMobileAudioStore((s) => s.isPlaying)
	const positionSec = useMobileAudioStore((s) => s.positionSec)
	const speed = useMobileAudioStore((s) => s.speed)
	const togglePlay = useMobileAudioStore((s) => s.togglePlay)
	const seekTo = useMobileAudioStore((s) => s.seekTo)
	const cycleSpeed = useMobileAudioStore((s) => s.cycleSpeed)
	const closePlayer = useMobileAudioStore((s) => s.closePlayer)

	const activeCall = useMobileMeetingsStore((s) => s.activeCall)
	const callMinimized = useMobileMeetingsStore((s) => s.minimized)

	if (!activeClip) return null

	const baseBottom = Platform.OS === 'ios' ? 86 : 70
	const bottomOffset = activeCall && callMinimized ? baseBottom + 66 : baseBottom
	const progressPct =
		activeClip.durationSec > 0 ? Math.min(100, Math.round((positionSec / activeClip.durationSec) * 100)) : 0

	return (
		<View
			style={{
				position: 'absolute',
				left: 12,
				right: 12,
				bottom: bottomOffset,
				zIndex: 75,
				backgroundColor: colors.surface,
				borderColor: colors.border,
				borderWidth: StyleSheet.hairlineWidth,
				borderRadius: 18,
				paddingHorizontal: 12,
				paddingVertical: 9,
				shadowColor: colors.foreground,
				shadowOpacity: 0.12,
				shadowRadius: 8,
				elevation: 5
			}}
			className="gap-2"
		>
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-2 flex-1">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={isPlaying ? 'Pause voice note' : 'Play voice note'}
						hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
						onPress={() => {
							void hapticLight()
							togglePlay()
						}}
						className="h-9 w-9 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.accent }}
					>
						{isPlaying ? (
							<Pause size={14} color={colors.accentForeground} />
						) : (
							<Play size={14} color={colors.accentForeground} />
						)}
					</Pressable>

					<View className="flex-1">
						<View className="flex-row items-center gap-1.5">
							<Mic size={11} color={colors.accent} />
							<Text
								numberOfLines={1}
								className="text-xs font-semibold flex-1"
								style={{ color: colors.foreground }}
							>
								{activeClip.authorName} · #{activeClip.channelName}
							</Text>
						</View>
						<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
							{formatAudioDuration(positionSec)} / {formatAudioDuration(activeClip.durationSec)}
						</Text>
					</View>
				</View>

				<View className="flex-row items-center gap-1.5">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={`Playback speed ${speed}x`}
						hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
						onPress={() => {
							void hapticSelection()
							cycleSpeed()
						}}
						className="h-9 px-2.5 rounded-full items-center justify-center border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text
							className="text-xs font-semibold"
							style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}
						>
							{speed}x
						</Text>
					</Pressable>

					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Close voice player"
						hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
						onPress={() => {
							void hapticLight()
							closePlayer()
						}}
						className="h-9 w-9 rounded-full items-center justify-center border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<X size={14} color={colors.muted} />
					</Pressable>
				</View>
			</View>

			{/* Scrub bar */}
			<View className="flex-row items-center gap-1.5">
				{[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
					<Pressable
						key={fraction}
						accessibilityRole="button"
						accessibilityLabel={`Seek to ${Math.round(fraction * 100)} percent`}
						onPress={() => seekTo(Math.round(activeClip.durationSec * fraction))}
						className="flex-1 h-2 rounded-full overflow-hidden"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<View
							className="h-full rounded-full"
							style={{
								width: progressPct >= fraction * 100 ? '100%' : '0%',
								backgroundColor: colors.accent
							}}
						/>
					</Pressable>
				))}
			</View>
		</View>
	)
}
