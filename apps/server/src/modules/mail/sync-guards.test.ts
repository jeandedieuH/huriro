import { describe, expect, test } from 'bun:test'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { encryptSecret } from '../../api/crypto'
import type { DnsResolver } from '../../api/egress'
import { HttpError } from '../../api/error'
import { MemoryBlobStorage } from '../files'
import { buildRfc822, createGmailPoller, createGmailTransport, createGraphTransport } from './providers'
import type { MailAccountRow } from './repo'
import { type MailModuleConfig, proxyMailImage, requestAccountSync, syncAccount } from './service'

const PUBLIC_DNS: DnsResolver = async () => [{ address: '93.184.216.34', family: 4 as const }]
const ROOT_SECRET = 'test-root-secret-32-bytes-minimum-12345'
const WORKSPACE_ID = '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f'
const ACCOUNT_ID = '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e99'
const USER_ID = '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e11'

const ACTOR: ActorContext = {
	kind: 'user',
	principalId: USER_ID,
	userId: USER_ID,
	workspaceId: WORKSPACE_ID,
	membership: 'active',
	roleKey: 'owner',
	roleRank: 100,
	permissions: new Set(['mail.read', 'mail.assign', 'mail.send'])
}

function makeAccount(overrides: Partial<MailAccountRow> = {}): MailAccountRow {
	return {
		id: ACCOUNT_ID,
		workspaceId: WORKSPACE_ID,
		provider: 'gmail',
		address: 'support@acme.com',
		displayName: 'Support',
		credentialsEncrypted: null,
		config: { visibility: 'workspace' },
		syncState: {},
		defaultInboxId: null,
		status: 'active',
		statusDetail: null,
		lastSyncedAt: null,
		createdBy: USER_ID,
		createdAt: '2026-12-14T15:00:00.000Z',
		updatedAt: '2026-12-14T15:00:00.000Z',
		version: 1,
		...overrides
	}
}

function createFakeQueryable(args: {
	account: MailAccountRow | null
	hasPendingSync?: boolean
	onUpdate?: (sqlText: string, values: unknown[]) => void
	onInsertOutbox?: () => void
}): Queryable {
	const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
		const sqlText = strings.join(' ').replace(/\s+/g, ' ').trim()
		if (sqlText.includes('FROM mail_accounts') && sqlText.includes('WHERE workspace_id =')) {
			return Promise.resolve(args.account ? [args.account] : [])
		}
		if (sqlText.includes('UPDATE mail_accounts SET')) {
			args.onUpdate?.(sqlText, values)
			return Promise.resolve([args.account])
		}
		if (sqlText.includes('FROM outbox') && sqlText.includes('LIMIT 1')) {
			return Promise.resolve(args.hasPendingSync ? [{ exists: 1 }] : [])
		}
		if (sqlText.includes('INSERT INTO outbox')) {
			args.onInsertOutbox?.()
			return Promise.resolve([])
		}
		return Promise.resolve([])
	}) as unknown as Queryable & { json: Queryable['json'] }
	fn.json = ((v: unknown) => v) as unknown as Queryable['json']
	return fn
}

const BASE_CFG: MailModuleConfig = {
	rootSecret: ROOT_SECRET,
	maxMessageBytes: 1024 * 1024,
	undoSendSeconds: 10,
	gmailClientId: 'g-cid',
	gmailClientSecret: 'g-csec',
	resolver: PUBLIC_DNS
}

