import { t } from '@huriro/i18n'
import axios from 'axios'
import { useRouter } from 'expo-router'
import { Alert, Button, Card, FieldError, Input, Label, Separator, Spinner, TextField } from 'heroui-native'
import {
	CheckCircle2,
	ChevronDown,
	Cloud,
	Compass,
	KeyRound,
	Mail,
	Server,
	Smartphone
} from 'lucide-react-native'
import { useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { z } from 'zod'
import { Container } from '../../src/components/app/container'
import { ModalSheet, StatusBadge, TileMark } from '../../src/components/ui'
import { HuriroMobileApiClient } from '../../src/lib/api-client'
import { defaultServerUrl } from '../../src/lib/env'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { resolvePostSignInAction, setPendingSignIn } from '../../src/lib/workspace-join'

const SignInSchema = z.object({
	serverUrl: z.url('Enter a valid Huriro server URL'),
	email: z.email('Enter a valid email address'),
	password: z.string().min(8, 'Password must be at least 8 characters')
})

export default function SignInScreen() {
	const router = useRouter()
	const { signInWithSession, enterPreview } = useMobileRuntime()
	const colors = useHuriroColors()

	const [serverUrl, setServerUrl] = useState(() => defaultServerUrl())
	const [serverSheetOpen, setServerSheetOpen] = useState(false)
	const [serverDraft, setServerDraft] = useState(() => defaultServerUrl())
	const [healthState, setHealthState] = useState<
		| { readonly kind: 'idle' }
		| { readonly kind: 'checking' }
		| { readonly kind: 'ok'; readonly label: string }
		| { readonly kind: 'error'; readonly message: string }
	>({ kind: 'idle' })

	const [emailFormOpen, setEmailFormOpen] = useState(false)
	const [email, setEmail] = useState('')
	const [password, setPassword] = useState('')
	const [busy, setBusy] = useState(false)
	const [fieldErrors, setFieldErrors] = useState<{
		readonly serverUrl?: string | undefined
		readonly email?: string | undefined
		readonly password?: string | undefined
	}>({})
	const [submitError, setSubmitError] = useState<string | null>(null)
	const [providerNotice, setProviderNotice] = useState<string | null>(null)

	const isCloudDefault = serverUrl.trim() === defaultServerUrl().trim()

	async function handleProbeServer() {
		const candidate = serverDraft.trim().replace(/\/$/, '')
		if (!z.url().safeParse(candidate).success) {
			setHealthState({ kind: 'error', message: 'Enter a valid https:// server URL.' })
			return
		}
		setHealthState({ kind: 'checking' })
		try {
			const res = await axios.get(`${candidate}/api/v1/health`, {
				timeout: 6000,
				validateStatus: () => true
			})
			if (res.status >= 200 && res.status < 300) {
				void hapticSuccess()
				setServerUrl(candidate)
				setHealthState({ kind: 'ok', label: `Reachable (${res.status})` })
			} else {
				setHealthState({ kind: 'error', message: `Server returned HTTP ${res.status}` })
			}
		} catch (err) {
			setHealthState({
				kind: 'error',
				message: err instanceof Error ? err.message : 'Unable to reach server'
			})
		}
	}

	async function handleSignIn() {
		const parsed = SignInSchema.safeParse({
			serverUrl: serverUrl.trim(),
			email: email.trim(),
			password
		})
		if (!parsed.success) {
			const nextErrors: { serverUrl?: string; email?: string; password?: string } = {}
			for (const issue of parsed.error.issues) {
				const key = issue.path[0]
				if (key === 'serverUrl') nextErrors.serverUrl = issue.message
				if (key === 'email') nextErrors.email = issue.message
				if (key === 'password') nextErrors.password = issue.message
			}
			setFieldErrors(nextErrors)
			return
		}
		setFieldErrors({})
		setBusy(true)
		setSubmitError(null)
		try {
			const cleanUrl = parsed.data.serverUrl.replace(/\/$/, '')
			const authRes = await axios.post(
				`${cleanUrl}/api/auth/sign-in/email`,
				{
					email: parsed.data.email,
					password: parsed.data.password
				},
				{
					headers: {
						'x-huriro-client': 'huriro-mobile',
						'x-huriro-platform': Platform.OS
					},
					validateStatus: () => true
				}
			)
			if (authRes.status >= 300) {
				throw new Error(`Sign-in rejected (${authRes.status})`)
			}
			const authBody = authRes.data as {
				token?: string
				user?: { id?: string; email?: string; name?: string }
			}
			const bearer = authBody.token ?? ''
			if (!bearer || !authBody.user?.id) {
				throw new Error('Server did not return a mobile bearer session token')
			}

			const probeClient = new HuriroMobileApiClient({
				serverUrl: cleanUrl,
				workspaceId: '',
				platform: Platform.OS === 'android' ? 'android' : 'ios',
				getToken: () => bearer
			})
			const list = await probeClient.listWorkspaces()
			const resolvedEmail = authBody.user.email ?? parsed.data.email
			const displayName = authBody.user.name ?? parsed.data.email
			const action = resolvePostSignInAction(list.workspaces)
			if (action.kind === 'boot') {
				await signInWithSession({
					serverUrl: cleanUrl,
					token: bearer,
					workspaceId: action.workspaceId,
					userId: authBody.user.id,
					email: resolvedEmail,
					displayName,
					workspaceName: action.workspaceName
				})
				void hapticSuccess()
				router.replace('/(tabs)/inbox' as never)
				return
			}
			setPendingSignIn({
				serverUrl: cleanUrl,
				token: bearer,
				userId: authBody.user.id,
				email: resolvedEmail,
				displayName,
				workspaces: list.workspaces,
				canCreateWorkspace: list.canCreateWorkspace
			})
			router.push(
				action.kind === 'pick' ? ('/(auth)/pick-workspace' as never) : ('/(auth)/create-workspace' as never)
			)
		} catch (err) {
			setSubmitError(err instanceof Error ? err.message : 'Unable to sign in')
		} finally {
			setBusy(false)
		}
	}

	async function handlePreview() {
		setBusy(true)
		setSubmitError(null)
		try {
			await enterPreview()
			void hapticSuccess()
			router.replace('/(tabs)/inbox' as never)
		} finally {
			setBusy(false)
		}
	}

	function handleExternalAuthHint(providerName: string) {
		void hapticSelection()
		setProviderNotice(
			`${providerName} sign-in opens via your workspace OAuth configuration on ${serverUrl}. Use email & password below if your server is local or previewing.`
		)
		setEmailFormOpen(true)
	}

	return (
		<Container edges={['top', 'bottom']} padding="lg" gap={20} justify="center" keyboardToolbar>
			{/* Quiet Luxury Brand Hero — zero marketing carousel */}
			<View className="items-center pt-6 gap-3">
				<View
					className="h-16 w-16 rounded-3xl items-center justify-center border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<TileMark size={34} />
				</View>
				<View className="items-center gap-1">
					<Text className="text-3xl font-bold tracking-tight" style={{ color: colors.foreground }}>
						{t('mobile.auth.title')}
					</Text>
					<Text className="text-sm text-center" style={{ color: colors.muted }}>
						One local-first workspace for tasks, docs, chat, and mail.
					</Text>
				</View>
			</View>

			{/* Thumb-zone Auth Stack */}
			<View className="gap-3">
				{!emailFormOpen ? (
					<View className="gap-2.5">
						{Platform.OS === 'ios' ? (
							<Button
								variant="primary"
								size="lg"
								isDisabled={busy}
								onPress={() => handleExternalAuthHint('Apple')}
							>
								<Smartphone size={17} color={colors.accentForeground} />
								<Button.Label>Continue with Apple</Button.Label>
							</Button>
						) : null}

						<Button
							variant={Platform.OS === 'ios' ? 'secondary' : 'primary'}
							size="lg"
							isDisabled={busy}
							onPress={() => handleExternalAuthHint('Google')}
						>
							<Cloud size={17} color={Platform.OS === 'ios' ? colors.foreground : colors.accentForeground} />
							<Button.Label>Continue with Google</Button.Label>
						</Button>

						<Button
							variant="secondary"
							size="lg"
							isDisabled={busy}
							onPress={() => handleExternalAuthHint('Passkey')}
						>
							<KeyRound size={17} color={colors.foreground} />
							<Button.Label>Sign in with Passkey</Button.Label>
						</Button>

						<Pressable
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								setEmailFormOpen(true)
							}}
							className="min-h-11 items-center justify-center py-2"
						>
							<View className="flex-row items-center gap-2">
								<Mail size={15} color={colors.accent} />
								<Text className="text-sm font-semibold" style={{ color: colors.accent }}>
									Continue with email & password
								</Text>
							</View>
						</Pressable>
					</View>
				) : (
					<Card className="p-5 rounded-3xl border border-border/60 gap-4">
						<View className="flex-row items-center justify-between">
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								Sign in with email
							</Text>
							<Pressable
								accessibilityRole="button"
								onPress={() => {
									setEmailFormOpen(false)
									setProviderNotice(null)
								}}
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
							>
								<Text className="text-xs font-medium" style={{ color: colors.muted }}>
									All options
								</Text>
							</Pressable>
						</View>

						{providerNotice ? (
							<Alert status="accent">
								<Alert.Indicator />
								<Alert.Content>
									<Alert.Description>{providerNotice}</Alert.Description>
								</Alert.Content>
							</Alert>
						) : null}

						<TextField isInvalid={Boolean(fieldErrors.email)} isRequired>
							<Label>{t('mobile.auth.email')}</Label>
							<Input
								value={email}
								onChangeText={setEmail}
								autoCapitalize="none"
								keyboardType="email-address"
								placeholder="you@company.rw"
							/>
							<FieldError>{fieldErrors.email}</FieldError>
						</TextField>

						<TextField isInvalid={Boolean(fieldErrors.password)} isRequired>
							<Label>{t('mobile.auth.password')}</Label>
							<Input value={password} onChangeText={setPassword} secureTextEntry placeholder="••••••••" />
							<FieldError>{fieldErrors.password}</FieldError>
						</TextField>

						{submitError ? (
							<Alert status="danger">
								<Alert.Indicator />
								<Alert.Content>
									<Alert.Title>Sign-in failed</Alert.Title>
									<Alert.Description>{submitError}</Alert.Description>
								</Alert.Content>
							</Alert>
						) : null}

						<Button variant="primary" size="lg" isDisabled={busy} onPress={() => void handleSignIn()}>
							{busy ? <Spinner size="sm" /> : null}
							<Button.Label>{t('mobile.auth.sign-in')}</Button.Label>
						</Button>
					</Card>
				)}

				<Separator />

				<Button variant="secondary" size="md" isDisabled={busy} onPress={() => void handlePreview()}>
					<Compass size={16} color={colors.accentSoftForeground} />
					<Button.Label>{t('mobile.auth.preview-demo')}</Button.Label>
				</Button>
			</View>

			{/* Discreet Self-Hosted Server Target Switcher */}
			<View className="items-center pb-2 gap-2">
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						setServerDraft(serverUrl)
						setHealthState({ kind: 'idle' })
						setServerSheetOpen(true)
					}}
					hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
					className="flex-row items-center gap-2 rounded-full px-3.5 py-2 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Server size={13} color={isCloudDefault ? colors.muted : colors.accent} />
					<Text numberOfLines={1} className="text-xs font-medium max-w-60" style={{ color: colors.muted }}>
						{isCloudDefault ? 'Huriro Cloud · Self-hosted?' : serverUrl}
					</Text>
					<ChevronDown size={13} color={colors.muted} />
				</Pressable>
			</View>

			<ModalSheet
				visible={serverSheetOpen}
				title="Server Connection"
				subtitle="Connect to Huriro Cloud or your self-hosted instance"
				onClose={() => setServerSheetOpen(false)}
			>
				<View className="gap-3.5">
					<TextField isInvalid={Boolean(fieldErrors.serverUrl)}>
						<Label>{t('mobile.auth.server-url')}</Label>
						<Input
							value={serverDraft}
							onChangeText={(next) => {
								setServerDraft(next)
								setHealthState({ kind: 'idle' })
							}}
							autoCapitalize="none"
							keyboardType="url"
							placeholder="https://huriro.company.com"
						/>
						<FieldError>{fieldErrors.serverUrl}</FieldError>
					</TextField>

					{healthState.kind === 'ok' ? (
						<StatusBadge
							tone="success"
							label={`Verified · ${healthState.label}`}
							icon={<CheckCircle2 size={12} color={colors.success} />}
						/>
					) : healthState.kind === 'error' ? (
						<Alert status="danger">
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Description>{healthState.message}</Alert.Description>
							</Alert.Content>
						</Alert>
					) : null}

					<View className="flex-row gap-2.5">
						<Button
							className="flex-1"
							variant="secondary"
							isDisabled={healthState.kind === 'checking'}
							onPress={() => void handleProbeServer()}
						>
							<Button.Label>
								{healthState.kind === 'checking' ? 'Checking…' : 'Verify & Use Server'}
							</Button.Label>
						</Button>
						<Button
							variant="ghost"
							onPress={() => {
								const fallback = defaultServerUrl()
								setServerDraft(fallback)
								setServerUrl(fallback)
								setServerSheetOpen(false)
							}}
						>
							<Button.Label>Use Cloud</Button.Label>
						</Button>
					</View>
				</View>
			</ModalSheet>
		</Container>
	)
}
