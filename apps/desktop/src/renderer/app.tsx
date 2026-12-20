import type {
	DesktopScreenPickerState,
	DesktopShellState,
	DesktopUpdateState
} from '@huriro/contracts/desktop'
import { useEffect, useState } from 'react'
import { OfflineScreen } from './components/offline-screen/offline-screen'
import { QuickCapture } from './components/quick-capture/quick-capture'
import { ScreenPicker } from './components/screen-picker/screen-picker'
import { ServerPicker } from './components/server-picker/server-picker'
import { UpdateBanner } from './components/update-banner/update-banner'

export function DesktopShellApp() {
	const hash = typeof window !== 'undefined' ? window.location.hash : ''
	const isQuickCapture = hash === '#quick-capture'
	const isScreenPicker = hash === '#screen-picker'
	const isUpdatesDialog = hash === '#updates'
	const [state, setState] = useState<DesktopShellState | null>(null)
	const [pickerState, setPickerState] = useState<DesktopScreenPickerState | null>(null)
	const [updateState, setUpdateState] = useState<DesktopUpdateState | null>(null)
	const [showPickerFromOffline, setShowPickerFromOffline] = useState(false)

	useEffect(() => {
		if (isQuickCapture || isScreenPicker) return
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
	}, [isQuickCapture, isScreenPicker])

	useEffect(() => {
		if (isQuickCapture || isScreenPicker || isUpdatesDialog) return
		const bridge = window.huriroShell
		if (!bridge) return
		let active = true
		void bridge.getShellState().then((initial) => {
			if (active) setState(initial)
		})
		const unsubscribe = bridge.onShellState((next) => {
			setState(next)
			if (next.view !== 'offline') setShowPickerFromOffline(false)
		})
		return () => {
			active = false
			unsubscribe()
		}
	}, [isQuickCapture, isScreenPicker, isUpdatesDialog])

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

	if (isQuickCapture) {
		return (
			<QuickCapture
				onSubmit={(payload) => bridge.submitQuickCapture(payload)}
				onDismiss={() => bridge.dismissQuickCapture()}
			/>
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
