import { activateI18n, i18n, t } from '@huriro/i18n'
import { SyncProvider, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { I18nProvider } from '@lingui/react'
import {
	createRootRoute,
	HeadContent,
	Outlet,
	Scripts,
	useNavigate,
	useRouterState
} from '@tanstack/react-router'
import { lazy, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { AppShell } from '@/components/app-shell/app-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { Toaster } from '@/components/ui/toast'
import { AuthGate } from '@/features/auth/components/auth-gate'
import { AuthLayout } from '@/features/auth/components/auth-layout'
import { OnboardingForm } from '@/features/auth/components/onboarding-form'
import { AuthFlowProvider } from '@/features/auth/context'
import { usePresenceAutoIdle } from '@/features/availability/hooks/use-availability'
import { useAvailabilityStore } from '@/features/availability/store/availability-store'
import { ChatSidebarHeaderAction, ChatSidebarNav } from '@/features/chat/components/chat-sidebar-nav'
import { selectTotalChatUnread, setChatReadBroadcaster, useChatStore } from '@/features/chat/store/chat-store'
import {
	DocsSidebarFooterUtility,
	DocsSidebarHeaderAction,
	DocsSidebarNav
} from '@/features/docs/components/docs-sidebar-nav'
import { useDocPresenceStore } from '@/features/docs/stores/doc-presence-store'
import { useKeyboardShortcuts } from '@/features/keyboard/use-keyboard-shortcuts'
import {
	InboxSidebarFooterUtility,
	InboxSidebarHeaderAction,
	InboxSidebarNav
} from '@/features/notifications/components/inbox-sidebar-nav'
import {
	executeDesktopNotificationAction,
	executeDesktopNotificationReply
} from '@/features/notifications/desktop-notification-actions'
import { useNotificationArrivals } from '@/features/notifications/hooks/use-notification-arrivals'
import { SettingsSidebarNav } from '@/features/settings/components/settings-sidebar-nav'
import { isSettingsSection } from '@/features/settings/settings-sections'
import { ConnectionIndicator } from '@/features/sync/components/connection-indicator'
import { SyncStatusBanner } from '@/features/sync/components/sync-status-banner'
import {
	TasksSidebarFooterUtility,
	TasksSidebarHeaderAction,
	TasksSidebarNav
} from '@/features/tasks/components/tasks-sidebar-nav'
import { type SocialProviderId, signOut } from '@/lib/auth'
import {
	ackDesktopCaptureDraft,
	getDesktopBridge,
	listDesktopCaptureQueue,
	resolveDesktopDeepLinkPath,
	setDesktopBadgeCount,
	subscribeDesktopCaptureQueueFlush,
	subscribeDesktopNotificationAction,
	subscribeDesktopNotificationReply,
	syncDesktopSpellcheckLocale,
	syncDesktopTitleBarTheme
} from '@/lib/desktop-bridge'
import {
	DESTINATION_PATHS,
	destinationFromPathname,
	isAllowedOnboardingPath,
	isAuthPathname,
	isOnboardingInviteUrl,
	isPublicDocPathname,
	isPublicIntakePathname,
	isPublicMeetingPathname,
	isPublicRoadmapPathname,
	projectHref,
	registerAppNavigator,
	registerAppPathNavigator,
	registerChatNavigator,
	registerDocNavigator,
	registerMailNavigator,
	registerProjectNavigator,
	registerSettingsSectionNavigator,
	registerTaskNavigator,
	resolvePostOnboardingRedirect,
	sanitizeRedirectPath
} from '@/lib/navigation'
import { buildSignedOAuthQuery, continueOAuth, isOAuthPagePathname } from '@/lib/oauth'
import {
	type BootstrappedWorkspace,
	bootstrapWorkspace,
	isAuthRequired,
	isOnboardingRequired,
	type OnboardingRequired
} from '@/lib/sync-bootstrap'
import { useUnreadBadge } from '@/lib/use-unread-badge'
import { syncExistingWebPushSubscription, unsubscribeCurrentBrowserFromWebPush } from '@/lib/web-push'
import { startWebVitalsRum } from '@/lib/web-vitals'
import { useWorkspace, WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import globalsCss from '@/styles/globals.css?url'

const CommandPalette = lazy(() =>
	import('@/features/search/components/command-palette').then((m) => ({ default: m.CommandPalette }))
)
const ConflictResolverDialog = lazy(() =>
	import('@/features/sync/components/conflict-resolver-dialog').then((m) => ({
		default: m.ConflictResolverDialog
	}))
)
const ShortcutsDialog = lazy(() =>
	import('@/features/keyboard/shortcuts-dialog').then((m) => ({ default: m.ShortcutsDialog }))
)
const ImportDialog = lazy(() =>
	import('@/features/imports/components/import-dialog').then((m) => ({ default: m.ImportDialog }))
)
const AiAssistantDrawer = lazy(() =>
	import('@/features/ai-assistant/components/ai-assistant-drawer').then((m) => ({
		default: m.AiAssistantDrawer
	}))
)
const ActiveCallDock = lazy(() =>
	import('@/features/meetings/components/active-call-dock').then((m) => ({
		default: m.ActiveCallDock
	}))
)
const TemplateGalleryDialog = lazy(() =>
	import('@/features/templates/components/template-gallery-dialog').then((m) => ({
		default: m.TemplateGalleryDialog
	}))
)

activateI18n('en')

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: 'utf-8' },
			{ name: 'viewport', content: 'width=device-width, initial-scale=1' },
			{ name: 'theme-color', content: '#18181b' },
			{ title: 'Huriro' }
		],
		links: [
			{ rel: 'stylesheet', href: globalsCss },
			{ rel: 'manifest', href: '/manifest.webmanifest' },
			{ rel: 'icon', type: 'image/png', href: '/images/icon.png' },
			{ rel: 'apple-touch-icon', href: '/images/icon.png' }
		]
	}),
	shellComponent: RootDocument,
	component: RootComponent
})

