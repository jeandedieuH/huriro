/**
 * RFC 8292 VAPID + RFC 8291 (`aes128gcm`) Web Push sender and Expo Mobile Push
 * batch dispatcher (§15.2, §18.3).
 *
 * All push endpoints pass through `safeEgressFetch` so attackers cannot
 * register internal webhook URLs as browser push subscriptions.
 */
import { createPrivateKey, type KeyObject, sign } from 'node:crypto'
import {
	type MobilePushTokenDto,
	type NotificationDto,
	resolvePushCategoryAndChannel
} from '@huriro/contracts'
import { type Queryable, type Sql, withWorkspace } from '@huriro/db'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import {
	countUnreadNotificationsMap,
	insertNotificationDeliveryLog,
	listActiveWebPushSubscriptionSecretsForUser,
	listMobilePushTokensForUser,
	revokeMobilePushTokenById,
	revokeWebPushSubscriptionById,
	touchMobilePushToken,
	touchWebPushSubscription,
	type WebPushSubscriptionSecretRow
} from './repo'
import { encryptWebPushPayload, MAX_WEB_PUSH_PLAINTEXT_BYTES } from './web-push-crypto'

export interface VapidConfig {
	readonly publicKey: string
	readonly privateKey: string
	readonly subject: string
}

export interface WebPushSendOptions {
	readonly vapid?: VapidConfig | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

const EXPO_BATCH_SIZE = 100
const DEFAULT_EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send'
const SAFE_ROUTING_METADATA_KEYS = [
	'slug',
	'deepLink',
	'channelId',
	'channelName',
	'threadParentId',
	'conversationId',
	'draftId',
	'identifier',
	'projectId',
	'projectKey',
	'meetingId',
	'requestId',
	'approvalId',
	'messageId'
] as const

const vapidKeyCache = new Map<string, KeyObject>()

function toBase64Url(buf: Uint8Array | Buffer): string {
	return Buffer.from(buf).toString('base64url')
}

function parseVapidPrivateKey(config: VapidConfig): KeyObject {
	const cacheKey = `${config.publicKey}:${config.privateKey}`
	const cached = vapidKeyCache.get(cacheKey)
	if (cached) return cached

	let key: KeyObject
	if (config.privateKey.includes('BEGIN')) {
		key = createPrivateKey(config.privateKey)
	} else {
		const pubBytes = Buffer.from(config.publicKey, 'base64url')
		if (pubBytes.length === 65 && pubBytes[0] === 0x04) {
			const x = pubBytes.subarray(1, 33).toString('base64url')
			const y = pubBytes.subarray(33, 65).toString('base64url')
			key = createPrivateKey({
				key: {
					kty: 'EC',
					crv: 'P-256',
					x,
					y,
					d: config.privateKey
				},
				format: 'jwk'
			})
		} else {
			throw new Error('Invalid VAPID key format')
		}
	}
	vapidKeyCache.set(cacheKey, key)
	return key
}

export function createVapidAuthorizationHeader(endpoint: string, vapid: VapidConfig): string {
	if (!vapid.subject.startsWith('mailto:') && !vapid.subject.startsWith('https://')) {
		throw new Error('VAPID subject must be a mailto: or https:// URI')
	}
	const origin = new URL(endpoint).origin
	const exp = Math.floor(Date.now() / 1000) + 12 * 3600
	const header = toBase64Url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
	const claims = toBase64Url(
		Buffer.from(
			JSON.stringify({
				aud: origin,
				exp,
				sub: vapid.subject
			})
		)
	)
	const signingInput = `${header}.${claims}`
	const privateKey = parseVapidPrivateKey(vapid)
	const signature = sign('sha256', Buffer.from(signingInput), {
		key: privateKey,
		dsaEncoding: 'ieee-p1363'
	})
	return `vapid t=${signingInput}.${toBase64Url(signature)}, k=${vapid.publicKey}`
}

/**
 * Shared deep-link route path used by Web Push, Mobile Push hints, and email
 * CTAs so every channel resolves identically across web, desktop, and mobile.
 */
export function buildNotificationRoutePath(
	notification: Pick<NotificationDto, 'entityType' | 'entityId' | 'metadata'>
): string {
	const meta = notification.metadata ?? {}
	if (notification.entityType === 'task') {
		return `/tasks?task=${encodeURIComponent(notification.entityId)}`
	}
	if (notification.entityType === 'doc_page') {
		const deepLink = typeof meta['deepLink'] === 'string' ? meta['deepLink'] : null
		if ((deepLink?.startsWith('/docs/') || deepLink?.startsWith('/chat')) && !deepLink.startsWith('//')) {
			return deepLink
		}
		const channelId = typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : null
		if (channelId) {
			const view = meta['pageKind'] === 'whiteboard' ? 'board' : 'canvas'
			return `/chat?channel=${encodeURIComponent(channelId)}&view=${view}`
		}
		const slug = typeof meta['slug'] === 'string' && meta['slug'] ? meta['slug'] : null
		return slug ? `/docs/${encodeURIComponent(slug)}` : '/docs'
	}
	if (notification.entityType === 'channel' || notification.entityType === 'chat_channel') {
		return `/chat?channel=${encodeURIComponent(notification.entityId)}`
	}
	if (notification.entityType === 'chat_message') {
		const channelId = typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : null
		const messageId =
			typeof meta['messageId'] === 'string' && meta['messageId'] ? meta['messageId'] : notification.entityId
		return channelId
			? `/chat?channel=${encodeURIComponent(channelId)}&message=${encodeURIComponent(messageId)}`
			: '/chat'
	}
	if (notification.entityType === 'chat_saved_item') {
		const channelId = typeof meta['channelId'] === 'string' && meta['channelId'] ? meta['channelId'] : null
		return channelId ? `/chat?channel=${encodeURIComponent(channelId)}` : '/chat'
	}
	if (notification.entityType === 'mail_conversation') {
		return `/mail?conversation=${encodeURIComponent(notification.entityId)}`
	}
	if (notification.entityType === 'mail_draft') {
		const conversationId =
			typeof meta['conversationId'] === 'string' && meta['conversationId'] ? meta['conversationId'] : null
		return conversationId ? `/mail?conversation=${encodeURIComponent(conversationId)}` : '/mail'
	}
	if (notification.entityType === 'agent_approval') {
		return `/approvals/${encodeURIComponent(notification.entityId)}`
	}
	if (notification.entityType === 'meeting' || notification.entityType === 'chat_huddle') {
		return `/meetings?meeting=${encodeURIComponent(notification.entityId)}`
	}
	if (notification.entityType === 'meeting_guest_request') {
		const meetingId = typeof meta['meetingId'] === 'string' && meta['meetingId'] ? meta['meetingId'] : null
		return meetingId ? `/meetings?meeting=${encodeURIComponent(meetingId)}` : '/meetings'
	}
	if (notification.entityType === 'project') {
		const projectKey =
			typeof meta['projectKey'] === 'string' && meta['projectKey'] ? meta['projectKey'] : null
		return projectKey ? `/projects/${encodeURIComponent(projectKey.toUpperCase())}` : '/tasks'
	}
	if (notification.entityType === 'system') {
		const deepLink = typeof meta['deepLink'] === 'string' ? meta['deepLink'] : null
		if (deepLink?.startsWith('/') && !deepLink.startsWith('//') && !deepLink.includes('\\')) {
			return deepLink
		}
		return '/inbox'
	}
	return '/inbox'
}

/** Build a URL-safe RFC 8030 `Topic` header (≤ 32 chars) for collapsible replacement. */
function buildWebPushTopic(notification: NotificationDto): string | undefined {
	const raw = `${notification.kind}:${notification.entityId}`
	const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 32)
	return cleaned.length > 0 ? cleaned : undefined
}

