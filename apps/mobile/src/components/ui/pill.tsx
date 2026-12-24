import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'

export type PillTone = 'default' | 'primary' | 'ai' | 'success' | 'warning' | 'danger'

interface PillProps {
	readonly label: string
	readonly tone?: PillTone
	readonly active?: boolean
	readonly icon?: ReactNode
	readonly trailingIcon?: ReactNode
	readonly tabularNums?: boolean
	readonly onPress?: (() => void) | undefined
	readonly accessibilityLabel?: string | undefined
}

/**
 * Compact interactive or static pill with semantic tone tokens and expanded hitSlop
 * to satisfy >= 44pt minimum touch target guidelines.
 */
export function Pill({
	label,
	tone = 'default',
	active = false,
	icon,
	trailingIcon,
	tabularNums = false,
	onPress,
	accessibilityLabel
}: PillProps) {
	const colors = useHuriroColors()

	let backgroundColor = colors.surfaceSecondary
	let borderColor = colors.border
	let textColor = colors.foreground

	if (active || tone === 'primary') {
		backgroundColor = active ? colors.accent : `${colors.accent}18`
		borderColor = active ? colors.accent : `${colors.accent}40`
		textColor = active ? colors.accentForeground : colors.accentSoftForeground
	} else if (tone === 'ai') {
		backgroundColor = `${colors.ai}18`
		borderColor = `${colors.ai}45`
		textColor = colors.ai
	} else if (tone === 'success') {
		backgroundColor = `${colors.success}18`
		borderColor = `${colors.success}40`
		textColor = colors.success
	} else if (tone === 'warning') {
		backgroundColor = `${colors.warning}1c`
		borderColor = `${colors.warning}45`
		textColor = colors.warning
	} else if (tone === 'danger') {
		backgroundColor = `${colors.danger}18`
		borderColor = `${colors.danger}40`
		textColor = colors.danger
	}

	const content = (
		<View
			className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5"
			style={{
				backgroundColor,
				borderWidth: 1,
				borderColor
			}}
		>
			{icon}
			<Text
				numberOfLines={1}
				className="text-xs font-medium"
				style={[tabularNums ? TABULAR_NUMS_STYLE : undefined, { color: textColor }]}
			>
				{label}
			</Text>
			{trailingIcon}
		</View>
	)

	if (!onPress) {
		return content
	}

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel ?? label}
			accessibilityState={{ selected: active }}
			hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
			onPress={() => {
				void hapticSelection()
				onPress()
			}}
			style={({ pressed }) => ({ opacity: pressed ? 0.78 : 1 })}
		>
			{content}
		</Pressable>
	)
}
