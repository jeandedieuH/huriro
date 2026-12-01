import '../global.css'
import '../src/lib/crypto-polyfill'
import * as Linking from 'expo-linking'
import * as Notifications from 'expo-notifications'
import { Stack, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { HeroUINativeProvider } from 'heroui-native'
import { useEffect } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useUniwind } from 'uniwind'
import { MobileCallSheet } from '../src/components/meetings/mobile-call-sheet'
import { MobileHuddleMiniBar } from '../src/components/meetings/mobile-huddle-mini-bar'
import { parseHuriroDeepLink } from '../src/lib/deep-links'
import { type PushNotificationHintPayload, resolvePushHintTarget } from '../src/lib/push'
import { MobileRuntimeProvider, useMobileRuntime } from '../src/lib/runtime-context'
import { useHuriroColors } from '../src/lib/theme'

function RootNavigator() {
	const router = useRouter()
	const { runtime } = useMobileRuntime()
	const { theme } = useUniwind()
	const colors = useHuriroColors()

	useEffect(() => {
		void SystemUI.setBackgroundColorAsync(colors.background).catch(() => {})
	}, [colors.background])

	useEffect(() => {
		const urlSub = Linking.addEventListener('url', ({ url }) => {
			if (!runtime) return
			const target = parseHuriroDeepLink(url)
			if (target) router.push(target.href as never)
		})

		const notifSub = Notifications.addNotificationResponseReceivedListener((response) => {
			if (!runtime) return
			const data = response.notification.request.content.data as PushNotificationHintPayload
			const target = resolvePushHintTarget(data)
			if (target) router.push(target.href as never)
		})

		return () => {
			urlSub.remove()
			notifSub.remove()
		}
	}, [router, runtime])

	return (
		<>
			<StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
			<Stack
				screenOptions={{
					headerShown: false,
					contentStyle: { backgroundColor: colors.background },
					headerStyle: { backgroundColor: colors.surface },
					headerTintColor: colors.accent,
					headerTitleStyle: { color: colors.foreground },
					headerShadowVisible: false
				}}
			>
				<Stack.Screen name="triage-deck" options={{ presentation: 'modal' }} />
				<Stack.Screen name="task/[id]" />
				<Stack.Screen name="issue/[id]" />
				<Stack.Screen name="chat/[channelId]" />
				<Stack.Screen name="chat/thread/[messageId]" />
				<Stack.Screen name="chat/later" />
				<Stack.Screen name="chat/drafts" />
				<Stack.Screen name="mail/[conversationId]" />
				<Stack.Screen name="mail/compose" options={{ presentation: 'modal' }} />
				<Stack.Screen name="doc/[slug]" />
				<Stack.Screen name="databases/index" />
				<Stack.Screen name="databases/[id]" />
				<Stack.Screen name="meetings/index" />
				<Stack.Screen name="meetings/[id]" />
				<Stack.Screen name="settings/index" options={{ headerShown: true, title: 'Settings' }} />
				<Stack.Screen
					name="settings/availability"
					options={{ headerShown: true, title: 'Availability & OOO' }}
				/>
				<Stack.Screen name="settings/notifications" options={{ headerShown: true, title: 'Notifications' }} />
				<Stack.Screen name="settings/appearance" options={{ headerShown: true, title: 'Appearance' }} />
				<Stack.Screen name="settings/language" options={{ headerShown: true, title: 'Language & Region' }} />
				<Stack.Screen
					name="settings/security"
					options={{ headerShown: true, title: 'Security & Biometrics' }}
				/>
				<Stack.Screen name="settings/offline" options={{ headerShown: true, title: 'Offline & Sync' }} />
				<Stack.Screen name="settings/workspaces" options={{ headerShown: true, title: 'Workspaces' }} />
				<Stack.Screen
					name="settings/workspace-admin"
					options={{ headerShown: true, title: 'Workspace Admin' }}
				/>
			</Stack>
			<MobileHuddleMiniBar />
			<MobileCallSheet />
		</>
	)
}

export default function RootLayout() {
	return (
		<GestureHandlerRootView style={{ flex: 1 }}>
			<KeyboardProvider>
				<SafeAreaProvider>
					<HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
						<MobileRuntimeProvider>
							<RootNavigator />
						</MobileRuntimeProvider>
					</HeroUINativeProvider>
				</SafeAreaProvider>
			</KeyboardProvider>
		</GestureHandlerRootView>
	)
}
