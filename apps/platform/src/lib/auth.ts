/**
 * Client-side identity & onboarding calls (§8.3, §12.2):
 *   - better-auth routes are mounted at /api/auth/* on the api service
 *   - setup, provider discovery, workspace creation, and invites live under /api/v1/*
 */
import { setStoredActiveWorkspaceId } from './active-workspace'
import { api } from './http'

export const SOCIAL_PROVIDER_IDS = ['google', 'github', 'apple'] as const
export type SocialProviderId = (typeof SOCIAL_PROVIDER_IDS)[number]

/** Structured error thrown by client auth/setup/workspace helpers so forms can branch on HTTP status/code. */
export class AuthApiError extends Error {
	readonly status: number
	readonly code?: string | undefined

	constructor(message: string, status: number, code?: string) {
		super(message)
		this.name = 'AuthApiError'
		this.status = status
		this.code = code
	}
}

function parseAuthError(data: unknown, status: number): { message: string; code?: string | undefined } {
	const parsed = (typeof data === 'object' ? data : null) as {
		message?: string
		detail?: string
		title?: string
		code?: string
	} | null
	return {
		message: parsed?.message ?? parsed?.detail ?? parsed?.title ?? `Request failed (${status})`,
		code: typeof parsed?.code === 'string' ? parsed.code : undefined
	}
}

