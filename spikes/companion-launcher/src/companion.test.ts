import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCompanionClient, normalizeServerOrigin, redactSecrets } from './client'
import { createFileSecretStore, createInMemorySecretStore } from './keychain'
import { dispatchCommand } from './launcher'

describe('normalizeServerOrigin', () => {
	test('accepts https origins and strips paths/trailing slashes', () => {
		expect(normalizeServerOrigin('https://app.huriro.xyz/some/path/')).toBe('https://app.huriro.xyz')
	})

	test('accepts http only for loopback hosts', () => {
		expect(normalizeServerOrigin('http://127.0.0.1:3000/')).toBe('http://127.0.0.1:3000')
		expect(normalizeServerOrigin('http://localhost:8080')).toBe('http://localhost:8080')
		expect(() => normalizeServerOrigin('http://evil.example.com')).toThrow(/https/i)
	})

	test('rejects embedded credentials and empty URLs', () => {
		expect(() => normalizeServerOrigin('https://user:pass@app.huriro.xyz')).toThrow(/credentials/i)
		expect(() => normalizeServerOrigin('   ')).toThrow(/empty/i)
	})
})

describe('createCompanionClient', () => {
	test('sends Idempotency-Key and workspace headers on capture calls', async () => {
		const seen: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = []
		const fetchMock: typeof fetch = Object.assign(
			async (input: string | URL | Request, init?: RequestInit) => {
				const url = String(input)
				const headers = new Headers(init?.headers)
				const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
				seen.push({ url, headers, body })
				return Response.json({ status: 'executed', data: { id: 'item-1' } })
			},
			{ preconnect: () => {} }
		) as typeof fetch

		const client = createCompanionClient({
			serverUrl: 'https://app.huriro.xyz',
			workspaceId: 'ws-123',
			fetchImpl: fetchMock,
			idGenerator: () => 'idem-fixed-1'
		})

		const taskRes = await client.captureTask('hrk_prefix12_secret', {
			title: 'Ship spike',
			description: 'Verify REST contract'
		})
		expect(taskRes.ok).toBe(true)
		expect(seen[0]?.url).toBe('https://app.huriro.xyz/api/v1/agent/tools/tasks.create')
		expect(seen[0]?.headers.get('authorization')).toBe('Bearer hrk_prefix12_secret')
		expect(seen[0]?.headers.get('x-workspace-id')).toBe('ws-123')
		expect(seen[0]?.headers.get('idempotency-key')).toBe('idem-fixed-1')

		const noteRes = await client.captureNote('hrk_prefix12_secret', { title: 'Quick note' })
		expect(noteRes.ok).toBe(true)
		expect(seen[1]?.url).toBe('https://app.huriro.xyz/api/v1/agent/tools/docs.create')
		expect(seen[1]?.headers.get('idempotency-key')).toBe('idem-fixed-1')

		const searchRes = await client.searchUnified('hrk_prefix12_secret', { query: 'roadmap', limit: 5 })
		expect(searchRes.ok).toBe(true)
		expect(seen[2]?.url).toBe('https://app.huriro.xyz/api/v1/agent/tools/search.unified')
		expect(seen[2]?.headers.get('idempotency-key')).toBeNull()

		const approvalRes = await client.getApprovalStatus('hrk_prefix12_secret', 'appr-99')
		expect(approvalRes.ok).toBe(true)
		expect(seen[3]?.url).toBe('https://app.huriro.xyz/api/v1/agent/tools/approvals.status')
		expect(seen[3]?.body).toEqual({ approvalId: 'appr-99' })
	})

	test('completes RFC 8628 device flow across authorization_pending and slow_down', async () => {
		const sleeps: number[] = []
		let tokenCalls = 0
		const fetchMock: typeof fetch = Object.assign(
			async (input: string | URL | Request) => {
				const url = String(input)
				if (url.endsWith('/api/auth/device/code')) {
					return Response.json({
						device_code: 'dev-code-1',
						user_code: 'ABCD-EFGH',
						verification_uri: 'https://app.huriro.xyz/device',
						interval: 1,
						expires_in: 60
					})
				}
				tokenCalls += 1
				if (tokenCalls === 1) return Response.json({ error: 'authorization_pending' }, { status: 400 })
				if (tokenCalls === 2) return Response.json({ error: 'slow_down' }, { status: 400 })
				return Response.json({
					access_token: 'tok-abc-123',
					refresh_token: 'ref-xyz-789',
					expires_in: 3600
				})
			},
			{ preconnect: () => {} }
		) as typeof fetch

		const client = createCompanionClient({
			serverUrl: 'https://app.huriro.xyz',
			workspaceId: 'ws-1',
			fetchImpl: fetchMock,
			sleepImpl: async (ms) => {
				sleeps.push(ms)
			}
		})

		const start = await client.startDeviceFlow('tasks:write docs:write search:read')
		expect(start.ok).toBe(true)
		if (!start.ok) return

		const tokens = await client.pollDeviceTokens(start.value.deviceCode, {
			interval: start.value.interval,
			expiresIn: start.value.expiresIn
		})
		expect(tokens.ok).toBe(true)
		if (!tokens.ok) return
		expect(tokens.value.accessToken).toBe('tok-abc-123')
		expect(tokenCalls).toBe(3)
		// slow_down adds +5s after the second poll.
		expect(sleeps).toEqual([1000, 1000, 6000])
	})

	test('handles 401/403 and redacts leaked tokens from error messages', async () => {
		const secret = 'hrk_abcd1234_supersecretvalue'
		const fetchMock: typeof fetch = Object.assign(
			async () =>
				Response.json(
					{
						code: 'insufficient_scope',
						detail: `Denied token ${secret} with Bearer eyJhbGciOiJIUzI1NiJ9.foo.bar`
					},
					{ status: 403 }
				),
			{ preconnect: () => {} }
		) as typeof fetch

		const client = createCompanionClient({
			serverUrl: 'https://app.huriro.xyz',
			workspaceId: 'ws-1',
			fetchImpl: fetchMock
		})
		const res = await client.searchUnified(secret, { query: 'test' })
		expect(res.ok).toBe(false)
		if (res.ok) return
		expect(res.error.status).toBe(403)
		expect(res.error.code).toBe('insufficient_scope')
		expect(res.error.message).not.toContain(secret)
		expect(res.error.message).toContain('hrk_[REDACTED]')
		expect(res.error.message).toContain('Bearer [REDACTED]')
		expect(redactSecrets(`access_token=${secret}`)).toBe('access_token=[REDACTED]')
	})
})

