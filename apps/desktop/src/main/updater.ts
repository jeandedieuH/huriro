/**
 * Desktop auto-updater controller backed by `electron-updater`
 * (desktop-app-plan.md §6.2, ADR-0044).
 *
 * Enforces:
 *   - `stable` and `beta` release channels.
 *   - Delayed startup check + 4-hour periodic checks.
 *   - Silent background downloads after rollback-guard verification.
 *   - Call-aware deferral: never restarts or auto-installs during active calls.
 *   - Crash-loop rollback guard persisted in `userData/update-guard.json`.
 */
import type { DesktopUpdateChannel, DesktopUpdateState } from '@huriro/contracts/desktop'
import { autoUpdater, type ProgressInfo, type UpdateInfo } from 'electron-updater'
import {
	buildRollbackWarning,
	canInstallUpdateNow,
	createRollbackGuardStore,
	EARLY_CRASH_WINDOW_MS,
	PERIODIC_CHECK_INTERVAL_MS,
	recordAppLaunch,
	recordCleanShutdown,
	recordLaunchStabilized,
	recordPendingUpdateInstall,
	resolveUpdateFeedConfig,
	resolveUpdaterChannelOptions,
	STARTUP_CHECK_DELAY_MS,
	shouldBlockAutoUpdate
} from './updater-policy'

export interface DesktopUpdaterDeps {
	readonly guardFilePath: string
	readonly currentVersion: string
	readonly initialChannel: DesktopUpdateChannel
	readonly updateUrl?: string | undefined
	readonly isPackaged: boolean
	readonly disabledByPolicy?: boolean
	readonly onStateChange: (state: DesktopUpdateState) => void
}

export interface DesktopUpdaterController {
	getState(): DesktopUpdateState
	checkForUpdates(): Promise<DesktopUpdateState>
	installUpdate(): void
	setChannel(channel: DesktopUpdateChannel): DesktopUpdateState
	setCallActive(active: boolean): void
	markCleanShutdown(): void
	dispose(): void
}