describe('syncAccount guards', () => {
	test('skips pending_verification and oauthNeedsReconnect accounts without calling fetch', async () => {
		let fetched = false
		const fetchImpl = (async () => {
			fetched = true
			return new Response('{}', { status: 200 })
		}) as unknown as typeof fetch

		for (const account of [
			makeAccount({ status: 'pending_verification', credentialsEncrypted: null }),
			makeAccount({ status: 'error', config: { visibility: 'workspace', oauthNeedsReconnect: true } })
		]) {
			const tx = createFakeQueryable({ account })
			const res = await syncAccount(tx, WORKSPACE_ID, ACCOUNT_ID, {
				storage: new MemoryBlobStorage(),
				cfg: { ...BASE_CFG, fetchImpl }
			})
			expect(res).toEqual({ ingested: 0, cursor: null })
		}
		expect(fetched).toBe(false)
	})

	test('marks account status=error and oauthNeedsReconnect=true on permanent OAuth failure without throwing', async () => {
		const encrypted = encryptSecret(
			ROOT_SECRET,
			`mail-account:${WORKSPACE_ID}`,
			JSON.stringify({ refreshToken: 'revoked-token' })
		)
		const account = makeAccount({ status: 'active', credentialsEncrypted: encrypted })
		const updates: unknown[][] = []
		const tx = createFakeQueryable({
			account,
			onUpdate: (_sql, values) => updates.push(values)
		})

		const res = await syncAccount(tx, WORKSPACE_ID, ACCOUNT_ID, {
			storage: new MemoryBlobStorage(),
			cfg: {
				...BASE_CFG,
				fetchImpl: (async () =>
					new Response(JSON.stringify({ error: 'invalid_grant' }), {
						status: 400
					})) as unknown as typeof fetch
			}
		})

		expect(res).toEqual({ ingested: 0, cursor: null })
		expect(updates).toHaveLength(1)
		const flat = JSON.stringify(updates[0])
		expect(flat).toContain('error')
		expect(flat).toContain('oauthNeedsReconnect')
	})

	test('records a readable provider error for Gmail API failures without forcing reconnect', async () => {
		const encrypted = encryptSecret(
			ROOT_SECRET,
			`mail-account:${WORKSPACE_ID}`,
			JSON.stringify({
				accessToken: 'still-valid-token',
				refreshToken: 'refresh-token',
				expiresAt: Date.now() + 3_600_000
			})
		)
		const account = makeAccount({ status: 'active', credentialsEncrypted: encrypted })
		const updates: unknown[][] = []
		const tx = createFakeQueryable({
			account,
			onUpdate: (_sql, values) => updates.push(values)
		})

		const res = await syncAccount(tx, WORKSPACE_ID, ACCOUNT_ID, {
			storage: new MemoryBlobStorage(),
			cfg: {
				...BASE_CFG,
				fetchImpl: (async () =>
					new Response(
						JSON.stringify({
							error: { message: 'Gmail API has not been used in project 123 before or it is disabled.' }
						}),
						{ status: 403 }
					)) as unknown as typeof fetch
			}
		})

		expect(res).toEqual({ ingested: 0, cursor: null })
		expect(updates).toHaveLength(1)
		const flat = JSON.stringify(updates[0])
		expect(flat).toContain('Gmail API 403')
		expect(flat).toContain('Gmail API has not been used')
		expect(flat).not.toContain('oauthNeedsReconnect')
	})

	test('treats Gmail per-minute quota throttling as transient and keeps the account active', async () => {
		const encrypted = encryptSecret(
			ROOT_SECRET,
			`mail-account:${WORKSPACE_ID}`,
			JSON.stringify({
				accessToken: 'still-valid-token',
				refreshToken: 'refresh-token',
				expiresAt: Date.now() + 3_600_000
			})
		)
		const account = makeAccount({
			status: 'error',
			statusDetail: "Gmail API 403: Quota exceeded for quota metric 'Total Query Cost'",
			credentialsEncrypted: encrypted
		})
		const updates: unknown[][] = []
		const tx = createFakeQueryable({
			account,
			onUpdate: (_sql, values) => updates.push(values)
		})

		const res = await syncAccount(tx, WORKSPACE_ID, ACCOUNT_ID, {
			storage: new MemoryBlobStorage(),
			cfg: {
				...BASE_CFG,
				fetchImpl: (async () =>
					new Response(
						JSON.stringify({
							error: {
								code: 403,
								status: 'PERMISSION_DENIED',
								message:
									"Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user' of service 'gmail.googleapis.com'.",
								errors: [{ domain: 'usageLimits', reason: 'rateLimitExceeded' }]
							}
						}),
						{ status: 403 }
					)) as unknown as typeof fetch
			}
		})

		expect(res).toEqual({ ingested: 0, cursor: null })
		expect(updates).toHaveLength(1)
		const flat = JSON.stringify(updates[0])
		expect(flat).toContain('"active"')
		expect(flat).not.toContain('"error"')
		expect(flat).not.toContain('oauthNeedsReconnect')
		expect(flat).not.toContain('Quota exceeded')
	})
})

