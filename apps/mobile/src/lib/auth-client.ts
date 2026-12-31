import { expoClient, getSetCookie, storageAdapter } from '@better-auth/expo/client'
import { createAuthClient } from 'better-auth/react'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import { hasValidSessionCookieInJar, SOCIAL_AUTH_SCHEME, type SocialSessionBody } from './social-auth-flow'

/**
 * Official Better Auth Expo client backed by persistent `expo-secure-store`.
 *
 * A single shared `mobileAuthStorage` object is passed to both `expoClient` and
 * `managedAuthStorage` so `@better-auth/expo`'s internal WeakMap-keyed chunking
 * and serialized write queue stay synchronized across every call site.
 */

type ExpoClientStorage = Parameters<typeof expoClient>[0]['storage']

export const AUTH_STORAGE_PREFIX = 'huriro'
export const AUTH_COOKIE_KEY = `${AUTH_STORAGE_PREFIX}_cookie`
export const AUTH_SESSION_CACHE_KEY = `${AUTH_STORAGE_PREFIX}_session_data`
const PENDING_OAUTH_SERVER_KEY = 'huriro_pending_oauth_server_v1'
const AUTH_SERVER_URL_KEY = 'huriro_auth_server_v1'
const SESSION_FETCH_ATTEMPTS = 3
const SESSION_FETCH_RETRY_DELAY_MS = 400

const mobileAuthStorage: ExpoClientStorage = {
	getItem: (key) => SecureStore.getItem(key),
	getItemAsync: (key) => SecureStore.getItemAsync(key),
	setItem: (key, value) => {
		SecureStore.setItem(key, value)
	},
	setItemAsync: (key, value) => SecureStore.setItemAsync(key, value)
}

const managedAuthStorage = storageAdapter(mobileAuthStorage)

export function normalizeServerUrl(url: string): string {
	return url.trim().replace(/\/+$/, '')
}

function buildMobileAuthClient(normalizedUrl: string) {
	return createAuthClient({
		baseURL: normalizedUrl,
		fetchOptions: {
			headers: {
				'x-huriro-client': 'huriro-mobile',
				'x-huriro-platform': Platform.OS
			}
		},
		plugins: [
			expoClient({
				scheme: SOCIAL_AUTH_SCHEME,
				storagePrefix: AUTH_STORAGE_PREFIX,
				cookiePrefix: 'better-auth',
				storage: mobileAuthStorage,
				// On Android, keep Chrome Custom Tabs in the app's task stack to avoid
				// task-isolation drops when returning via the `huriro://` redirect.
				...(Platform.OS === 'android'
					? { webBrowserOptions: { createTask: false, showInRecents: false } }
					: {})
			})
		]
	})
}

type MobileAuthClient = ReturnType<typeof buildMobileAuthClient>

const clientCache = new Map<string, MobileAuthClient>()

/** Return the cached Better Auth Expo client for the selected server URL. */
export function getMobileAuthClient(serverUrl: string): MobileAuthClient {
	const normalized = normalizeServerUrl(serverUrl)
	const existing = clientCache.get(normalized)
	if (existing) return existing
	const client = buildMobileAuthClient(normalized)
	clientCache.set(normalized, client)
	return client
}

/** Merge a raw `Set-Cookie` string recovered from an OAuth deep link into SecureStore. */
export async function ingestBetterAuthCookie(cookieHeader: string): Promise<void> {
	const current = await managedAuthStorage.getItemAsync(AUTH_COOKIE_KEY)
	const merged = getSetCookie(cookieHeader, current ?? undefined)
	await managedAuthStorage.setItemAsync(AUTH_COOKIE_KEY, merged)
}

/** Clear Better Auth cookie jar and cached session payload in SecureStore. */
export async function clearBetterAuthCookies(): Promise<void> {
	await managedAuthStorage.setItemAsync(AUTH_COOKIE_KEY, '{}')
	await managedAuthStorage.setItemAsync(AUTH_SESSION_CACHE_KEY, '{}')
}

export async function savePendingOAuthServerUrl(serverUrl: string): Promise<void> {
	await SecureStore.setItemAsync(PENDING_OAUTH_SERVER_KEY, normalizeServerUrl(serverUrl))
}

