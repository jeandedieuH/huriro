import { useRouter } from 'expo-router'
import { LogOut, ShieldCheck } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { Pill } from '../../src/components/ui'
import { hapticSelection } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { type BiometricTimeoutMode, useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function SecuritySettingsScreen() {
	const router = useRouter()
	const colors = useHuriroColors()
	const { signOut } = useMobileRuntime()
	const session = useMobileUiStore((s) => s.session)
	const biometricLockEnabled = useMobileUiStore((s) => s.biometricLockEnabled)
	const biometricTimeout = useMobileUiStore((s) => s.biometricTimeout)
	const setBiometricLock = useMobileUiStore((s) => s.setBiometricLock)

	return (
		<Container padding="md" gap={16}>
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center gap-2">
					<ShieldCheck size={18} color={colors.accent} />
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						Biometric App Lock
					</Text>
				</View>
				<Text className="text-xs leading-4" style={{ color: colors.muted }}>
					Require Face ID / Touch ID / BiometricPrompt when returning to Huriro and before approving sensitive
					R2 agent actions.
				</Text>
				<Pill
					label={biometricLockEnabled ? 'App Lock Enabled' : 'Enable App Lock'}
					active={biometricLockEnabled}
					onPress={() => {
						void hapticSelection()
						setBiometricLock(!biometricLockEnabled)
					}}
				/>

				{biometricLockEnabled ? (
					<View className="gap-1.5 pt-1">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Lock Timeout
						</Text>
						<View className="flex-row gap-2">
							{(['immediate', '1m', '5m'] as const).map((tMode: BiometricTimeoutMode) => (
								<Pill
									key={tMode}
									label={tMode === 'immediate' ? 'Immediate' : tMode}
									active={biometricTimeout === tMode}
									onPress={() => setBiometricLock(true, tMode)}
								/>
							))}
						</View>
					</View>
				) : null}
			</View>

			<View
				className="rounded-2xl p-4 gap-1.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Active Session
				</Text>
				<Text className="text-xs" style={{ color: colors.muted }}>
					{session ? `${session.email} · ${session.serverUrl}` : 'Local SQLite Preview Session'}
				</Text>
				<Text className="text-[11px]" style={{ color: colors.muted }}>
					Bearer credentials are stored exclusively in OS SecureStore.
				</Text>
			</View>

			<Pressable
				accessibilityRole="button"
				onPress={() => {
					void signOut().then(() => router.replace('/(auth)/sign-in' as never))
				}}
				className="flex-row items-center justify-center gap-2 rounded-2xl py-3.5 border min-h-12"
				style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
			>
				<LogOut size={16} color={colors.danger} />
				<Text className="text-sm font-semibold" style={{ color: colors.danger }}>
					Sign out & wipe local replica
				</Text>
			</Pressable>
		</Container>
	)
}