describe('SecretStore', () => {
	test('in-memory store supports get, set, delete', async () => {
		const store = createInMemorySecretStore()
		expect(await store.get('k')).toBeNull()
		await store.set('k', 'v')
		expect(await store.get('k')).toBe('v')
		await store.delete('k')
		expect(await store.get('k')).toBeNull()
	})

	test('file store writes atomically and persists values', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-companion-store-'))
		try {
			const filePath = join(dir, 'secrets.json')
			const store = createFileSecretStore(filePath)
			await store.set('https://app.huriro.xyz::ws-1', 'tok-1')
			expect(await store.get('https://app.huriro.xyz::ws-1')).toBe('tok-1')
			const st = statSync(filePath)
			expect(st.isFile()).toBe(true)
			await store.delete('https://app.huriro.xyz::ws-1')
			expect(await store.get('https://app.huriro.xyz::ws-1')).toBeNull()
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})

describe('dispatchCommand', () => {
	test('executes end-to-end against a local mock Huriro server', async () => {
		const server = Bun.serve({
			hostname: '127.0.0.1',
			port: 0,
			async fetch(req) {
				const url = new URL(req.url)
				const auth = req.headers.get('authorization')
				if (auth !== 'Bearer hrk_local_valid') {
					return Response.json({ code: 'unauthorized', detail: 'bad token' }, { status: 401 })
				}
				return Response.json({
					status: 'executed',
					data: { path: url.pathname, idempotencyKey: req.headers.get('idempotency-key') }
				})
			}
		})

		try {
			const origin = `http://127.0.0.1:${server.port}`
			const client = createCompanionClient({ serverUrl: origin, workspaceId: 'ws-e2e' })
			const store = createInMemorySecretStore()

			const unauth = await dispatchCommand(['search', 'hello'], { client, store })
			expect(unauth.exitCode).toBe(3)

			await store.set(`${origin}::ws-e2e`, 'hrk_local_valid')

			const task = await dispatchCommand(['capture', 'task', 'Check', 'status'], { client, store })
			expect(task.exitCode).toBe(0)

			const note = await dispatchCommand(['capture', 'note', 'Scratchpad'], { client, store })
			expect(note.exitCode).toBe(0)

			const search = await dispatchCommand(['search', 'design', 'doc'], { client, store })
			expect(search.exitCode).toBe(0)

			const approval = await dispatchCommand(['approval', 'appr-123'], { client, store })
			expect(approval.exitCode).toBe(0)

			const metrics = await dispatchCommand(['metrics'], { client, store })
			expect(metrics.exitCode).toBe(0)
			expect(metrics.output['metrics']).toBeDefined()
		} finally {
			server.stop(true)
		}
	})
})
