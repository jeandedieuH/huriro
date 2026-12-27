import type { UpdateMyAvailabilityBody, UserAvailabilityDto } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import {
	type HuriroSyncEngine,
	PresenceActivityController,
	useOptionalCollectionItem,
	useOptionalCollectionItems,
	useOptionalSyncEngine,
	useSyncEngine,
	useSyncStatus
} from '@huriro/sync-client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { subscribeDesktopIdleState } from '@/lib/desktop-bridge'
import type { BootstrappedWorkspace } from '@/lib/sync-bootstrap'
import { useOptionalWorkspace } from '@/lib/workspace'
import { retainAvailabilityTicker, useAvailabilityStore } from '../store/availability-store'

const inflightHydrations = new Map<string, Promise<void>>()

async function hydrateAvailabilityFromApi(
	key: string,
	workspace: BootstrappedWorkspace,
	engine: HuriroSyncEngine
): Promise<void> {
	const existing = inflightHydrations.get(key)
	if (existing) return existing
	const promise = (async () => {
		const [mine, all] = await Promise.all([
			workspace.api.getMyAvailability(),
			workspace.api.listWorkspaceAvailability().catch(() => [])
		])
		const merged = new Map<string, UserAvailabilityDto>()
		for (const row of all) merged.set(row.userId, row)
		merged.set(mine.userId, mine)
		await engine.syncUserAvailabilityRows([...merged.values()])
	})().finally(() => {
		inflightHydrations.delete(key)
	})
	inflightHydrations.set(key, promise)
	return promise
}

interface RecomputeCacheEntry {
	readonly presence: 'online' | 'away' | 'offline'
	readonly nowTick: number
	readonly result: UserAvailabilityDto
}

// Rows are immutable replica objects. Keying the expensive domain resolution by
// row lets every useUserAvailability consumer share the exact same result object.
const recomputeCache = new WeakMap<UserAvailabilityDto, RecomputeCacheEntry>()

function recompute(
	row: UserAvailabilityDto,
	presence: 'online' | 'away' | 'offline',
	nowTick: number
): UserAvailabilityDto {
	const cached = recomputeCache.get(row)
	if (cached && cached.presence === presence && cached.nowTick === nowTick) return cached.result
	const resolved = resolveEffectiveAvailability({
		profile: {
			userId: row.userId,
			manualState: row.manualState,
			manualStateExpiresAt: row.manualStateExpiresAt,
			statusEmoji: row.statusEmoji,
			statusText: row.statusText,
			statusExpiresAt: row.statusExpiresAt,
			dndUntil: row.dndUntil,
			workingHours: row.workingHours,
			timezone: row.timezone,
			suppressNotificationsOffHours: row.suppressNotificationsOffHours,
			allowUrgentOverride: row.allowUrgentOverride
		},
		windows: row.windows,
		livePresence: presence,
		nowUtcIso: new Date(nowTick).toISOString()
	})
	const result = {
		...row,
		effectiveState: resolved.state,
		statusEmoji: resolved.statusEmoji,
		statusText: resolved.statusText,
		statusExpiresAt: resolved.statusExpiresAt,
		withinWorkingHours: resolved.withinWorkingHours,
		isRoutable: resolved.isRoutable,
		isAcceptingNotifications: resolved.isAcceptingNotifications,
		nextAvailableAt: resolved.nextAvailableAt,
		localTimeLabel: resolved.localTimeLabel,
		delegateUserId: resolved.delegateUserId
	}
	recomputeCache.set(row, { presence, nowTick, result })
	return result
}

/**
 * Hydrate the current user's row from REST when an old local replica predates
 * availability sync. The row lookup itself is O(1); inflight requests are
 * module-deduped because many cards can mount simultaneously.
 */
function useAvailabilityHydration() {
	const workspace = useOptionalWorkspace()
	const engine = useOptionalSyncEngine()
	const currentUserId = workspace?.currentUserId ?? ''
	const myRow = useOptionalCollectionItem<UserAvailabilityDto>(
		engine?.collections.userAvailability ?? null,
		currentUserId.length > 0 ? currentUserId : null
	)
	const [hydrating, setHydrating] = useState(false)
	const [hydrationError, setHydrationError] = useState<string | null>(null)
	const hasMine = currentUserId.length > 0 && myRow !== null

	useEffect(() => {
		if (!workspace || !engine || !currentUserId || hasMine) return
		let cancelled = false
		setHydrating(true)
		setHydrationError(null)
		void hydrateAvailabilityFromApi(`${engine.workspaceId}:${currentUserId}`, workspace, engine)
			.catch((err) => {
				if (!cancelled) {
					setHydrationError(err instanceof Error ? err.message : 'Could not load availability')
				}
			})
			.finally(() => {
				if (!cancelled) setHydrating(false)
			})
		return () => {
			cancelled = true
		}
	}, [currentUserId, engine, hasMine, workspace])

	const refreshMyAvailability = useCallback(async () => {
		if (!workspace || !engine || !currentUserId) return null
		setHydrating(true)
		setHydrationError(null)
		try {
			await hydrateAvailabilityFromApi(`${engine.workspaceId}:${currentUserId}`, workspace, engine)
			return engine.collections.userAvailability.get(currentUserId) ?? null
		} catch (err) {
			setHydrationError(err instanceof Error ? err.message : 'Could not load availability')
			return null
		} finally {
			setHydrating(false)
		}
	}, [currentUserId, engine, workspace])

	return { currentUserId, hydrating, hydrationError, refreshMyAvailability }
}

