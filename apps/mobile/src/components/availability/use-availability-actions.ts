import type { UpdateMyAvailabilityBody, UserAvailabilityDto } from '@huriro/contracts'
import { useSyncEngine } from '@huriro/sync-client'
import { useCallback } from 'react'
import { updateMobileAvailability } from '../../lib/availability-actions'
import { useMobileRuntime } from '../../lib/runtime-context'

/** Hook wrapper around the shared mobile availability mutation path. */
export function useMobileAvailabilityActions() {
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()

	const updateMyAvailability = useCallback(
		async (patch: UpdateMyAvailabilityBody): Promise<UserAvailabilityDto> =>
			updateMobileAvailability(engine, runtime, patch),
		[engine, runtime]
	)

	return { updateMyAvailability }
}
