import { t } from '@huriro/i18n'
import * as AppleAuthentication from 'expo-apple-authentication'
import * as Linking from 'expo-linking'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Alert, Button, Card, FieldError, Input, Label, Spinner, TextField } from 'heroui-native'
import { CheckCircle2, ChevronDown, Compass, Server } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Pressable, Text, View } from 'react-native'
import { z } from 'zod'
import { Container } from '../../src/components/app/container'
import { SocialAuthButtons, type SocialProvidersStatus } from '../../src/components/auth/social-auth-buttons'
import { ModalSheet, StatusBadge, TileMark } from '../../src/components/ui'
import { fetchBetterAuthSession, getMobileAuthClient, saveAuthServerUrl } from '../../src/lib/auth-client'
import { defaultServerUrl } from '../../src/lib/env'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { completeMobileAuthenticatedSession } from '../../src/lib/post-sign-in'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { signInWithBrowserProvider } from '../../src/lib/social-auth'
import {
	type BrowserSocialProvider,
	discoverAuthProviders,
	formatSocialAuthError
} from '../../src/lib/social-auth-flow'
import { useHuriroColors } from '../../src/lib/theme'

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
	const { oauthError } = useLocalSearchParams<{ oauthError?: string }>()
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
	const [providersStatus, setProvidersStatus] = useState<SocialProvidersStatus>('loading')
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
	const providerReqRef = useRef(0)

	const loadProviders = useCallback(
		async (targetUrl: string, signal?: AbortSignal): Promise<readonly string[] | null> => {
			const reqId = ++providerReqRef.current
			setProvidersStatus('loading')
			const result = await discoverAuthProviders({ serverUrl: targetUrl, signal })
			if (signal?.aborted || reqId !== providerReqRef.current) return null
			if (result.status === 'ready') {
				setEnabledProviders(result.providers)
				setProvidersStatus('ready')
				return result.providers
			}
			setEnabledProviders([])
			setProvidersStatus('error')
			return null
		},
		[]
	)

	useEffect(() => {
		if (!oauthError) return
		setSubmitError(
			formatSocialAuthError(oauthError, {
				accessDenied: t('auth.social.error.access-denied'),
				linkFailed: t('auth.social.error.link-failed'),
				fallback: t('auth.social.error.default')
			})
		)
	}, [oauthError])

	useEffect(() => {
		const controller = new AbortController()
		void loadProviders(serverUrl, controller.signal)
		return () => {
			controller.abort()
		}
	}, [loadProviders, serverUrl])

	useEffect(() => {
		if (providersStatus !== 'error') return
		const sub = AppState.addEventListener('change', (nextState) => {
			if (nextState === 'active') {
				void loadProviders(serverUrl)
			}
		})
		return () => {
			sub.remove()
		}
	}, [loadProviders, providersStatus, serverUrl])

	async function completeAuthenticatedSession(
		cleanUrl: string,
		authBody: BetterAuthUserResponse,
		fallbackEmail: string,
		fallbackName?: string
	) {
		await completeMobileAuthenticatedSession({
			serverUrl: cleanUrl,
			token: authBody.token ?? '',
			user: authBody.user ?? {},
			fallbackEmail,
			fallbackName,
			signInWithSession: async (nextSession) => {
				await signInWithSession(nextSession)
			},
			router,
			multiWorkspaceNav: 'push'
		})
	}

	async function handleProbeServer() {
		const candidate = serverDraft.trim().replace(/\/$/, '')
		if (!z.url().safeParse(candidate).success) {
			setHealthState({ kind: 'error', message: 'Enter a valid https:// server URL.' })
			return
		}
		setHealthState({ kind: 'checking' })
		const controller = new AbortController()
		const timer = setTimeout(() => controller.abort(), 10000)
		try {
			const res = await fetch(`${candidate}/health`, {
				method: 'GET',
				headers: {
					accept: 'application/json',
					'x-huriro-client': 'huriro-mobile'
				},
				credentials: 'omit',
				signal: controller.signal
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
		} finally {
			clearTimeout(timer)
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
			await saveAuthServerUrl(cleanUrl)
			const authClient = getMobileAuthClient(cleanUrl)
			if (mode === 'sign-up') {
				const { data, error } = await authClient.signUp.email({
					name: name.trim(),
					email: parsed.data.email,
					password: parsed.data.password
				})
				if (error) {
					throw new Error(error.message ?? 'Account creation rejected')
				}
				if (!data?.token) {
					void hapticSuccess()
					setInfoNotice('Check your inbox to verify your email address, then sign in.')
					setMode('sign-in')
					return
				}
				await completeAuthenticatedSession(
					cleanUrl,
					{ token: data.token, user: data.user },
					parsed.data.email,
					name.trim()
				)
				return
			}

			const { data, error } = await authClient.signIn.email({
				email: parsed.data.email,
				password: parsed.data.password
			})
			if (error) {
				throw new Error(error.message ?? 'Sign-in rejected')
			}
			const resolvedSession: BetterAuthUserResponse = data?.token
				? { token: data.token, user: data.user }
				: ((await fetchBetterAuthSession(cleanUrl)) ?? {})
			await completeAuthenticatedSession(cleanUrl, resolvedSession, parsed.data.email)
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
			await saveAuthServerUrl(cleanUrl)
			const authClient = getMobileAuthClient(cleanUrl)
			const { data, error } = await authClient.signIn.social({
				provider: 'apple',
				idToken: {
					token: credential.identityToken
				}
			})
			if (error) {
				throw new Error(error.message ?? 'Apple sign-in rejected')
			}
			const directBody: BetterAuthUserResponse =
				data && typeof data === 'object' && 'token' in data ? (data as BetterAuthUserResponse) : {}
			const authBody = directBody.token ? directBody : ((await fetchBetterAuthSession(cleanUrl)) ?? {})
			const fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
				.filter(Boolean)
				.join(' ')
			await completeAuthenticatedSession(cleanUrl, authBody, credential.email ?? '', fullName || undefined)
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
			// On Android warm start, `app/oauth-callback.tsx` is mounted on top and
			// owns workspace bootstrap + navigation so we never double-navigate.
			if (outcome.navigationClaimed) return
			if (outcome.status === 'cancelled') {
				// Dismissed or aborted at the provider — not an error worth a red alert.
				setInfoNotice(t('auth.social.error.access-denied'))
				return
			}
			const { session } = outcome
			await completeAuthenticatedSession(cleanUrl, session, session.user.email ?? '', session.user.name)
		} catch (err) {
			const code = err instanceof Error ? err.message : ''
			setSubmitError(
				formatSocialAuthError(code, {
					accessDenied: t('auth.social.error.access-denied'),
					linkFailed: t('auth.social.error.link-failed'),
					fallback: t('auth.social.error.default')
				})
			)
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
			const authClient = getMobileAuthClient(cleanUrl)
			const { error } = await authClient.requestPasswordReset({
				email: parsed.data.email,
				redirectTo: `${cleanUrl}/reset-password`
			})
			if (error) {
				throw new Error(error.message ?? 'Unable to send reset email')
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
						providersStatus={providersStatus}
						mode={mode}
						disabled={busy}
						pendingProvider={pendingProvider}
						onRetryProviders={() => loadProviders(serverUrl)}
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
