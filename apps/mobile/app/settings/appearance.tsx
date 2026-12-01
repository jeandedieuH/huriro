import { Text, View } from 'react-native'
import { Uniwind, useUniwind } from 'uniwind'
import { Container } from '../../src/components/app/container'
import { Pill } from '../../src/components/ui'
import { hapticSelection } from '../../src/lib/haptics'
import { type ContrastTier, type DensityMode, useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function AppearanceSettingsScreen() {
	const colors = useHuriroColors()
	const { theme } = useUniwind()
	const contrast = useMobileUiStore((s) => s.contrast)
	const setContrast = useMobileUiStore((s) => s.setContrast)
	const density = useMobileUiStore((s) => s.density)
	const setDensity = useMobileUiStore((s) => s.setDensity)
	const reduceMotion = useMobileUiStore((s) => s.reduceMotion)
	const setReduceMotion = useMobileUiStore((s) => s.setReduceMotion)

	return (
		<Container padding="md" gap={16}>
			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Color Theme
				</Text>
				<View className="flex-row gap-2">
					{(['light', 'dark'] as const).map((mode) => (
						<Pill
							key={mode}
							label={mode === 'light' ? 'Porcelain Light' : 'Obsidian Dark'}
							active={theme === mode}
							onPress={() => {
								void hapticSelection()
								Uniwind.setTheme(mode)
							}}
						/>
					))}
				</View>
			</View>

			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Contrast Tier
				</Text>
				<Text className="text-xs" style={{ color: colors.muted }}>
					Higher tiers boost text & hairline contrast for bright outdoor viewing.
				</Text>
				<View className="flex-row flex-wrap gap-2">
					{(['standard', 'high', 'maximum'] as const).map((tier: ContrastTier) => (
						<Pill
							key={tier}
							label={tier.charAt(0).toUpperCase() + tier.slice(1)}
							active={contrast === tier}
							onPress={() => setContrast(tier)}
						/>
					))}
				</View>
			</View>

			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Row Density
				</Text>
				<View className="flex-row gap-2">
					{(['comfortable', 'compact'] as const).map((mode: DensityMode) => (
						<Pill
							key={mode}
							label={mode === 'comfortable' ? 'Comfortable (48–56pt)' : 'Compact (44pt)'}
							active={density === mode}
							onPress={() => setDensity(mode)}
						/>
					))}
				</View>
			</View>

			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Motion
				</Text>
				<Pill
					label={reduceMotion ? 'Reduced Motion Enabled' : 'Standard Spring Motion'}
					active={reduceMotion}
					onPress={() => setReduceMotion(!reduceMotion)}
				/>
			</View>
		</Container>
	)
}
