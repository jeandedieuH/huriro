/**
 * Browser Web Push (PushManager + VAPID) enrollment & lifecycle helpers (§15.2).
 *
 * Kept dependency-free so the web entry shell stays well inside the
 * `<= 200 KB` gzip budget. Electron Desktop uses native OS notifications over
 * IPC instead of browser PushManager.
 */
import type { CreateWebPushSubscriptionBody, WebPushSubscriptionDto } from '@huriro/contracts'
import { isDesktopApp } from '@/lib/desktop-bridge'

const STORAGE_PREFIX = 'huriro:web-push:'

export interface StoredWebPushRecord {
	readonly id: string
	readonly endpoint: string
}

export interface WebPushApiLike {
	registerWebPushSubscription(body: CreateWebPushSubscriptionBody): Promise<WebPushSubscriptionDto>
	listWebPushSubscriptions(): Promise<WebPushSubscriptionDto[]>
	deleteWebPushSubscription(id: string): Promise<void>
}

export type BrowserNotificationPermission = NotificationPermission | 'unsupported'

export function isWebPushSupported(): boolean {
	if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
	if (isDesktopApp()) return false
	return 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined'
}

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
	if (typeof Notification === 'undefined') return 'unsupported'
	return Notification.permission
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.byteLength !== b.byteLength) return false
	for (let i = 0; i < a.byteLength; i += 1) {
		if (a[i] !== b[i]) return false
	}
	return true
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
	const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
	const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
	const rawData = atob(base64)
	const buffer = new ArrayBuffer(rawData.length)
	const output = new Uint8Array(buffer)
	for (let i = 0; i < rawData.length; i += 1) {
		output[i] = rawData.charCodeAt(i)
	}
	return output
}