export function createDesktopUpdater(deps: DesktopUpdaterDeps): DesktopUpdaterController {
	const guardStore = createRollbackGuardStore(deps.guardFilePath)
	let channel: DesktopUpdateChannel = deps.initialChannel
	let isCallActive = false
	let isChecking = false
	let readyVersion: string | null = null
	let disposed = false

	// Record this launch before the stabilization window completes.
	guardStore.set(recordAppLaunch(guardStore.get(), deps.currentVersion))

	const initialWarning = buildRollbackWarning(guardStore.get())
	let state: DesktopUpdateState = {
		status: 'idle',
		channel,
		currentVersion: deps.currentVersion,
		...(initialWarning ? { rollbackWarning: initialWarning } : {})
	}

	function withWarning(next: DesktopUpdateState): DesktopUpdateState {
		const rollbackWarning = buildRollbackWarning(guardStore.get())
		if (rollbackWarning) {
			return { ...next, currentVersion: deps.currentVersion, rollbackWarning }
		}
		const { rollbackWarning: _ignored, ...rest } = next
		return { ...rest, currentVersion: deps.currentVersion }
	}

	function emit(next: DesktopUpdateState): void {
		state = withWarning(next)
		if (!disposed) {
			deps.onStateChange(state)
		}
	}

	function syncAutoInstallPolicy(): void {
		const blocked = readyVersion !== null && shouldBlockAutoUpdate(guardStore.get(), readyVersion)
		autoUpdater.autoInstallOnAppQuit = !deps.disabledByPolicy && !isCallActive && !blocked
	}

	function configureFeed(): boolean {
		if (deps.disabledByPolicy) {
			autoUpdater.autoInstallOnAppQuit = false
			return false
		}
		const feed = resolveUpdateFeedConfig({
			updateUrl: deps.updateUrl,
			channel,
			isPackaged: deps.isPackaged
		})
		if (!feed.enabled) return false

		const channelOpts = resolveUpdaterChannelOptions(channel)
		autoUpdater.channel = channelOpts.channel
		autoUpdater.allowPrerelease = channelOpts.allowPrerelease
		autoUpdater.autoDownload = false
		syncAutoInstallPolicy()

		try {
			if (feed.provider === 'generic') {
				autoUpdater.setFeedURL({ provider: 'generic', url: feed.url })
			} else {
				autoUpdater.setFeedURL({
					provider: 'github',
					owner: feed.owner,
					repo: feed.repo
				})
			}
			return true
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Unable to configure update feed'
			emit({ status: 'error', channel, error: message.slice(0, 500) })
			return false
		}
	}

	const onChecking = () => {
		emit({ status: 'checking', channel })
	}

	const onUpdateAvailable = (info: UpdateInfo) => {
		if (shouldBlockAutoUpdate(guardStore.get(), info.version)) {
			readyVersion = null
			syncAutoInstallPolicy()
			emit({
				status: 'idle',
				channel,
				version: info.version
			})
			return
		}
		emit({
			status: 'available',
			channel,
			version: info.version,
			progress: 0
		})
		void autoUpdater.downloadUpdate().catch((error: unknown) => {
			const message = error instanceof Error ? error.message : 'Update download failed'
			emit({ status: 'error', channel, version: info.version, error: message.slice(0, 500) })
		})
	}

	const onUpdateNotAvailable = () => {
		emit({ status: 'idle', channel })
	}

	const onDownloadProgress = (progress: ProgressInfo) => {
		const clamped = Math.max(0, Math.min(100, Math.round(progress.percent)))
		emit({
			status: 'downloading',
			channel,
			...(state.version ? { version: state.version } : {}),
			progress: clamped
		})
	}

	const onUpdateDownloaded = (info: UpdateInfo) => {
		if (shouldBlockAutoUpdate(guardStore.get(), info.version)) {
			readyVersion = null
			syncAutoInstallPolicy()
			emit({ status: 'idle', channel })
			return
		}
		readyVersion = info.version
		syncAutoInstallPolicy()
		emit({
			status: 'ready',
			channel,
			version: info.version,
			progress: 100,
			...(isCallActive ? { deferredForCall: true } : {})
		})
	}

	const onError = (error: Error) => {
		emit({
			status: 'error',
			channel,
			...(state.version ? { version: state.version } : {}),
			error: (error?.message || 'Update check failed').slice(0, 500)
		})
	}

	autoUpdater.on('checking-for-update', onChecking)
	autoUpdater.on('update-available', onUpdateAvailable)
	autoUpdater.on('update-not-available', onUpdateNotAvailable)
	autoUpdater.on('download-progress', onDownloadProgress)
	autoUpdater.on('update-downloaded', onUpdateDownloaded)
	autoUpdater.on('error', onError)

	const feedEnabled = configureFeed()

	const stabilizeTimer = setTimeout(() => {
		if (disposed) return
		const nextGuard = recordLaunchStabilized(guardStore.get(), deps.currentVersion)
		guardStore.set(nextGuard)
		// Clear any resolved warning once the running version stabilizes cleanly.
		emit({ ...state })
	}, EARLY_CRASH_WINDOW_MS)
	stabilizeTimer.unref?.()

	async function checkForUpdates(): Promise<DesktopUpdateState> {
		if (disposed || isChecking) return state
		if (!configureFeed()) {
			emit({ status: 'idle', channel })
			return state
		}
		isChecking = true
		try {
			await autoUpdater.checkForUpdates()
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Update check failed'
			emit({ status: 'error', channel, error: message.slice(0, 500) })
		} finally {
			isChecking = false
		}
		return state
	}

	let startupTimer: ReturnType<typeof setTimeout> | null = null
	let periodicTimer: ReturnType<typeof setInterval> | null = null
	if (feedEnabled) {
		startupTimer = setTimeout(() => {
			if (!disposed) void checkForUpdates()
		}, STARTUP_CHECK_DELAY_MS)
		startupTimer.unref?.()

		periodicTimer = setInterval(() => {
			if (!disposed) void checkForUpdates()
		}, PERIODIC_CHECK_INTERVAL_MS)
		periodicTimer.unref?.()
	}

	return {
		getState: () => ({ ...state }),
		checkForUpdates,
		installUpdate() {
			if (disposed || deps.disabledByPolicy) return
			if (!canInstallUpdateNow({ status: state.status, isCallActive })) {
				if (state.status === 'ready' && isCallActive) {
					emit({ ...state, deferredForCall: true })
				}
				return
			}
			const targetVersion = readyVersion ?? state.version
			if (targetVersion && shouldBlockAutoUpdate(guardStore.get(), targetVersion)) {
				readyVersion = null
				syncAutoInstallPolicy()
				emit({ status: 'idle', channel })
				return
			}
			if (targetVersion) {
				guardStore.set(recordPendingUpdateInstall(guardStore.get(), targetVersion))
			} else {
				guardStore.set(recordCleanShutdown(guardStore.get()))
			}
			autoUpdater.quitAndInstall(false, true)
		},
		setChannel(nextChannel) {
			channel = nextChannel
			configureFeed()
			emit({ ...state, channel })
			return state
		},
		setCallActive(active) {
			isCallActive = active
			syncAutoInstallPolicy()
			if (state.status === 'ready') {
				if (active && !state.deferredForCall) {
					emit({ ...state, deferredForCall: true })
				} else if (!active && state.deferredForCall) {
					const { deferredForCall: _ignored, ...rest } = state
					emit(rest)
				}
			}
		},
		markCleanShutdown() {
			guardStore.set(recordCleanShutdown(guardStore.get()))
		},
		dispose() {
			disposed = true
			clearTimeout(stabilizeTimer)
			if (startupTimer) clearTimeout(startupTimer)
			if (periodicTimer) clearInterval(periodicTimer)
			autoUpdater.removeListener('checking-for-update', onChecking)
			autoUpdater.removeListener('update-available', onUpdateAvailable)
			autoUpdater.removeListener('update-not-available', onUpdateNotAvailable)
			autoUpdater.removeListener('download-progress', onDownloadProgress)
			autoUpdater.removeListener('update-downloaded', onUpdateDownloaded)
			autoUpdater.removeListener('error', onError)
		}
	}
}
