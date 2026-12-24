import type { UpdateMyAvailabilityBody, UserAvailabilityDto } from '@huriro/contracts'
import type { HuriroSyncEngine } from '@huriro/sync-client'
import { useMobileAvailabilityStore } from '../stores/availability-store'
import type { MobileRuntime } from './workspace-bootstrap'

/**
 * Shared mobile availability mutation path (mirrors web `useWorkspaceAvailability`):
 * - online: PUT /availability/me, then sync the returned row into the replica;
 * - offline / preview: optimistic local outbox mutation via the sync engine.
 *
 * Automatically fills `expectedVersion` from the current replica row unless the
 * caller provided one, preventing stale overwrites from duplicate requests.
 */
export async function updateMobileAvailability(
	engine: HuriroSyncEngine,
	runtime: MobileRuntime | null,
	patch: UpdateMyAvailabilityBody
): Promise<UserAvailabilityDto> {
	const store = useMobileAvailabilityStore.getState()
	const current = store.myAvailability
	const body: UpdateMyAvailabilityBody = {
		...patch,
		...(patch.expectedVersion === undefined && current ? { expectedVersion: current.version } : {})
	}
	if (runtime && !runtime.isPreview && engine.getStatus().online) {
		const saved = await runtime.api.updateMyAvailability(body)
		await engine.syncUserAvailabilityRow(saved)
		store.setMyAvailability(saved)
		return saved
	}
	const optimistic = await engine.updateMyAvailability(body)
	store.setMyAvailability(optimistic)
	return optimistic
}
