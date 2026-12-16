import type { AiScopedAvailabilityResponse } from '@huriro/contracts'
import { useMemo } from 'react'
import {
	sharedScopedAiUnavailableReason,
	useSharedScopedAiAvailability
} from '@/features/ai-assistant/scoped'
import { useWorkspace } from '@/lib/workspace'

export type MailScopedAiUnavailableReason = NonNullable<AiScopedAvailabilityResponse['reason']>

export interface MailScopedAiAvailability {
	readonly availability: AiScopedAvailabilityResponse | null
	readonly loading: boolean
	readonly error: boolean
	readonly unavailableReason: MailScopedAiUnavailableReason | null
	/** Disable only for a definitive negative availability read; request failures surface in the shared frame. */
	readonly actionsDisabled: boolean
}

/** Member-safe scoped AI readiness read for mail surfaces, backed by the shared memory-only availability hook. */
export function useMailScopedAiAvailability(): MailScopedAiAvailability {
	const { api } = useWorkspace()
	const state = useSharedScopedAiAvailability(api)

	return useMemo(() => {
		const loading = state.status === 'loading'
		const error = state.status === 'error'
		// Transport/availability read failures are not treated as a definitive product
		// negative here; the scoped session frame remains the honest error surface.
		const unavailableReason = error ? null : sharedScopedAiUnavailableReason(state)
		return {
			availability: state.availability,
			loading,
			error,
			unavailableReason,
			actionsDisabled: loading || unavailableReason !== null
		}
	}, [state])
}
