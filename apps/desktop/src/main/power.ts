/**
 * Power monitor resume/unlock hook and call sleep prevention
 * (desktop-app-plan.md §3.6, §3.8).
 */
import { powerMonitor, powerSaveBlocker } from 'electron'
import { createCallSleepBlocker, createResumeDebouncer } from './power-policy'

const RESUME_COOLDOWN_MS = 1500

export interface PowerMonitorController {
	setCallActive(active: boolean): void
	isBlockingSleep(): boolean
	dispose(): void
}

export function createPowerMonitorController(deps: {
	readonly onSystemResume: () => void
}): PowerMonitorController {
	const trigger = createResumeDebouncer(RESUME_COOLDOWN_MS, deps.onSystemResume)
	const sleepBlocker = createCallSleepBlocker({
		start: () => powerSaveBlocker.start('prevent-display-sleep'),
		stop: (id) => powerSaveBlocker.stop(id),
		isStarted: (id) => powerSaveBlocker.isStarted(id)
	})

	powerMonitor.on('resume', trigger)
	powerMonitor.on('unlock-screen', trigger)

	return {
		setCallActive(active) {
			sleepBlocker.setActive(active)
		},
		isBlockingSleep: () => sleepBlocker.isBlocking(),
		dispose() {
			sleepBlocker.dispose()
			powerMonitor.removeListener('resume', trigger)
			powerMonitor.removeListener('unlock-screen', trigger)
		}
	}
}
