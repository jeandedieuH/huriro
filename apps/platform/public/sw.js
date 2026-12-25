const CACHE_NAME = 'huriro-shell-v1'
const PRECACHE_URLS = ['/manifest.webmanifest', '/images/icon.png']

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE_NAME)
			.then((cache) => cache.addAll(PRECACHE_URLS))
			.then(() => self.skipWaiting())
	)
})

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	)
})

self.addEventListener('fetch', (event) => {
	const req = event.request
	if (req.method !== 'GET') return

	const url = new URL(req.url)
	if (url.origin !== self.location.origin) return

	// Never cache dynamic API, auth, MCP, or metrics payloads in the SW cache.
	if (
		url.pathname.startsWith('/api/') ||
		url.pathname.startsWith('/mcp') ||
		url.pathname.startsWith('/health') ||
		url.pathname.startsWith('/ready') ||
		url.pathname.startsWith('/metrics')
	) {
		return
	}

	if (req.mode === 'navigate') {
		event.respondWith(
			fetch(req)
				.then((res) => {
					if (res.ok && res.type === 'basic') {
						const copy = res.clone()
						void caches.open(CACHE_NAME).then((cache) => cache.put('/', copy))
					}
					return res
				})
				.catch(async () => {
					const cached = await caches.match('/')
					return cached ?? Response.error()
				})
		)
		return
	}

	if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/images/')) {
		event.respondWith(
			caches.open(CACHE_NAME).then(async (cache) => {
				const cached = await cache.match(req)
				if (cached) return cached
				const res = await fetch(req)
				if (res.ok) {
					void cache.put(req, res.clone())
				}
				return res
			})
		)
	}
})

function sanitizeSafeUrl(raw) {
	if (typeof raw !== 'string') return '/inbox'
	const trimmed = raw.trim()
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/inbox'
	if (trimmed.includes('\\')) return '/inbox'
	return trimmed
}

self.addEventListener('push', (event) => {
	event.waitUntil(
		(async () => {
			let payload = {}
			if (event.data) {
				try {
					payload = event.data.json()
				} catch {
					payload = { title: 'Huriro', body: event.data.text() }
				}
			}

			const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Huriro'
			const body = typeof payload.body === 'string' ? payload.body : ''
			const targetUrl = sanitizeSafeUrl(payload.url)
			const tag = typeof payload.tag === 'string' && payload.tag ? payload.tag : undefined

			if (typeof payload.unreadCount === 'number' && self.navigator && 'setAppBadge' in self.navigator) {
				try {
					if (payload.unreadCount > 0) {
						await self.navigator.setAppBadge(payload.unreadCount)
					} else if ('clearAppBadge' in self.navigator) {
						await self.navigator.clearAppBadge()
					}
				} catch {
					// Ignore unsupported or denied app badge calls in SW context.
				}
			}

			const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
			const isViewingSameRoute = windowClients.some((client) => {
				if (!client.focused || client.visibilityState !== 'visible') return false
				try {
					const clientUrl = new URL(client.url)
					return `${clientUrl.pathname}${clientUrl.search}` === targetUrl
				} catch {
					return false
				}
			})
			if (isViewingSameRoute) return

			await self.registration.showNotification(title, {
				body,
				icon: '/images/icon.png',
				badge: '/images/icon.png',
				...(tag ? { tag, renotify: true } : {}),
				requireInteraction: payload.urgent === true,
				data: {
					url: targetUrl,
					notificationId: typeof payload.id === 'string' ? payload.id : null
				}
			})
		})()
	)
})

self.addEventListener('notificationclick', (event) => {
	event.notification.close()
	const data = event.notification.data || {}
	const targetUrl = sanitizeSafeUrl(data.url)
	const notificationId = typeof data.notificationId === 'string' ? data.notificationId : null

	event.waitUntil(
		(async () => {
			const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
			const sameOrigin = windowClients.filter((client) => {
				try {
					return new URL(client.url).origin === self.location.origin
				} catch {
					return false
				}
			})

			if (sameOrigin.length > 0) {
				const client = sameOrigin.find((c) => c.focused) || sameOrigin[0]
				await client.focus()
				client.postMessage({
					type: 'huriro:notification-click',
					url: targetUrl,
					notificationId
				})
				return
			}

			if (self.clients.openWindow) {
				await self.clients.openWindow(targetUrl)
			}
		})()
	)
})

self.addEventListener('pushsubscriptionchange', (event) => {
	event.waitUntil(
		(async () => {
			try {
				const applicationServerKey = event.oldSubscription?.options?.applicationServerKey
				if (!applicationServerKey) return
				const next = await self.registration.pushManager.subscribe({
					userVisibleOnly: true,
					applicationServerKey
				})
				const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
				const json = next.toJSON()
				for (const client of windowClients) {
					client.postMessage({
						type: 'huriro:push-subscription-changed',
						subscription: json
					})
				}
			} catch {
				// Best-effort renewal; the app re-syncs subscriptions on next workspace boot.
			}
		})()
	)
})
