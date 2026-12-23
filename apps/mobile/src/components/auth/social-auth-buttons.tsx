import { t } from '@huriro/i18n'
import * as AppleAuthentication from 'expo-apple-authentication'
import { Alert, Button, Separator, Spinner } from 'heroui-native'
import { useEffect, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { BROWSER_SOCIAL_PROVIDERS, type BrowserSocialProvider } from '../../lib/social-auth-flow'
import { useHuriroColors } from '../../lib/theme'
import { GitHubIcon, GoogleIcon } from './provider-icons'

type SocialProviderId = BrowserSocialProvider | 'apple'

const PROVIDER_META: Record<SocialProviderId, { readonly clientIdKey: string; readonly secretKey: string }> =
	{
		google: { clientIdKey: 'GOOGLE_CLIENT_ID', secretKey: 'GOOGLE_CLIENT_SECRET' },
		github: { clientIdKey: 'GITHUB_CLIENT_ID', secretKey: 'GITHUB_CLIENT_SECRET' },
		apple: { clientIdKey: 'APPLE_CLIENT_ID', secretKey: 'APPLE_CLIENT_SECRET' }
	}

export interface SocialAuthButtonsProps {
	/** Providers the server reports as configured (`/api/v1/auth/providers`). */
	readonly enabledProviders: readonly string[]
	readonly mode: 'sign-in' | 'sign-up'
	/** Disables every button while any auth request is in flight. */
	readonly disabled: boolean
	/** Provider whose browser flow is currently running (shows a spinner). */
	readonly pendingProvider: BrowserSocialProvider | null
	readonly onBrowserProviderPress: (provider: BrowserSocialProvider) => void
	readonly onApplePress: () => void
}

/** Sign in with Apple only exists on iOS devices that support it. */
function useAppleAuthAvailable(): boolean {
	const [available, setAvailable] = useState(false)

	useEffect(() => {
		if (Platform.OS !== 'ios') return
		let cancelled = false
		AppleAuthentication.isAvailableAsync()
			.then((ok) => {
				if (!cancelled) setAvailable(ok)
			})
			.catch(() => {
				if (!cancelled) setAvailable(false)
			})
		return () => {
			cancelled = true
		}
	}, [])

	return available
}

function notConfiguredMessage(provider: SocialProviderId): string {
	const meta = PROVIDER_META[provider]
	return t('auth.social.not-configured', {
		provider: t(`auth.social.${provider}`),
		clientIdKey: meta.clientIdKey,
		secretKey: meta.secretKey
	})
}

/**
 * Google + GitHub (system-browser OAuth) and Apple (native) buttons.
 * Providers the server has not configured stay visible and explain which
 * server variables enable them (§17.15: never silent disabled UI).
 */
export function SocialAuthButtons({
	enabledProviders,
	mode,
	disabled,
	pendingProvider,
	onBrowserProviderPress,
	onApplePress
}: SocialAuthButtonsProps) {
	const colors = useHuriroColors()
	const appleAvailable = useAppleAuthAvailable()
	const [unconfiguredProvider, setUnconfiguredProvider] = useState<SocialProviderId | null>(null)
	const notice =
		unconfiguredProvider && !enabledProviders.includes(unconfiguredProvider)
			? notConfiguredMessage(unconfiguredProvider)
			: null

	function handleBrowserProviderPress(provider: BrowserSocialProvider) {
		if (!enabledProviders.includes(provider)) {
			setUnconfiguredProvider(provider)
			return
		}
		setUnconfiguredProvider(null)
		onBrowserProviderPress(provider)
	}

	function handleApplePress() {
		if (!enabledProviders.includes('apple')) {
			setUnconfiguredProvider('apple')
			return
		}
		setUnconfiguredProvider(null)
		onApplePress()
	}

	return (
		<View className="gap-3">
			<View className="flex-row items-center gap-3">
				<Separator className="flex-1" />
				<Text className="text-xs font-medium" style={{ color: colors.muted }}>
					{t('mobile.auth.social-divider')}
				</Text>
				<Separator className="flex-1" />
			</View>

			<View className="flex-row gap-2.5">
				{BROWSER_SOCIAL_PROVIDERS.map((provider) => {
					const label = provider === 'google' ? t('auth.social.google') : t('auth.social.github')
					const isPending = pendingProvider === provider
					const isEnabled = enabledProviders.includes(provider)
					return (
						<Button
							key={provider}
							className="flex-1"
							variant="secondary"
							size="lg"
							isDisabled={disabled}
							style={{ opacity: isEnabled ? 1 : 0.75 }}
							accessibilityLabel={t('auth.social.continue-with', { provider: label })}
							onPress={() => handleBrowserProviderPress(provider)}
						>
							{isPending ? (
								<Spinner size="sm" />
							) : provider === 'google' ? (
								<GoogleIcon />
							) : (
								<GitHubIcon color={colors.foreground} />
							)}
							<Button.Label>{label}</Button.Label>
						</Button>
					)
				})}
			</View>

			{appleAvailable ? (
				<AppleAuthentication.AppleAuthenticationButton
					buttonType={
						mode === 'sign-up'
							? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
							: AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
					}
					buttonStyle={
						colors.isDark
							? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
							: AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
					}
					cornerRadius={14}
					style={{
						width: '100%',
						height: 48,
						opacity: disabled ? 0.5 : enabledProviders.includes('apple') ? 1 : 0.75
					}}
					onPress={() => {
						if (!disabled) handleApplePress()
					}}
				/>
			) : null}

			{notice ? (
				<Alert status="accent">
					<Alert.Indicator />
					<Alert.Content>
						<Alert.Description>{notice}</Alert.Description>
					</Alert.Content>
				</Alert>
			) : null}
		</View>
	)
}
