import { AlertTriangle, UserCheck } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { type AssigneeAvailabilityWarning, resolveAssigneeWarning } from './availability-helpers'

export { type AssigneeAvailabilityWarning, resolveAssigneeWarning }

interface DelegateWarningBannerProps {
	readonly warning: AssigneeAvailabilityWarning | null
	readonly onAssignDelegate?: (delegateUserId: string) => void
}

/**
 * Non-blocking amber banner surfaced inside Assignee pickers when a user is OOO,
 * DND, or off-hours, offering a 1-tap "Assign to delegate" action.
 */
export function DelegateWarningBanner({ warning, onAssignDelegate }: DelegateWarningBannerProps) {
	const colors = useHuriroColors()
	if (!warning) return null

	return (
		<View
			accessibilityLiveRegion="polite"
			className="rounded-2xl p-3.5 gap-2.5 border"
			style={{
				backgroundColor: `${colors.warning}18`,
				borderColor: `${colors.warning}45`
			}}
		>
			<View className="flex-row items-start gap-2">
				<AlertTriangle size={16} color={colors.warning} />
				<Text className="flex-1 text-xs font-medium leading-4" style={{ color: colors.foreground }}>
					{warning.message}
				</Text>
			</View>
			{warning.delegateUserId && onAssignDelegate ? (
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						if (warning.delegateUserId) onAssignDelegate(warning.delegateUserId)
					}}
					className="self-start flex-row items-center gap-1.5 rounded-full px-3.5 py-2 min-h-11"
					style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
				>
					<UserCheck size={14} color={colors.accent} />
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						Assign to {warning.delegateLabel ?? 'delegate'} instead
					</Text>
				</Pressable>
			) : null}
		</View>
	)
}