/** POST JSON and parse response; surfaces server error messages (problem+json or better-auth). */
async function post<T = void>(path: string, body: unknown): Promise<T> {
	const res = await api.post(path, body)
	if (res.status >= 300) {
		const { message, code } = parseAuthError(res.data, res.status)
		throw new AuthApiError(message, res.status, code)
	}
	if (res.status === 204) return undefined as T
	if (!res.data) return undefined as T
	// axios pre-parses JSON bodies; a raw string here means non-JSON content —
	// JSON.parse preserves the old res.text()+parse behavior (throws on junk).
	return (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as T
}

export interface SignInInput {
	readonly email: string
	readonly password: string
	readonly rememberMe?: boolean | undefined
}

export async function signIn(input: SignInInput): Promise<void> {
	await post('/api/auth/sign-in/email', {
		email: input.email,
		password: input.password,
		...(input.rememberMe !== undefined ? { rememberMe: input.rememberMe } : {})
	})
}

export interface SignUpInput {
	readonly name: string
	readonly email: string
	readonly password: string
}

export interface SignUpResult {
	readonly token?: string | null | undefined
	readonly user?:
		| {
				readonly id?: string
				readonly email?: string
				readonly emailVerified?: boolean
		  }
		| undefined
}

export async function signUp(input: SignUpInput): Promise<SignUpResult | undefined> {
	return post<SignUpResult | undefined>('/api/auth/sign-up/email', input)
}

export interface SocialSignInOptions {
	readonly callbackURL?: string | undefined
	readonly newUserCallbackURL?: string | undefined
	readonly errorCallbackURL?: string | undefined
}

export interface SocialSignInResult {
	readonly url?: string | undefined
	readonly redirect: boolean
}

export async function signInWithSocial(
	provider: SocialProviderId,
	opts?: SocialSignInOptions
): Promise<SocialSignInResult> {
	return post<SocialSignInResult>('/api/auth/sign-in/social', {
		provider,
		callbackURL: opts?.callbackURL ?? '/',
		newUserCallbackURL: opts?.newUserCallbackURL ?? '/onboarding',
		errorCallbackURL: opts?.errorCallbackURL ?? '/sign-in',
		disableRedirect: true
	})
}

export interface AuthCapabilities {
	readonly providers: readonly SocialProviderId[]
	readonly desktopHandoff: boolean
}

export async function fetchAuthCapabilities(): Promise<AuthCapabilities> {
	try {
		const res = await api.get('/api/v1/auth/providers')
		if (res.status >= 300) return { providers: [], desktopHandoff: false }
		const json = res.data as { providers?: readonly SocialProviderId[]; desktopHandoff?: boolean }
		return {
			providers: Array.isArray(json.providers) ? json.providers : [],
			desktopHandoff: json.desktopHandoff === true
		}
	} catch {
		return { providers: [], desktopHandoff: false }
	}
}

export async function fetchAuthProviders(): Promise<readonly SocialProviderId[]> {
	const caps = await fetchAuthCapabilities()
	return caps.providers
}

export async function exchangeDesktopAuthCode(input: {
	readonly code: string
	readonly state: string
}): Promise<{ readonly ok: true; readonly redirect: string }> {
	return post<{ readonly ok: true; readonly redirect: string }>('/api/v1/auth/desktop/exchange', {
		code: input.code,
		state: input.state
	})
}

export async function signOut(): Promise<void> {
	await post('/api/auth/sign-out', {})
}

export interface SetupInput {
	readonly token: string
	readonly workspaceName: string
	readonly slug: string
	readonly email: string
	readonly displayName: string
	readonly password: string
}

export interface SetupCompleteResult {
	readonly workspaceId: string
	readonly userId: string
	readonly slug: string
	readonly signedIn: boolean
	readonly signInError?: string | undefined
}

/** First-run wizard: provisions workspace + owner, pins the new workspace, then signs the owner in. */
export async function completeSetup(input: SetupInput): Promise<SetupCompleteResult> {
	const created = await post<{ workspaceId: string; userId: string; slug: string }>('/api/v1/setup', input)
	setStoredActiveWorkspaceId(created.workspaceId)
	try {
		await signIn({ email: input.email, password: input.password, rememberMe: true })
		return { ...created, signedIn: true }
	} catch (err) {
		// Setup token is already burned and the workspace exists — let the UI
		// hand off cleanly to /sign-in instead of asking to resubmit setup.
		return {
			...created,
			signedIn: false,
			signInError: err instanceof Error ? err.message : undefined
		}
	}
}

export interface CreateWorkspaceInput {
	readonly name: string
	readonly slug: string
}

export interface CreatedWorkspaceResponse {
	readonly id: string
	readonly slug: string
	readonly name: string
}

export async function createWorkspace(input: CreateWorkspaceInput): Promise<CreatedWorkspaceResponse> {
	return post<CreatedWorkspaceResponse>('/api/v1/workspaces', input)
}

export async function acceptInvitation(
	token: string
): Promise<{ readonly workspaceId: string; readonly membershipCreated: boolean }> {
	return post('/api/v1/invitations/accept', { token })
}

function getClientOrigin(): string {
	return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'
}

export async function requestPasswordReset(input: {
	readonly email: string
	readonly redirectTo?: string | undefined
}): Promise<void> {
	await post('/api/auth/request-password-reset', {
		email: input.email,
		redirectTo: input.redirectTo ?? `${getClientOrigin()}/reset-password`
	})
}

export async function resetPassword(input: {
	readonly newPassword: string
	readonly token: string
}): Promise<void> {
	await post('/api/auth/reset-password', {
		newPassword: input.newPassword,
		token: input.token
	})
}

export async function verifyEmailToken(token: string): Promise<void> {
	const res = await api.get(`/api/auth/verify-email?token=${encodeURIComponent(token)}`)
	if (res.status >= 300) {
		const { message, code } = parseAuthError(res.data, res.status)
		throw new AuthApiError(message, res.status, code)
	}
}

export async function resendVerificationEmail(input: {
	readonly email: string
	readonly callbackURL?: string | undefined
}): Promise<void> {
	await post('/api/auth/send-verification-email', {
		email: input.email,
		callbackURL: input.callbackURL ?? `${getClientOrigin()}/verify-email`
	})
}

/**
 * Convert a workspace display name into a valid URL slug — re-exported from
 * `@huriro/contracts` so web/mobile share one derivation (§7.2 no duplicated shapes).
 */
export { slugifyWorkspaceName } from '@huriro/contracts/workspaces'