export function useWorkspaceAvailability() {
	const workspace = useOptionalWorkspace()
	const engine = useOptionalSyncEngine()
	const rows = useOptionalCollectionItems<UserAvailabilityDto>(engine?.collections.userAvailability ?? null)
	const livePresenceByUser = useAvailabilityStore((s) => s.livePresenceByUser)
	const nowTick = useAvailabilityStore((s) => s.nowTick)
	const { currentUserId, hydrating, hydrationError, refreshMyAvailability } = useAvailabilityHydration()

	useEffect(() => retainAvailabilityTicker(), [])

	const byUser = useMemo(() => {
		const map = new Map<string, UserAvailabilityDto>()
		for (const row of rows) {
			const presence = livePresenceByUser[row.userId]?.status ?? 'offline'
			map.set(row.userId, recompute(row, presence, nowTick))
		}
		return map
	}, [rows, livePresenceByUser, nowTick])

	const updateMyAvailability = useCallback(
		async (patch: UpdateMyAvailabilityBody) => {
			if (!engine) return null
			const online =
				engine.getStatus().online && (typeof navigator === 'undefined' || navigator.onLine !== false)
			if (workspace && online) {
				const saved = await workspace.api.updateMyAvailability(patch)
				await engine.syncUserAvailabilityRow(saved)
				return saved
			}
			return engine.updateMyAvailability(patch)
		},
		[engine, workspace]
	)

	return {
		currentUserId,
		rows,
		byUser,
		myAvailability: byUser.get(currentUserId) ?? null,
		hydrating,
		hydrationError,
		refreshMyAvailability,
		updateMyAvailability
	}
}

/** O(1) per-user availability: one row lookup, one presence selector, one shared memoized resolve. */
export function useUserAvailability(userId: string | null | undefined): UserAvailabilityDto | null {
	const engine = useOptionalSyncEngine()
	useAvailabilityHydration()
	const row = useOptionalCollectionItem<UserAvailabilityDto>(
		engine?.collections.userAvailability ?? null,
		userId ?? null
	)
	const presence = useAvailabilityStore((s) =>
		userId ? (s.livePresenceByUser[userId]?.status ?? 'offline') : 'offline'
	)
	const nowTick = useAvailabilityStore((s) => s.nowTick)

	useEffect(() => retainAvailabilityTicker(), [])

	if (!userId || !row) return null
	return recompute(row, presence, nowTick)
}

export function useMyAvailability(): UserAvailabilityDto | null {
	return useWorkspaceAvailability().myAvailability
}

/**
 * Shared auto-idle wiring: DOM activity + visibility → WS presence heartbeat.
 * Manual overrides are unaffected because they live in the durable row and win
 * in the precedence ladder.
 */
export function usePresenceAutoIdle(): void {
	const engine = useSyncEngine()
	const status = useSyncStatus()
	const controllerRef = useRef<PresenceActivityController | null>(null)

	useEffect(() => {
		if (typeof document === 'undefined') return
		const controller = new PresenceActivityController({
			sendPresence: (presence) => engine.sendPresence(presence)
		})
		controllerRef.current = controller
		controller.setHidden(document.visibilityState === 'hidden')
		controller.start()
		const activity = () => controller.noteActivity()
		const onVisibility = () => controller.setHidden(document.visibilityState === 'hidden')
		const unsubscribeDesktopIdle = subscribeDesktopIdleState((idleState) => {
			controller.setSystemIdle(idleState !== 'active')
		})
		document.addEventListener('pointerdown', activity, { passive: true })
		document.addEventListener('keydown', activity)
		document.addEventListener('visibilitychange', onVisibility)
		return () => {
			unsubscribeDesktopIdle()
			document.removeEventListener('pointerdown', activity)
			document.removeEventListener('keydown', activity)
			document.removeEventListener('visibilitychange', onVisibility)
			controller.stop()
			controllerRef.current = null
		}
	}, [engine])

	// Replay current presence after a signal-plane reconnect (preserving OS idle state).
	useEffect(() => {
		if (!status.wsConnected) return
		if (controllerRef.current) {
			controllerRef.current.onReconnect()
		} else {
			engine.sendPresence('online')
		}
	}, [engine, status.wsConnected])
}
