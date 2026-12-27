import '../global.css'
import '../src/lib/crypto-polyfill'
import {
	buildDndPatch,
	isDndActive,
	type MobileQuickActionId,
	resolveAvailabilityDurationIso,
	shouldRequireBiometricUnlock
} from '@huriro/sync-client'
import * as Linking from 'expo-linking'
import * as Notifications from 'expo-notifications'
import { Stack, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import * as WebBrowser from 'expo-web-browser'
import { HeroUINativeProvider } from 'heroui-native'
import { ShieldCheck } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Pressable, Text, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useUniwind } from 'uniwind'
import { ChatRealtimeBridge } from '../src/components/chat/chat-realtime-bridge'
import { VoiceNoteMiniPlayer } from '../src/components/chat/voice-note-mini-player'
import { MobileCallSheet } from '../src/components/meetings/mobile-call-sheet'
import { MobileHuddleMiniBar } from '../src/components/meetings/mobile-huddle-mini-bar'
import { MobileNotificationsBridge } from '../src/components/notifications/mobile-notifications-bridge'
import { updateMobileAvailability } from '../src/lib/availability-actions'
import { authenticateWithBiometrics } from '../src/lib/biometrics'
import { parseHuriroDeepLink } from '../src/lib/deep-links'
import { publishWidgetSnapshots, registerAppQuickActions } from '../src/lib/os-bridges'
import {
	configureMobileNotifications,
	handleInteractivePushResponse,
	type PushNotificationHintPayload,
	registerInteractivePushCategories
} from '../src/lib/push'
import { MobileRuntimeProvider, useMobileRuntime } from '../src/lib/runtime-context'
import { isSocialAuthCallbackPath } from '../src/lib/social-auth-flow'
import { useHuriroColors } from '../src/lib/theme'
import { useMobileAvailabilityStore } from '../src/stores/availability-store'
import { useMobileUiStore } from '../src/stores/mobile-ui-store'

// Required by expo-web-browser so auth sessions complete cleanly across platforms.
WebBrowser.maybeCompleteAuthSession()