// Always SSR'd document shell — app content is client-only (start.ts: defaultSsr).
function RootDocument({ children }: { readonly children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				<HeadContent />
			</head>
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	)
}

type BootPhase =
	| { readonly kind: 'booting' }
	| {
			readonly kind: 'auth'
			readonly needsSetup: boolean
			readonly socialProviders: readonly SocialProviderId[]
			readonly authError?: string | undefined
	  }
	| {
			readonly kind: 'onboarding'
			readonly needsSetup: boolean
			readonly canCreateWorkspace: boolean
			readonly user: OnboardingRequired['user']
	  }
	| { readonly kind: 'ready'; readonly boot: BootstrappedWorkspace }

function RootComponent() {
	const navigate = useNavigate()
	const theme = useUiStore((s) => s.theme)
	const [phase, setPhase] = useState<BootPhase>({ kind: 'booting' })
	// Bumped by auth/onboarding actions to re-run bootstrap; preview bypasses the api probe.
	const [bootAttempt, setBootAttempt] = useState(0)
	const preferPreview = useRef(false)
	const pendingRedirectRef = useRef<string | null>(null)

	// URL is the source of truth; keep the store's `destination` mirror in sync.
	// Only reset sidebarLevel when the destination actually changes so clicking `<`
	// to inspect the root menu isn't immediately overridden.
	const pathname = useRouterState({ select: (s) => s.location.pathname })
	// OAuth pages carry server-signed query params (consent, device codes) that
	// must survive the auth-gate bounce to /sign-in and back.
	const locationSearch = useRouterState({ select: (s) => s.location.searchStr })
	const isInviteOnboarding = isOnboardingInviteUrl(`${pathname}${locationSearch}`)
	const isPublicDoc =
		isPublicDocPathname(pathname) ||
		isPublicMeetingPathname(pathname) ||
		isPublicIntakePathname(pathname) ||
		isPublicRoadmapPathname(pathname)
	useEffect(() => {
		if (isAuthPathname(pathname) || isPublicDoc) return
		const dest = destinationFromPathname(pathname)
		const nextInboxPane = pathname === '/mail' || pathname.startsWith('/mail/') ? 'mail' : 'notifications'
		const current = useUiStore.getState()
		if (current.destination !== dest) {
			useUiStore.setState({
				destination: dest,
				sidebarLevel: dest === 'home' ? 'root' : 'feature',
				...(dest === 'inbox' ? { inboxPane: nextInboxPane } : {})
			})
		} else if (dest === 'inbox' && current.inboxPane !== nextInboxPane) {
			useUiStore.setState({ inboxPane: nextInboxPane })
		}
	}, [isPublicDoc, pathname])

	// Bridge store-mediated navigation (sidebar, palette, G-chords, docs, chat, mail) to the router.
	useEffect(() => {
		registerAppNavigator((dest) => void navigate({ to: DESTINATION_PATHS[dest] }))
		registerAppPathNavigator((href) => void navigate({ href }))
		registerProjectNavigator((key, section, opts) => {
			void navigate({ href: projectHref(key, section, opts) })
		})
		registerDocNavigator((slug, hash) => {
			void navigate({
				to: '/docs/$slug',
				params: { slug },
				...(hash ? { hash } : {})
			})
		})
		registerChatNavigator((channelId, messageId, view) => {
			void navigate({
				to: '/chat',
				...(channelId || messageId || view
					? {
							search: {
								...(channelId ? { channel: channelId } : {}),
								...(messageId ? { message: messageId } : {}),
								...(view ? { view } : {})
							}
						}
					: {})
			})
		})
		registerMailNavigator((conversationId) => {
			void navigate({
				to: '/mail',
				...(conversationId ? { search: { conversation: conversationId } } : {})
			})
		})
		registerTaskNavigator((ref, workspaceHint) => {
			void navigate({
				to: '/tasks',
				search: {
					task: ref,
					...(workspaceHint ? { workspace: workspaceHint } : {})
				}
			})
		})
		registerSettingsSectionNavigator((section) => {
			if (isSettingsSection(section)) {
				void navigate({
					to: '/settings',
					search: { section },
					replace: true
				})
			}
		})
		return () => {
			registerAppNavigator(null)
			registerAppPathNavigator(null)
			registerProjectNavigator(null)
			registerDocNavigator(null)
			registerChatNavigator(null)
			registerMailNavigator(null)
			registerSettingsSectionNavigator(null)
			registerTaskNavigator(null)
		}
	}, [navigate])

	useEffect(() => {
		startWebVitalsRum()
		if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
			void navigator.serviceWorker.register('/sw.js').catch(() => {})
		}
	}, [])

	// Electron desktop bridge: deep-link routing + custom titlebar safe insets.
	useEffect(() => {
		const bridge = getDesktopBridge()
		if (!bridge) return
		const root = document.documentElement
		let active = true
		const unsubscribe = bridge.onDeepLink((link) => {
			const href = resolveDesktopDeepLinkPath(link)
			if (href) void navigate({ href })
		})
		const unsubscribeAuth = bridge.onAuthCallback((payload) => {
			void import('@/lib/auth')
				.then(({ exchangeDesktopAuthCode }) => exchangeDesktopAuthCode(payload))
				.then((result) => {
					preferPreview.current = false
					setBootAttempt((n) => n + 1)
					const target = result.redirect.startsWith('/') ? result.redirect : '/'
					void navigate({ href: target, replace: true })
				})
				.catch(() => {
					useUiStore.getState().pushToast({
						tone: 'danger',
						title: 'Desktop sign-in failed. Please try again.'
					})
					void navigate({ to: '/sign-in', search: { error: 'oauth_failed' }, replace: true })
				})
		})
		void bridge
			.getChromeInsets()
			.then((insets) => {
				if (!active) return
				root.dataset['desktop'] = 'true'
				root.style.setProperty('--desktop-inset-top', `${insets.top}px`)
				root.style.setProperty('--desktop-inset-left', `${insets.left}px`)
				root.style.setProperty('--desktop-inset-right', `${insets.right}px`)
			})
			.catch(() => {})
		return () => {
			active = false
			unsubscribe()
			unsubscribeAuth()
			delete root.dataset['desktop']
			root.style.removeProperty('--desktop-inset-top')
			root.style.removeProperty('--desktop-inset-left')
			root.style.removeProperty('--desktop-inset-right')
		}
	}, [navigate])

	useEffect(() => {
		syncDesktopTitleBarTheme(theme)
	}, [theme])

	// biome-ignore lint/correctness/useExhaustiveDependencies: bootAttempt is the re-run trigger bumped by auth/onboarding actions, not a referenced value
	useEffect(() => {
		if (isPublicDoc) return
		let cancelled = false
		let activeBoot: BootstrappedWorkspace | null = null
		void bootstrapWorkspace({
			preferPreview: preferPreview.current,
			onResume: () => {
				if (activeBoot) void useChatStore.getState().handleResume(activeBoot.api)
			},
			onChatSignal: (ev) => {
				if (activeBoot) void useChatStore.getState().handleChatSignal(activeBoot.api, ev)
			},
			onPresence: (users) => {
				useChatStore.getState().applyPresence(users)
				useAvailabilityStore.getState().setPresence(users)
			},
			onTyping: (ev) => useChatStore.getState().applyTyping(ev),
			onDocPresence: (pages) => useDocPresenceStore.getState().applyDocPresence(pages),
			// ADR-0037: while the socket is down the 10 s poll only catches up the
			// workspace change feed — the open channel's own seq feed must poll too.
			onDegradedPoll: () => {
				if (!activeBoot) return
				const chat = useChatStore.getState()
				if (chat.activeChannelId) void chat.syncChannelDelta(activeBoot.api, chat.activeChannelId)
			},
			// ADR-0037: cross-tab read state — another tab marked a channel read.
			onLocalMessage: (message) => {
				if (message['kind'] === 'chat_read') {
					useChatStore.getState().applyCrossTabRead({
						channelId: message['channelId'] as string,
						lastReadSeq: message['lastReadSeq'] as number
					})
				}
			}
		}).then((result) => {
			if (cancelled) {
				if (!isAuthRequired(result) && !isOnboardingRequired(result)) result.engine.dispose()
				return
			}
			if (isAuthRequired(result)) {
				setPhase({
					kind: 'auth',
					needsSetup: result.needsSetup,
					socialProviders: result.socialProviders,
					...(result.authError ? { authError: result.authError } : {})
				})
				return
			}
			if (isOnboardingRequired(result)) {
				setPhase({
					kind: 'onboarding',
					needsSetup: result.needsSetup,
					canCreateWorkspace: result.canCreateWorkspace,
					user: result.user
				})
				return
			}
			activeBoot = result
			// ADR-0037: chat read state fans out to other tabs through the engine.
			setChatReadBroadcaster((channelId, lastReadSeq) =>
				result.engine.broadcastLocal({ kind: 'chat_read', channelId, lastReadSeq })
			)
			setPhase({ kind: 'ready', boot: result })
		})
		return () => {
			cancelled = true
			setChatReadBroadcaster(null)
			useDocPresenceStore.getState().reset()
			activeBoot?.engine.dispose()
		}
	}, [bootAttempt, isPublicDoc])

	// Keep the browser URL synchronized with the current auth/onboarding/workspace phase.
	useEffect(() => {
		if (isPublicDoc) return
		if (phase.kind === 'auth') {
			if (!isAuthPathname(pathname) || pathname === '/onboarding') {
				const redirectTarget = isInviteOnboarding
					? `${pathname}${locationSearch}`
					: pathname !== '/' && !isAuthPathname(pathname)
						? isOAuthPagePathname(pathname)
							? `${pathname}${locationSearch}`
							: pathname
						: undefined
				void navigate({
					to: phase.needsSetup ? '/setup' : '/sign-in',
					...(redirectTarget ? { search: { redirect: redirectTarget } } : {}),
					replace: true
				})
			}
			return
		}
		if (phase.kind === 'onboarding') {
			if (!isAllowedOnboardingPath(pathname, phase.needsSetup)) {
				const redirectTarget = pendingRedirectRef.current ?? undefined
				if (redirectTarget && isOnboardingInviteUrl(redirectTarget)) {
					// Preserve the invite query parameter directly instead of nesting it under ?redirect=.
					pendingRedirectRef.current = null
					void navigate({ href: redirectTarget, replace: true })
					return
				}
				void navigate({
					to: '/onboarding',
					...(redirectTarget ? { search: { redirect: redirectTarget } } : {}),
					replace: true
				})
			}
			return
		}
		if (
			phase.kind === 'ready' &&
			!phase.boot.isPreview &&
			isAuthPathname(pathname) &&
			pathname !== '/verify-email' &&
			!isInviteOnboarding
		) {
			const target = pendingRedirectRef.current ?? '/'
			pendingRedirectRef.current = null
			void navigate({ href: target, replace: true })
		}
	}, [phase, pathname, locationSearch, isInviteOnboarding, navigate, isPublicDoc])

	function handleAuthenticated(redirectTo?: string) {
		// OAuth authorize flow lands on /sign-in with a server-signed query.
		// Now that a session exists, /oauth2/continue resumes it (→ consent or
		// straight to the client redirect) and leaves the app entirely.
		const signedQuery = buildSignedOAuthQuery(window.location.search)
		if (signedQuery) {
			void continueOAuth(signedQuery)
				.then((result) => {
					if (result.url) {
						window.location.assign(result.url)
						return
					}
					setBootAttempt((n) => n + 1)
				})
				.catch(() => setBootAttempt((n) => n + 1))
			preferPreview.current = false
			return
		}
		if (pathname === '/onboarding') {
			// Leave /onboarding (and any ?invite= token) after creating or joining a workspace.
			const nextHref = resolvePostOnboardingRedirect(redirectTo)
			pendingRedirectRef.current = null
			preferPreview.current = false
			if (phase.kind === 'ready') {
				// Reload onto the newly pinned workspace so stale cross-workspace store state cannot linger.
				window.location.replace(nextHref)
				return
			}
			setPhase({ kind: 'booting' })
			setBootAttempt((n) => n + 1)
			void navigate({ href: nextHref, replace: true })
			return
		}
		const target = sanitizeRedirectPath(redirectTo)
		pendingRedirectRef.current = target
		preferPreview.current = false
		setBootAttempt((n) => n + 1)
	}

	function handleUsePreview() {
		preferPreview.current = true
		setBootAttempt((n) => n + 1)
		if (isAuthPathname(pathname)) {
			void navigate({ to: '/', replace: true })
		}
	}

	async function handleSignOut() {
		try {
			await signOut()
		} finally {
			window.location.reload()
		}
	}

	const authFlowValue = {
		needsSetup: phase.kind === 'auth' || phase.kind === 'onboarding' ? phase.needsSetup : false,
		socialProviders: phase.kind === 'auth' ? phase.socialProviders : [],
		onboardingUser: phase.kind === 'onboarding' ? phase.user : null,
		canCreateWorkspace: phase.kind === 'onboarding' ? phase.canCreateWorkspace : true,
		authError: phase.kind === 'auth' ? phase.authError : undefined,
		onAuthenticated: handleAuthenticated,
		onUsePreview: handleUsePreview,
		onSignOut: handleSignOut,
		onNavigate: (
			path:
				| '/sign-in'
				| '/sign-up'
				| '/setup'
				| '/onboarding'
				| '/forgot-password'
				| '/reset-password'
				| '/verify-email',
			search?: { readonly redirect?: string | undefined; readonly email?: string | undefined }
		) => {
			const nextSearch = {
				...(search?.redirect ? { redirect: search.redirect } : {}),
				...(path === '/verify-email' && search?.email ? { email: search.email } : {})
			}
			void navigate({
				to: path,
				...(Object.keys(nextSearch).length > 0 ? { search: nextSearch } : {})
			})
		}
	}

	// Public share/meeting/intake/roadmap routes always render standalone, even
	// when the visitor navigated from an already-booted authenticated session.
	if (isPublicDoc) {
		return (
			<I18nProvider i18n={i18n}>
				<Outlet />
			</I18nProvider>
		)
	}

	// Consent + device pages are auth-flow screens, not workspace screens —
	// render them without the app shell even when a workspace is booted.
	if (phase.kind === 'ready' && isOAuthPagePathname(pathname)) {
		return (
			<I18nProvider i18n={i18n}>
				<Outlet />
			</I18nProvider>
		)
	}

	if (phase.kind === 'ready' && (pathname === '/verify-email' || isInviteOnboarding)) {
		return (
			<I18nProvider i18n={i18n}>
				<AuthFlowProvider value={authFlowValue}>
					<Outlet />
				</AuthFlowProvider>
			</I18nProvider>
		)
	}

	if (phase.kind === 'ready' && !(phase.boot.isPreview && isAuthPathname(pathname))) {
		if (!phase.boot.isPreview && isAuthPathname(pathname)) {
			return (
				<I18nProvider i18n={i18n}>
					<AppShell activeNav="home">
						<div className="space-y-3 p-6">
							<Skeleton className="h-8 w-64" />
							<Skeleton className="h-40 w-full" />
						</div>
					</AppShell>
				</I18nProvider>
			)
		}
		return (
			<I18nProvider i18n={i18n}>
				<SyncProvider engine={phase.boot.engine}>
					<WorkspaceProvider boot={phase.boot}>
						<WorkspaceFrame />
					</WorkspaceProvider>
				</SyncProvider>
			</I18nProvider>
		)
	}

	if (phase.kind === 'booting') {
		return (
			<I18nProvider i18n={i18n}>
				{isAuthPathname(pathname) ? (
					<div className="flex min-h-dvh items-center justify-center bg-background p-6">
						<div className="w-full max-w-md space-y-4">
							<Skeleton className="h-7 w-40" />
							<Skeleton className="h-4 w-64" />
							<Skeleton className="h-80 w-full rounded-xl" />
						</div>
					</div>
				) : (
					<AppShell activeNav="home">
						<div className="space-y-3 p-6">
							<Skeleton className="h-8 w-64" />
							<Skeleton className="h-40 w-full" />
						</div>
					</AppShell>
				)}
			</I18nProvider>
		)
	}

	if (phase.kind === 'onboarding') {
		return (
			<I18nProvider i18n={i18n}>
				<AuthFlowProvider value={authFlowValue}>
					{isAllowedOnboardingPath(pathname, phase.needsSetup) ? (
						<Outlet />
					) : (
						<AuthLayout
							title={t('auth.onboarding.title')}
							subtitle={t('auth.onboarding.subtitle')}
							onUsePreview={handleUsePreview}
						>
							<OnboardingForm
								user={phase.user}
								needsSetup={phase.needsSetup}
								canCreateWorkspace={phase.canCreateWorkspace}
								redirectTo={pendingRedirectRef.current ?? undefined}
								onComplete={handleAuthenticated}
								onSignOut={handleSignOut}
							/>
						</AuthLayout>
					)}
				</AuthFlowProvider>
			</I18nProvider>
		)
	}

	if (phase.kind === 'auth') {
		const isStandaloneAuthRoute = isAuthPathname(pathname) && pathname !== '/onboarding'
		const redirectTarget = pathname !== '/' && !isAuthPathname(pathname) ? pathname : undefined
		return (
			<I18nProvider i18n={i18n}>
				<AuthFlowProvider value={authFlowValue}>
					{isStandaloneAuthRoute ? (
						<Outlet />
					) : (
						<AuthGate
							needsSetup={phase.needsSetup}
							socialProviders={phase.socialProviders}
							authError={phase.authError}
							redirectTo={redirectTarget}
							onAuthenticated={handleAuthenticated}
							onUsePreview={handleUsePreview}
						/>
					)}
				</AuthFlowProvider>
			</I18nProvider>
		)
	}

	// Preview mode explicitly inspecting an auth route (/sign-in, /sign-up, /setup, /onboarding).
	return (
		<I18nProvider i18n={i18n}>
			<AuthFlowProvider value={authFlowValue}>
				<Outlet />
			</AuthFlowProvider>
		</I18nProvider>
	)
}

