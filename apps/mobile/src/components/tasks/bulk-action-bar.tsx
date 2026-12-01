import { ArrowUpDown, Circle, Trash2, X } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection, hapticWarning } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'

interface BulkActionBarProps {
	readonly selectedCount: number
	readonly onStatusPress: () => void
	readonly onPriorityPress: () => void
	readonly onDeletePress: () => void
	readonly onClear: () => void
}

/**
 * Floating bulk mutation bar displayed at the bottom of Tasks when 1+ rows are multi-selected.
 */
export function BulkActionBar({
	selectedCount,
	onStatusPress,
	onPriorityPress,
	onDeletePress,
	onClear
}: BulkActionBarProps) {
	const colors = useHuriroColors()
	if (selectedCount <= 0) return null

	return (
		<View
			className="mx-4 mb-3 rounded-2xl px-3.5 py-2.5 flex-row items-center justify-between gap-2 border"
			style={{
				backgroundColor: colors.surface,
				borderColor: colors.accent
			}}
		>
			<View className="flex-row items-center gap-2">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Clear selection"
					hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
					onPress={() => {
						void hapticSelection()
						onClear()
					}}
					className="h-9 w-9 rounded-full items-center justify-center"
					style={{ backgroundColor: colors.surfaceSecondary }}
				>
					<X size={15} color={colors.foreground} />
				</Pressable>
				<Text className="text-xs font-bold" style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}>
					{selectedCount} selected
				</Text>
			</View>

			<View className="flex-row items-center gap-1.5">
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						onStatusPress()
					}}
					className="flex-row items-center gap-1 rounded-xl px-3 py-2 min-h-10 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Circle size={12} color={colors.accent} />
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						Status
					</Text>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						onPriorityPress()
					}}
					className="flex-row items-center gap-1 rounded-xl px-3 py-2 min-h-10 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<ArrowUpDown size={12} color={colors.foreground} />
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						Priority
					</Text>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Delete selected issues"
					onPress={() => {
						void hapticWarning()
						onDeletePress()
					}}
					className="h-10 w-10 rounded-xl items-center justify-center"
					style={{ backgroundColor: `${colors.danger}18` }}
				>
					<Trash2 size={15} color={colors.danger} />
				</Pressable>
			</View>
		</View>
	)
}
