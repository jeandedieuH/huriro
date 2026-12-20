/**
 * Power monitor resume/unlock hook, call sleep prevention, and OS idle-time
 * availability sync (desktop-app-plan.md §3.6, §3.8; desktop-app-v2-plan.md §3.3).
 */
import type { DesktopIdleState } from '@huriro/contracts/desktop'
import { powerMonitor, powerSaveBlocker } from 'electron'
import { createIdleStateTracker, type OsSystemIdleState } from './idle-policy'
import { createCallSleepBlocker, createResumeDebouncer } from './power-policy'

const RESUME_COOLDOWN_MS = 1500
const IDLE_POLL_INTERVAL_MS = 10_000

export interface PowerMonitorController {
	setCallActive(active: boolean): void
	isBlockingSleep(): boolean
	setIdleSyncConfig(config: { readonly enabled: boolean; readonly thresholdSeconds: number }): void
	getIdleState(): DesktopIdleState
	dispose(): void
}

export function createPowerMonitorController(deps: {
	readonly onSystemResume: () => void
	readonly onIdleStateChange?: (state: DesktopIdleState) => void
	readonly onIdleSeconds?: (idleSeconds: number) => void
	readonly onScreenLock?: () => void
	readonly idleSyncEnabled?: boolean
	readonly idleThresholdSeconds?: number
}): PowerMonitorController {
	const trigger = createResumeDebouncer(RESUME_COOLDOWN_MS, deps.onSystemResume)
	const sleepBlocker = createCallSleepBlocker({
		start: () => powerSaveBlocker.start('prevent-display-sleep'),
		stop: (id) => powerSaveBlocker.stop(id),
		isStarted: (id) => powerSaveBlocker.isStarted(id)
	})

	let thresholdSeconds = deps.idleThresholdSeconds ?? 300
	let idleEnabled = deps.idleSyncEnabled ?? false
	let idleTimer: ReturnType<typeof setInterval> | null = null

	const idleTracker = createIdleStateTracker({
		enabled: idleEnabled,
		thresholdSeconds,
		onChange: (nextState) => {
			deps.onIdleStateChange?.(nextState)
		}
	})

	function sampleIdle(): void {
		if (!idleEnabled && !deps.onIdleSeconds) return
		try {
			const idleSeconds = powerMonitor.getSystemIdleTime()
			deps.onIdleSeconds?.(idleSeconds)
			if (idleEnabled) {
				const systemIdleState = powerMonitor.getSystemIdleState(thresholdSeconds) as OsSystemIdleState
				idleTracker.sample(idleSeconds, systemIdleState)
			}
		} catch {
			// Headless/restricted Linux sessions may throw on idle queries.
		}
	}

	function syncIdleTimer(): void {
		const shouldPoll = idleEnabled || Boolean(deps.onIdleSeconds)
		if (shouldPoll && !idleTimer) {
			idleTimer = setInterval(sampleIdle, IDLE_POLL_INTERVAL_MS)
			idleTimer.unref?.()
			sampleIdle()
		} else if (!shouldPoll && idleTimer) {
			clearInterval(idleTimer)
			idleTimer = null
		}
	}

	const onLockScreen = () => {
		idleTracker.handleLock()
		deps.onScreenLock?.()
	}

	const onUnlockScreen = () => {
		idleTracker.handleUnlock()
		trigger()
	}

	powerMonitor.on('resume', trigger)
	powerMonitor.on('lock-screen', onLockScreen)
	powerMonitor.on('unlock-screen', onUnlockScreen)
	syncIdleTimer()

	return {
		setCallActive(active) {
			sleepBlocker.setActive(active)
		},
		isBlockingSleep: () => sleepBlocker.isBlocking(),
		setIdleSyncConfig(config) {
			idleEnabled = config.enabled
			thresholdSeconds = Math.max(60, Math.round(config.thresholdSeconds))
			idleTracker.setConfig({ enabled: idleEnabled, thresholdSeconds })
			syncIdleTimer()
		},
		getIdleState: () => idleTracker.getState(),
		dispose() {
			if (idleTimer) {
				clearInterval(idleTimer)
				idleTimer = null
			}
			sleepBlocker.dispose()
			powerMonitor.removeListener('resume', trigger)
			powerMonitor.removeListener('lock-screen', onLockScreen)
			powerMonitor.removeListener('unlock-screen', onUnlockScreen)
		}
	}
}
