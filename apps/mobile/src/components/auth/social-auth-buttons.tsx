import { t } from '@huriro/i18n'
import * as AppleAuthentication from 'expo-apple-authentication'
import { Button, Separator, Spinner } from 'heroui-native'
import { useEffect, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { BROWSER_SOCIAL_PROVIDERS, type BrowserSocialProvider } from '../../lib/social-auth-flow'
import { useHuriroColors } from '../../lib/theme'
import { GitHubIcon, GoogleIcon } from './provider-icons'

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

/**
 * Google + GitHub (system-browser OAuth) and Apple (native) buttons.
 * Only providers the server has configured are rendered, so users never tap a
 * dead button; the whole section disappears when none are available.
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

	const browserProviders = BROWSER_SOCIAL_PROVIDERS.filter((provider) => enabledProviders.includes(provider))
	const showApple = appleAvailable && enabledProviders.includes('apple')
	if (browserProviders.length === 0 && !showApple) return null

	return (
		<View className="gap-3">
			<View className="flex-row items-center gap-3">
				<Separator className="flex-1" />
				<Text className="text-xs font-medium" style={{ color: colors.muted }}>
					{t('mobile.auth.social-divider')}
				</Text>
				<Separator className="flex-1" />
			</View>

			{browserProviders.length > 0 ? (
				<View className="flex-row gap-2.5">
					{browserProviders.map((provider) => {
						const label = provider === 'google' ? t('auth.social.google') : t('auth.social.github')
						const isPending = pendingProvider === provider
						return (
							<Button
								key={provider}
								className="flex-1"
								variant="secondary"
								size="lg"
								isDisabled={disabled}
								accessibilityLabel={t('auth.social.continue-with', { provider: label })}
								onPress={() => onBrowserProviderPress(provider)}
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
			) : null}

			{showApple ? (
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
					style={{ width: '100%', height: 48, opacity: disabled ? 0.5 : 1 }}
					onPress={() => {
						if (!disabled) onApplePress()
					}}
				/>
			) : null}
		</View>
	)
}
