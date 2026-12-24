import { resolveEffectiveAvailability } from '@huriro/domain'
import { BlurView } from 'expo-blur'
import { ChevronDown, Search, Sparkles } from 'lucide-react-native'
import { Platform, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { hapticSelection } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { type MobileTabKey, useMobileUiStore } from '../../stores/mobile-ui-store'
import { MobileAvailabilityDot } from '../availability/mobile-availability-dot'
import { TileMark } from '../ui/tile-mark'

interface TopChromeProps {
	readonly activePillar?: MobileTabKey
	readonly showWorkspacePill?: boolean
}

/**
 * Unified translucent Top Chrome across Huriro's four pillar tabs:
 * Workspace Switcher (left) · Search + Cyan AI Spark + Avatar with Availability dot (right).
 */
export function TopChrome({ activePillar = 'inbox', showWorkspacePill = true }: TopChromeProps) {
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const session = useMobileUiStore((s) => s.session)
	const isPreview = useMobileUiStore((s) => s.isPreview)
	const openSheet = useMobileUiStore((s) => s.openSheet)
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const workspaceLabel = isPreview
		? 'Huriro Demo'
		: (session?.workspaceName ?? session?.workspaceId.slice(0, 8) ?? 'Workspace')
	const displayName = session?.displayName ?? 'Huriro Preview'
	const initials = displayName
		.split(/\s+/)
		.slice(0, 2)
		.map((part) => part.charAt(0).toUpperCase())
		.join('')

	const effectiveState = myAvailability
		? resolveEffectiveAvailability({
				profile: myAvailability,
				windows: myAvailability.windows,
				livePresence: livePresence[myAvailability.userId]?.status ?? 'offline',
				nowUtcIso: new Date().toISOString()
			}).state
		: 'offline'

	const content = (
		<View
			className="flex-row items-center justify-between px-4 pb-2.5 border-b"
			style={{
				paddingTop: Math.max(insets.top, 8) + 4,
				borderBottomColor: colors.border
			}}
		>
			{showWorkspacePill ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Switch workspace (${workspaceLabel})`}
					hitSlop={{ top: 6, bottom: 6, left: 4, right: 8 }}
					onPress={() => {
						void hapticSelection()
						openSheet('workspace')
					}}
					className="flex-row items-center gap-2 rounded-full ps-1.5 pe-2.5 py-1.5 max-w-[58%]"
					style={({ pressed }) => ({
						backgroundColor: colors.surfaceSecondary,
						borderWidth: 1,
						borderColor: colors.border,
						opacity: pressed ? 0.78 : 1
					})}
				>
					<TileMark size={18} activePillar={activePillar} />
					<Text
						numberOfLines={1}
						className="text-xs font-semibold shrink"
						style={{ color: colors.foreground }}
					>
						{workspaceLabel}
					</Text>
					<ChevronDown size={13} color={colors.muted} />
				</Pressable>
			) : (
				<View className="flex-row items-center gap-2">
					<Text className="text-sm font-semibold capitalize" style={{ color: colors.foreground }}>
						{activePillar}
					</Text>
				</View>
			)}

			<View className="flex-row items-center gap-1.5">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Search workspace"
					hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
					onPress={() => {
						void hapticSelection()
						openSheet('search')
					}}
					className="h-10 w-10 rounded-full items-center justify-center"
					style={({ pressed }) => ({
						backgroundColor: colors.surfaceSecondary,
						opacity: pressed ? 0.75 : 1
					})}
				>
					<Search size={17} color={colors.foreground} />
				</Pressable>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Ask Huriro AI"
					hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
					onPress={() => {
						void hapticSelection()
						openSheet('ai')
					}}
					className="h-10 w-10 rounded-full items-center justify-center"
					style={({ pressed }) => ({
						backgroundColor: `${colors.ai}1c`,
						borderWidth: 1,
						borderColor: `${colors.ai}45`,
						opacity: pressed ? 0.75 : 1
					})}
				>
					<Sparkles size={17} color={colors.ai} />
				</Pressable>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Account and availability (${displayName})`}
					hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
					onPress={() => {
						void hapticSelection()
						openSheet('account')
					}}
					className="h-10 w-10 rounded-full items-center justify-center relative"
					style={({ pressed }) => ({
						backgroundColor: colors.surfaceSecondary,
						borderWidth: 1,
						borderColor: colors.border,
						opacity: pressed ? 0.8 : 1
					})}
				>
					<Text className="text-xs font-bold" style={{ color: colors.foreground }}>
						{initials || 'H'}
					</Text>
					<View className="absolute -bottom-0.5 -inset-e-0.5">
						<MobileAvailabilityDot state={effectiveState} size={10} />
					</View>
				</Pressable>
			</View>
		</View>
	)

	if (Platform.OS === 'ios') {
		return (
			<BlurView intensity={75} tint={colors.isDark ? 'dark' : 'light'}>
				{content}
			</BlurView>
		)
	}

	return <View style={{ backgroundColor: colors.surface }}>{content}</View>
}
