import { t } from '@huriro/i18n'
import axios from 'axios'
import * as AppleAuthentication from 'expo-apple-authentication'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { Alert, Button, Card, FieldError, Input, Label, Spinner, TextField } from 'heroui-native'
import { CheckCircle2, ChevronDown, Compass, Server } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { z } from 'zod'
import { Container } from '../../src/components/app/container'
import { SocialAuthButtons } from '../../src/components/auth/social-auth-buttons'
import { ModalSheet, StatusBadge, TileMark } from '../../src/components/ui'
import { HuriroMobileApiClient } from '../../src/lib/api-client'
import { defaultServerUrl } from '../../src/lib/env'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { signInWithBrowserProvider } from '../../src/lib/social-auth'
import type { BrowserSocialProvider } from '../../src/lib/social-auth-flow'
import { useHuriroColors } from '../../src/lib/theme'
import { resolvePostSignInAction, setPendingSignIn } from '../../src/lib/workspace-join'

const SignInSchema = z.object({
	serverUrl: z.url('Enter a valid Huriro server URL'),
	email: z.email('Enter a valid email address'),
	password: z.string().min(8, 'Password must be at least 8 characters')
})

const SignUpSchema = SignInSchema.extend({
	name: z.string().trim().min(1, 'Enter your name').max(120, 'Name is too long')
})

const ForgotSchema = z.object({
	email: z.email('Enter a valid email address')
})

type AuthMode = 'sign-in' | 'sign-up'