describe('requestAccountSync guards', () => {
	test('rejects unlinked OAuth accounts and inbound_parse accounts with 422', async () => {
		for (const account of [
			makeAccount({ provider: 'gmail', status: 'pending_verification', credentialsEncrypted: null }),
			makeAccount({
				provider: 'gmail',
				status: 'error',
				credentialsEncrypted: 'enc',
				config: { visibility: 'workspace', oauthNeedsReconnect: true }
			}),
			makeAccount({ provider: 'inbound_parse', status: 'active' })
		]) {
			const tx = createFakeQueryable({ account })
			await expect(requestAccountSync(tx, ACTOR, ACCOUNT_ID, BASE_CFG)).rejects.toThrow(HttpError)
		}
	})

	test('deduplicates pending mail.account.sync outbox rows', async () => {
		const account = makeAccount({ provider: 'gmail', status: 'active', credentialsEncrypted: 'enc' })

		let inserted = 0
		const txAlreadyQueued = createFakeQueryable({
			account,
			hasPendingSync: true,
			onInsertOutbox: () => {
				inserted++
			}
		})
		const first = await requestAccountSync(txAlreadyQueued, ACTOR, ACCOUNT_ID, BASE_CFG)
		expect(first).toEqual({ queued: true, alreadyQueued: true })
		expect(inserted).toBe(0)

		const txFresh = createFakeQueryable({
			account,
			hasPendingSync: false,
			onInsertOutbox: () => {
				inserted++
			}
		})
		const second = await requestAccountSync(txFresh, ACTOR, ACCOUNT_ID, BASE_CFG)
		expect(second).toEqual({ queued: true })
		expect(inserted).toBe(1)
	})
})

describe('proxyMailImage security', () => {
	test('proxies safe raster images (PNG) via safeEgressFetch', async () => {
		const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
		const res = await proxyMailImage(ACTOR, 'https://cdn.example.com/logo.png', {
			...BASE_CFG,
			fetchImpl: (async () =>
				new Response(pngBytes, {
					status: 200,
					headers: { 'content-type': 'image/png; charset=binary' }
				})) as unknown as typeof fetch
		})
		expect(res.contentType).toBe('image/png')
		expect(Array.from(res.bytes)).toEqual(Array.from(pngBytes))
	})

	test('rejects SVG and non-image responses', async () => {
		await expect(
			proxyMailImage(ACTOR, 'https://cdn.example.com/evil.svg', {
				...BASE_CFG,
				fetchImpl: (async () =>
					new Response('<svg onload="alert(1)"/>', {
						status: 200,
						headers: { 'content-type': 'image/svg+xml' }
					})) as unknown as typeof fetch
			})
		).rejects.toThrow(HttpError)

		await expect(
			proxyMailImage(ACTOR, 'https://cdn.example.com/page.html', {
				...BASE_CFG,
				fetchImpl: (async () =>
					new Response('<html>nope</html>', {
						status: 200,
						headers: { 'content-type': 'text/html' }
					})) as unknown as typeof fetch
			})
		).rejects.toThrow(HttpError)
	})

	test('blocks private IPs and non-http(s) schemes', async () => {
		await expect(
			proxyMailImage(ACTOR, 'http://127.0.0.1/secret.png', {
				...BASE_CFG,
				resolver: async () => [{ address: '127.0.0.1', family: 4 as const }]
			})
		).rejects.toThrow(HttpError)

		await expect(proxyMailImage(ACTOR, 'file:///etc/passwd', BASE_CFG)).rejects.toThrow(HttpError)
		await expect(proxyMailImage(ACTOR, 'https://user:pass@cdn.example.com/a.png', BASE_CFG)).rejects.toThrow(
			HttpError
		)
	})
})

