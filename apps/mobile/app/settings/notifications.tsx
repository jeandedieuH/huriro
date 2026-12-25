import type { ChatNotificationLevel, NotificationPreferencesDto } from '@huriro/contracts'
import { useEffect, useState } from 'react'
import { Linking, Platform, Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { Pill } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import {
	getMobilePushPermissionStatus,
	getOrCreateMobileDeviceId,
	registerExpoPushDevice
} from '../../src/lib/push'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

function detectDeviceTimezone(): string {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
	} catch {
		return 'UTC'
	}
}

export default function NotificationSettingsScreen() {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const registeredPush = useMobileUiStore((s) => s.registeredPush)
	const setRegisteredPush = useMobileUiStore((s) => s.setRegisteredPush)

	const [prefs, setPrefs] = useState<NotificationPreferencesDto | null>(null)
	const [permStatus, setPermStatus] = useState<'granted' | 'denied' | 'undetermined'>('undetermined')
	const [busy, setBusy] = useState(false)

	useEffect(() => {
		let cancelled = false
		void getMobilePushPermissionStatus().then((status) => {
			if (!cancelled) setPermStatus(status)
		})
		if (!runtime || runtime.isPreview) return
		void Promise.all([
			runtime.api.getNotificationPreferences(),
			runtime.api.listMobilePushTokens().catch(() => []),
			getOrCreateMobileDeviceId()
		])
			.then(([data, tokens, deviceId]) => {
				if (cancelled) return
				setPrefs(data)
				const mine = tokens.find((tok) => tok.deviceId === deviceId && tok.revokedAt === null)
				if (mine) setRegisteredPush(mine)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime, setRegisteredPush])

	async function handleEnablePush() {
		if (!runtime || runtime.isPreview || busy) return
		setBusy(true)
		try {
			const token = await registerExpoPushDevice({
				api: runtime.api,
				platform: Platform.OS === 'android' ? 'android' : 'ios'
			})
			const status = await getMobilePushPermissionStatus()
			setPermStatus(status)
			if (token) {
				setRegisteredPush(token)
				if (prefs && !prefs.mobilePushEnabled) {
					await updatePrefs({ mobilePushEnabled: true })
				}
				void hapticSuccess()
			}
		} finally {
			setBusy(false)
		}
	}

	async function handleDisablePush() {
		if (!runtime || runtime.isPreview || busy) return
		setBusy(true)
		try {
			if (registeredPush?.id) {
				await runtime.api.revokeMobilePushToken(registeredPush.id).catch(() => {})
			}
			setRegisteredPush(null)
			void hapticSelection()
		} finally {
			setBusy(false)
		}
	}

	async function updatePrefs(patch: {
		chatLevel?: ChatNotificationLevel
		mobilePushEnabled?: boolean
		emailInstantEnabled?: boolean
		quietHoursStart?: string | null
		quietHoursEnd?: string | null
		timezone?: string
	}) {
		void hapticSelection()
		setPrefs((prev) => (prev ? { ...prev, ...patch } : prev))
		if (runtime && !runtime.isPreview) {
			const next = await runtime.api.updateNotificationPreferences(patch).catch(() => null)
			if (next) setPrefs(next)
		}
	}

	const quietActive = Boolean(prefs?.quietHoursStart && prefs?.quietHoursEnd)
	const emailInstantActive = prefs?.emailInstantEnabled ?? true

	return (
		<Container padding="md" gap={16}>
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Mobile Push Alerts
				</Text>
				<Text className="text-xs leading-4" style={{ color: colors.muted }}>
					Push notifications carry hint identifiers only (`entityType`, `entityId`, `deepLink`). Full content
					is fetched after verifying your workspace session.
				</Text>
				{permStatus === 'denied' ? (
					<>
						<Text className="text-xs leading-4" style={{ color: colors.warning }}>
							Notifications are blocked in your device settings. Enable them in System Settings to receive
							push alerts.
						</Text>
						<Pressable
							accessibilityRole="button"
							onPress={() => void Linking.openSettings().catch(() => {})}
							className="rounded-2xl py-3 px-4 items-center justify-center min-h-12 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								Open System Settings
							</Text>
						</Pressable>
					</>
				) : registeredPush ? (
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={() => void handleDisablePush()}
						className="rounded-2xl py-3 px-4 items-center justify-center min-h-12 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
							{busy ? 'Disabling…' : 'Disable push on this device'}
						</Text>
					</Pressable>
				) : (
					<Pressable
						accessibilityRole="button"
						disabled={busy}
						onPress={() => void handleEnablePush()}
						className="rounded-2xl py-3 px-4 items-center justify-center min-h-12"
						style={{ backgroundColor: colors.accent }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							{busy ? 'Registering…' : 'Enable push notifications'}
						</Text>
					</Pressable>
				)}
			</View>

			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Chat Notification Level
				</Text>
				<View className="flex-row flex-wrap gap-2">
					{(['all', 'mentions', 'none'] as const).map((lvl) => (
						<Pill
							key={lvl}
							label={lvl === 'all' ? 'All messages' : lvl === 'mentions' ? 'Mentions only' : 'Muted'}
							active={(prefs?.chatLevel ?? 'mentions') === lvl}
							onPress={() => void updatePrefs({ chatLevel: lvl })}
						/>
					))}
				</View>
			</View>

			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Email Alerts
				</Text>
				<Text className="text-xs" style={{ color: colors.muted }}>
					Receive instant emails for @mentions, DMs, assignments, and agent approvals.
				</Text>
				<Pill
					label={emailInstantActive ? 'Instant emails enabled' : 'Instant emails paused'}
					active={emailInstantActive}
					onPress={() => void updatePrefs({ emailInstantEnabled: !emailInstantActive })}
				/>
			</View>

			<View
				className="rounded-2xl p-4 gap-2.5 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Quiet Hours
				</Text>
				<Text className="text-xs" style={{ color: colors.muted }}>
					{quietActive
						? `Suppressing alerts ${prefs?.quietHoursStart} – ${prefs?.quietHoursEnd} (${prefs?.timezone ?? 'UTC'})`
						: 'No quiet hours scheduled'}
				</Text>
				<Pill
					label={quietActive ? 'Disable Quiet Hours (22:00 – 07:00)' : 'Enable Quiet Hours (22:00 – 07:00)'}
					active={quietActive}
					onPress={() =>
						void updatePrefs(
							quietActive
								? { quietHoursStart: null, quietHoursEnd: null }
								: {
										quietHoursStart: '22:00',
										quietHoursEnd: '07:00',
										timezone: detectDeviceTimezone()
									}
						)
					}
				/>
			</View>
		</Container>
	)
}
