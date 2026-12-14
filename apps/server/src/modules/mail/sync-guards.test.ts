import { describe, expect, test } from 'bun:test'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { encryptSecret } from '../../api/crypto'
import type { DnsResolver } from '../../api/egress'
import { HttpError } from '../../api/error'
import { MemoryBlobStorage } from '../files'
import type { MailAccountRow } from './repo'
import { type MailModuleConfig, requestAccountSync, syncAccount } from './service'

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