describe('createGmailPoller historyId recovery', () => {
	test('falls back to inbox bootstrap when Gmail history returns 404', async () => {
		const rawMime = Buffer.from('From: a@example.com\r\nSubject: Hi\r\n\r\nBody').toString('base64url')
		const seenUrls: string[] = []
		const fetchImpl = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
			seenUrls.push(url)
			if (url.includes('/history?')) {
				return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 })
			}
			if (url.includes('/messages?')) {
				return new Response(JSON.stringify({ messages: [{ id: 'gmail-msg-1' }] }), { status: 200 })
			}
			if (url.endsWith('/profile')) {
				return new Response(JSON.stringify({ historyId: '99999' }), { status: 200 })
			}
			if (url.includes('/messages/gmail-msg-1')) {
				return new Response(JSON.stringify({ raw: rawMime }), { status: 200 })
			}
			return new Response('{}', { status: 500 })
		}) as typeof fetch

		const poller = createGmailPoller('fake-token', { fetchImpl, resolver: PUBLIC_DNS })
		const batch = await poller.poll({
			accountAddress: 'support@acme.com',
			credentials: {},
			syncState: { historyId: '100' },
			maxMessages: 10
		})
		expect(seenUrls.some((u) => u.includes('/history?startHistoryId=100'))).toBe(true)
		expect(seenUrls.some((u) => u.includes('/messages?labelIds=INBOX'))).toBe(true)
		expect(batch.messages).toHaveLength(1)
		expect(batch.messages[0]?.providerMessageId).toBe('gmail-msg-1')
		expect(batch.nextSyncState).toEqual({ historyId: '99999' })
	})
})

