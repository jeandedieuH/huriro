import type { ChatNotificationLevel, NotificationPreferencesDto } from '@huriro/contracts'
import { useEffect, useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { Pill } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { registerExpoPushDevice } from '../../src/lib/push'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function NotificationSettingsScreen() {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const registeredPush = useMobileUiStore((s) => s.registeredPush)
	const setRegisteredPush = useMobileUiStore((s) => s.setRegisteredPush)

	const [prefs, setPrefs] = useState<NotificationPreferencesDto | null>(null)
	const [busy, setBusy] = useState(false)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.getNotificationPreferences()
			.then((data) => {
				if (!cancelled) setPrefs(data)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	async function handleEnablePush() {
		if (!runtime || runtime.isPreview || busy) return
		setBusy(true)
		try {
			const token = await registerExpoPushDevice({
				api: runtime.api,
				platform: Platform.OS === 'android' ? 'android' : 'ios',
				deviceId: `huriro-${Platform.OS}`,
				deviceName: `Huriro ${Platform.OS}`
			})
			if (token) {
				setRegisteredPush(token)
				void hapticSuccess()
			}
		} finally {
			setBusy(false)
		}
	}

	async function updatePrefs(patch: {
		chatLevel?: ChatNotificationLevel
		mobilePushEnabled?: boolean
		quietHoursStart?: string | null
		quietHoursEnd?: string | null
	}) {
		void hapticSelection()
		setPrefs((prev) => (prev ? { ...prev, ...patch } : prev))
		if (runtime && !runtime.isPreview) {
			const next = await runtime.api.updateNotificationPreferences(patch).catch(() => null)
			if (next) setPrefs(next)
		}
	}

	const quietActive = Boolean(prefs?.quietHoursStart && prefs?.quietHoursEnd)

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
				<Pressable
					accessibilityRole="button"
					disabled={busy}
					onPress={() => void handleEnablePush()}
					className="rounded-2xl py-3 px-4 items-center justify-center min-h-12"
					style={{ backgroundColor: registeredPush ? colors.surfaceSecondary : colors.accent }}
				>
					<Text
						className="text-xs font-semibold"
						style={{ color: registeredPush ? colors.foreground : colors.accentForeground }}
					>
						{registeredPush
							? 'Push alerts enabled on this device'
							: busy
								? 'Registering…'
								: 'Enable push notifications'}
					</Text>
				</Pressable>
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
					Quiet Hours
				</Text>
				<Text className="text-xs" style={{ color: colors.muted }}>
					{quietActive
						? `Suppressing alerts ${prefs?.quietHoursStart} – ${prefs?.quietHoursEnd}`
						: 'No quiet hours scheduled'}
				</Text>
				<Pill
					label={quietActive ? 'Disable Quiet Hours (22:00 – 07:00)' : 'Enable Quiet Hours (22:00 – 07:00)'}
					active={quietActive}
					onPress={() =>
						void updatePrefs(
							quietActive
								? { quietHoursStart: null, quietHoursEnd: null }
								: { quietHoursStart: '22:00', quietHoursEnd: '07:00' }
						)
					}
				/>
			</View>
		</Container>
	)
}
