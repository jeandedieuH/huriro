/**
 * Booted workspace context: the sync engine + HTTP/preview API bridge resolved
 * once by `bootstrapWorkspace()` in `__root`. Route components read it via
 * `useWorkspace()` instead of prop-drilling through the Outlet.
 */
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react'
import type { BootstrappedWorkspace } from './sync-bootstrap'

export interface UserProfilePatch {
	readonly displayName?: string | undefined
	readonly avatarUrl?: string | null | undefined
}

export interface WorkspaceContextValue extends BootstrappedWorkspace {
	readonly userAvatarUrl: string | null
	/** Update the in-memory signed-in user profile after avatar/display-name mutations. */
	readonly updateUserProfile: (patch: UserProfilePatch) => void
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export function WorkspaceProvider({
	boot,
	children
}: {
	readonly boot: BootstrappedWorkspace
	readonly children: ReactNode
}) {
	const scopeKey = `${boot.workspaceId}:${boot.currentUserId}`
	const [override, setOverride] = useState<{
		readonly scopeKey: string
		readonly displayName?: string | undefined
		readonly avatarUrl?: string | null | undefined
	} | null>(null)

	const updateUserProfile = useCallback(
		(patch: UserProfilePatch) => {
			setOverride((prev) => {
				const base = prev?.scopeKey === scopeKey ? prev : { scopeKey }
				return {
					scopeKey,
					displayName: patch.displayName !== undefined ? patch.displayName : base.displayName,
					avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl : base.avatarUrl
				}
			})
		},
		[scopeKey]
	)

	const activeOverride = override?.scopeKey === scopeKey ? override : null
	const userDisplayName = activeOverride?.displayName ?? boot.userDisplayName
	const userAvatarUrl =
		activeOverride?.avatarUrl !== undefined ? activeOverride.avatarUrl : (boot.userAvatarUrl ?? null)

	const value = useMemo<WorkspaceContextValue>(
		() => ({
			...boot,
			userDisplayName,
			userAvatarUrl,
			updateUserProfile
		}),
		[boot, updateUserProfile, userAvatarUrl, userDisplayName]
	)

	return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

/**
 * Non-throwing variant for leaf components (sidebars, stories) that can degrade
 * gracefully — e.g. hide API-backed actions — when rendered outside a booted workspace.
 */
export function useOptionalWorkspace(): WorkspaceContextValue | null {
	return useContext(WorkspaceContext)
}

export function useWorkspace(): WorkspaceContextValue {
	const boot = useContext(WorkspaceContext)
	if (!boot) throw new Error('useWorkspace must be used inside WorkspaceProvider')
	return boot
}
