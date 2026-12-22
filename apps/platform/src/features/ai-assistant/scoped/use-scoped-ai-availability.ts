import type { AiScopedAvailabilityResponse } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCallback, useEffect, useState } from 'react'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'

export type AiUnavailableReason = NonNullable<AiScopedAvailabilityResponse['reason']>

/** Shared member-safe reason copy for every AI entry point (drawer + scoped frames). */
export function scopedAiUnavailableDescription(reason: AiUnavailableReason): string {
	switch (reason) {
		case 'ai_disabled':
			return t('ai.scoped.unavailable.reason.ai-disabled')
		case 'ai_provider_unconfigured':
			return t('ai.scoped.unavailable.reason.provider-unconfigured')
		case 'ai_credits_exhausted':
			return t('ai.scoped.unavailable.reason.credits-exhausted')
		case 'ai_unavailable':
			return t('ai.scoped.unavailable.reason.generic')
	}
}

type AvailabilityApi = Pick<TaskApiBridge, 'getScopedAiAvailability'>

export interface SharedScopedAiAvailabilityState {
	readonly status: 'loading' | 'ready' | 'error'
	readonly availability: AiScopedAvailabilityResponse | null
	readonly retry: () => void
}

/** Member-safe scoped-AI readiness read shared by module surfaces. Runtime failures still surface in the frame. */
export function useSharedScopedAiAvailability(api: AvailabilityApi | null): SharedScopedAiAvailabilityState {
	const [attempt, setAttempt] = useState(0)
	const [state, setState] = useState<Omit<SharedScopedAiAvailabilityState, 'retry'>>({
		status: api ? 'loading' : 'error',
		availability: null
	})

	useEffect(() => {
		void attempt
		if (!api) {
			setState({ status: 'error', availability: null })
			return
		}
		let cancelled = false
		setState((current) => ({ status: 'loading', availability: current.availability }))
		api
			.getScopedAiAvailability()
			.then((availability) => {
				if (!cancelled) setState({ status: 'ready', availability })
			})
			.catch(() => {
				if (!cancelled) setState({ status: 'error', availability: null })
			})
		return () => {
			cancelled = true
		}
	}, [api, attempt])

	const retry = useCallback(() => setAttempt((current) => current + 1), [])
	return { ...state, retry }
}

export function sharedScopedAiUnavailableReason(
	state: SharedScopedAiAvailabilityState
): NonNullable<AiScopedAvailabilityResponse['reason']> | null {
	if (state.status === 'error') return 'ai_unavailable'
	if (state.status !== 'ready' || !state.availability) return null
	if (state.availability.available) return null
	return state.availability.reason ?? 'ai_unavailable'
}
