import { activateI18n } from '@huriro/i18n'
import {
	type HuriroSyncEngine,
	PresenceActivityController,
	SyncProvider,
	useSyncStatus
} from '@huriro/sync-client'
import * as Notifications from 'expo-notifications'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useMobileUiStore } from '../stores/mobile-ui-store'
import {
	clearBetterAuthCookies,
	clearPendingOAuthServerUrl,
	fetchBetterAuthSession,
	hasStoredBetterAuthSessionCookie,
	loadAuthServerUrl,
	loadPendingOAuthServerUrl,
	normalizeServerUrl,
	signOutBetterAuth
} from './auth-client'
import { type MobileAuthSession, MobileAuthStore } from './auth-store'
import { defaultServerUrl } from './env'
import { resolveMobileAuthBootstrap } from './post-sign-in'
import { bootstrapMobileRuntime, type MobileRuntime } from './workspace-bootstrap'
import { setPendingSignIn } from './workspace-join'

activateI18n('en')

export type PendingAuthRoute = '/(auth)/pick-workspace' | '/(auth)/create-workspace' | null

interface MobileRuntimeContextValue {
	readonly runtime: MobileRuntime | null
	readonly loading: boolean
	readonly pendingAuthRoute: PendingAuthRoute
	readonly signInWithSession: (session: MobileAuthSession) => Promise<MobileRuntime | null>
	readonly enterPreview: () => Promise<void>
	readonly signOut: () => Promise<void>
}

const MobileRuntimeContext = createContext<MobileRuntimeContextValue | null>(null)
const authStore = new MobileAuthStore()

/**
 * Mirrors web `usePresenceAutoIdle`: AppState background/foreground drives the
 * shared controller, and the current presence state is replayed after a signal
 * socket reconnect (the server drops ephemeral presence on disconnect).
 */
function MobilePresenceBridge({ engine }: { readonly engine: HuriroSyncEngine }) {
	const status = useSyncStatus()
	const controllerRef = useRef<PresenceActivityController | null>(null)

	useEffect(() => {
		const presence = new PresenceActivityController({
			sendPresence: (presenceState) => engine.sendPresence(presenceState)
		})
		controllerRef.current = presence
		presence.setHidden(AppState.currentState !== 'active')
		presence.start()
		const sub = AppState.addEventListener('change', (nextState) => {
			presence.setHidden(nextState !== 'active')
			if (nextState === 'active') {
				void engine.resume()
				presence.onReconnect()
			}
		})
		return () => {
			sub.remove()
			presence.stop()
			controllerRef.current = null
		}
	}, [engine])

	useEffect(() => {
		if (!status.wsConnected) return
		if (controllerRef.current) {
			controllerRef.current.onReconnect()
		} else {
			engine.sendPresence('online')
		}
	}, [engine, status.wsConnected])

	return null
}

