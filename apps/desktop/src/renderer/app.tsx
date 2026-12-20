import type {
	DesktopAppLockState,
	DesktopCallPipState,
	DesktopClientCertPickerState,
	DesktopScreenPickerState,
	DesktopShellState,
	DesktopUpdateState
} from '@huriro/contracts/desktop'
import { lazy, type PointerEvent as ReactPointerEvent, Suspense, useEffect, useState } from 'react'
import { CallPip } from './components/call-pip/call-pip'
import { OfflineScreen } from './components/offline-screen/offline-screen'
import { QuickCapture } from './components/quick-capture/quick-capture'
import { ScreenPicker } from './components/screen-picker/screen-picker'
import { ServerPicker } from './components/server-picker/server-picker'
import { ServerRail } from './components/server-rail/server-rail'
import { TabBar } from './components/tab-bar/tab-bar'
import { UpdateBanner } from './components/update-banner/update-banner'

const LazyDesktopSettings = lazy(() =>
	import('./components/settings/desktop-settings').then((m) => ({ default: m.DesktopSettings }))
)
const LazyCertPicker = lazy(() =>
	import('./components/cert-picker/cert-picker').then((m) => ({ default: m.CertPicker }))
)
const LazyAppLockOverlay = lazy(() =>
	import('./components/app-lock/app-lock-overlay').then((m) => ({ default: m.AppLockOverlay }))
)

const SERVER_RAIL_WIDTH = 52
const SPLIT_DIVIDER_WIDTH = 6

