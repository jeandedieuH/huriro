import { describe, expect, it } from 'bun:test'
import { createECDH, generateKeyPairSync, randomBytes } from 'node:crypto'
import type { NotificationDto } from '@huriro/contracts'
import {
	buildExpoPushMessage,
	buildMobilePushHintData,
	buildNotificationRoutePath,
	createVapidAuthorizationHeader,
	type VapidConfig
} from './push'
import {
	decryptWebPushPayload,
	encryptWebPushPayload,
	validateWebPushSubscriptionKeys
} from './web-push-crypto'

function createSampleNotification(overrides?: Partial<NotificationDto>): NotificationDto {
	return {
		id: '0190a0b1-0000-7000-8000-000000000101',
		workspaceId: '0190a0b1-0000-7000-8000-000000000001',
		recipientUserId: '0190a0b1-0000-7000-8000-000000000002',
		actorType: 'user',
		actorId: '0190a0b1-0000-7000-8000-000000000003',
		kind: 'chat.mentioned',
		entityType: 'channel',
		entityId: '0190a0b1-0000-7000-8000-000000000500',
		title: 'Alice mentioned you in #eng',
		body: 'Can you review the deployment?',
		metadata: {
			channelId: '0190a0b1-0000-7000-8000-000000000500',
			channelName: 'eng',
			threadParentId: '0190a0b1-0000-7000-8000-000000000555',
			sensitiveExtra: 'should-not-leak-into-mobile-push'
		},
		readAt: null,
		archivedAt: null,
		createdAt: '2026-12-25T10:00:00.000Z',
		...overrides
	}
}

describe('RFC 8291 web push crypto', () => {
	it('validates real P-256 ECDH subscription keys and rejects invalid values', () => {
		const ua = createECDH('prime256v1')
		const pub = ua.generateKeys().toString('base64url')
		const auth = randomBytes(16).toString('base64url')

		const ok = validateWebPushSubscriptionKeys(pub, auth)
		expect(ok.ok).toBe(true)

		expect(validateWebPushSubscriptionKeys('too-short', auth).ok).toBe(false)
		expect(validateWebPushSubscriptionKeys(pub, 'short').ok).toBe(false)
		expect(validateWebPushSubscriptionKeys(randomBytes(65).toString('base64url'), auth).ok).toBe(false)
	})

	it('round-trips aes128gcm encrypted payload bytes cleanly', () => {
		const ua = createECDH('prime256v1')
		const uaPub = ua.generateKeys()
		const uaPriv = ua.getPrivateKey()
		const auth = randomBytes(16)
		const plaintext = JSON.stringify({
			id: 'n-1',
			title: 'Mentioned in #general',
			body: 'Deploy complete 🚀',
			url: '/chat?channel=abc'
		})

		const encrypted = encryptWebPushPayload(
			plaintext,
			uaPub.toString('base64url'),
			auth.toString('base64url')
		)
		expect(encrypted.byteLength).toBeGreaterThan(86 + plaintext.length)
		expect(encrypted.byteLength).toBeLessThanOrEqual(4096)

		const decrypted = decryptWebPushPayload(encrypted, uaPriv, uaPub, auth)
		expect(decrypted.toString('utf8')).toBe(plaintext)
	})

	it('creates RFC 8292 ES256 VAPID authorization header and validates subject URI', () => {
		const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
		const pubJwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
		const privJwk = privateKey.export({ format: 'jwk' }) as { d: string }
		const rawPub = Buffer.concat([
			Buffer.from([0x04]),
			Buffer.from(pubJwk.x, 'base64url'),
			Buffer.from(pubJwk.y, 'base64url')
		]).toString('base64url')

		const vapid: VapidConfig = {
			publicKey: rawPub,
			privateKey: privJwk.d,
			subject: 'mailto:ops@huriro.example'
		}
		const header = createVapidAuthorizationHeader('https://fcm.googleapis.com/fcm/send/abc', vapid)
		expect(header.startsWith('vapid t=')).toBe(true)
		expect(header).toContain(`, k=${rawPub}`)

		expect(() =>
			createVapidAuthorizationHeader('https://fcm.googleapis.com/fcm/send/abc', {
				...vapid,
				subject: 'invalid-subject'
			})
		).toThrow()
	})
})