interface BetterAuthUserResponse {
	readonly token?: string | undefined
	readonly user?:
		| {
				readonly id?: string | undefined
				readonly email?: string | undefined
				readonly name?: string | undefined
		  }
		| undefined
}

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

	const [enabledProviders, setEnabledProviders] = useState<readonly string[]>([])
	const [pendingProvider, setPendingProvider] = useState<BrowserSocialProvider | null>(null)

	const [mode, setMode] = useState<AuthMode>('sign-in')
	const [name, setName] = useState('')
	const [email, setEmail] = useState('')
	const [password, setPassword] = useState('')
	const [busy, setBusy] = useState(false)
	const [fieldErrors, setFieldErrors] = useState<{
		readonly serverUrl?: string | undefined
		readonly name?: string | undefined
		readonly email?: string | undefined
		readonly password?: string | undefined
	}>({})
	const [submitError, setSubmitError] = useState<string | null>(null)
	const [infoNotice, setInfoNotice] = useState<string | null>(null)

	const [forgotOpen, setForgotOpen] = useState(false)
	const [forgotEmail, setForgotEmail] = useState('')
	const [forgotBusy, setForgotBusy] = useState(false)
	const [forgotError, setForgotError] = useState<string | null>(null)
	const [forgotSent, setForgotSent] = useState(false)

	const isCloudDefault = serverUrl.trim() === defaultServerUrl().trim()

	useEffect(() => {
		let cancelled = false
		const cleanUrl = serverUrl.trim().replace(/\/$/, '')
		void axios
			.get<{ providers?: readonly string[] }>(`${cleanUrl}/api/v1/auth/providers`, {
				timeout: 5000,
				validateStatus: () => true
			})
			.then((res) => {
				if (cancelled) return
				if (res.status >= 200 && res.status < 300 && Array.isArray(res.data?.providers)) {
					setEnabledProviders(res.data.providers)
				} else {
					setEnabledProviders([])
				}
			})
			.catch(() => {
				if (!cancelled) setEnabledProviders([])
			})
		return () => {
			cancelled = true
		}
	}, [serverUrl])

	async function completeAuthenticatedSession(
		cleanUrl: string,
		authBody: BetterAuthUserResponse,
		fallbackEmail: string,
		fallbackName?: string
	) {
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
		const resolvedEmail = authBody.user.email ?? fallbackEmail
		const displayName = authBody.user.name ?? fallbackName ?? fallbackEmail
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
	}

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

	async function handleSubmitEmailAuth() {
		setSubmitError(null)
		setInfoNotice(null)
		const schema = mode === 'sign-up' ? SignUpSchema : SignInSchema
		const parsed = schema.safeParse({
			serverUrl: serverUrl.trim(),
			name: name.trim(),
			email: email.trim(),
			password
		})
		if (!parsed.success) {
			const nextErrors: { serverUrl?: string; name?: string; email?: string; password?: string } = {}
			for (const issue of parsed.error.issues) {
				const key = issue.path[0]
				if (key === 'serverUrl') nextErrors.serverUrl = issue.message
				if (key === 'name') nextErrors.name = issue.message
				if (key === 'email') nextErrors.email = issue.message
				if (key === 'password') nextErrors.password = issue.message
			}
			setFieldErrors(nextErrors)
			return
		}
		setFieldErrors({})
		setBusy(true)
		try {
			const cleanUrl = parsed.data.serverUrl.replace(/\/$/, '')
			const endpoint = mode === 'sign-up' ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email'
			const payload =
				mode === 'sign-up'
					? {
							name: name.trim(),
							email: parsed.data.email,
							password: parsed.data.password
						}
					: {
							email: parsed.data.email,
							password: parsed.data.password
						}
			const authRes = await axios.post<BetterAuthUserResponse>(`${cleanUrl}${endpoint}`, payload, {
				headers: {
					'x-huriro-client': 'huriro-mobile',
					'x-huriro-platform': Platform.OS
				},
				validateStatus: () => true
			})
			if (authRes.status >= 300) {
				const errData = authRes.data as { message?: string; detail?: string } | undefined
				throw new Error(
					errData?.message ??
						errData?.detail ??
						(mode === 'sign-up'
							? `Account creation rejected (${authRes.status})`
							: `Sign-in rejected (${authRes.status})`)
				)
			}
			const authBody = authRes.data ?? {}
			if (mode === 'sign-up' && !authBody.token) {
				void hapticSuccess()
				setInfoNotice('Check your inbox to verify your email address, then sign in.')
				setMode('sign-in')
				return
			}
			await completeAuthenticatedSession(
				cleanUrl,
				authBody,
				parsed.data.email,
				mode === 'sign-up' ? name.trim() : undefined
			)
		} catch (err) {
			setSubmitError(err instanceof Error ? err.message : 'Unable to authenticate')
		} finally {
			setBusy(false)
		}
	}

	async function handleAppleSignIn() {
		if (busy) return
		setBusy(true)
		setSubmitError(null)
		setInfoNotice(null)
		try {
			const credential = await AppleAuthentication.signInAsync({
				requestedScopes: [
					AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
					AppleAuthentication.AppleAuthenticationScope.EMAIL
				]
			})
			if (!credential.identityToken) {
				throw new Error('Apple did not return an identity token.')
			}
			const cleanUrl = serverUrl.trim().replace(/\/$/, '')
			const authRes = await axios.post<BetterAuthUserResponse>(
				`${cleanUrl}/api/auth/sign-in/social`,
				{
					provider: 'apple',
					idToken: {
						token: credential.identityToken
					}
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
				throw new Error(`Apple sign-in rejected (${authRes.status})`)
			}
			const fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
				.filter(Boolean)
				.join(' ')
			await completeAuthenticatedSession(
				cleanUrl,
				authRes.data ?? {},
				credential.email ?? '',
				fullName || undefined
			)
		} catch (err) {
			const code = (err as { code?: string } | null)?.code
			if (code === 'ERR_REQUEST_CANCELED') return
			setSubmitError(err instanceof Error ? err.message : 'Apple sign-in failed')
		} finally {
			setBusy(false)
		}
	}

	async function handleBrowserSocialSignIn(provider: BrowserSocialProvider) {
		if (busy) return
		setSubmitError(null)
		setInfoNotice(null)
		const serverCheck = z.url().safeParse(serverUrl.trim())
		if (!serverCheck.success) {
			setSubmitError('Enter a valid https:// server URL.')
			return
		}
		setBusy(true)
		setPendingProvider(provider)
		try {
			const cleanUrl = serverUrl.trim().replace(/\/$/, '')
			const outcome = await signInWithBrowserProvider({ serverUrl: cleanUrl, provider })
			if (outcome.status === 'cancelled') {
				// Dismissed or aborted at the provider — not an error worth a red alert.
				setInfoNotice(t('auth.social.error.access-denied'))
				return
			}
			const { session } = outcome
			await completeAuthenticatedSession(cleanUrl, session, session.user.email ?? '', session.user.name)
		} catch (err) {
			setSubmitError(err instanceof Error ? err.message : t('auth.social.error.default'))
		} finally {
			setPendingProvider(null)
			setBusy(false)
		}
	}

	async function handleForgotPassword() {
		const parsed = ForgotSchema.safeParse({ email: forgotEmail.trim() })
		if (!parsed.success) {
			setForgotError(parsed.error.issues[0]?.message ?? 'Enter a valid email address')
			return
		}
		setForgotBusy(true)
		setForgotError(null)
		try {
			const cleanUrl = serverUrl.trim().replace(/\/$/, '')
			const res = await axios.post(
				`${cleanUrl}/api/auth/request-password-reset`,
				{
					email: parsed.data.email,
					redirectTo: `${cleanUrl}/reset-password`
				},
				{ validateStatus: () => true }
			)
			if (res.status >= 300) {
				throw new Error(`Unable to send reset email (${res.status})`)
			}
			void hapticSuccess()
			setForgotSent(true)
		} catch (err) {
			setForgotError(err instanceof Error ? err.message : 'Unable to send reset email')
		} finally {
			setForgotBusy(false)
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

	return (
		<Container edges={['top', 'bottom']} padding="lg" gap={20} justify="center" keyboardToolbar>
			{/* Quiet Luxury Brand Hero */}
			<View className="items-center pt-4 gap-3">
				<View
					className="h-16 w-16 rounded-3xl items-center justify-center border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<TileMark size={34} />
				</View>
				<View className="items-center gap-1">
					<Text className="text-3xl font-bold tracking-tight" style={{ color: colors.foreground }}>
						{mode === 'sign-up' ? t('mobile.auth.create-account') : t('mobile.auth.title')}
					</Text>
					<Text className="text-sm text-center" style={{ color: colors.muted }}>
						One local-first workspace for tasks, docs, chat, and mail.
					</Text>
				</View>
			</View>

			{/* Primary Auth Card */}
			<View className="gap-3">
				<Card className="p-5 rounded-3xl border border-border/60 gap-4">
					<View
						className="flex-row rounded-2xl p-1 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						{(['sign-in', 'sign-up'] as const).map((tab) => {
							const active = mode === tab
							return (
								<Pressable
									key={tab}
									accessibilityRole="tab"
									accessibilityState={{ selected: active }}
									onPress={() => {
										void hapticSelection()
										setMode(tab)
										setFieldErrors({})
										setSubmitError(null)
										setInfoNotice(null)
									}}
									className="flex-1 rounded-xl py-2.5 items-center justify-center min-h-10"
									style={{
										backgroundColor: active ? colors.surface : 'transparent'
									}}
								>
									<Text
										className="text-xs font-semibold"
										style={{ color: active ? colors.foreground : colors.muted }}
									>
										{tab === 'sign-in' ? t('mobile.auth.sign-in') : t('mobile.auth.create-account')}
									</Text>
								</Pressable>
							)
						})}
					</View>

					{infoNotice ? (
						<Alert status="accent">
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Description>{infoNotice}</Alert.Description>
							</Alert.Content>
						</Alert>
					) : null}

					{mode === 'sign-up' ? (
						<TextField isInvalid={Boolean(fieldErrors.name)} isRequired>
							<Label>{t('mobile.auth.full-name')}</Label>
							<Input value={name} onChangeText={setName} autoCapitalize="words" placeholder="Aline Uwimana" />
							<FieldError>{fieldErrors.name}</FieldError>
						</TextField>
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

					{mode === 'sign-in' ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								setForgotEmail(email)
								setForgotError(null)
								setForgotSent(false)
								setForgotOpen(true)
							}}
							className="self-end -mt-2 py-1"
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
						>
							<Text className="text-xs font-medium" style={{ color: colors.accent }}>
								{t('mobile.auth.forgot-password')}
							</Text>
						</Pressable>
					) : null}

					{submitError ? (
						<Alert status="danger">
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Title>{mode === 'sign-up' ? 'Sign-up failed' : 'Sign-in failed'}</Alert.Title>
								<Alert.Description>{submitError}</Alert.Description>
							</Alert.Content>
						</Alert>
					) : null}

					<Button variant="primary" size="lg" isDisabled={busy} onPress={() => void handleSubmitEmailAuth()}>
						{busy ? <Spinner size="sm" /> : null}
						<Button.Label>
							{mode === 'sign-up' ? t('mobile.auth.create-account') : t('mobile.auth.sign-in')}
						</Button.Label>
					</Button>

					<SocialAuthButtons
						enabledProviders={enabledProviders}
						mode={mode}
						disabled={busy}
						pendingProvider={pendingProvider}
						onBrowserProviderPress={(provider) => void handleBrowserSocialSignIn(provider)}
						onApplePress={() => void handleAppleSignIn()}
					/>
				</Card>

				<Button variant="secondary" size="md" isDisabled={busy} onPress={() => void handlePreview()}>
					<Compass size={16} color={colors.accentSoftForeground} />
					<Button.Label>{t('mobile.auth.preview-demo')}</Button.Label>
				</Button>
			</View>

			{/* Server Target & Legal Links */}
			<View className="items-center pb-2 gap-3">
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

				<View className="flex-row items-center gap-3">
					<Pressable
						accessibilityRole="link"
						onPress={() => void Linking.openURL('https://huriro.xyz/privacy')}
					>
						<Text className="text-xs underline" style={{ color: colors.muted }}>
							Privacy Policy
						</Text>
					</Pressable>
					<Text className="text-xs" style={{ color: colors.inkTertiary }}>
						·
					</Text>
					<Pressable
						accessibilityRole="link"
						onPress={() => void Linking.openURL('https://huriro.xyz/terms')}
					>
						<Text className="text-xs underline" style={{ color: colors.muted }}>
							Terms of Service
						</Text>
					</Pressable>
				</View>
			</View>

			<ModalSheet
				visible={forgotOpen}
				title={t('mobile.auth.forgot-password')}
				subtitle="We will email you a password reset link"
				onClose={() => setForgotOpen(false)}
			>
				<View className="gap-3.5">
					{forgotSent ? (
						<Alert status="accent">
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Description>
									If an account exists for {forgotEmail.trim()}, a reset link has been sent to your inbox.
								</Alert.Description>
							</Alert.Content>
						</Alert>
					) : (
						<>
							<TextField isInvalid={Boolean(forgotError)}>
								<Label>{t('mobile.auth.email')}</Label>
								<Input
									value={forgotEmail}
									onChangeText={setForgotEmail}
									autoCapitalize="none"
									keyboardType="email-address"
									placeholder="you@company.rw"
								/>
								<FieldError>{forgotError}</FieldError>
							</TextField>
							<Button
								variant="primary"
								size="lg"
								isDisabled={forgotBusy}
								onPress={() => void handleForgotPassword()}
							>
								{forgotBusy ? <Spinner size="sm" /> : null}
								<Button.Label>Send reset link</Button.Label>
							</Button>
						</>
					)}
				</View>
			</ModalSheet>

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
