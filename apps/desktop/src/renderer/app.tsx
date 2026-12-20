import type { DesktopShellState } from '@huriro/contracts/desktop'
import { useEffect, useState } from 'react'
import { OfflineScreen } from './components/offline-screen/offline-screen'
import { QuickCapture } from './components/quick-capture/quick-capture'
import { ServerPicker } from './components/server-picker/server-picker'

export function DesktopShellApp() {
	const isQuickCapture = typeof window !== 'undefined' && window.location.hash === '#quick-capture'
	const [state, setState] = useState<DesktopShellState | null>(null)
	const [showPickerFromOffline, setShowPickerFromOffline] = useState(false)

	useEffect(() => {
		if (isQuickCapture) return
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
	}, [isQuickCapture])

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
		</div>
	)
}