/** Extract only safe routing hints for mobile push payloads (§18.3). */
export function buildMobilePushHintData(
	workspaceId: string,
	notification: NotificationDto
): Record<string, unknown> {
	const safeMeta: Record<string, unknown> = {}
	const rawMeta = notification.metadata ?? {}
	for (const key of SAFE_ROUTING_METADATA_KEYS) {
		const val = rawMeta[key]
		if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
			safeMeta[key] = typeof val === 'string' ? val.slice(0, 200) : val
		}
	}
	return {
		workspaceId,
		notificationId: notification.id,
		kind: notification.kind,
		entityType: notification.entityType,
		entityId: notification.entityId,
		deepLink: buildNotificationRoutePath(notification),
		metadata: safeMeta
	}
}

export function buildExpoPushMessage(
	token: string,
	workspaceId: string,
	notification: NotificationDto,
	unreadCount?: number
): Record<string, unknown> {
	const { categoryId, channelId, isUrgent } = resolvePushCategoryAndChannel(
		notification.kind,
		notification.entityType
	)
	return {
		to: token,
		title: notification.title.slice(0, 140),
		body: notification.body.slice(0, 200),
		sound: 'default',
		priority: isUrgent ? 'high' : 'default',
		channelId,
		categoryId,
		...(typeof unreadCount === 'number' ? { badge: Math.max(0, Math.min(999, unreadCount)) } : {}),
		data: buildMobilePushHintData(workspaceId, notification)
	}
}