export async function loadPendingOAuthServerUrl(): Promise<string | null> {
	try {
		const value = await SecureStore.getItemAsync(PENDING_OAUTH_SERVER_KEY)
		return value ? normalizeServerUrl(value) : null
	} catch {
		return null
	}
}

export async function clearPendingOAuthServerUrl(): Promise<void> {
	try {
		await SecureStore.deleteItemAsync(PENDING_OAUTH_SERVER_KEY)
	} catch {
		// Best-effort cleanup.
	}
}

export async function saveAuthServerUrl(serverUrl: string): Promise<void> {
	try {
		await SecureStore.setItemAsync(AUTH_SERVER_URL_KEY, normalizeServerUrl(serverUrl))
	} catch {
		// Best-effort persistence for startup cookie recovery.
	}
}

export async function loadAuthServerUrl(): Promise<string | null> {
	try {
		const value = await SecureStore.getItemAsync(AUTH_SERVER_URL_KEY)
		return value ? normalizeServerUrl(value) : null
	} catch {
		return null
	}
}

export async function clearAuthServerUrl(): Promise<void> {
	try {
		await SecureStore.deleteItemAsync(AUTH_SERVER_URL_KEY)
	} catch {
		// Best-effort cleanup.
	}
}

/** Local-only check for whether Better Auth has a non-expired session cookie in SecureStore. */
export async function hasStoredBetterAuthSessionCookie(): Promise<boolean> {
	try {
		const raw = await managedAuthStorage.getItemAsync(AUTH_COOKIE_KEY)
		return hasValidSessionCookieInJar(raw)
	} catch {
		return false
	}
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms))
}

function isPermanentSessionRejection(error: { readonly status?: number | undefined }): boolean {
	return typeof error.status === 'number' && error.status >= 400 && error.status < 500
}

/**
 * Resolve the active Better Auth session and extract the raw bearer token for Huriro API calls.
 * Retries transient post-browser-resume network/5xx errors; returns `null` only when the
 * server confirms no active session (200 null / 4xx); throws on persistent transport errors.
 */
export async function fetchBetterAuthSession(serverUrl: string): Promise<SocialSessionBody | null> {
	const normalized = normalizeServerUrl(serverUrl)
	const client = getMobileAuthClient(normalized)
	let lastErrorMessage: string | null = null

	for (let attempt = 0; attempt < SESSION_FETCH_ATTEMPTS; attempt += 1) {
		try {
			const { data, error } = await client.getSession()
			if (error) {
				if (isPermanentSessionRejection(error)) return null
				lastErrorMessage = error.message ?? `Session lookup failed (${error.status ?? 'network'})`
			} else {
				if (!data?.session?.token || !data.user?.id) return null
				await saveAuthServerUrl(normalized)
				return {
					token: data.session.token,
					user: {
						id: data.user.id,
						email: data.user.email,
						name: data.user.name,
						image: data.user.image ?? null
					}
				}
			}
		} catch (err) {
			lastErrorMessage = err instanceof Error ? err.message : 'Unable to verify session'
		}

		if (attempt < SESSION_FETCH_ATTEMPTS - 1) {
			await sleep(SESSION_FETCH_RETRY_DELAY_MS * (attempt + 1))
		}
	}

	throw new Error(lastErrorMessage ?? 'Unable to verify session with server')
}

/**
 * Best-effort server sign-out + local SecureStore cookie cleanup.
 * Only sends `Authorization: Bearer` when no cookie is present so the server
 * never rejects the call with `credential_type_mismatch`.
 */
export async function signOutBetterAuth(serverUrl: string, fallbackBearerToken?: string): Promise<void> {
	try {
		const client = getMobileAuthClient(serverUrl)
		const cookie = await client.getCookie()
		if (cookie) {
			await client.signOut()
		} else if (fallbackBearerToken) {
			await client.signOut({
				fetchOptions: {
					headers: {
						authorization: `Bearer ${fallbackBearerToken}`
					}
				}
			})
		}
	} catch {
		// Offline or already-expired sign-out must never block local wipe.
	} finally {
		await clearBetterAuthCookies()
		await clearPendingOAuthServerUrl()
		await clearAuthServerUrl()
	}
}