export function DesktopShellApp() {
	const hash = typeof window !== 'undefined' ? window.location.hash : ''
	const isQuickCapture = hash === '#quick-capture'
	const isScreenPicker = hash === '#screen-picker'
	const isCertPicker = hash === '#cert-picker'
	const isUpdatesDialog = hash === '#updates'
	const isCallPip = hash === '#call-pip'
	const isSettings = hash === '#settings'
	const [state, setState] = useState<DesktopShellState | null>(null)
	const [pickerState, setPickerState] = useState<DesktopScreenPickerState | null>(null)
	const [certPickerState, setCertPickerState] = useState<DesktopClientCertPickerState | null>(null)
	const [appLockState, setAppLockState] = useState<DesktopAppLockState | null>(null)
	const [updateState, setUpdateState] = useState<DesktopUpdateState | null>(null)
	const [callPipState, setCallPipState] = useState<DesktopCallPipState | null>(null)
	const [showPickerFromOffline, setShowPickerFromOffline] = useState(false)

	useEffect(() => {
		if (isQuickCapture || isScreenPicker || isCertPicker || isCallPip || isSettings) return
		const bridge = window.huriroShell
		if (!bridge) return
		let active = true
		void bridge.getUpdateState().then((initial) => {
			if (active) setUpdateState(initial)
		})
		const unsubscribe = bridge.onUpdateState((next) => {
			setUpdateState(next)
		})
		return () => {
			active = false
			unsubscribe()
		}
	}, [isQuickCapture, isScreenPicker, isCertPicker, isCallPip, isSettings])

	// Keep local desktop chrome (TabBar, pickers, scrollbars) aligned with the active Huriro theme.
	useEffect(() => {
		if (typeof document === 'undefined') return
		document.documentElement.classList.toggle('dark', state?.theme === 'dark')
	}, [state?.theme])

	useEffect(() => {
		if (isQuickCapture || isScreenPicker || isCertPicker || isUpdatesDialog || isCallPip) return
		const bridge = window.huriroShell
		if (!bridge) return
		let active = true
		void bridge.getShellState().then((initial) => {
			if (active) setState(initial)
		})
		if (!isSettings) {
			void bridge.getAppLockState().then((initial) => {
				if (active) setAppLockState(initial)
			})
		}
		const unsubscribe = bridge.onShellState((next) => {
			setState(next)
			if (next.view !== 'offline') setShowPickerFromOffline(false)
		})
		const unsubLock = !isSettings
			? bridge.onAppLockState((next) => {
					setAppLockState(next)
				})
			: undefined
		return () => {
			active = false
			unsubscribe()
			unsubLock?.()
		}
	}, [isQuickCapture, isScreenPicker, isCertPicker, isUpdatesDialog, isCallPip, isSettings])

	useEffect(() => {
		if (!isCertPicker) return
		const bridge = window.huriroShell
		if (!bridge) return
		let active = true
		void bridge.getClientCertPickerState().then((initial) => {
			if (active) setCertPickerState(initial)
		})
		const unsubscribe = bridge.onClientCertPickerState((next) => {
			setCertPickerState(next)
		})
		return () => {
			active = false
			unsubscribe()
		}
	}, [isCertPicker])

	useEffect(() => {
		if (!isCallPip) return
		const bridge = window.huriroShell
		if (!bridge) return
		let active = true
		void bridge.getCallPipState().then((initial) => {
			if (active) setCallPipState(initial)
		})
		const unsubscribe = bridge.onCallPipState((next) => {
			setCallPipState(next)
		})
		return () => {
			active = false
			unsubscribe()
		}
	}, [isCallPip])

	useEffect(() => {
		if (!isScreenPicker) return
		const bridge = window.huriroShell
		if (!bridge) return
		let active = true
		void bridge.getScreenPickerState().then((initial) => {
			if (active) setPickerState(initial)
		})
		const unsubscribe = bridge.onScreenPickerState((next) => {
			setPickerState(next)
		})
		return () => {
			active = false
			unsubscribe()
		}
	}, [isScreenPicker])

	const bridge = window.huriroShell
	if (!bridge) {
		return (
			<main className="flex min-h-screen items-center justify-center p-6">
				<section className="max-w-md rounded-xl border border-border bg-card p-6 text-card-foreground shadow-sm">
					<h1 className="text-lg font-semibold">Huriro Desktop</h1>
					<p className="mt-2 text-sm text-muted-foreground">
						Open this shell through Electron to manage Huriro server connections.
					</p>
				</section>
			</main>
		)
	}

	if (isSettings) {
		return (
			<Suspense
				fallback={
					<main className="flex h-screen w-screen items-center justify-center bg-background text-xs text-muted-foreground">
						Loading Desktop Settings…
					</main>
				}
			>
				<LazyDesktopSettings />
			</Suspense>
		)
	}

	if (isQuickCapture) {
		return (
			<QuickCapture
				onSubmit={(payload) => bridge.submitQuickCapture(payload)}
				onDismiss={() => bridge.dismissQuickCapture()}
			/>
		)
	}

	if (isCallPip) {
		if (!callPipState?.active) {
			return (
				<main className="flex h-screen w-screen items-center justify-center bg-card text-xs text-muted-foreground">
					No active call
				</main>
			)
		}
		return (
			<CallPip
				state={callPipState}
				onAction={(action) => void bridge.sendCallPipAction(action)}
				onChangeMode={(mode) => void bridge.setCallPipMode(mode)}
				onDismiss={() => void bridge.dismissCallPip()}
			/>
		)
	}

	if (isCertPicker) {
		if (!certPickerState) {
			return (
				<main className="flex h-screen w-screen items-center justify-center bg-card text-xs text-muted-foreground">
					Loading client certificates…
				</main>
			)
		}
		return (
			<Suspense
				fallback={
					<main className="flex h-screen w-screen items-center justify-center bg-card text-xs text-muted-foreground">
						Loading certificate picker…
					</main>
				}
			>
				<LazyCertPicker
					state={certPickerState}
					onSelect={(selection) => bridge.selectClientCert(selection)}
					onCancel={() => bridge.cancelClientCertPicker()}
				/>
			</Suspense>
		)
	}

	if (isScreenPicker) {
		if (!pickerState) {
			return (
				<main className="flex h-screen w-screen items-center justify-center bg-card text-xs text-muted-foreground">
					Loading screens and windows…
				</main>
			)
		}
		return (
			<ScreenPicker
				state={pickerState}
				onSelect={(selection) => bridge.selectScreenSource(selection)}
				onCancel={() => bridge.cancelScreenPicker()}
				onOpenSettings={() => bridge.openScreenPermissionSettings()}
			/>
		)
	}

	if (isUpdatesDialog) {
		if (!updateState) {
			return (
				<main className="flex h-screen w-screen items-center justify-center bg-card text-xs text-muted-foreground">
					Loading update status…
				</main>
			)
		}
		return (
			<UpdateBanner
				mode="dialog"
				state={updateState}
				onCheck={() => bridge.checkForUpdates()}
				onInstall={() => bridge.installUpdate()}
				onChangeChannel={(channel) => bridge.setUpdateChannel(channel)}
				onOpenReleaseUrl={(url) => bridge.openExternalReleaseUrl(url)}
			/>
		)
	}

	const view = showPickerFromOffline ? 'picker' : (state?.view ?? 'loading')
	const canDismiss = Boolean(state?.view === 'picker' && state.activeServerId)

	// Hosted mode: render the thin non-overlapping desktop chrome frame around
	// the native child WebContentsView(s) positioned by the main process.
	if (view === 'hosted' && state) {
		const railWidth = state.showServerRail ? SERVER_RAIL_WIDTH : 0

		function handleDividerPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
			if (!bridge || !state?.splitLayout) return
			event.preventDefault()
			const onMove = (moveEvent: PointerEvent) => {
				const available = Math.max(1, window.innerWidth - railWidth - SPLIT_DIVIDER_WIDTH)
				const rawRatio = (moveEvent.clientX - railWidth) / available
				const ratio = Math.min(0.8, Math.max(0.2, rawRatio))
				void bridge.tabSetSplitRatio({ ratio })
			}
			const onUp = () => {
				window.removeEventListener('pointermove', onMove)
				window.removeEventListener('pointerup', onUp)
			}
			window.addEventListener('pointermove', onMove)
			window.addEventListener('pointerup', onUp)
		}

		return (
			<div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
				<TabBar
					tabs={state.tabs}
					activeTabId={state.activeTabId}
					closedTabsCount={state.closedTabsCount}
					splitLayout={state.splitLayout}
					chromeInsets={state.chromeInsets}
					onActivate={(tabId) => void bridge.tabActivate(tabId)}
					onClose={(tabId) => void bridge.tabClose(tabId)}
					onCreate={() => void bridge.tabCreate()}
					onRestoreClosed={() => void bridge.tabRestoreClosed()}
					onTogglePin={(tabId) => void bridge.tabTogglePin(tabId)}
					onReorder={(tabId, toIndex) => void bridge.tabReorder({ tabId, toIndex })}
					onToggleSplit={() => {
						if (state.splitLayout) {
							void bridge.tabUnsplit()
						} else if (state.activeTabId) {
							void bridge.tabSplit({ primaryTabId: state.activeTabId })
						}
					}}
					onTearOff={(tabId) => void bridge.tabTearOff(tabId)}
					onNavigate={(tabId, action) => void bridge.tabNavigate({ tabId, action })}
				/>

				<div className="relative flex min-h-0 flex-1">
					{state.showServerRail ? (
						<ServerRail
							servers={state.servers}
							activeServerId={state.activeServerId}
							serverBadges={state.serverBadges}
							serverHealth={state.serverHealth}
							onSwitchServer={(serverId) => void bridge.connectServer(serverId)}
							onOpenSwitcher={() => void bridge.openServerSwitcher()}
							onOpenSettings={() => void bridge.openSettings()}
						/>
					) : null}

					<div className="relative flex-1 bg-background" aria-hidden>
						{state.splitLayout ? (
							<hr
								aria-orientation="vertical"
								aria-label="Resize split view panes"
								data-testid="desktop-split-divider"
								onPointerDown={handleDividerPointerDown}
								onDoubleClick={() => void bridge.tabSetSplitRatio({ ratio: 0.5 })}
								className="m-0 absolute top-0 bottom-0 cursor-col-resize border-0 bg-border transition-colors hover:bg-primary/60"
								style={{
									left: `calc(${(state.splitLayout.ratio * 100).toFixed(2)}% - ${SPLIT_DIVIDER_WIDTH / 2}px)`,
									width: `${SPLIT_DIVIDER_WIDTH}px`
								}}
							/>
						) : null}
					</div>
				</div>
			</div>
		)
	}

	if (view === 'locked' || state?.appLockLocked) {
		const effectiveLock: DesktopAppLockState = appLockState ?? {
			enabled: true,
			locked: true,
			timeoutMinutes: 5,
			enforcedByPolicy: false,
			availableMethod: 'none',
			hasPassphrase: false
		}
		return (
			<div className="flex min-h-screen flex-col bg-background text-foreground">
				<div className="h-9 shrink-0 select-none [-webkit-app-region:drag]" aria-hidden />
				<main className="flex flex-1 items-center justify-center p-6">
					<Suspense fallback={<p className="text-xs text-muted-foreground">Loading lock screen…</p>}>
						<LazyAppLockOverlay state={effectiveLock} onUnlock={(input) => bridge.unlockApp(input)} />
					</Suspense>
				</main>
			</div>
		)
	}

	return (
		<div className="flex min-h-screen flex-col bg-background text-foreground">
			{/* Custom titlebar drag region matching main process height (36px). */}
			<div className="h-9 shrink-0 select-none [-webkit-app-region:drag]" aria-hidden />

			<main className="flex flex-1 items-center justify-center p-6">
				{view === 'loading' ? (
					<div className="flex flex-col items-center gap-3 text-center">
						<div className="size-7 animate-spin rounded-full border-2 border-border border-t-primary" />
						<p className="text-sm text-muted-foreground">Connecting to Huriro…</p>
					</div>
				) : null}

				{view === 'offline' ? (
					<OfflineScreen
						error={state?.connectionError ?? null}
						onRetry={() => bridge.retryConnection()}
						onSwitchServer={() => setShowPickerFromOffline(true)}
					/>
				) : null}

				{view === 'picker' && state ? (
					<ServerPicker
						servers={state.servers}
						activeServerId={state.activeServerId}
						allowLocalHttp={state.allowLocalHttp}
						allowUserAddedServers={state.allowUserAddedServers}
						canDismiss={canDismiss}
						onConnect={(id) => bridge.connectServer(id)}
						onAdd={(input) => bridge.addServer(input)}
						onRemove={(id, clearData) => bridge.removeServer({ serverId: id, clearData })}
						onDismiss={() => bridge.dismissPicker()}
					/>
				) : null}
			</main>

			{updateState ? (
				<UpdateBanner
					mode="banner"
					state={updateState}
					onCheck={() => bridge.checkForUpdates()}
					onInstall={() => bridge.installUpdate()}
					onChangeChannel={(channel) => bridge.setUpdateChannel(channel)}
					onOpenReleaseUrl={(url) => bridge.openExternalReleaseUrl(url)}
				/>
			) : null}
		</div>
	)
}
