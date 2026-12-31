import { Platform } from 'react-native'
import { HuriroMobileApiClient } from './api-client'
import type { MobileAuthSession } from './auth-store'
import { hapticSuccess } from './haptics'
import { type PendingSignIn, resolvePostSignInAction, setPendingSignIn } from './workspace-join'

export interface ResolveMobileAuthBootstrapInput {
	readonly serverUrl: string
	readonly token: string
	readonly user: {
		readonly id?: string | undefined
		readonly email?: string | undefined
		readonly name?: string | undefined
		readonly image?: string | null | undefined
	}
	readonly fallbackEmail?: string | undefined
	readonly fallbackName?: string | undefined
}

export type MobileAuthBootstrapResolution =
	| { readonly kind: 'boot'; readonly session: MobileAuthSession }
	| {
			readonly kind: 'redirect'
			readonly target: '/(auth)/pick-workspace' | '/(auth)/create-workspace'
			readonly pendingSignIn: PendingSignIn
	  }

export interface CompleteMobileAuthInput extends ResolveMobileAuthBootstrapInput {
	readonly signInWithSession: (session: MobileAuthSession) => Promise<void>
	readonly router: {
		readonly push: (href: never) => void
		readonly replace: (href: never) => void
	}
	readonly multiWorkspaceNav?: 'push' | 'replace' | undefined
}

/**
 * Probe workspace memberships for an authenticated bearer session and determine
 * whether the app can boot directly into a single workspace or must prompt the
 * user to pick/create one.
 */
export async function resolveMobileAuthBootstrap(
	input: ResolveMobileAuthBootstrapInput
): Promise<MobileAuthBootstrapResolution> {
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
		return {
			kind: 'boot',
			session: {
				serverUrl: cleanUrl,
				token: bearer,
				workspaceId: action.workspaceId,
				userId: input.user.id,
				email: resolvedEmail,
				displayName,
				avatarUrl: input.user.image ?? null,
				workspaceName: action.workspaceName
			}
		}
	}

	return {
		kind: 'redirect',
		target: action.kind === 'pick' ? '/(auth)/pick-workspace' : '/(auth)/create-workspace',
		pendingSignIn: {
			serverUrl: cleanUrl,
			token: bearer,
			userId: input.user.id,
			email: resolvedEmail,
			displayName,
			workspaces: list.workspaces,
			canCreateWorkspace: list.canCreateWorkspace
		}
	}
}

/**
 * Discover workspace memberships for an authenticated bearer session and route
 * directly into a single workspace, the picker, or workspace creation.
 */
export async function completeMobileAuthenticatedSession(input: CompleteMobileAuthInput): Promise<void> {
	const resolution = await resolveMobileAuthBootstrap(input)

	if (resolution.kind === 'boot') {
		await input.signInWithSession(resolution.session)
		void hapticSuccess()
		input.router.replace('/(tabs)/inbox' as never)
		return
	}

	setPendingSignIn(resolution.pendingSignIn)
	if (input.multiWorkspaceNav === 'replace') {
		input.router.replace(resolution.target as never)
	} else {
		input.router.push(resolution.target as never)
	}
}
