import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useHuriroColors } from '../../lib/theme'

export type HuriroPillarKey = 'inbox' | 'docs' | 'chat' | 'tasks'

interface TileMarkProps {
	readonly size?: number
	readonly activePillar?: HuriroPillarKey
}

/**
 * Huriro's four-tile geometric brand mark (-12deg skew parallelograms).
 * Each tile corresponds to one of the four workspace pillars:
 * top-left = Inbox, top-right = Docs, bottom-left = Chat, bottom-right = Tasks.
 */
export function TileMark({ size = 28, activePillar }: TileMarkProps) {
	const colors = useHuriroColors()
	const mutedFill = colors.isDark ? 'rgba(255,255,255,0.22)' : 'rgba(29,31,36,0.18)'
	const primaryFill = colors.accent

	const tileColor = (pillar: HuriroPillarKey, defaultPrimary = false) => {
		if (activePillar) {
			return activePillar === pillar ? primaryFill : mutedFill
		}
		return defaultPrimary ? primaryFill : colors.foreground
	}

	return (
		<View accessibilityRole="image" accessibilityLabel="Huriro" style={{ width: size, height: size }}>
			<Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
				{/* Top-Left: Inbox */}
				<Path
					d="M5.2 4.5C5.5 3.6 6.3 3 7.2 3H14.5C15.5 3 16.2 3.9 15.9 4.9L14.2 12.1C13.9 13 13.1 13.6 12.2 13.6H4.9C3.9 13.6 3.2 12.7 3.5 11.7L5.2 4.5Z"
					fill={tileColor('inbox')}
				/>
				{/* Top-Right: Docs */}
				<Path
					d="M18.6 4.5C18.9 3.6 19.7 3 20.6 3H27.9C28.9 3 29.6 3.9 29.3 4.9L27.6 12.1C27.3 13 26.5 13.6 25.6 13.6H18.3C17.3 13.6 16.6 12.7 16.9 11.7L18.6 4.5Z"
					fill={tileColor('docs')}
				/>
				{/* Bottom-Left: Chat */}
				<Path
					d="M2.6 18.4C2.9 17.5 3.7 16.9 4.6 16.9H11.9C12.9 16.9 13.6 17.8 13.3 18.8L11.6 26C11.3 26.9 10.5 27.5 9.6 27.5H2.3C1.3 27.5 0.6 26.6 0.9 25.6L2.6 18.4Z"
					fill={tileColor('chat')}
				/>
				{/* Bottom-Right: Tasks (Brand Crimson by default) */}
				<Path
					d="M16 18.4C16.3 17.5 17.1 16.9 18 16.9H25.3C26.3 16.9 27 17.8 26.7 18.8L25 26C24.7 26.9 23.9 27.5 23 27.5H15.7C14.7 27.5 14 26.6 14.3 25.6L16 18.4Z"
					fill={tileColor('tasks', true)}
				/>
			</Svg>
		</View>
	)
}