function RootNavigator() {
	const router = useRouter()
	const { runtime, signInWithSession } = useMobileRuntime()
	const { theme } = useUniwind()
	const colors = useHuriroColors()
	const openSheet = useMobileUiStore((s) => s.openSheet)
	const openAiWithPrompt = useMobileUiStore((s) => s.openAiWithPrompt)
	const session = useMobileUiStore((s) => s.session)
	const biometricLockEnabled = useMobileUiStore((s) => s.biometricLockEnabled)
	const biometricTimeout = useMobileUiStore((s) => s.biometricTimeout)

	const [locked, setLocked] = useState(false)
	const [unlocking, setUnlocking] = useState(false)
	const backgroundedAtRef = useRef<number | null>(null)

	useEffect(() => {
		void SystemUI.setBackgroundColorAsync(colors.background).catch(() => {})
	}, [colors.background])

	const triggerQuickAction = useCallback(
		(actionId: MobileQuickActionId) => {
			if (!runtime) return
			if (actionId === 'new_task') {
				openSheet('quick-capture')
				return
			}
			if (actionId === 'search') {
				openSheet('search')
				return
			}
			if (actionId === 'voice_note') {
				router.push('/(tabs)/chat?recordVoice=1' as never)
				return
			}
			if (actionId === 'toggle_dnd') {
				const cur = useMobileAvailabilityStore.getState().myAvailability
				const active = isDndActive(cur)
				const patch = cur
					? buildDndPatch(cur, active ? null : resolveAvailabilityDurationIso('1h'))
					: { dndUntil: active ? null : resolveAvailabilityDurationIso('1h') }
				void updateMobileAvailability(runtime.engine, runtime, patch).catch(() => {})
				router.push('/settings/availability' as never)
			}
		},
		[openSheet, router, runtime]
	)

	const unlockWithBiometrics = useCallback(async () => {
		if (unlocking) return
		setUnlocking(true)
		try {
			const res = await authenticateWithBiometrics({ promptMessage: 'Unlock Huriro' })
			if (res.ok) setLocked(false)
		} finally {
			setUnlocking(false)
		}
	}, [unlocking])

	useEffect(() => {
		void configureMobileNotifications()
		void registerInteractivePushCategories()
		return registerAppQuickActions(triggerQuickAction)
	}, [triggerQuickAction])

	useEffect(() => {
		if (!runtime) return
		const workspaceName = session?.workspaceName ?? 'Huriro Workspace'
		void publishWidgetSnapshots({
			engine: runtime.engine,
			storage: runtime.storage,
			workspaceName
		}).catch(() => {})
	}, [runtime, session?.workspaceName])

	useEffect(() => {
		const sub = AppState.addEventListener('change', (nextState) => {
			if (nextState === 'background' || nextState === 'inactive') {
				if (backgroundedAtRef.current === null) {
					backgroundedAtRef.current = Date.now()
				}
				// Mobile has no pagehide/visibility flush; preserve the debounced
				// replica before the OS can suspend or kill the process.
				void runtime?.engine.persistReplica().catch(() => {})
				return
			}
			if (nextState === 'active') {
				const shouldLock = shouldRequireBiometricUnlock({
					enabled: biometricLockEnabled,
					timeoutMode: biometricTimeout,
					backgroundedAtMs: backgroundedAtRef.current
				})
				backgroundedAtRef.current = null
				if (shouldLock && runtime) {
					setLocked(true)
					void unlockWithBiometrics()
				}
			}
		})
		return () => sub.remove()
	}, [biometricLockEnabled, biometricTimeout, runtime, unlockWithBiometrics])

	// Warm-start & notification response dedupe: the same notification/link can
	// deliver twice (resume + listener replay + cold-start getLastNotificationResponseAsync).
	const lastNavRef = useRef<{ href: string; at: number } | null>(null)
	const handledResponseIdsRef = useRef<Set<string>>(new Set())

	const processNotificationResponse = useCallback(
		(response: Notifications.NotificationResponse) => {
			if (!runtime) return
			const key = `${response.notification.request.identifier}:${response.actionIdentifier}`
			if (handledResponseIdsRef.current.has(key)) return
			handledResponseIdsRef.current.add(key)

			const data = response.notification.request.content.data as PushNotificationHintPayload
			const userText =
				'userText' in response && typeof response.userText === 'string' ? response.userText : undefined
			let activeEngine = runtime.engine
			void handleInteractivePushResponse({
				actionIdentifier: response.actionIdentifier,
				userText,
				payload: data,
				runtime: {
					isPreview: runtime.isPreview,
					workspaceId: runtime.engine.workspaceId,
					api: runtime.api
				},
				switchWorkspace:
					!runtime.isPreview && session
						? async (targetWorkspaceId) => {
								const list = await runtime.api.listWorkspaces().catch(() => null)
								const match = list?.workspaces.find((ws) => ws.id === targetWorkspaceId)
								if (!match) return undefined
								const nextRt = await signInWithSession({
									...session,
									workspaceId: match.id,
									workspaceName: match.name
								})
								if (!nextRt) return undefined
								activeEngine = nextRt.engine
								return {
									isPreview: nextRt.isPreview,
									workspaceId: nextRt.engine.workspaceId,
									api: nextRt.api
								}
							}
						: undefined
			}).then((outcome) => {
				void Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => {})
				void activeEngine.syncNow()
				if (outcome.navigateHref) {
					router.push(outcome.navigateHref as never)
				}
			})
		},
		[router, runtime, session, signInWithSession]
	)

	useEffect(() => {
		const urlSub = Linking.addEventListener('url', ({ url }) => {
			// OAuth return links are owned by `social-auth.ts` and `app/oauth-callback.tsx`.
			if (isSocialAuthCallbackPath(url)) return
			if (!runtime) return
			const target = parseHuriroDeepLink(url)
			if (!target) return
			const now = Date.now()
			if (
				lastNavRef.current &&
				lastNavRef.current.href === target.href &&
				now - lastNavRef.current.at < 2000
			) {
				return
			}
			lastNavRef.current = { href: target.href, at: now }
			if (target.kind === 'ai') {
				if (target.prompt) openAiWithPrompt(target.prompt)
				else openSheet('ai')
				return
			}
			if (target.kind === 'quick_action') {
				triggerQuickAction(target.action)
				return
			}
			router.push(target.href as never)
		})

		const notifSub = Notifications.addNotificationResponseReceivedListener(processNotificationResponse)

		// Cold-start launch from tapping a notification while app was killed.
		if (runtime) {
			void Notifications.getLastNotificationResponseAsync()
				.then((last) => {
					if (last) processNotificationResponse(last)
				})
				.catch(() => {})
		}

		return () => {
			urlSub.remove()
			notifSub.remove()
		}
	}, [openAiWithPrompt, openSheet, processNotificationResponse, router, runtime, triggerQuickAction])

	return (
		<>
			<StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
			{runtime ? (
				<>
					<ChatRealtimeBridge />
					<MobileNotificationsBridge />
				</>
			) : null}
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
				<Stack.Screen name="oauth-callback" options={{ animation: 'none' }} />
				<Stack.Screen name="triage-deck" options={{ presentation: 'modal' }} />
				<Stack.Screen name="task/[id]" />
				<Stack.Screen name="tasks-trash" />
				<Stack.Screen name="approval/[id]" />
				<Stack.Screen name="projects/index" />
				<Stack.Screen name="projects/[key]" />
				<Stack.Screen
					name="projects/[key]/settings"
					options={{ headerShown: true, title: 'Project Settings' }}
				/>
				<Stack.Screen name="chat/[channelId]" />
				<Stack.Screen name="chat/thread/[messageId]" />
				<Stack.Screen name="chat/later" />
				<Stack.Screen name="chat/drafts" />
				<Stack.Screen name="chat/groups" />
				<Stack.Screen name="mail/[conversationId]" />
				<Stack.Screen name="mail/compose" options={{ presentation: 'modal' }} />
				<Stack.Screen name="doc/[slug]" />
				<Stack.Screen name="databases/index" />
				<Stack.Screen name="databases/[id]" />
				<Stack.Screen name="meetings/index" />
				<Stack.Screen name="meetings/[id]" />
				<Stack.Screen name="share-intake" options={{ presentation: 'modal' }} />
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
			<VoiceNoteMiniPlayer />
			<MobileHuddleMiniBar />
			<MobileCallSheet />
			{locked ? (
				<View
					style={{
						position: 'absolute',
						top: 0,
						right: 0,
						bottom: 0,
						left: 0,
						zIndex: 200,
						backgroundColor: colors.background,
						alignItems: 'center',
						justifyContent: 'center',
						padding: 24,
						gap: 16
					}}
				>
					<View
						className="h-16 w-16 rounded-3xl items-center justify-center"
						style={{ backgroundColor: `${colors.accent}18` }}
					>
						<ShieldCheck size={30} color={colors.accent} />
					</View>
					<Text className="text-lg font-bold" style={{ color: colors.foreground }}>
						Huriro Locked
					</Text>
					<Text className="text-xs text-center" style={{ color: colors.muted }}>
						Authenticate with Face ID / Touch ID / device biometrics to resume your workspace.
					</Text>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Unlock Huriro"
						disabled={unlocking}
						onPress={() => void unlockWithBiometrics()}
						className="h-12 px-6 rounded-2xl items-center justify-center"
						style={{ backgroundColor: colors.accent }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{unlocking ? 'Verifying…' : 'Unlock with Biometrics'}
						</Text>
					</Pressable>
				</View>
			) : null}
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
