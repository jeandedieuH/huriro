import { useRouter } from 'expo-router'
import { LogOut, ShieldCheck, Trash2 } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { ModalSheet, Pill } from '../../src/components/ui'
import { isBiometricAvailable } from '../../src/lib/biometrics'
import { hapticSelection, hapticWarning } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { type BiometricTimeoutMode, useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function SecuritySettingsScreen() {
	const router = useRouter()
	const colors = useHuriroColors()
	const { runtime, signOut } = useMobileRuntime()
	const session = useMobileUiStore((s) => s.session)
	const isPreview = useMobileUiStore((s) => s.isPreview)
	const biometricLockEnabled = useMobileUiStore((s) => s.biometricLockEnabled)
	const biometricTimeout = useMobileUiStore((s) => s.biometricTimeout)
	const setBiometricLock = useMobileUiStore((s) => s.setBiometricLock)

	const [biometricsAvailable, setBiometricsAvailable] = useState<boolean | null>(null)
	const [deleteSheetOpen, setDeleteSheetOpen] = useState(false)
	const [confirmEmail, setConfirmEmail] = useState('')
	const [deleting, setDeleting] = useState(false)
	const [deleteError, setDeleteError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		void isBiometricAvailable().then((available) => {
			if (!cancelled) setBiometricsAvailable(available)
		})
		return () => {
			cancelled = true
		}
	}, [])

	const canEraseAccount = Boolean(runtime && !runtime.isPreview && session?.email)
	const emailMatches =
		Boolean(session?.email) && confirmEmail.trim().toLowerCase() === session?.email.trim().toLowerCase()

	async function handleEraseAccount() {
		if (!runtime || runtime.isPreview || !emailMatches || deleting) return
		setDeleting(true)
		setDeleteError(null)
		try {
			await runtime.api.eraseMyAccount(confirmEmail.trim())
			setDeleteSheetOpen(false)
			await signOut()
			router.replace('/(auth)/sign-in' as never)
		} catch (err) {
			setDeleteError(err instanceof Error ? err.message : 'Unable to delete account. Please try again.')
		} finally {
			setDeleting(false)
		}
	}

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
				{biometricsAvailable === false ? (
					<Text className="text-xs leading-4" style={{ color: colors.warning }}>
						Biometric authentication is not available or not enrolled on this device.
					</Text>
				) : (
					<>
						<Pill
							label={biometricLockEnabled ? 'App Lock Enabled' : 'Enable App Lock'}
							active={biometricLockEnabled}
							onPress={() => {
								if (biometricsAvailable === null) return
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
					</>
				)}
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
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<LogOut size={16} color={colors.foreground} />
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Sign out & wipe local replica
				</Text>
			</Pressable>

			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: `${colors.danger}35` }}
			>
				<View className="flex-row items-center gap-2">
					<Trash2 size={16} color={colors.danger} />
					<Text className="text-sm font-semibold" style={{ color: colors.danger }}>
						Delete Account
					</Text>
				</View>
				<Text className="text-xs leading-4" style={{ color: colors.muted }}>
					{isPreview
						? 'Account deletion is disabled in the offline demo preview. Sign in with a live account to manage erasure.'
						: 'Permanently erase your Huriro account, revoke all workspace sessions, and wipe this device replica.'}
				</Text>
				{canEraseAccount ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Delete account permanently"
						onPress={() => {
							void hapticWarning()
							setConfirmEmail('')
							setDeleteError(null)
							setDeleteSheetOpen(true)
						}}
						className="flex-row items-center justify-center gap-2 rounded-2xl py-3 border min-h-11"
						style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}45` }}
					>
						<Trash2 size={15} color={colors.danger} />
						<Text className="text-xs font-semibold" style={{ color: colors.danger }}>
							Delete my account
						</Text>
					</Pressable>
				) : null}
			</View>

			<ModalSheet
				visible={deleteSheetOpen}
				title="Delete Account"
				subtitle="This action is permanent and cannot be undone"
				onClose={() => {
					if (!deleting) setDeleteSheetOpen(false)
				}}
			>
				<View className="gap-3.5">
					<Text className="text-xs leading-5" style={{ color: colors.muted }}>
						To confirm permanent GDPR erasure of your account and revocation of all workspace access, type
						your email address below:
					</Text>
					<Text className="text-xs font-mono font-semibold" style={{ color: colors.foreground }}>
						{session?.email}
					</Text>
					<TextInput
						value={confirmEmail}
						onChangeText={setConfirmEmail}
						autoCapitalize="none"
						keyboardType="email-address"
						placeholder={session?.email ?? 'you@company.com'}
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-3 rounded-2xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					{deleteError ? (
						<Text className="text-xs" style={{ color: colors.danger }}>
							{deleteError}
						</Text>
					) : null}
					<View className="flex-row gap-2.5">
						<Pressable
							accessibilityRole="button"
							disabled={deleting}
							onPress={() => setDeleteSheetOpen(false)}
							className="flex-1 rounded-2xl py-3 items-center justify-center border min-h-11"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								Cancel
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							disabled={!emailMatches || deleting}
							onPress={() => void handleEraseAccount()}
							className="flex-1 rounded-2xl py-3 items-center justify-center min-h-11"
							style={{ backgroundColor: emailMatches && !deleting ? colors.danger : colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.dangerForeground }}>
								{deleting ? 'Deleting…' : 'Confirm Erasure'}
							</Text>
						</Pressable>
					</View>
				</View>
			</ModalSheet>
		</Container>
	)
}