function readStoredRecord(workspaceId: string): StoredWebPushRecord | null {
	if (typeof window === 'undefined') return null
	try {
		const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${workspaceId}`)
		if (!raw) return null
		const parsed = JSON.parse(raw) as Partial<StoredWebPushRecord>
		if (typeof parsed.id === 'string' && typeof parsed.endpoint === 'string') {
			return { id: parsed.id, endpoint: parsed.endpoint }
		}
	} catch {
		// Ignore malformed or unavailable localStorage entries.
	}
	return null
}

function writeStoredRecord(workspaceId: string, record: StoredWebPushRecord | null): void {
	if (typeof window === 'undefined') return
	try {
		if (!record) {
			window.localStorage.removeItem(`${STORAGE_PREFIX}${workspaceId}`)
		} else {
			window.localStorage.setItem(`${STORAGE_PREFIX}${workspaceId}`, JSON.stringify(record))
		}
	} catch {
		// Ignore quota or private-mode errors.
	}
}

export async function ensureServiceWorkerReady(): Promise<ServiceWorkerRegistration | null> {
	if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null
	try {
		const existing = await navigator.serviceWorker.getRegistration('/sw.js')
		if (!existing) {
			await navigator.serviceWorker.register('/sw.js')
		}
		return await navigator.serviceWorker.ready
	} catch {
		return null
	}
}

export async function getCurrentBrowserPushEndpoint(): Promise<string | null> {
	if (!isWebPushSupported()) return null
	try {
		const reg = await navigator.serviceWorker.getRegistration()
		const sub = await reg?.pushManager.getSubscription()
		return sub?.endpoint ?? null
	} catch {
		return null
	}
}

function toRegistrationBody(json: PushSubscriptionJSON): CreateWebPushSubscriptionBody | null {
	const endpoint = typeof json.endpoint === 'string' ? json.endpoint : ''
	const p256dh = typeof json.keys?.['p256dh'] === 'string' ? json.keys['p256dh'] : ''
	const auth = typeof json.keys?.['auth'] === 'string' ? json.keys['auth'] : ''
	if (!endpoint || !p256dh || !auth) return null
	return {
		endpoint,
		keys: { p256dh, auth },
		userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 500) : ''
	}
}

export type WebPushSubscribeResult =
	| { readonly status: 'subscribed'; readonly subscription: WebPushSubscriptionDto }
	| { readonly status: 'denied' }
	| { readonly status: 'unsupported' }
	| { readonly status: 'failed'; readonly reason: string }

export async function subscribeCurrentBrowserToWebPush(
	api: WebPushApiLike,
	vapidPublicKey: string,
	workspaceId: string
): Promise<WebPushSubscribeResult> {
	if (!isWebPushSupported()) return { status: 'unsupported' }
	try {
		const permission =
			Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
		if (permission !== 'granted') return { status: 'denied' }

		const reg = await ensureServiceWorkerReady()
		if (!reg) return { status: 'failed', reason: 'Service worker unavailable' }

		const targetKey = urlBase64ToUint8Array(vapidPublicKey)
		const existing = await reg.pushManager.getSubscription()
		let browserSub = existing
		if (existing) {
			const existingKey = existing.options?.applicationServerKey
			if (existingKey && !uint8ArraysEqual(new Uint8Array(existingKey), targetKey)) {
				// Server VAPID keys rotated; drop the incompatible subscription and re-subscribe.
				await existing.unsubscribe().catch(() => {})
				browserSub = null
			}
		}
		if (!browserSub) {
			browserSub = await reg.pushManager.subscribe({
				userVisibleOnly: true,
				applicationServerKey: targetKey
			})
		}

		const body = toRegistrationBody(browserSub.toJSON())
		if (!body) return { status: 'failed', reason: 'Browser returned incomplete push subscription keys' }

		const created = await api.registerWebPushSubscription(body)
		writeStoredRecord(workspaceId, { id: created.id, endpoint: created.endpoint })
		return { status: 'subscribed', subscription: created }
	} catch (err) {
		return {
			status: 'failed',
			reason: err instanceof Error ? err.message : 'Could not enable Web Push notifications'
		}
	}
}

export async function unsubscribeCurrentBrowserFromWebPush(
	api: WebPushApiLike,
	workspaceId: string
): Promise<void> {
	const stored = readStoredRecord(workspaceId)
	let endpoint = stored?.endpoint ?? null

	if (isWebPushSupported()) {
		try {
			const reg = await navigator.serviceWorker.getRegistration()
			const sub = await reg?.pushManager.getSubscription()
			if (sub) {
				endpoint = sub.endpoint
				await sub.unsubscribe().catch(() => {})
			}
		} catch {
			// Continue with best-effort server revocation.
		}
	}

	try {
		if (stored?.id) {
			await api.deleteWebPushSubscription(stored.id).catch(() => {})
		} else if (endpoint) {
			const subs = await api.listWebPushSubscriptions().catch(() => [] as WebPushSubscriptionDto[])
			const match = subs.find((s) => s.endpoint === endpoint)
			if (match) {
				await api.deleteWebPushSubscription(match.id).catch(() => {})
			}
		}
	} finally {
		writeStoredRecord(workspaceId, null)
	}
}

/**
 * Re-registers an already-granted browser subscription if its endpoint rotated
 * or was cleared server-side. Safe no-op when unsubscribed or permission unset.
 */
export async function syncExistingWebPushSubscription(
	api: WebPushApiLike,
	vapidPublicKey: string,
	workspaceId: string,
	overrideSubscription?: PushSubscriptionJSON
): Promise<void> {
	if (!isWebPushSupported() || !vapidPublicKey) return
	if (Notification.permission !== 'granted') return
	try {
		let json = overrideSubscription
		if (!json) {
			const reg = await navigator.serviceWorker.getRegistration()
			const sub = await reg?.pushManager.getSubscription()
			if (!sub) return
			json = sub.toJSON()
		}
		const body = toRegistrationBody(json)
		if (!body) return
		const stored = readStoredRecord(workspaceId)
		if (!overrideSubscription && stored && stored.endpoint === body.endpoint) return

		const registered = await api.registerWebPushSubscription(body)
		writeStoredRecord(workspaceId, { id: registered.id, endpoint: registered.endpoint })
	} catch {
		// Non-fatal background sync.
	}
}
