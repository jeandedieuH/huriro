/**
 * Post-sign-in workspace resolution (multi-workspace support).
 *
 * After bearer auth succeeds the account can map to zero, one, or many
 * workspace memberships. This module isolates the routing decision as a pure
 * function (unit-tested in mobile-core tests) and holds the ephemeral
 * hand-off state the picker/create screens need — re-authenticating is
 * impossible there because the password never leaves the sign-in screen.
 */
export { slugifyWorkspaceName } from '@huriro/contracts'

import type { MobileWorkspaceListResult } from './api-client'

export interface PendingSignIn {
	readonly serverUrl: string
	readonly token: string
	readonly userId: string
	readonly email: string
	readonly displayName: string
	readonly workspaces: MobileWorkspaceListResult['workspaces']
	readonly canCreateWorkspace: boolean
}

export type PostSignInAction =
	| { readonly kind: 'boot'; readonly workspaceId: string; readonly workspaceName: string }
	| { readonly kind: 'pick' }
	| { readonly kind: 'create' }

/**
 * Zero memberships → workspace creation (or invite acceptance — currently
 * creation, matching web onboarding's primary path). Exactly one → boot
 * straight into it. Many → the user picks.
 */
export function resolvePostSignInAction(
	workspaces: MobileWorkspaceListResult['workspaces']
): PostSignInAction {
	if (workspaces.length === 0) return { kind: 'create' }
	const first = workspaces[0]
	if (workspaces.length === 1 && first) {
		return { kind: 'boot', workspaceId: first.id, workspaceName: first.name }
	}
	return { kind: 'pick' }
}

// Module-singleton hand-off: written by sign-in, consumed once by the
// picker/create screens, cleared on completion or cancel.
let pending: PendingSignIn | null = null

export function setPendingSignIn(value: PendingSignIn | null): void {
	pending = value
}

export function getPendingSignIn(): PendingSignIn | null {
	return pending
}
