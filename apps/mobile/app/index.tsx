import { Redirect } from 'expo-router'
import { Text, View } from 'react-native'
import { TileMark } from '../src/components/ui'
import { useMobileRuntime } from '../src/lib/runtime-context'
import { useHuriroColors } from '../src/lib/theme'
import { useMobileUiStore } from '../src/stores/mobile-ui-store'

export default function EntryIndex() {
	const { runtime, loading, pendingAuthRoute } = useMobileRuntime()
	const colors = useHuriroColors()
	const lastActiveTab = useMobileUiStore((s) => s.lastActiveTab)

	if (loading) {
		return (
			<View className="flex-1 bg-background items-center justify-center gap-4">
				<TileMark size={48} />
				<Text className="text-xs font-medium tracking-wide" style={{ color: colors.muted }}>
					Huriro
				</Text>
			</View>
		)
	}

	if (runtime) {
		return <Redirect href={`/(tabs)/${lastActiveTab}` as never} />
	}
	if (pendingAuthRoute) {
		return <Redirect href={pendingAuthRoute as never} />
	}
	return <Redirect href={'/(auth)/sign-in' as never} />
}