describe('createGmailPoller Primary-only category filter', () => {
	const rawMime = Buffer.from('From: a@example.com\r\nSubject: Hi\r\n\r\nBody').toString('base64url')

	test('backfill query excludes other tabs and post-fetch labels filter non-primary mail', async () => {
		const labelsById: Record<string, string[]> = {
			p1: ['INBOX', 'CATEGORY_PERSONAL'],
			p2: ['INBOX', 'CATEGORY_PROMOTIONS'],
			p3: ['INBOX', 'CATEGORY_SOCIAL'],
			p4: ['INBOX', 'CATEGORY_UPDATES'],
			p5: ['INBOX', 'CATEGORY_FORUMS'],
			p6: ['INBOX']
		}
		const listUrls: string[] = []
		const fetchImpl = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
			if (url.endsWith('/profile')) return new Response(JSON.stringify({ historyId: '700' }), { status: 200 })
			if (url.includes('/messages?')) {
				listUrls.push(url)
				return new Response(JSON.stringify({ messages: Object.keys(labelsById).map((id) => ({ id })) }), {
					status: 200
				})
			}
			const match = /\/messages\/([^?]+)\?format=raw/.exec(url)
			if (match) {
				const id = match[1] ?? ''
				return new Response(JSON.stringify({ raw: rawMime, labelIds: labelsById[id] ?? [] }), {
					status: 200
				})
			}
			return new Response('{}', { status: 500 })
		}) as typeof fetch

		const poller = createGmailPoller('fake-token', { fetchImpl, resolver: PUBLIC_DNS })
		const batch = await poller.poll({
			accountAddress: 'support@acme.com',
			credentials: {},
			syncState: {},
			maxMessages: 100
		})

		expect(listUrls).toHaveLength(1)
		const listUrl = listUrls[0]
		if (!listUrl) throw new Error('expected messages.list request')
		const params = new URL(listUrl).searchParams
		expect(params.get('labelIds')).toBe('INBOX')
		expect(params.get('q')).toBe('-category:promotions -category:social -category:updates -category:forums')
		expect(batch.messages.map((m) => m.providerMessageId)).toEqual(['p1', 'p6'])
		expect(batch.nextSyncState).toEqual({ historyId: '700' })
		expect(batch.more).toBe(false)
	})

	test('history skips labeled non-primary mail before fetch and filters unlabeled entries after fetch', async () => {
		const fetched: string[] = []
		const fetchImpl = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
			if (url.includes('/history?')) {
				return new Response(
					JSON.stringify({
						history: [
							{
								messagesAdded: [
									{ message: { id: 'm-promo', labelIds: ['INBOX', 'CATEGORY_PROMOTIONS'] } },
									{ message: { id: 'm-social', labelIds: ['INBOX', 'CATEGORY_SOCIAL'] } },
									{ message: { id: 'm-unlabeled' } },
									{ message: { id: 'm-primary', labelIds: ['INBOX', 'CATEGORY_PERSONAL'] } },
									{ message: { id: 'm-tabless' } }
								]
							}
						],
						historyId: '800'
					}),
					{ status: 200 }
				)
			}
			const match = /\/messages\/([^?]+)\?format=raw/.exec(url)
			if (match) {
				const id = match[1] ?? ''
				fetched.push(id)
				const labelIds =
					id === 'm-unlabeled'
						? ['INBOX', 'CATEGORY_UPDATES']
						: id === 'm-primary'
							? ['INBOX', 'CATEGORY_PERSONAL']
							: ['INBOX']
				return new Response(JSON.stringify({ raw: rawMime, labelIds }), { status: 200 })
			}
			return new Response('{}', { status: 500 })
		}) as typeof fetch

		const poller = createGmailPoller('fake-token', { fetchImpl, resolver: PUBLIC_DNS })
		const batch = await poller.poll({
			accountAddress: 'support@acme.com',
			credentials: {},
			syncState: { historyId: '100' },
			maxMessages: 100
		})

		expect(fetched).toEqual(['m-unlabeled', 'm-primary', 'm-tabless'])
		expect(batch.messages.map((m) => m.providerMessageId)).toEqual(['m-primary', 'm-tabless'])
		expect(batch.nextSyncState).toEqual({ historyId: '800' })
		expect(batch.more).toBe(false)
	})
})

