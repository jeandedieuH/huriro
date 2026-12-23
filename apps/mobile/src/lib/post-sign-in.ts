import { Platform } from 'react-native'
import { HuriroMobileApiClient } from './api-client'
import type { MobileAuthSession } from './auth-store'
import { hapticSuccess } from './haptics'
import { resolvePostSignInAction, setPendingSignIn } from './workspace-join'

export interface CompleteMobileAuthInput {
	readonly serverUrl: string
	readonly token: string
	readonly user: {
		readonly id?: string | undefined
		readonly email?: string | undefined
		readonly name?: string | undefined
	}
	readonly fallbackEmail?: string | undefined
	readonly fallbackName?: string | undefined
	readonly signInWithSession: (session: MobileAuthSession) => Promise<void>
	readonly router: {
		readonly push: (href: never) => void
		readonly replace: (href: never) => void
	}
	readonly multiWorkspaceNav?: 'push' | 'replace' | undefined
}

/**
 * Discover workspace memberships for an authenticated bearer session and route
 * directly into a single workspace, the picker, or workspace creation.
 */
export async function completeMobileAuthenticatedSession(input: CompleteMobileAuthInput): Promise<void> {
	const bearer = input.token
	if (!bearer || !input.user?.id) {
		throw new Error('Server did not return a mobile bearer session token')
	}

	const cleanUrl = input.serverUrl.trim().replace(/\/+$/, '')
	const probeClient = new HuriroMobileApiClient({
		serverUrl: cleanUrl,
		workspaceId: '',
		platform: Platform.OS === 'android' ? 'android' : 'ios',
		getToken: () => bearer
	})
	const list = await probeClient.listWorkspaces()
	const resolvedEmail = input.user.email ?? input.fallbackEmail ?? ''
	const displayName = input.user.name ?? input.fallbackName ?? (resolvedEmail || 'User')
	const action = resolvePostSignInAction(list.workspaces)

	if (action.kind === 'boot') {
		await input.signInWithSession({
			serverUrl: cleanUrl,
			token: bearer,
			workspaceId: action.workspaceId,
			userId: input.user.id,
			email: resolvedEmail,
			displayName,
			workspaceName: action.workspaceName
		})
		void hapticSuccess()
		input.router.replace('/(tabs)/inbox' as never)
		return
	}

	setPendingSignIn({
		serverUrl: cleanUrl,
		token: bearer,
		userId: input.user.id,
		email: resolvedEmail,
		displayName,
		workspaces: list.workspaces,
		canCreateWorkspace: list.canCreateWorkspace
	})
	const target = action.kind === 'pick' ? '/(auth)/pick-workspace' : '/(auth)/create-workspace'
	if (input.multiWorkspaceNav === 'replace') {
		input.router.replace(target as never)
	} else {
		input.router.push(target as never)
	}
}
