import { formatChatTypingLabel } from '@huriro/sync-client'
import { Text, View } from 'react-native'
import { useHuriroColors } from '../../lib/theme'

interface TypingIndicatorProps {
	readonly names: readonly string[]
}

export function TypingIndicator({ names }: TypingIndicatorProps) {
	const colors = useHuriroColors()
	const label = formatChatTypingLabel(names)
	if (!label) return null
	return (
		<View className="px-4 pt-1 pb-0.5">
			<Text className="text-[11px] italic" style={{ color: colors.muted }}>
				{label}
			</Text>
		</View>
	)
}