describe('createGmailPoller quota-safe batching', () => {
	const rawMime = Buffer.from('From: a@example.com\r\nSubject: Hi\r\n\r\nBody').toString('base64url')

	test('drains a large inbox bootstrap across polls without re-fetching messages', async () => {
		const total = 65
		const ids = Array.from({ length: total }, (_, i) => `msg-${i + 1}`)
		const fetched: string[] = []
		let listCalls = 0
		const fetchImpl = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
			if (url.endsWith('/profile')) return new Response(JSON.stringify({ historyId: '500' }), { status: 200 })
			if (url.includes('/messages?')) {
				listCalls++
				return new Response(JSON.stringify({ messages: ids.map((id) => ({ id })) }), { status: 200 })
			}
			const match = /\/messages\/([^?]+)\?format=raw/.exec(url)
			if (match) {
				const id = match[1] ?? ''
				if (id) fetched.push(id)
				return new Response(JSON.stringify({ raw: rawMime }), { status: 200 })
			}
			return new Response('{}', { status: 500 })
		}) as typeof fetch
		const poller = createGmailPoller('fake-token', { fetchImpl, resolver: PUBLIC_DNS })

		const first = await poller.poll({
			accountAddress: 'support@acme.com',
			credentials: {},
			syncState: {},
			maxMessages: 500
		})
		expect(first.messages).toHaveLength(40)
		expect(first.more).toBe(true)
		expect(first.nextSyncState['historyId']).toBeUndefined()
		expect(first.nextSyncState['pendingHistoryId']).toBe('500')
		expect(first.nextSyncState['pendingMessageIds']).toHaveLength(25)
		expect(fetched).toHaveLength(40)

		const second = await poller.poll({
			accountAddress: 'support@acme.com',
			credentials: {},
			syncState: first.nextSyncState,
			maxMessages: 500
		})
		expect(second.messages).toHaveLength(25)
		expect(second.more).toBe(false)
		expect(second.nextSyncState).toEqual({ historyId: '500' })
		expect(listCalls).toBe(1)
		expect(fetched).toHaveLength(total)
		expect(new Set(fetched).size).toBe(total)
		expect(new Set([...first.messages, ...second.messages].map((m) => m.providerMessageId)).size).toBe(total)
	})

	test('keeps remaining messages queued when Gmail returns a per-minute quota error mid-batch', async () => {
		let historyCalls = 0
		const fetched: string[] = []
		let quotaExhausted = true
		const fetchImpl = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
			if (url.includes('/history?')) {
				historyCalls++
				return new Response(
					JSON.stringify({
						history: [
							{
								messagesAdded: [
									{ message: { id: 'm1' } },
									{ message: { id: 'm2' } },
									{ message: { id: 'm3' } }
								]
							}
						],
						historyId: '200'
					}),
					{ status: 200 }
				)
			}
			const match = /\/messages\/([^?]+)\?format=raw/.exec(url)
			if (match) {
				const id = match[1] ?? ''
				if (quotaExhausted && id === 'm2') {
					return new Response(
						JSON.stringify({
							error: {
								code: 403,
								status: 'PERMISSION_DENIED',
								message:
									"Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user' of service 'gmail.googleapis.com'.",
								errors: [{ domain: 'usageLimits', reason: 'rateLimitExceeded' }]
							}
						}),
						{ status: 403 }
					)
				}
				fetched.push(id)
				return new Response(JSON.stringify({ raw: rawMime }), { status: 200 })
			}
			return new Response('{}', { status: 500 })
		}) as typeof fetch
		const poller = createGmailPoller('fake-token', { fetchImpl, resolver: PUBLIC_DNS })

		const first = await poller.poll({
			accountAddress: 'support@acme.com',
			credentials: {},
			syncState: { historyId: '100' },
			maxMessages: 500
		})
		expect(first.messages.map((m) => m.providerMessageId)).toEqual(['m1'])
		expect(first.more).toBe(true)
		expect(first.nextSyncState).toEqual({
			historyId: '100',
			pendingMessageIds: ['m2', 'm3'],
			pendingHistoryId: '200'
		})

		quotaExhausted = false
		const second = await poller.poll({
			accountAddress: 'support@acme.com',
			credentials: {},
			syncState: first.nextSyncState,
			maxMessages: 500
		})
		expect(second.messages.map((m) => m.providerMessageId)).toEqual(['m2', 'm3'])
		expect(second.more).toBe(false)
		expect(second.nextSyncState).toEqual({ historyId: '200' })
		expect(historyCalls).toBe(1)
		expect(fetched).toEqual(['m1', 'm2', 'm3'])
	})
})

describe('createGmailPoller history label filtering', () => {
	const rawMime = Buffer.from('From: a@example.com\r\nSubject: Hi\r\n\r\nBody').toString('base64url')

	test('passes labelId=INBOX to history.list and excludes SENT, DRAFT, TRASH, and SPAM', async () => {
		const historyUrls: string[] = []
		const fetched: string[] = []
		const labelsById: Record<string, string[]> = {
			'm-sent': ['SENT'],
			'm-draft': ['DRAFT'],
			'm-trash': ['TRASH'],
			'm-spam': ['SPAM'],
			'm-inbox-spam': ['INBOX', 'SPAM'],
			'm-ok': ['INBOX', 'CATEGORY_PERSONAL']
		}
		const fetchImpl = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
			if (url.includes('/history?')) {
				historyUrls.push(url)
				return new Response(
					JSON.stringify({
						history: [
							{
								messagesAdded: Object.entries(labelsById).map(([id, labelIds]) => ({
									message: { id, labelIds }
								}))
							}
						],
						historyId: '900'
					}),
					{ status: 200 }
				)
			}
			const match = /\/messages\/([^?]+)\?format=raw/.exec(url)
			if (match) {
				const id = match[1] ?? ''
				fetched.push(id)
				return new Response(JSON.stringify({ raw: rawMime, labelIds: labelsById[id] ?? [] }), {
					status: 200
				})
			}
			return new Response('{}', { status: 500 })
		}) as typeof fetch

		const poller = createGmailPoller('fake-token', { fetchImpl, resolver: PUBLIC_DNS })
		const batch = await poller.poll({
			accountAddress: 'support@acme.com',
			credentials: {},
			syncState: { historyId: '100' },
			maxMessages: 50
		})

		expect(historyUrls).toHaveLength(1)
		expect(new URL(historyUrls[0]!).searchParams.get('labelId')).toBe('INBOX')
		expect(fetched).toEqual(['m-ok'])
		expect(batch.messages.map((m) => m.providerMessageId)).toEqual(['m-ok'])
	})
})

