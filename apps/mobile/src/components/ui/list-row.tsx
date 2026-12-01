import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { useMobileUiStore } from '../../stores/mobile-ui-store'

interface ListRowProps {
	readonly title: string
	readonly subtitle?: string | null
	readonly leading?: ReactNode
	readonly trailing?: ReactNode
	readonly bottomSlot?: ReactNode
	readonly selected?: boolean
	readonly unread?: boolean
	readonly onPress?: () => void
	readonly onLongPress?: () => void
	readonly accessibilityLabel?: string
}

/**
 * Density-aware accessible list row (>= 44pt minimum touch height in compact mode,
 * >= 48pt in comfortable mode) with hairline borders and optional swipe/selection state.
 */
export function ListRow({
	title,
	subtitle,
	leading,
	trailing,
	bottomSlot,
	selected = false,
	unread = false,
	onPress,
	onLongPress,
	accessibilityLabel
}: ListRowProps) {
	const colors = useHuriroColors()
	const density = useMobileUiStore((s) => s.density)
	const minHeight = density === 'compact' ? 44 : 52
	const verticalPad = density === 'compact' ? 8 : 12

	const body = (
		<View
			className="rounded-2xl px-3.5 gap-2"
			style={{
				minHeight,
				paddingVertical: verticalPad,
				backgroundColor: selected ? `${colors.accent}14` : colors.surface,
				borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
				borderColor: selected ? colors.accent : colors.border
			}}
		>
			<View className="flex-row items-center gap-3">
				{leading ? <View className="items-center justify-center">{leading}</View> : null}
				<View className="flex-1 gap-0.5">
					<Text
						numberOfLines={2}
						className={unread ? 'text-sm font-semibold' : 'text-sm font-medium'}
						style={{ color: colors.foreground }}
					>
						{title}
					</Text>
					{subtitle ? (
						<Text numberOfLines={2} className="text-xs leading-4" style={{ color: colors.muted }}>
							{subtitle}
						</Text>
					) : null}
				</View>
				{trailing ? <View className="flex-row items-center gap-1.5">{trailing}</View> : null}
			</View>
			{bottomSlot}
		</View>
	)

	if (!onPress && !onLongPress) return body

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel ?? title}
			accessibilityState={{ selected }}
			onPress={
				onPress
					? () => {
							void hapticSelection()
							onPress()
						}
					: undefined
			}
			onLongPress={onLongPress}
			style={({ pressed }) => ({ opacity: pressed ? 0.84 : 1 })}
		>
			{body}
		</Pressable>
	)
}