describe('buildNotificationRoutePath', () => {
	it('resolves routes across all entity types', () => {
		expect(buildNotificationRoutePath({ entityType: 'task', entityId: 'task-1', metadata: {} })).toBe(
			'/tasks?task=task-1'
		)
		expect(
			buildNotificationRoutePath({
				entityType: 'doc_page',
				entityId: 'doc-1',
				metadata: { deepLink: '/docs/spec#comment-9', slug: 'spec' }
			})
		).toBe('/docs/spec#comment-9')
		expect(
			buildNotificationRoutePath({
				entityType: 'doc_page',
				entityId: 'canvas-1',
				metadata: { deepLink: '/chat?channel=ch-9&view=canvas', channelId: 'ch-9', pageKind: 'doc' }
			})
		).toBe('/chat?channel=ch-9&view=canvas')
		expect(
			buildNotificationRoutePath({
				entityType: 'doc_page',
				entityId: 'board-1',
				metadata: { channelId: 'ch-9', pageKind: 'whiteboard' }
			})
		).toBe('/chat?channel=ch-9&view=board')
		expect(buildNotificationRoutePath({ entityType: 'channel', entityId: 'ch-1', metadata: {} })).toBe(
			'/chat?channel=ch-1'
		)
		expect(
			buildNotificationRoutePath({
				entityType: 'chat_message',
				entityId: 'msg-1',
				metadata: { channelId: 'ch-2' }
			})
		).toBe('/chat?channel=ch-2&message=msg-1')
		expect(
			buildNotificationRoutePath({ entityType: 'mail_conversation', entityId: 'c-1', metadata: {} })
		).toBe('/mail?conversation=c-1')
		expect(
			buildNotificationRoutePath({
				entityType: 'mail_draft',
				entityId: 'd-1',
				metadata: { conversationId: 'c-2' }
			})
		).toBe('/mail?conversation=c-2')
		expect(
			buildNotificationRoutePath({ entityType: 'agent_approval', entityId: 'app-1', metadata: {} })
		).toBe('/approvals/app-1')
		expect(buildNotificationRoutePath({ entityType: 'meeting', entityId: 'm-1', metadata: {} })).toBe(
			'/meetings?meeting=m-1'
		)
		expect(
			buildNotificationRoutePath({
				entityType: 'meeting_guest_request',
				entityId: 'req-1',
				metadata: { meetingId: 'm-9' }
			})
		).toBe('/meetings?meeting=m-9')
		expect(
			buildNotificationRoutePath({
				entityType: 'project',
				entityId: 'p-1',
				metadata: { projectKey: 'eng' }
			})
		).toBe('/projects/ENG')
		expect(
			buildNotificationRoutePath({
				entityType: 'system',
				entityId: 'ws-1',
				metadata: { deepLink: '/settings?section=notifications' }
			})
		).toBe('/settings?section=notifications')
		expect(
			buildNotificationRoutePath({
				entityType: 'system',
				entityId: 'ws-1',
				metadata: { deepLink: 'https://evil.test/phish' }
			})
		).toBe('/inbox')
		expect(
			buildNotificationRoutePath({
				entityType: 'system',
				entityId: 'ws-1',
				metadata: { deepLink: '//evil.test/phish' }
			})
		).toBe('/inbox')
		expect(
			buildNotificationRoutePath({
				entityType: 'system',
				entityId: 'ws-1',
				metadata: { deepLink: '/\\evil.test' }
			})
		).toBe('/inbox')
	})
})

describe('buildExpoPushMessage & hint-only mobile payload', () => {
	it('sets categoryId, channelId, badge, priority and strips non-routing metadata', () => {
		const notif = createSampleNotification()
		const msg = buildExpoPushMessage('ExponentPushToken[abc]', notif.workspaceId, notif, 7)

		expect(msg['categoryId']).toBe('HURIRO_CHAT_MESSAGE')
		expect(msg['channelId']).toBe('urgent')
		expect(msg['priority']).toBe('high')
		expect(msg['badge']).toBe(7)

		const data = buildMobilePushHintData(notif.workspaceId, notif)
		expect(data['deepLink']).toBe('/chat?channel=0190a0b1-0000-7000-8000-000000000500')
		const meta = data['metadata'] as Record<string, unknown>
		expect(meta['channelId']).toBe('0190a0b1-0000-7000-8000-000000000500')
		expect(meta['threadParentId']).toBe('0190a0b1-0000-7000-8000-000000000555')
		expect(meta['sensitiveExtra']).toBeUndefined()

		const approvalMsg = buildExpoPushMessage(
			'ExponentPushToken[abc]',
			notif.workspaceId,
			createSampleNotification({
				kind: 'approval.requested',
				entityType: 'agent_approval',
				entityId: 'app-42'
			}),
			3
		)
		expect(approvalMsg['categoryId']).toBe('HURIRO_AGENT_APPROVAL')
		expect(approvalMsg['channelId']).toBe('urgent')
		expect(approvalMsg['priority']).toBe('high')
	})
})
