import {
	Hand,
	Headphones,
	Maximize2,
	MessageSquare,
	Mic,
	MicOff,
	MonitorUp,
	PhoneOff,
	StickyNote,
	Video
} from 'lucide-react-native'
import { Platform, Pressable, Text, View } from 'react-native'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileMeetingsStore } from '../../stores/meetings-store'

/**
 * Floating call pill anchored above the bottom tab bar whenever an active call
 * is minimized. Keeps live controls (Mute, Expand, Leave) and collaboration badges
 * (unread chat, raised hands, shared whiteboard, screen share) visible across tabs.
 */
export function MobileHuddleMiniBar() {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const activeCall = useMobileMeetingsStore((s) => s.activeCall)
	const minimized = useMobileMeetingsStore((s) => s.minimized)
	const muted = useMobileMeetingsStore((s) => s.muted)
	const badges = useMobileMeetingsStore((s) => s.badges)
	const setMinimized = useMobileMeetingsStore((s) => s.setMinimized)
	const setMuted = useMobileMeetingsStore((s) => s.setMuted)
	const leaveActiveCall = useMobileMeetingsStore((s) => s.leaveActiveCall)

	if (!activeCall || !minimized || !runtime) return null

	return (
		<View
			style={{
				position: 'absolute',
				left: 12,
				right: 12,
				bottom: Platform.OS === 'ios' ? 86 : 70,
				zIndex: 80,
				backgroundColor: colors.surface,
				borderColor: colors.accent,
				borderWidth: 1,
				borderRadius: 18,
				paddingHorizontal: 14,
				paddingVertical: 10,
				shadowColor: colors.foreground,
				shadowOpacity: 0.14,
				shadowRadius: 10,
				elevation: 6
			}}
			className="flex-row items-center justify-between gap-2"
		>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Expand active call"
				onPress={() => setMinimized(false)}
				className="flex-row items-center gap-2.5 flex-1"
			>
				<View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors.success }} />
				{activeCall.tier === 'video' ? (
					<Video size={16} color={colors.accent} />
				) : (
					<Headphones size={16} color={colors.accent} />
				)}
				<View className="flex-1">
					<Text numberOfLines={1} className="text-xs font-bold" style={{ color: colors.foreground }}>
						{activeCall.title}
					</Text>
					<View className="flex-row items-center gap-2">
						<Text className="text-[11px]" style={{ color: colors.muted }}>
							Tap to return
						</Text>
						{badges.unreadChatCount > 0 ? (
							<View
								className="flex-row items-center gap-0.5 rounded-full px-1.5 py-0.5"
								style={{ backgroundColor: colors.danger }}
							>
								<MessageSquare size={9} color="#ffffff" />
								<Text className="text-[9px] font-bold" style={{ color: '#ffffff' }}>
									{badges.unreadChatCount > 9 ? '9+' : badges.unreadChatCount}
								</Text>
							</View>
						) : null}
						{badges.raisedHandCount > 0 ? (
							<View
								className="flex-row items-center gap-0.5 rounded-full px-1.5 py-0.5"
								style={{ backgroundColor: `${colors.warning}28` }}
							>
								<Hand size={9} color={colors.warning} />
								<Text className="text-[9px] font-bold" style={{ color: colors.warning }}>
									{badges.raisedHandCount}
								</Text>
							</View>
						) : null}
						{badges.hasActiveWhiteboard ? <StickyNote size={11} color={colors.accent} /> : null}
						{badges.hasActiveScreenShare ? <MonitorUp size={11} color={colors.accent} /> : null}
					</View>
				</View>
			</Pressable>

			<View className="flex-row items-center gap-1.5">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={muted ? 'Unmute' : 'Mute'}
					hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
					onPress={() => setMuted(!muted)}
					className="h-9 w-9 rounded-full items-center justify-center border"
					style={{
						backgroundColor: muted ? `${colors.danger}18` : colors.surfaceSecondary,
						borderColor: muted ? colors.danger : colors.border
					}}
				>
					{muted ? <MicOff size={15} color={colors.danger} /> : <Mic size={15} color={colors.foreground} />}
				</Pressable>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Expand call"
					hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
					onPress={() => setMinimized(false)}
					className="h-9 w-9 rounded-full items-center justify-center border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Maximize2 size={14} color={colors.foreground} />
				</Pressable>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Leave call"
					hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
					onPress={() => void leaveActiveCall(runtime.api)}
					className="h-9 w-9 rounded-full items-center justify-center"
					style={{ backgroundColor: colors.danger }}
				>
					<PhoneOff size={15} color={colors.dangerForeground} />
				</Pressable>
			</View>
		</View>
	)
}