function serializeWebPushPayload(notification: NotificationDto, unreadCount?: number): string {
	const { isUrgent } = resolvePushCategoryAndChannel(notification.kind, notification.entityType)
	const base = {
		id: notification.id,
		workspaceId: notification.workspaceId,
		kind: notification.kind,
		title: notification.title.slice(0, 140),
		body: notification.body.slice(0, 500),
		entityType: notification.entityType,
		entityId: notification.entityId,
		url: buildNotificationRoutePath(notification),
		tag: `${notification.kind}:${notification.entityId}`,
		urgent: isUrgent,
		...(typeof unreadCount === 'number' ? { unreadCount: Math.max(0, Math.min(99, unreadCount)) } : {})
	}
	let json = JSON.stringify(base)
	if (Buffer.byteLength(json, 'utf8') > MAX_WEB_PUSH_PLAINTEXT_BYTES) {
		json = JSON.stringify({ ...base, body: base.body.slice(0, 120) })
	}
	if (Buffer.byteLength(json, 'utf8') > MAX_WEB_PUSH_PLAINTEXT_BYTES) {
		json = JSON.stringify({ ...base, title: base.title.slice(0, 80), body: '' })
	}
	return json
}

async function deliverSingleSubscription(
	sub: WebPushSubscriptionSecretRow,
	notification: NotificationDto,
	opts: WebPushSendOptions,
	unreadCount?: number
): Promise<{ readonly status: 'sent' | 'failed'; readonly revoked: boolean; readonly detail: string }> {
	let encrypted: Buffer
	try {
		const plaintext = serializeWebPushPayload(notification, unreadCount)
		encrypted = encryptWebPushPayload(plaintext, sub.p256dh, sub.authSecret)
	} catch (err) {
		return {
			status: 'failed',
			revoked: false,
			detail: (err instanceof Error ? err.message : 'Web Push encryption error').slice(0, 200)
		}
	}

	const { isUrgent } = resolvePushCategoryAndChannel(notification.kind, notification.entityType)
	const topic = buildWebPushTopic(notification)
	const headers: Record<string, string> = {
		'content-encoding': 'aes128gcm',
		'content-type': 'application/octet-stream',
		'content-length': String(encrypted.byteLength),
		ttl: isUrgent ? '3600' : '86400',
		urgency: isUrgent ? 'high' : 'normal',
		...(topic ? { topic } : {})
	}
	if (opts.vapid) {
		headers['authorization'] = createVapidAuthorizationHeader(sub.endpoint, opts.vapid)
	}

	try {
		const res = await safeEgressFetch(sub.endpoint, {
			method: 'POST',
			headers,
			body: encrypted,
			timeoutMs: 5_000,
			maxBytes: 16_384,
			...(opts.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
			...(opts.resolver ? { resolver: opts.resolver } : {})
		})
		if (res.status === 404 || res.status === 410) {
			return { status: 'failed', revoked: true, detail: `HTTP ${res.status} subscription gone` }
		}
		if (res.status >= 200 && res.status < 300) {
			return { status: 'sent', revoked: false, detail: `HTTP ${res.status}` }
		}
		return { status: 'failed', revoked: false, detail: `HTTP ${res.status}` }
	} catch (err) {
		return {
			status: 'failed',
			revoked: false,
			detail: (err instanceof Error ? err.message : 'Push delivery error').slice(0, 200)
		}
	}
}

export async function sendWebPushToUser(
	tx: Queryable,
	workspaceId: string,
	userId: string,
	notification: NotificationDto,
	opts: WebPushSendOptions
): Promise<{ readonly attempted: number; readonly sent: number; readonly revoked: number }> {
	const subs = await listActiveWebPushSubscriptionSecretsForUser(tx, workspaceId, userId)
	if (subs.length === 0) return { attempted: 0, sent: 0, revoked: 0 }

	const unreadMap = await countUnreadNotificationsMap(tx, workspaceId, [userId])
	const unreadCount = unreadMap.get(userId)

	let sent = 0
	let revoked = 0
	for (const sub of subs) {
		const outcome = await deliverSingleSubscription(sub, notification, opts, unreadCount)
		if (outcome.revoked) {
			await revokeWebPushSubscriptionById(tx, workspaceId, sub.id)
			revoked++
		} else if (outcome.status === 'sent') {
			await touchWebPushSubscription(tx, workspaceId, sub.id)
			sent++
		}
		await insertNotificationDeliveryLog(tx, {
			workspaceId,
			notificationId: notification.id,
			userId,
			channel: 'web_push',
			status: outcome.status,
			detail: outcome.detail
		})
	}
	return { attempted: subs.length, sent, revoked }
}

/**
 * Send a synthetic encrypted test push to all active Web Push subscriptions
 * owned by `userId`. Reads/writes DB via `withWorkspace` and runs HTTP outside
 * open transactions.
 */
export async function dispatchTestWebPushForUser(
	app: Sql,
	workspaceId: string,
	userId: string,
	opts: WebPushSendOptions
): Promise<{ readonly attempted: number; readonly sent: number; readonly revoked: number }> {
	const prepared = await withWorkspace(app, { workspaceId }, async (tx) => {
		const subs = await listActiveWebPushSubscriptionSecretsForUser(tx, workspaceId, userId)
		const unreadMap = await countUnreadNotificationsMap(tx, workspaceId, [userId])
		return { subs, unreadCount: unreadMap.get(userId) ?? 0 }
	})
	if (prepared.subs.length === 0) return { attempted: 0, sent: 0, revoked: 0 }

	const synthetic: NotificationDto = {
		id: `test-push-${Date.now()}`,
		workspaceId,
		recipientUserId: userId,
		actorType: 'system',
		actorId: null,
		kind: 'chat.mentioned',
		entityType: 'system',
		entityId: workspaceId,
		title: 'Huriro test notification',
		body: 'Encrypted Web Push delivery is working on this browser.',
		metadata: { deepLink: '/settings?section=notifications' },
		readAt: null,
		archivedAt: null,
		createdAt: new Date().toISOString()
	}

	const outcomes: {
		readonly subId: string
		readonly status: 'sent' | 'failed'
		readonly revoked: boolean
		readonly detail: string
	}[] = []
	for (const sub of prepared.subs) {
		const outcome = await deliverSingleSubscription(sub, synthetic, opts, prepared.unreadCount)
		outcomes.push({ subId: sub.id, ...outcome })
	}

	await withWorkspace(app, { workspaceId }, async (tx) => {
		for (const o of outcomes) {
			if (o.revoked) {
				await revokeWebPushSubscriptionById(tx, workspaceId, o.subId)
			} else if (o.status === 'sent') {
				await touchWebPushSubscription(tx, workspaceId, o.subId)
			}
			await insertNotificationDeliveryLog(tx, {
				workspaceId,
				notificationId: null,
				userId,
				channel: 'web_push',
				status: o.status,
				detail: `test_push: ${o.detail}`
			})
		}
	})

	return {
		attempted: outcomes.length,
		sent: outcomes.filter((o) => o.status === 'sent').length,
		revoked: outcomes.filter((o) => o.revoked).length
	}
}

/**
 * Worker-safe dispatcher: reads subscriptions in `withWorkspace`, executes HTTP
 * calls outside open DB transactions, then persists outcomes in `withWorkspace`.
 */
export async function dispatchWebPushNotifications(
	app: Sql,
	workspaceId: string,
	items: readonly { readonly userId: string; readonly notification: NotificationDto }[],
	opts: WebPushSendOptions
): Promise<void> {
	if (items.length === 0) return

	const userIds = [...new Set(items.map((item) => item.userId))]
	const prepared = await withWorkspace(app, { workspaceId }, async (tx) => {
		const unreadMap = await countUnreadNotificationsMap(tx, workspaceId, userIds)
		const batch: {
			readonly userId: string
			readonly notification: NotificationDto
			readonly subs: WebPushSubscriptionSecretRow[]
			readonly unreadCount: number | undefined
		}[] = []
		for (const item of items) {
			const subs = await listActiveWebPushSubscriptionSecretsForUser(tx, workspaceId, item.userId)
			if (subs.length > 0) batch.push({ ...item, subs, unreadCount: unreadMap.get(item.userId) })
		}
		return batch
	})

	if (prepared.length === 0) return

	const outcomes: {
		readonly subId: string
		readonly userId: string
		readonly notificationId: string
		readonly status: 'sent' | 'failed'
		readonly revoked: boolean
		readonly detail: string
	}[] = []

	for (const entry of prepared) {
		for (const sub of entry.subs) {
			const outcome = await deliverSingleSubscription(sub, entry.notification, opts, entry.unreadCount)
			outcomes.push({
				subId: sub.id,
				userId: entry.userId,
				notificationId: entry.notification.id,
				...outcome
			})
		}
	}

	await withWorkspace(app, { workspaceId }, async (tx) => {
		for (const o of outcomes) {
			if (o.revoked) {
				await revokeWebPushSubscriptionById(tx, workspaceId, o.subId)
			} else if (o.status === 'sent') {
				await touchWebPushSubscription(tx, workspaceId, o.subId)
			}
			await insertNotificationDeliveryLog(tx, {
				workspaceId,
				notificationId: o.notificationId,
				userId: o.userId,
				channel: 'web_push',
				status: o.status,
				detail: o.detail
			})
		}
	})
}

export interface ExpoPushConfig {
	readonly endpoint: string
	readonly accessToken?: string | undefined
}

export interface MobilePushSendOptions {
	readonly expo?: ExpoPushConfig | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

interface ExpoTicket {
	readonly status?: string
	readonly message?: string
	readonly details?: { readonly error?: string }
}

interface MobilePushDeliveryItem {
	readonly token: MobilePushTokenDto
	readonly userId: string
	readonly notification: NotificationDto
	readonly unreadCount: number | undefined
}

async function deliverMobileBatch(
	chunk: readonly MobilePushDeliveryItem[],
	workspaceId: string,
	opts: MobilePushSendOptions
): Promise<
	{
		readonly tokenId: string
		readonly userId: string
		readonly notificationId: string
		readonly status: 'sent' | 'failed'
		readonly revoked: boolean
		readonly detail: string
	}[]
> {
	const endpoint = opts.expo?.endpoint ?? DEFAULT_EXPO_PUSH_ENDPOINT
	const headers: Record<string, string> = {
		'content-type': 'application/json',
		accept: 'application/json'
	}
	if (opts.expo?.accessToken) {
		headers['authorization'] = `Bearer ${opts.expo.accessToken}`
	}

	const messages = chunk.map((entry) =>
		buildExpoPushMessage(entry.token.token, workspaceId, entry.notification, entry.unreadCount)
	)
	// Send a single object when chunk size is 1 (keeps compatibility with single-ticket
	// proxies/mocks) and a JSON array for multi-message batches (up to 100).
	const body = JSON.stringify(messages.length === 1 ? messages[0] : messages)

	try {
		const res = await safeEgressFetch(endpoint, {
			method: 'POST',
			headers,
			body,
			timeoutMs: 8_000,
			maxBytes: 131_072,
			...(opts.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
			...(opts.resolver ? { resolver: opts.resolver } : {})
		})
		if (res.status === 404 || res.status === 410) {
			return chunk.map((entry) => ({
				tokenId: entry.token.id,
				userId: entry.userId,
				notificationId: entry.notification.id,
				status: 'failed' as const,
				revoked: true,
				detail: `HTTP ${res.status} device gone`
			}))
		}

		const text = new TextDecoder().decode(res.bodyBytes)
		let tickets: ExpoTicket[] | null = null
		try {
			const parsed = JSON.parse(text) as { data?: ExpoTicket | ExpoTicket[] }
			if (Array.isArray(parsed.data)) tickets = parsed.data
			else if (parsed.data) tickets = [parsed.data]
		} catch {
			// Non-JSON upstream body falls back to HTTP status.
		}

		return chunk.map((entry, idx) => {
			const ticket = tickets?.[idx]
			if (ticket?.status === 'error') {
				const errCode = ticket.details?.error ?? ticket.message
				return {
					tokenId: entry.token.id,
					userId: entry.userId,
					notificationId: entry.notification.id,
					status: 'failed' as const,
					revoked: errCode === 'DeviceNotRegistered',
					detail: (errCode ?? 'Expo push ticket error').slice(0, 200)
				}
			}
			if (res.status >= 200 && res.status < 300) {
				return {
					tokenId: entry.token.id,
					userId: entry.userId,
					notificationId: entry.notification.id,
					status: 'sent' as const,
					revoked: false,
					detail: `HTTP ${res.status}`
				}
			}
			return {
				tokenId: entry.token.id,
				userId: entry.userId,
				notificationId: entry.notification.id,
				status: 'failed' as const,
				revoked: false,
				detail: `HTTP ${res.status}`
			}
		})
	} catch (err) {
		const detail = (err instanceof Error ? err.message : 'Mobile push delivery error').slice(0, 200)
		return chunk.map((entry) => ({
			tokenId: entry.token.id,
			userId: entry.userId,
			notificationId: entry.notification.id,
			status: 'failed' as const,
			revoked: false,
			detail
		}))
	}
}

/**
 * Worker-safe Expo/APNs/FCM hint dispatcher (§18.3): loads registered tokens
 * and unread badge counts inside `withWorkspace`, executes batched network
 * pushes outside open DB locks, and auto-revokes `DeviceNotRegistered` / `404` / `410` tokens.
 */
export async function dispatchMobilePushNotifications(
	app: Sql,
	workspaceId: string,
	items: readonly { readonly userId: string; readonly notification: NotificationDto }[],
	opts: MobilePushSendOptions
): Promise<void> {
	if (items.length === 0) return

	const userIds = [...new Set(items.map((item) => item.userId))]
	const deliveryItems = await withWorkspace(app, { workspaceId }, async (tx) => {
		const unreadMap = await countUnreadNotificationsMap(tx, workspaceId, userIds)
		const list: MobilePushDeliveryItem[] = []
		for (const item of items) {
			const tokens = await listMobilePushTokensForUser(tx, workspaceId, item.userId)
			for (const token of tokens) {
				list.push({
					token,
					userId: item.userId,
					notification: item.notification,
					unreadCount: unreadMap.get(item.userId)
				})
			}
		}
		return list
	})

	if (deliveryItems.length === 0) return

	const outcomes: {
		readonly tokenId: string
		readonly userId: string
		readonly notificationId: string
		readonly status: 'sent' | 'failed'
		readonly revoked: boolean
		readonly detail: string
	}[] = []

	for (let i = 0; i < deliveryItems.length; i += EXPO_BATCH_SIZE) {
		const chunk = deliveryItems.slice(i, i + EXPO_BATCH_SIZE)
		outcomes.push(...(await deliverMobileBatch(chunk, workspaceId, opts)))
	}

	await withWorkspace(app, { workspaceId }, async (tx) => {
		for (const o of outcomes) {
			if (o.revoked) {
				await revokeMobilePushTokenById(tx, workspaceId, o.tokenId)
			} else if (o.status === 'sent') {
				await touchMobilePushToken(tx, workspaceId, o.tokenId)
			}
			await insertNotificationDeliveryLog(tx, {
				workspaceId,
				notificationId: o.notificationId,
				userId: o.userId,
				channel: 'mobile_push',
				status: o.status,
				detail: o.detail
			})
		}
	})
}
