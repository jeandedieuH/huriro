import type { EffectiveAvailabilityState } from '@huriro/contracts'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { MobileAvailabilityDot } from '../availability/mobile-availability-dot'

interface UserAvatarProps {
	readonly name: string
	readonly size?: number | undefined
	readonly availability?: EffectiveAvailabilityState | undefined
	readonly onPress?: (() => void) | undefined
	readonly accessibilityLabel?: string | undefined
}

/**
 * Monochrome-first circular user avatar with an optional live accessible availability dot
 * and optional press handler (e.g. opening the Teammate Peek Sheet).
 */
export function UserAvatar({ name, size = 32, availability, onPress, accessibilityLabel }: UserAvatarProps) {
	const colors = useHuriroColors()
	const initials =
		name
			.trim()
			.split(/\s+/)
			.slice(0, 2)
			.map((part) => part.charAt(0).toUpperCase())
			.join('') || 'U'

	const fontSize = Math.max(10, Math.round(size * 0.36))
	const dotSize = Math.max(8, Math.round(size * 0.3))

	const avatarView = (
		<View
			className="items-center justify-center rounded-full relative"
			style={{
				width: size,
				height: size,
				backgroundColor: colors.surfaceSecondary,
				borderWidth: 1,
				borderColor: colors.border
			}}
		>
			<Text style={{ fontSize, fontWeight: '700', color: colors.foreground }}>{initials}</Text>
			{availability ? (
				<View className="absolute -bottom-0.5 -inset-e-0.5">
					<MobileAvailabilityDot state={availability} size={dotSize} />
				</View>
			) : null}
		</View>
	)

	if (!onPress) return avatarView

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel ?? `View profile for ${name}`}
			hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
			onPress={() => {
				void hapticSelection()
				onPress()
			}}
			style={({ pressed }) => ({ opacity: pressed ? 0.78 : 1 })}
		>
			{avatarView}
		</Pressable>
	)
}