function GlobalShortcutsBridge() {
	useKeyboardShortcuts(useMemo(() => ({ orderedTaskIds: [] }), []))
	return null
}

function WorkspaceFrame() {
	const navigate = useNavigate()
	const { api, isPreview, userDisplayName, userAvatarUrl, workspaceName } = useWorkspace()
	const engine = useSyncEngine()
	const notifications = useCollectionItems(engine.collections.notifications)
	const pathname = useRouterState({ select: (s) => s.location.pathname })
	usePresenceAutoIdle()
	// ADR-0037 Phase 4: tab-title/app-badge unread count + arrival toasts.
	useUnreadBadge(workspaceName ? `${workspaceName} — Huriro` : 'Huriro')
	useNotificationArrivals()

	const destination = useUiStore((s) => s.destination)
	const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed)
	const sidebarWidth = useUiStore((s) => s.sidebarWidth)
	const setDestination = useUiStore((s) => s.setDestination)
	const toggleSidebarCollapsed = useUiStore((s) => s.toggleSidebarCollapsed)
	const setSidebarWidth = useUiStore((s) => s.setSidebarWidth)
	const resetSidebarWidth = useUiStore((s) => s.resetSidebarWidth)
	const theme = useUiStore((s) => s.theme)
	const toggleTheme = useUiStore((s) => s.toggleTheme)
	const commandPaletteOpen = useUiStore((s) => s.commandPaletteOpen)
	const aiAssistantOpen = useUiStore((s) => s.aiAssistantOpen)
	const setAiAssistantOpen = useUiStore((s) => s.setAiAssistantOpen)
	const conflictDialogOpen = useUiStore((s) => s.conflictDialogOpen)
	const shortcutsDialogOpen = useUiStore((s) => s.shortcutsDialogOpen)
	const importDialogOpen = useUiStore((s) => s.importDialogOpen)
	const templateGalleryOpen = useUiStore((s) => s.templateGalleryOpen)
	const serverReadOnly = useUiStore((s) => s.serverReadOnly)
	const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen)
	const setShortcutsDialogOpen = useUiStore((s) => s.setShortcutsDialogOpen)
	const toasts = useUiStore((s) => s.toasts)
	const dismissToast = useUiStore((s) => s.dismissToast)

	const unreadCount = useMemo(
		() => notifications.filter((n) => n.archivedAt === null && n.readAt === null).length,
		[notifications]
	)
	const chatChannels = useChatStore((s) => s.channels)
	const loadChatChannels = useChatStore((s) => s.loadChannels)
	const chatUnreadCount = useChatStore(selectTotalChatUnread)

	useEffect(() => {
		if (chatChannels.length === 0) {
			void loadChatChannels(api)
		}
	}, [api, chatChannels.length, loadChatChannels])

	// Web Push: keep rotated browser subscriptions in sync and route SW clicks.
	useEffect(() => {
		if (isPreview || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
		const workspaceId = engine.workspaceId
		let cancelled = false
		if (!getDesktopBridge()) {
			void api
				.getVapidPublicKey()
				.then((publicKey) => {
					if (!cancelled && publicKey) {
						void syncExistingWebPushSubscription(api, publicKey, workspaceId)
					}
				})
				.catch(() => {})
		}
		const handleSwMessage = (event: MessageEvent) => {
			const data = event.data as {
				readonly type?: string
				readonly url?: string
				readonly notificationId?: string | null
				readonly subscription?: PushSubscriptionJSON
			} | null
			if (!data || typeof data !== 'object') return
			if (data.type === 'huriro:notification-click') {
				if (data.notificationId) void engine.markNotificationRead(data.notificationId)
				if (typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//')) {
					void navigate({ href: data.url })
				}
				return
			}
			if (data.type === 'huriro:push-subscription-changed' && data.subscription && !getDesktopBridge()) {
				void api
					.getVapidPublicKey()
					.then((publicKey) => {
						if (publicKey) {
							void syncExistingWebPushSubscription(api, publicKey, workspaceId, data.subscription)
						}
					})
					.catch(() => {})
			}
		}
		navigator.serviceWorker.addEventListener('message', handleSwMessage)
		return () => {
			cancelled = true
			navigator.serviceWorker.removeEventListener('message', handleSwMessage)
		}
	}, [api, engine, isPreview, navigate])

	// Electron desktop Phase 2 integrations: spellcheck locale, power-resume
	// reconnect, global Quick Capture actions, and completed download toasts.
	useEffect(() => {
		const bridge = getDesktopBridge()
		if (!bridge) return
		syncDesktopSpellcheckLocale(i18n.locale || 'en')

		const unsubscribeResume = bridge.onSystemResume(() => {
			void engine.resume({ force: true })
		})

		const unsubscribeQuickCapture = bridge.onQuickCapture((payload) => {
			const ui = useUiStore.getState()
			if (payload.mode === 'command-palette') {
				ui.setCommandPaletteOpen(true)
			}
			// Task/note/draft creation flows exclusively through `onFlushCaptureQueue`
			// + `ackDesktopCaptureDraft` so online captures are never duplicated.
		})

		const inFlightDrafts = new Set<string>()
		const processQueuedDrafts = async (
			drafts: readonly { readonly id: string; readonly title: string; readonly body?: string }[]
		) => {
			for (const draft of drafts) {
				if (inFlightDrafts.has(draft.id)) continue
				const ui = useUiStore.getState()
				const projects = engine.collections.projects.toArray
				const projectId =
					ui.activeProjectId && projects.some((p) => p.id === ui.activeProjectId)
						? ui.activeProjectId
						: projects[0]?.id
				if (!projectId) {
					ui.setDestination('tasks')
					ui.setCreateTaskOpen(true)
					return
				}
				inFlightDrafts.add(draft.id)
				try {
					const created = await engine.createTask({
						projectId,
						title: draft.title,
						...(draft.body ? { description: draft.body } : {})
					})
					await ackDesktopCaptureDraft(draft.id)
					useUiStore.getState().pushToast({
						title: `Task created: ${created.title}`,
						actionLabel: 'Open',
						onAction: () => {
							const store = useUiStore.getState()
							store.setDestination('tasks')
							store.selectTask(created.id, true)
						}
					})
				} catch {
					useUiStore.getState().pushToast({
						tone: 'danger',
						title: 'Could not sync queued Quick Capture draft'
					})
				} finally {
					inFlightDrafts.delete(draft.id)
				}
			}
		}

		void listDesktopCaptureQueue().then((pending) => {
			if (pending.length > 0) void processQueuedDrafts(pending)
		})
		const unsubscribeFlushQueue = subscribeDesktopCaptureQueueFlush((drafts) => {
			if (drafts.length > 0) void processQueuedDrafts(drafts)
		})

		const unsubscribeNotifReply = subscribeDesktopNotificationReply((event) => {
			void executeDesktopNotificationReply(event, {
				api,
				engine,
				navigate: (href) => void navigate({ href }),
				pushToast: (toast) => useUiStore.getState().pushToast(toast)
			})
		})

		const unsubscribeNotifAction = subscribeDesktopNotificationAction((event) => {
			void executeDesktopNotificationAction(event, {
				api,
				engine,
				navigate: (href) => void navigate({ href }),
				pushToast: (toast) => useUiStore.getState().pushToast(toast)
			})
		})

		const unsubscribeDownloads = bridge.onDownloadState((download) => {
			if (download.state !== 'completed') return
			useUiStore.getState().pushToast({
				title: `Downloaded ${download.filename}`,
				actionLabel: 'Show in folder',
				onAction: () => {
					void bridge.revealDownload(download.id).catch(() => {})
				}
			})
		})

		return () => {
			unsubscribeResume()
			unsubscribeQuickCapture()
			unsubscribeFlushQueue()
			unsubscribeNotifReply()
			unsubscribeNotifAction()
			unsubscribeDownloads()
		}
	}, [api, engine, navigate])

	const rawDocSlug = pathname.startsWith('/docs/')
		? (pathname.slice('/docs/'.length).split('/')[0] ?? '')
		: ''
	const activeDocSlug = rawDocSlug ? decodeURIComponent(rawDocSlug) : null

	const featureSlot = useMemo(() => {
		switch (destination) {
			case 'tasks':
				return {
					featureTitle: t('nav.tasks'),
					featureSidebar: <TasksSidebarNav />,
					featureHeaderAction: <TasksSidebarHeaderAction />,
					featureFooterUtility: <TasksSidebarFooterUtility />
				}
			case 'docs':
				return {
					featureTitle: t('nav.docs'),
					featureSidebar: <DocsSidebarNav activeSlug={activeDocSlug} />,
					featureHeaderAction: <DocsSidebarHeaderAction />,
					featureFooterUtility: <DocsSidebarFooterUtility />
				}
			case 'inbox':
				return {
					featureTitle: t('nav.inbox'),
					featureSidebar: <InboxSidebarNav />,
					featureHeaderAction: <InboxSidebarHeaderAction />,
					featureFooterUtility: <InboxSidebarFooterUtility />
				}
			case 'chat':
				return {
					featureTitle: t('nav.chat'),
					featureSidebar: <ChatSidebarNav />,
					featureHeaderAction: <ChatSidebarHeaderAction />
				}
			case 'meetings':
				return {
					featureTitle: t('nav.meetings')
				}
			case 'settings':
				return {
					featureTitle: t('nav.settings'),
					featureSidebar: <SettingsSidebarNav />
				}
			case 'home':
				return {}
		}
	}, [activeDocSlug, destination])

	return (
		<>
			{destination !== 'tasks' ? <GlobalShortcutsBridge /> : null}

			<AppShell
				activeNav={destination}
				sidebarCollapsed={sidebarCollapsed}
				sidebarWidth={sidebarWidth}
				workspaceName={workspaceName}
				inboxUnreadCount={unreadCount}
				chatUnreadCount={chatUnreadCount}
				isPreview={isPreview}
				theme={theme}
				userName={userDisplayName}
				userAvatarUrl={userAvatarUrl}
				aiAssistantOpen={aiAssistantOpen}
				{...featureSlot}
				onSelectNav={(dest) => setDestination(dest)}
				onToggleSidebarCollapsed={toggleSidebarCollapsed}
				onSidebarWidthChange={setSidebarWidth}
				onSidebarWidthReset={resetSidebarWidth}
				onOpenCommandPalette={() => setCommandPaletteOpen(true)}
				onToggleAiAssistant={() => setAiAssistantOpen(!aiAssistantOpen)}
				onToggleTheme={toggleTheme}
				onOpenShortcuts={() => setShortcutsDialogOpen(true)}
				onOpenSettings={() => setDestination('settings')}
				onSignOut={
					isPreview
						? undefined
						: async () => {
								// Reload after sign-out: the boot gate re-probes and lands on sign-in.
								try {
									setDesktopBadgeCount(0)
									if (!getDesktopBridge()) {
										await unsubscribeCurrentBrowserFromWebPush(api, engine.workspaceId).catch(() => {})
									}
									await signOut()
								} finally {
									window.location.reload()
								}
							}
				}
			>
				<SyncStatusBanner />
				{serverReadOnly ? (
					<div
						role="status"
						className="border-b border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs font-medium text-foreground"
					>
						{t('shell.read-only')}
					</div>
				) : null}

				<div className="relative min-h-0 flex-1 overflow-y-auto">
					<Outlet />
				</div>
			</AppShell>

			<Suspense fallback={null}>
				{commandPaletteOpen ? <CommandPalette api={api} /> : null}
				{aiAssistantOpen ? <AiAssistantDrawer api={api} /> : null}
				{conflictDialogOpen ? <ConflictResolverDialog /> : null}
				{shortcutsDialogOpen ? <ShortcutsDialog /> : null}
				{importDialogOpen ? <ImportDialog api={api} /> : null}
				{templateGalleryOpen ? <TemplateGalleryDialog /> : null}
				<ActiveCallDock />
			</Suspense>

			<ConnectionIndicator />
			<Toaster toasts={toasts} onDismiss={dismissToast} />
		</>
	)
}
