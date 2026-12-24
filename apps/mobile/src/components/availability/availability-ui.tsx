import { Check } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Pressable, Text, TextInput, type TextInputProps, View } from 'react-native'
import { useHuriroColors } from '../../lib/theme'

export function AvailabilitySettingsCard({
	title,
	description,
	icon,
	badge,
	children
}: {
	readonly title: string
	readonly description?: string | undefined
	readonly icon?: ReactNode | undefined
	readonly badge?: ReactNode | undefined
	readonly children: ReactNode
}) {
	const colors = useHuriroColors()
	return (
		<View
			className="rounded-2xl p-4 gap-3 border"
			style={{ backgroundColor: colors.surface, borderColor: colors.border }}
		>
			<View className="flex-row items-start justify-between gap-2">
				<View className="flex-1 gap-1">
					<View className="flex-row items-center gap-2">
						{icon}
						<Text
							accessibilityRole="header"
							className="text-sm font-semibold flex-1"
							style={{ color: colors.foreground }}
						>
							{title}
						</Text>
					</View>
					{description ? (
						<Text className="text-xs leading-4" style={{ color: colors.muted }}>
							{description}
						</Text>
					) : null}
				</View>
				{badge}
			</View>
			{children}
		</View>
	)
}

export function AvailabilityFieldLabel({ children }: { readonly children: ReactNode }) {
	const colors = useHuriroColors()
	return (
		<Text className="text-[11px] font-medium" style={{ color: colors.muted }}>
			{children}
		</Text>
	)
}

export function AvailabilityTextInput({ style, ...props }: TextInputProps) {
	const colors = useHuriroColors()
	return (
		<TextInput
			placeholderTextColor={colors.inkTertiary}
			className="text-xs px-3 py-2.5 rounded-xl"
			style={[
				{
					color: colors.foreground,
					backgroundColor: colors.surfaceSecondary,
					borderWidth: 1,
					borderColor: colors.border
				},
				style
			]}
			{...props}
		/>
	)
}

export function AvailabilityToggle({
	label,
	checked,
	onChange,
	disabled = false
}: {
	readonly label: string
	readonly checked: boolean
	readonly onChange: (checked: boolean) => void
	readonly disabled?: boolean | undefined
}) {
	const colors = useHuriroColors()
	return (
		<Pressable
			accessibilityRole="checkbox"
			accessibilityState={{ checked, disabled }}
			disabled={disabled}
			onPress={() => onChange(!checked)}
			className="flex-row items-start justify-between gap-3 py-1.5 min-h-11"
		>
			<Text className="text-xs flex-1 leading-4" style={{ color: colors.foreground }}>
				{label}
			</Text>
			<View
				className="h-5 w-5 rounded-md items-center justify-center border"
				style={{
					backgroundColor: checked ? colors.accent : colors.surfaceSecondary,
					borderColor: checked ? colors.accent : colors.border
				}}
			>
				{checked ? <Check size={13} color={colors.accentForeground} /> : null}
			</View>
		</Pressable>
	)
}

export function AvailabilityErrorText({ message }: { readonly message: string | null | undefined }) {
	const colors = useHuriroColors()
	if (!message) return null
	return (
		<Text accessibilityRole="alert" className="text-xs" style={{ color: colors.danger }}>
			{message}
		</Text>
	)
}

export function AvailabilityActionButton({
	label,
	onPress,
	disabled = false,
	variant = 'primary',
	icon,
	accessibilityLabel
}: {
	readonly label: string
	readonly onPress: () => void
	readonly disabled?: boolean | undefined
	readonly variant?: 'primary' | 'secondary' | 'ghost' | undefined
	readonly icon?: ReactNode | undefined
	readonly accessibilityLabel?: string | undefined
}) {
	const colors = useHuriroColors()
	const isPrimary = variant === 'primary'
	const isGhost = variant === 'ghost'
	const backgroundColor = isPrimary ? colors.accent : isGhost ? 'transparent' : colors.surfaceSecondary
	const borderColor = isPrimary ? colors.accent : colors.border
	const textColor = isPrimary ? colors.accentForeground : isGhost ? colors.accent : colors.foreground
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel ?? label}
			disabled={disabled}
			onPress={onPress}
			className="flex-row items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 min-h-11"
			style={({ pressed }) => ({
				backgroundColor,
				borderWidth: isGhost ? 0 : 1,
				borderColor,
				opacity: disabled ? 0.5 : pressed ? 0.75 : 1
			})}
		>
			{icon}
			<Text className="text-xs font-semibold" style={{ color: textColor }}>
				{label}
			</Text>
		</Pressable>
	)
}
