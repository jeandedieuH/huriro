import { Plus } from 'lucide-react-native'
import { Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { hapticLight, hapticMedium } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { type MobileTabKey, useMobileUiStore } from '../../stores/mobile-ui-store'

interface QuickCaptureFabProps {
	readonly activePillar: MobileTabKey
	readonly bottomOffset?: number
	readonly onPrimaryPress?: () => void
}

const PILLAR_ACCESSIBILITY_LABEL: Record<MobileTabKey, string> = {
	inbox: 'Quick capture or compose',
	tasks: 'Create issue (long-press for all quick capture actions)',
	chat: 'New message (long-press for all quick capture actions)',
	docs: 'New doc (long-press for all quick capture actions)'
}

/**
 * Scroll-aware contextual + FAB in the lower-right thumb zone.
 * Single tap invokes quick create; long-press fans out the Universal Quick Capture sheet.
 */
export function QuickCaptureFab({ activePillar, bottomOffset = 74, onPrimaryPress }: QuickCaptureFabProps) {
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const isFabVisible = useMobileUiStore((s) => s.isFabVisible)
	const openSheet = useMobileUiStore((s) => s.openSheet)

	if (!isFabVisible) return null

	return (
		<View
			pointerEvents="box-none"
			className="absolute inset-e-4"
			style={{ bottom: bottomOffset + insets.bottom }}
		>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={PILLAR_ACCESSIBILITY_LABEL[activePillar]}
				onPress={() => {
					void hapticLight()
					if (onPrimaryPress) {
						onPrimaryPress()
					} else {
						openSheet('quick-capture')
					}
				}}
				onLongPress={() => {
					void hapticMedium()
					openSheet('quick-capture')
				}}
				delayLongPress={260}
				className="h-14 w-14 rounded-full items-center justify-center"
				style={({ pressed }) => ({
					backgroundColor: colors.accent,
					shadowColor: '#000000',
					shadowOffset: { width: 0, height: 6 },
					shadowOpacity: 0.22,
					shadowRadius: 10,
					elevation: 6,
					transform: [{ scale: pressed ? 0.94 : 1 }]
				})}
			>
				<Plus size={24} color={colors.accentForeground} strokeWidth={2.4} />
			</Pressable>
		</View>
	)
}
