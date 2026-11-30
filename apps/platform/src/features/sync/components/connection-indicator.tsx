import { t } from '@huriro/i18n'
import { useSyncStatus } from '@huriro/sync-client'
import { WifiOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useOptionalWorkspace } from '@/lib/workspace'

type IndicatorState = 'hidden' | 'reconnecting' | 'back-live'

/**
 * ADR-0037 Phase 4: subtle realtime connection feedback, separate from the
 * SyncStatusBanner (which covers offline/outbox/conflict states). Shows:
 * - "Reconnecting…" when the browser is online but the signal socket has been
 *   down for > 3 s (after having connected once — first-connect grace).
 * - a brief "Back live" confirmation when the socket returns.
 * Hidden entirely in preview mode and while offline (the banner owns that).
 */
export function ConnectionIndicator() {
	const workspace = useOptionalWorkspace()
	const status = useSyncStatus()
	const [state, setState] = useState<IndicatorState>('hidden')
	const hasConnectedRef = useRef(false)
	const backLiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const graceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	const wsConnected = status.wsConnected
	const online = status.online

	useEffect(() => {
		if (wsConnected) {
			const wasReconnecting = hasConnectedRef.current
			hasConnectedRef.current = true
			if (graceTimerRef.current) {
				clearTimeout(graceTimerRef.current)
				graceTimerRef.current = null
			}
			if (wasReconnecting) {
				// Socket returned after a dropout — confirm briefly, then hide.
				setState('back-live')
				if (backLiveTimerRef.current) clearTimeout(backLiveTimerRef.current)
				backLiveTimerRef.current = setTimeout(() => setState('hidden'), 2_500)
			} else {
				setState('hidden')
			}
			return
		}
		// Socket down: only surface after the 3 s grace, and only when the
		// browser itself is online (offline is the banner's job) and a first
		// connection was established before (initial connect has its own UX).
		if (!online || !hasConnectedRef.current) return
		if (graceTimerRef.current) return
		graceTimerRef.current = setTimeout(() => {
			graceTimerRef.current = null
			setState('reconnecting')
		}, 3_000)
		return () => {
			if (graceTimerRef.current) {
				clearTimeout(graceTimerRef.current)
				graceTimerRef.current = null
			}
		}
	}, [wsConnected, online])

	useEffect(
		() => () => {
			if (backLiveTimerRef.current) clearTimeout(backLiveTimerRef.current)
			if (graceTimerRef.current) clearTimeout(graceTimerRef.current)
		},
		[]
	)

	if (workspace?.isPreview || state === 'hidden') return null

	return (
		<div
			role="status"
			aria-live="polite"
			className="pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2"
		>
			{state === 'reconnecting' ? (
				<span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1 text-xs font-medium text-muted-foreground shadow-md">
					<WifiOff className="size-3 animate-pulse text-warning motion-reduce:animate-none" aria-hidden />
					{t('sync.reconnecting')}
				</span>
			) : (
				<span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1 text-xs font-medium text-(--success) shadow-md">
					{t('sync.back-live')}
				</span>
			)}
		</div>
	)
}
