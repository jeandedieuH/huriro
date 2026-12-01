import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'

interface CountBadgeProps {
	readonly count: number
	readonly tone?: 'primary' | 'ai' | 'neutral'
	readonly max?: number
}

/**
 * Tabular numeral count badge used in tabs, headers, and list rows.
 */
export function CountBadge({ count, tone = 'primary', max = 99 }: CountBadgeProps) {
	const colors = useHuriroColors()
	if (count <= 0) return null

	const label = count > max ? `${max}+` : String(count)
	const bg = tone === 'primary' ? colors.accent : tone === 'ai' ? colors.ai : colors.surfaceSecondary
	const fg = tone === 'primary' ? colors.accentForeground : tone === 'ai' ? '#06141a' : colors.foreground

	return (
		<View
			className="min-w-5 h-5 px-1.5 rounded-full items-center justify-center"
			style={{ backgroundColor: bg }}
		>
			<Text className="text-[11px] font-semibold" style={[TABULAR_NUMS_STYLE, { color: fg }]}>
				{label}
			</Text>
		</View>
	)
}

interface StatusBadgeProps {
	readonly label: string
	readonly icon: ReactNode
	readonly tone?: 'default' | 'success' | 'warning' | 'danger' | 'ai' | 'primary'
}

/**
 * Semantic status badge — always pairs an icon with text (never color-only per §17.15).
 */
export function StatusBadge({ label, icon, tone = 'default' }: StatusBadgeProps) {
	const colors = useHuriroColors()
	const toneColor =
		tone === 'primary'
			? colors.accent
			: tone === 'ai'
				? colors.ai
				: tone === 'success'
					? colors.success
					: tone === 'warning'
						? colors.warning
						: tone === 'danger'
							? colors.danger
							: colors.muted

	return (
		<View
			className="flex-row items-center gap-1 rounded-md px-2 py-0.5 self-start"
			style={{
				backgroundColor: `${toneColor}16`,
				borderWidth: 1,
				borderColor: `${toneColor}30`
			}}
		>
			{icon}
			<Text className="text-[11px] font-medium" style={{ color: toneColor }}>
				{label}
			</Text>
		</View>
	)
}
