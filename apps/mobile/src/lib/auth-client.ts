import { expoClient, getSetCookie, storageAdapter } from '@better-auth/expo/client'
import { createAuthClient } from 'better-auth/react'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import { SOCIAL_AUTH_SCHEME, type SocialSessionBody } from './social-auth-flow'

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

/** Resolve the active Better Auth session and extract the raw bearer token for Huriro API calls. */
export async function fetchBetterAuthSession(serverUrl: string): Promise<SocialSessionBody | null> {
	const client = getMobileAuthClient(serverUrl)
	const { data } = await client.getSession()
	if (!data?.session?.token || !data.user?.id) return null
	return {
		token: data.session.token,
		user: {
			id: data.user.id,
			email: data.user.email,
			name: data.user.name
		}
	}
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
	}
}
