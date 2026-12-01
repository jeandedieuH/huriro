import { activateI18n, type Locale, locales } from '@huriro/i18n'
import { Check } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { hapticSelection } from '../../src/lib/haptics'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

const EXTRA_LABELS: ReadonlyArray<{ readonly key: Locale; readonly label: string; readonly hint: string }> = [
	{ key: 'en', label: 'English', hint: locales.en },
	{ key: 'pseudo', label: 'Pseudo (i18n / RTL QA)', hint: locales.pseudo }
]

export default function LanguageSettingsScreen() {
	const colors = useHuriroColors()
	const locale = useMobileUiStore((s) => s.locale)
	const setLocale = useMobileUiStore((s) => s.setLocale)

	function handleSelect(next: Locale) {
		void hapticSelection()
		activateI18n(next)
		setLocale(next)
	}

	return (
		<Container padding="md" gap={14}>
			<Text className="text-xs leading-4 px-1" style={{ color: colors.muted }}>
				All mobile UI styles use logical start/end utilities (`ms-*`, `me-*`, `ps-*`, `pe-*`) so RTL and
				multi-locale catalogs mirror cleanly.
			</Text>
			<View
				className="rounded-2xl overflow-hidden"
				style={{
					backgroundColor: colors.surface,
					borderWidth: StyleSheet.hairlineWidth,
					borderColor: colors.border
				}}
			>
				{EXTRA_LABELS.map((item, idx) => {
					const active = locale === item.key
					return (
						<Pressable
							key={item.key}
							accessibilityRole="button"
							onPress={() => handleSelect(item.key)}
							className="flex-row items-center justify-between px-4 py-3.5 min-h-13"
							style={
								idx > 0
									? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }
									: undefined
							}
						>
							<View>
								<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
									{item.label}
								</Text>
								<Text className="text-xs" style={{ color: colors.muted }}>
									{item.hint}
								</Text>
							</View>
							{active ? <Check size={17} color={colors.accent} /> : null}
						</Pressable>
					)
				})}
			</View>
		</Container>
	)
}