export function MobileRuntimeProvider({ children }: { readonly children: ReactNode }) {
	const [runtime, setRuntime] = useState<MobileRuntime | null>(null)
	const [loading, setLoading] = useState(true)
	const [pendingAuthRoute, setPendingAuthRoute] = useState<PendingAuthRoute>(null)
	const setSession = useMobileUiStore((s) => s.setSession)
	const bootEpochRef = useRef(0)

	const boot = useCallback(
		async (opts: {
			readonly session?: MobileAuthSession | null
			readonly preview?: boolean
		}): Promise<MobileRuntime | null> => {
			const epoch = ++bootEpochRef.current
			setLoading(true)
			setPendingAuthRoute(null)
			try {
				const rt = await bootstrapMobileRuntime(opts)
				if (epoch !== bootEpochRef.current) {
					rt.dispose()
					return null
				}
				setRuntime((prev) => {
					prev?.dispose()
					return rt
				})
				setSession(opts.session ?? null, rt.isPreview)
				return rt
			} finally {
				if (epoch === bootEpochRef.current) {
					setLoading(false)
				}
			}
		},
		[setSession]
	)

	useEffect(() => {
		let cancelled = false
		const startupEpoch = bootEpochRef.current

		void (async () => {
			try {
				const saved = await authStore.loadSession()
				if (cancelled || startupEpoch !== bootEpochRef.current) return
				if (saved) {
					await boot({ session: saved })
					return
				}

				// If Better Auth already persisted a valid session cookie in SecureStore
				// (e.g. OAuth returned right before an Android reload or process restart),
				// recover the workspace session instead of bouncing back to Sign In.
				const hasCookie = await hasStoredBetterAuthSessionCookie()
				if (cancelled || startupEpoch !== bootEpochRef.current) return
				if (!hasCookie) {
					setLoading(false)
					return
				}

				const serverUrl =
					(await loadPendingOAuthServerUrl()) ??
					(await loadAuthServerUrl()) ??
					normalizeServerUrl(defaultServerUrl())
				const betterAuthSession = await fetchBetterAuthSession(serverUrl)
				if (cancelled || startupEpoch !== bootEpochRef.current) return
				if (!betterAuthSession) {
					await clearBetterAuthCookies()
					await clearPendingOAuthServerUrl()
					setLoading(false)
					return
				}

				const resolution = await resolveMobileAuthBootstrap({
					serverUrl,
					token: betterAuthSession.token,
					user: betterAuthSession.user,
					fallbackEmail: betterAuthSession.user.email,
					fallbackName: betterAuthSession.user.name
				})
				if (cancelled || startupEpoch !== bootEpochRef.current) return
				await clearPendingOAuthServerUrl()

				if (resolution.kind === 'boot') {
					await authStore.saveSession(resolution.session)
					await boot({ session: resolution.session })
					return
				}

				setPendingSignIn(resolution.pendingSignIn)
				setPendingAuthRoute(resolution.target)
				setLoading(false)
			} catch {
				// Offline or transient startup recovery failure: leave stored Better Auth
				// cookies intact and allow the sign-in screen to load cleanly.
				if (!cancelled && startupEpoch === bootEpochRef.current) {
					setLoading(false)
				}
			}
		})()

		return () => {
			cancelled = true
		}
	}, [boot])

	const signInWithSession = useCallback(
		async (session: MobileAuthSession): Promise<MobileRuntime | null> => {
			await authStore.saveSession(session)
			return await boot({ session })
		},
		[boot]
	)

	const enterPreview = useCallback(async () => {
		await authStore.clearSession()
		await boot({ preview: true })
	}, [boot])

	const signOut = useCallback(async () => {
		bootEpochRef.current += 1
		setPendingAuthRoute(null)
		const currentSession = useMobileUiStore.getState().session ?? (await authStore.loadSession())
		const registeredPush = useMobileUiStore.getState().registeredPush
		if (runtime && !runtime.isPreview && registeredPush?.id) {
			await runtime.api.revokeMobilePushToken(registeredPush.id).catch(() => {})
		}
		useMobileUiStore.getState().setRegisteredPush(null)
		await Notifications.setBadgeCountAsync(0).catch(() => {})
		if (currentSession) {
			await signOutBetterAuth(currentSession.serverUrl, currentSession.token)
		}
		await authStore.clearSession()
		if (runtime) {
			await runtime.engine.signOutAndWipe()
		}
		setRuntime(null)
		setSession(null, false)
	}, [runtime, setSession])

	return (
		<MobileRuntimeContext.Provider
			value={{
				runtime,
				loading,
				pendingAuthRoute,
				signInWithSession,
				enterPreview,
				signOut
			}}
		>
			{runtime ? (
				<SyncProvider engine={runtime.engine}>
					<MobilePresenceBridge engine={runtime.engine} />
					{children}
				</SyncProvider>
			) : (
				children
			)}
		</MobileRuntimeContext.Provider>
	)
}

export function useMobileRuntime(): MobileRuntimeContextValue {
	const ctx = useContext(MobileRuntimeContext)
	if (!ctx) throw new Error('useMobileRuntime must be used inside MobileRuntimeProvider')
	return ctx
}
