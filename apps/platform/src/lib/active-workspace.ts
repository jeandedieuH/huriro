/**
 * Active-workspace persistence (multi-workspace support).
 *
 * The server scopes every tenant request by `X-Workspace-Id` and the sync
 * replica is partitioned per workspaceId, so switching workspaces is a full
 * remount of the booted engine — the simplest correct implementation is a
 * reload after persisting the choice. Only *explicit* user selections are
 * written: implicit fallbacks (first workspace) are recomputed on every boot,
 * so signing into a different account never clobbers another account's pick.
 */

const ACTIVE_WORKSPACE_KEY = 'huriro:active-workspace'

export function getStoredActiveWorkspaceId(): string | null {
	try {
		return window.localStorage.getItem(ACTIVE_WORKSPACE_KEY)
	} catch {
		return null
	}
}

export function setStoredActiveWorkspaceId(workspaceId: string): void {
	try {
		window.localStorage.setItem(ACTIVE_WORKSPACE_KEY, workspaceId)
	} catch {
		// Storage unavailable (private mode quota) — switching still works in-session.
	}
}

/**
 * Pick the workspace to boot: the stored choice when it is still a valid
 * membership, otherwise the first workspace (server sorts by name).
 */
export function resolveActiveWorkspaceId<T extends { readonly id: string }>(
	workspaces: readonly T[]
): string | null {
	if (workspaces.length === 0) return null
	const stored = getStoredActiveWorkspaceId()
	if (stored && workspaces.some((w) => w.id === stored)) return stored
	return workspaces[0]?.id ?? null
}

/**
 * Switch to another workspace. Persists the choice and reloads so the sync
 * engine, API bridge, and all feature state remount against the new tenant.
 * Pending offline mutations are safe: they live in the per-workspace replica
 * and flush when that workspace is booted again.
 */
export function switchActiveWorkspace(workspaceId: string): void {
	setStoredActiveWorkspaceId(workspaceId)
	window.location.reload()
}
