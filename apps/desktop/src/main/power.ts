/**
 * Power monitor resume/unlock hook for fast reconnect (desktop-app-plan.md §3.8).
 */
import { powerMonitor } from 'electron'
import { createResumeDebouncer } from './power-policy'

const RESUME_COOLDOWN_MS = 1500

export interface PowerMonitorController {
	dispose(): void
}

export function createPowerMonitorController(deps: {
	readonly onSystemResume: () => void
}): PowerMonitorController {
	const trigger = createResumeDebouncer(RESUME_COOLDOWN_MS, deps.onSystemResume)

	powerMonitor.on('resume', trigger)
	powerMonitor.on('unlock-screen', trigger)

	return {
		dispose() {
			powerMonitor.removeListener('resume', trigger)
			powerMonitor.removeListener('unlock-screen', trigger)
		}
	}
}
