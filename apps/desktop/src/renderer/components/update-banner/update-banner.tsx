/**
 * Non-disruptive update banner and About & Updates dialog view
 * (desktop-app-plan.md §6.2). Pure Tailwind to keep the local shell tiny.
 */
import type { DesktopUpdateChannel, DesktopUpdateState } from '@huriro/contracts/desktop'

export interface UpdateBannerProps {
	readonly mode: 'banner' | 'dialog'
	readonly state: DesktopUpdateState
	readonly onCheck: () => Promise<DesktopUpdateState>
	readonly onInstall: () => Promise<void>
	readonly onChangeChannel: (channel: DesktopUpdateChannel) => Promise<DesktopUpdateState>
	readonly onOpenReleaseUrl: (url: string) => Promise<void>
}

function getStatusLabel(state: DesktopUpdateState): string {
	switch (state.status) {
		case 'checking':
			return 'Checking for updates…'
		case 'available':
			return state.version ? `Update v${state.version} is available.` : 'An update is available.'
		case 'downloading': {
			const pct = state.progress !== undefined ? ` (${state.progress}%)` : ''
			return state.version ? `Downloading v${state.version}${pct}…` : `Downloading update${pct}…`
		}
		case 'ready':
			return state.version ? `Update v${state.version} is ready to install.` : 'Update ready to install.'
		case 'error':
			return state.error ?? 'Could not check for updates.'
		default:
			return 'Huriro Desktop is up to date.'
	}
}

function shouldShowBanner(state: DesktopUpdateState): boolean {
	return (
		Boolean(state.rollbackWarning) ||
		state.status === 'available' ||
		state.status === 'downloading' ||
		state.status === 'ready' ||
		state.status === 'error'
	)
}

export function UpdateBanner({
	mode,
	state,
	onCheck,
	onInstall,
	onChangeChannel,
	onOpenReleaseUrl
}: UpdateBannerProps) {
	const label = getStatusLabel(state)
	const progress = state.progress ?? 0
	const isRestartBlocked = state.status === 'ready' && Boolean(state.deferredForCall)

	if (mode === 'banner') {
		if (!shouldShowBanner(state)) return null

		return (
			<aside
				aria-live="polite"
				className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-4 py-2.5 text-xs text-card-foreground"
			>
				<div className="min-w-0 flex-1">
					{state.rollbackWarning ? (
						<p className="truncate font-medium text-foreground">
							Update v{state.rollbackWarning.blockedVersion} was paused after repeated startup crashes.
						</p>
					) : (
						<p className="truncate">{label}</p>
					)}
					{state.status === 'downloading' ? (
						<div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-border">
							<div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
						</div>
					) : null}
					{isRestartBlocked ? (
						<p className="mt-0.5 text-muted-foreground">Restart paused while you are in a call.</p>
					) : null}
				</div>

				<div className="flex shrink-0 items-center gap-2">
					{state.rollbackWarning ? (
						<button
							type="button"
							onClick={() => void onOpenReleaseUrl(state.rollbackWarning?.previousReleaseUrl ?? '')}
							className="rounded-md border border-border px-2.5 py-1 font-medium hover:bg-accent"
						>
							Previous release
						</button>
					) : null}
					{state.status === 'ready' ? (
						<button
							type="button"
							disabled={isRestartBlocked}
							onClick={() => void onInstall()}
							className="rounded-md bg-primary px-2.5 py-1 font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
						>
							Restart to update
						</button>
					) : null}
					{state.status === 'error' ? (
						<button
							type="button"
							onClick={() => void onCheck()}
							className="rounded-md border border-border px-2.5 py-1 font-medium hover:bg-accent"
						>
							Retry
						</button>
					) : null}
				</div>
			</aside>
		)
	}

	return (
		<main className="flex min-h-screen items-center justify-center bg-background p-5 text-foreground">
			<section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
				<header className="flex items-start justify-between gap-4">
					<div>
						<h1 className="text-lg font-semibold tracking-tight">Huriro Desktop</h1>
						<p className="mt-0.5 text-xs text-muted-foreground">
							Version {state.currentVersion ?? 'unknown'}
						</p>
					</div>
					<span className="rounded-full border border-border px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
						{state.channel}
					</span>
				</header>

				<div className="mt-5 rounded-xl border border-border bg-background p-3.5 text-sm">
					<p>{label}</p>
					{state.status === 'downloading' ? (
						<div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border">
							<div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
						</div>
					) : null}
					{isRestartBlocked ? (
						<p className="mt-1.5 text-xs text-muted-foreground">
							Restart is paused until your active call ends.
						</p>
					) : null}
				</div>

				{state.rollbackWarning ? (
					<div className="mt-4 rounded-xl border border-border bg-background p-3.5 text-xs">
						<p className="font-medium text-foreground">Auto-update rollback protection active</p>
						<p className="mt-1 text-muted-foreground">
							Version v{state.rollbackWarning.blockedVersion} crashed{' '}
							{state.rollbackWarning.consecutiveEarlyCrashes} times during startup and will not be re-applied
							automatically.
						</p>
						<button
							type="button"
							onClick={() => void onOpenReleaseUrl(state.rollbackWarning?.previousReleaseUrl ?? '')}
							className="mt-2.5 rounded-md border border-border px-2.5 py-1 font-medium hover:bg-accent"
						>
							Open previous release
						</button>
					</div>
				) : null}

				<div className="mt-5 flex items-center justify-between gap-4">
					<label className="text-xs font-medium text-muted-foreground" htmlFor="update-channel">
						Release channel
					</label>
					<select
						id="update-channel"
						value={state.channel}
						onChange={(event) => void onChangeChannel(event.target.value as DesktopUpdateChannel)}
						className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
					>
						<option value="stable">Stable</option>
						<option value="beta">Beta</option>
					</select>
				</div>

				<div className="mt-5 flex items-center gap-2">
					{state.status === 'ready' ? (
						<button
							type="button"
							disabled={isRestartBlocked}
							onClick={() => void onInstall()}
							className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
						>
							Restart to update
						</button>
					) : (
						<button
							type="button"
							disabled={state.status === 'checking' || state.status === 'downloading'}
							onClick={() => void onCheck()}
							className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
						>
							{state.status === 'checking' ? 'Checking…' : 'Check for updates'}
						</button>
					)}
				</div>
			</section>
		</main>
	)
}
