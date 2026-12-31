import type { EffectiveAvailabilityState } from '@huriro/contracts'
import { useState } from 'react'
import { Image, Pressable, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { MobileAvailabilityDot } from '../availability/mobile-availability-dot'

interface UserAvatarProps {
	readonly name: string
	readonly userId?: string | null | undefined
	readonly avatarUrl?: string | null | undefined
	readonly size?: number | undefined
	readonly availability?: EffectiveAvailabilityState | undefined
	readonly onPress?: (() => void) | undefined
	readonly accessibilityLabel?: string | undefined
}

/**
 * Monochrome-first circular user avatar that renders the user's profile photo
 * (OAuth or uploaded) when available, falling back to initials with an optional
 * live accessible availability dot and press handler (e.g. Teammate Peek Sheet).
 */
export function UserAvatar({
	name,
	userId,
	avatarUrl,
	size = 32,
	availability,
	onPress,
	accessibilityLabel
}: UserAvatarProps) {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const storeAvatarUrl = useMobileAvailabilityStore((s) => (userId ? s.byUser[userId]?.avatarUrl : undefined))
	const effectiveAvatarUrl = avatarUrl !== undefined ? avatarUrl : storeAvatarUrl
	const resolvedSource = runtime
		? runtime.api.resolveAvatarSource(effectiveAvatarUrl)
		: effectiveAvatarUrl && /^https?:\/\//i.test(effectiveAvatarUrl)
			? { uri: effectiveAvatarUrl }
			: null
	const [failedUri, setFailedUri] = useState<string | null>(null)
	const showImage = Boolean(resolvedSource && resolvedSource.uri !== failedUri)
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
			{showImage && resolvedSource ? (
				<Image
					source={resolvedSource}
					accessibilityIgnoresInvertColors
					onError={() => setFailedUri(resolvedSource.uri)}
					style={{
						width: size - 2,
						height: size - 2,
						borderRadius: (size - 2) / 2
					}}
					resizeMode="cover"
				/>
			) : (
				<Text style={{ fontSize, fontWeight: '700', color: colors.foreground }}>{initials}</Text>
			)}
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