describe('outbound MIME Bcc and Graph Base64 encoding', () => {
	const sampleMail = {
		from: { email: 'support@acme.com', name: 'Support' },
		to: [{ email: 'jane@customer.example', name: 'Jane' }],
		cc: [{ email: 'cc@customer.example', name: null }],
		bcc: [{ email: 'audit@acme.com', name: null }],
		subject: 'Re: Help',
		textBody: 'Hello Jane',
		htmlBody: '<p>Hello Jane</p>',
		inReplyTo: '<prev@customer.example>',
		references: ['<root@customer.example>', '<prev@customer.example>'],
		messageId: '<reply@acme.com>',
		attachments: []
	}

	test('buildRfc822 strips Bcc by default (SMTP) and keeps Bcc when requested (API transports)', async () => {
		const smtpRaw = (await buildRfc822(sampleMail)).toString('utf8')
		expect(smtpRaw).not.toMatch(/^Bcc:/im)

		const apiRaw = (await buildRfc822(sampleMail, { keepBcc: true })).toString('utf8')
		expect(apiRaw).toMatch(/^Bcc:\s*audit@acme\.com/im)
		expect(apiRaw).toMatch(/^References:\s*<root@customer\.example>\s+<prev@customer\.example>/im)
	})

	test('createGmailTransport includes Bcc in base64url raw payload and reports all recipients accepted', async () => {
		let capturedBody = ''
		const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
			capturedBody = String(init?.body ?? '')
			return new Response(JSON.stringify({ id: 'gmail-sent-1' }), { status: 200 })
		}) as typeof fetch

		const transport = createGmailTransport('tok', { fetchImpl, resolver: PUBLIC_DNS })
		const res = await transport.send(sampleMail)
		const parsed = JSON.parse(capturedBody) as { raw: string }
		const decoded = Buffer.from(parsed.raw, 'base64url').toString('utf8')
		expect(decoded).toMatch(/^Bcc:\s*audit@acme\.com/im)
		expect(res.accepted).toEqual(['jane@customer.example', 'cc@customer.example', 'audit@acme.com'])
	})

	test('createGraphTransport sends Base64-encoded MIME including Bcc and reports all recipients accepted', async () => {
		let capturedBody = ''
		let capturedContentType = ''
		const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
			capturedBody = String(init?.body ?? '')
			const headers = new Headers(init?.headers)
			capturedContentType = headers.get('content-type') ?? ''
			return new Response(null, { status: 202 })
		}) as typeof fetch

		const transport = createGraphTransport('tok', { fetchImpl, resolver: PUBLIC_DNS })
		const res = await transport.send(sampleMail)
		expect(capturedContentType).toBe('text/plain')
		const decoded = Buffer.from(capturedBody, 'base64').toString('utf8')
		expect(decoded).toMatch(/^From:\s*Support <support@acme\.com>/im)
		expect(decoded).toMatch(/^Bcc:\s*audit@acme\.com/im)
		expect(res.accepted).toEqual(['jane@customer.example', 'cc@customer.example', 'audit@acme.com'])
	})
})
