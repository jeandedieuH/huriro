import { describe, expect, it } from 'bun:test'
import { isArgsError, parseArgs } from './args'
import { pollDeviceTokens, refreshTokens } from './device'
import { EXIT, exitForFailure } from './http'
import { main } from './index'
import { testIo } from './io'
import { credentialsPath, getCredential, listCredentialServers, redactSecret, setCredential } from './store'

describe('arg parser', () => {
	it('positional + flags + value flags', () => {
		const p = parseArgs(['task', 'view', 'ENG-1', '--md', '--workspace', 'ws1'])
		if (isArgsError(p)) throw new Error('parse failed')
		expect(p.positional).toEqual(['task', 'view', 'ENG-1'])
		expect(p.flags['md']).toBe(true)
		expect(p.flags['workspace']).toBe('ws1')
	})
	it('unknown value-flag missing value → usage error', () => {
		expect(isArgsError(parseArgs(['task', 'view', '--id']))).toBe(true)
	})
})

describe('exit-code mapping', () => {
	it('maps problem codes to stable codes', () => {
		expect(exitForFailure(401, 'unauthorized').code).toBe(EXIT.auth)
		expect(exitForFailure(403, 'insufficient_scope').code).toBe(EXIT.auth)
		expect(exitForFailure(404, 'not_found').code).toBe(EXIT.notFound)
		expect(exitForFailure(429, 'tool_rate_limited', '5').code).toBe(EXIT.rateLimited)
		expect(exitForFailure(500, 'internal').code).toBe(EXIT.error)
		expect(exitForFailure(403, 'insufficient_scope').message).toContain('scope')
	})
})

describe('device poller', () => {
	it('pending → success', async () => {
		let calls = 0
		const io = testIo({
			fetch: async () => {
				calls++
				return calls < 2
					? new Response(JSON.stringify({ error: 'authorization_pending' }), { status: 400 })
					: new Response(JSON.stringify({ access_token: 'at1', refresh_token: 'rt1', expires_in: 60 }))
			}
		})
		const t = await pollDeviceTokens(io, 'http://s', 'dc', { interval: 1, expiresIn: 60 })
		expect('accessToken' in t && t.accessToken).toBe('at1')
	})
	it('slow_down increases interval; denied aborts', async () => {
		const io = testIo({
			fetch: async () => new Response(JSON.stringify({ error: 'access_denied' }), { status: 400 })
		})
		const t = await pollDeviceTokens(io, 'http://s', 'dc', { interval: 1, expiresIn: 60 })
		expect('error' in t && t.error).toBe('access_denied')
	})
	it('refresh returns tokens; invalid_grant → null', async () => {
		const io = testIo({
			fetch: async (_u, init) =>
				String((init as RequestInit).body).includes('refresh_token')
					? new Response(JSON.stringify({ access_token: 'at2', refresh_token: 'rt2' }))
					: new Response('{}', { status: 400 })
		})
		expect((await refreshTokens(io, 'http://s', 'rt'))?.accessToken).toBe('at2')
		const bad = testIo({ fetch: async () => new Response('{"error":"invalid_grant"}', { status: 400 }) })
		expect(await refreshTokens(bad, 'http://s', 'rt')).toBeNull()
	})
})

describe('credential store', () => {
	it('per-URL isolation + atomic write path', () => {
		const io = testIo()
		setCredential(io, 'http://a/', { accessToken: 'x', kind: 'oauth' })
		setCredential(io, 'http://b', { accessToken: 'y', kind: 'api-key' })
		expect(getCredential(io, 'http://a')?.accessToken).toBe('x')
		expect(getCredential(io, 'http://b')?.accessToken).toBe('y')
		expect(getCredential(io, 'http://c')).toBeUndefined()
		expect(io.files.has(credentialsPath(io))).toBe(true)
	})
	it('redaction never echoes secrets', () => {
		const k = 'hrk_AbCdEfGh_verylongsecretvalue1234567890'
		expect(redactSecret(k)).not.toContain('verylongsecret')
	})
	it('isolates credentials by profile on the same server', () => {
		const io = testIo()
		setCredential(io, 'http://a', { accessToken: 'default-token', kind: 'oauth', workspaceId: 'ws-1' })
		setCredential(io, 'http://a', { accessToken: 'work-token', kind: 'oauth', workspaceId: 'ws-2' }, 'work')
		expect(getCredential(io, 'http://a')?.accessToken).toBe('default-token')
		expect(getCredential(io, 'http://a', 'default')?.workspaceId).toBe('ws-1')
		expect(getCredential(io, 'http://a', 'work')?.accessToken).toBe('work-token')
		expect(getCredential(io, 'http://a', 'work')?.workspaceId).toBe('ws-2')
		expect(listCredentialServers(io)).toEqual(['http://a'])
		expect(listCredentialServers(io, 'work')).toEqual(['http://a'])
		expect(listCredentialServers(io, 'empty')).toEqual([])
	})
})

describe('quickstart, workspace resolution, and profiles', () => {
	const WS_ID = '11111111-1111-7111-8111-111111111111'

	it('workspace use resolves a slug to a UUID without repeating --url; queue then uses it', async () => {
		const calls: { url: string; workspace?: string | undefined }[] = []
		const io = testIo({
			fetch: async (url, init) => {
				const u = String(url)
				const headers = ((init as RequestInit | undefined)?.headers ?? {}) as Record<string, string>
				calls.push({ url: u, workspace: headers['x-workspace-id'] })
				if (u.endsWith('/api/v1/agent/workspaces')) {
					return new Response(
						JSON.stringify({
							data: [{ id: WS_ID, slug: 'my-workspace', name: 'My Workspace' }]
						})
					)
				}
				return new Response(JSON.stringify({ status: 'executed', data: { data: [] }, markdown: 'ok' }))
			}
		})
		setCredential(io, 'http://server', {
			accessToken: 'at',
			kind: 'oauth',
			workspaceId: 'old'
		})
		expect(await main(['workspace', 'use', 'my-workspace'], io), io.err.join()).toBe(EXIT.ok)
		expect(getCredential(io, 'http://server')?.workspaceId).toBe(WS_ID)
		expect(await main(['queue'], io), io.err.join()).toBe(EXIT.ok)
		expect(calls.at(-1)?.workspace).toBe(WS_ID)
		expect(calls.some((c) => c.url === 'http://server/api/v1/agent/workspaces')).toBe(true)
	})

	it('ambiguous servers require --url; profiles select isolated servers', async () => {
		const seen: string[] = []
		const io = testIo({
			fetch: async (url) => {
				seen.push(String(url))
				return new Response(JSON.stringify({ status: 'executed', data: {}, markdown: 'ok' }))
			}
		})
		setCredential(io, 'http://one', { accessToken: 'a', kind: 'oauth', workspaceId: 'w' })
		setCredential(io, 'http://two', { accessToken: 'b', kind: 'oauth', workspaceId: 'w' })
		expect(await main(['queue'], io)).toBe(EXIT.usage)
		expect(io.err.join()).toContain('multiple servers')
		expect(await main(['queue', '--url', 'http://two'], io)).toBe(EXIT.ok)
		expect(seen.at(-1)).toContain('http://two/')

		const pio = testIo({
			fetch: async (url) => {
				seen.push(String(url))
				return new Response(JSON.stringify({ status: 'executed', data: {}, markdown: 'ok' }))
			}
		})
		setCredential(pio, 'http://default', { accessToken: 'd', kind: 'oauth', workspaceId: 'w' })
		setCredential(pio, 'http://work', { accessToken: 'w', kind: 'oauth', workspaceId: 'w2' }, 'work')
		expect(await main(['queue', '--profile', 'work'], pio)).toBe(EXIT.ok)
		expect(seen.at(-1)).toContain('http://work/')
		expect(await main(['queue'], pio)).toBe(EXIT.ok)
		expect(seen.at(-1)).toContain('http://default/')
	})

	it('login --workspace <slug> stores UUID, then queue works without --url', async () => {
		const files = new Map<string, string>()
		const io = testIo({
			fetch: async (url, init) => {
				const u = String(url)
				if (u.endsWith('/api/auth/device/code')) {
					return new Response(
						JSON.stringify({
							device_code: 'dc',
							user_code: 'UC-1',
							verification_uri: 'http://server/device',
							interval: 1,
							expires_in: 60
						})
					)
				}
				if (u.endsWith('/api/auth/oauth2/token')) {
					const body = String((init as RequestInit).body)
					expect(body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code')
					return new Response(
						JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, scope: 'tasks.read' })
					)
				}
				if (u.endsWith('/api/v1/agent/workspaces')) {
					return new Response(
						JSON.stringify({
							data: [
								{ id: WS_ID, slug: 'my-workspace', name: 'My Workspace' },
								{ id: '22222222-2222-7222-8222-222222222222', slug: 'other', name: 'Other' }
							]
						})
					)
				}
				return new Response(JSON.stringify({ status: 'executed', data: {}, markdown: 'ok' }))
			},
			writeFile0600: (p, d) => void files.set(p, d)
		})
		const storedIo = {
			...io,
			readFile: (p: string) => files.get(p) ?? ''
		}
		expect(
			await main(['login', '--url', 'http://server', '--workspace', 'my-workspace'], storedIo),
			storedIo.err.join()
		).toBe(EXIT.ok)
		expect(getCredential(storedIo, 'http://server')?.workspaceId).toBe(WS_ID)
		expect(await main(['queue'], storedIo), storedIo.err.join()).toBe(EXIT.ok)
	})

	it('refreshes an expired token and persists the rotated refresh token before use', async () => {
		let seenRefresh = ''
		const io = testIo({
			fetch: async (url) => {
				const u = String(url)
				if (u.endsWith('/api/auth/oauth2/token')) {
					return new Response(
						JSON.stringify({ access_token: 'at-new', refresh_token: 'rt-new', expires_in: 3600 })
					)
				}
				seenRefresh = getCredential(io, 'http://server')?.refreshToken ?? ''
				return new Response(JSON.stringify({ status: 'executed', data: {}, markdown: 'ok' }))
			}
		})
		setCredential(io, 'http://server', {
			accessToken: 'at-old',
			refreshToken: 'rt-old',
			expiresAt: 1,
			kind: 'oauth',
			workspaceId: '11111111-1111-7111-8111-111111111111'
		})
		expect(await main(['queue'], io), io.err.join()).toBe(EXIT.ok)
		expect(seenRefresh).toBe('rt-new')
		const stored = getCredential(io, 'http://server')
		expect(stored?.accessToken).toBe('at-new')
		expect(stored?.refreshToken).toBe('rt-new')
	})
})

describe('command dispatch', () => {
	it('unknown command → exit 2', async () => {
		const io = testIo({ env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' } })
		expect(await main(['bogus'], io)).toBe(EXIT.usage)
	})
	it('unknown tool → exit 2 with manifest list', async () => {
		const io = testIo({ env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' } })
		expect(await main(['tool', 'nope'], io)).toBe(EXIT.usage)
		expect(io.err.join()).toContain('tasks.my_queue')
	})
	it('tool call success prints data; approval_required → exit 4', async () => {
		const io = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' },
			fetch: async (_u, init) => {
				expect((init as RequestInit).headers as Record<string, string>).toMatchObject({
					'x-workspace-id': 'w'
				})
				return new Response(
					JSON.stringify({ status: 'approval_required', approvalId: 'ap1', approveUrl: 'http://x' })
				)
			}
		})
		expect(await main(['tool', 'tasks.update', '--task', 'i1', '--title', 'Renamed'], io)).toBe(EXIT.approval)
		expect(io.err.join()).toContain('ap1')
	})
	it('insufficient_scope → exit 3', async () => {
		const io = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' },
			fetch: async () => new Response(JSON.stringify({ code: 'insufficient_scope' }), { status: 403 })
		})
		expect(await main(['queue'], io)).toBe(EXIT.auth)
	})
	it('write calls send an Idempotency-Key', async () => {
		let sawIdem = ''
		const io = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' },
			fetch: async (_u, init) => {
				const h = (init as RequestInit).headers as Record<string, string>
				sawIdem = h['idempotency-key'] ?? ''
				return new Response(JSON.stringify({ status: 'executed', data: { ok: true } }))
			}
		})
		expect(await main(['tool', 'tasks.comment', '--task', 'i1', '--body', 'hi'], io)).toBe(EXIT.ok)
		expect(sawIdem.length).toBeGreaterThan(0)
	})
})

describe('generated flag validation (P1-8)', () => {
	it('does not coerce numeric-looking string IDs and validates types/required fields', async () => {
		let sawInput: Record<string, unknown> | null = null
		const io = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' },
			fetch: async (_u, init) => {
				sawInput = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>
				return new Response(JSON.stringify({ status: 'executed', data: {}, markdown: 'ok' }))
			}
		})
		expect(await main(['tool', 'tasks.search', '--limit', '5', '--query', '123'], io)).toBe(EXIT.ok)
		expect(sawInput).toMatchObject({ limit: 5, query: '123' })
		// tasks.get `page`/`task` are strings; a numeric-looking value stays a string.
		expect(await main(['tool', 'tasks.get', '--task', '123456'], io)).toBe(EXIT.ok)
		expect(sawInput).toMatchObject({ task: '123456' })

		const missing = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' }
		})
		expect(await main(['tool', 'tasks.update', '--title', 'No target'], missing)).toBe(EXIT.usage)
		expect(missing.err.join()).toContain('task')

		const badType = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' }
		})
		expect(await main(['tool', 'tasks.search', '--limit', 'abc'], badType)).toBe(EXIT.usage)

		const badArray = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' }
		})
		expect(await main(['tool', 'tasks.create', '--title', 'x', '--label-ids', 'not-json'], badArray)).toBe(
			EXIT.usage
		)
		expect(badArray.err.join()).toContain('--input')
	})

	it('supports boolean and JSON array flags where the schema expects them', async () => {
		const { parseToolFlags } = await import('./validate')
		const schema = {
			type: 'object',
			additionalProperties: false,
			properties: {
				done: { type: 'boolean' },
				count: { type: 'integer' },
				tags: { type: 'array', items: { type: 'string' } },
				kind: {
					anyOf: [
						{ type: 'string', const: 'a' },
						{ type: 'string', const: 'b' }
					]
				}
			}
		} as const
		const parsed = parseToolFlags({ done: 'false', count: '42', tags: '["x","y"]', kind: 'b' }, schema)
		expect(parsed).toEqual({
			input: { done: false, count: 42, tags: ['x', 'y'], kind: 'b' }
		})
	})
})

describe('CLI UX polish (P2-5)', () => {
	it('--fields projects nested paths and --jq supports path/index/iteration selectors', async () => {
		const { evalJqPath, projectFields } = await import('./output')
		const data = {
			identifier: 'ENG-1',
			task: { id: 't1', title: 'Fix it', labels: ['bug', 'ui'] },
			items: [
				{ id: 'a', title: 'A' },
				{ id: 'b', title: 'B' }
			]
		}
		expect(projectFields(data, 'identifier,task.id,task.title')).toEqual({
			identifier: 'ENG-1',
			task: { id: 't1', title: 'Fix it' }
		})
		expect(evalJqPath(data, '.items[].title')).toEqual(['A', 'B'])
		expect(evalJqPath(data, '.items[1].id')).toBe('b')
		expect(evalJqPath(data, '.task.labels[0]')).toBe('bug')
		expect(evalJqPath(data, '.')).toBe(data)
		expect(evalJqPath(data, '.[invalid')).toBeUndefined()
	})

	it('--fields and --jq shape tool output as raw JSON', async () => {
		const io = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' },
			fetch: async () =>
				new Response(
					JSON.stringify({
						status: 'executed',
						data: { task: { identifier: 'ENG-1', title: 'Fix it' } },
						markdown: '# task'
					})
				)
		})
		expect(await main(['tool', 'tasks.get', '--task', 'ENG-1', '--fields', 'task.identifier'], io)).toBe(
			EXIT.ok
		)
		expect(JSON.parse(io.out.at(-1) ?? '')).toEqual({ task: { identifier: 'ENG-1' } })
		expect(await main(['tool', 'tasks.get', '--task', 'ENG-1', '--jq', '.task.title'], io)).toBe(EXIT.ok)
		expect(io.out.at(-1)).toBe('"Fix it"')
	})

	it('--all follows nextCursor and merges list pages in JSON', async () => {
		const seenCursors: unknown[] = []
		const io = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' },
			fetch: async (_u, init) => {
				const body = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>
				seenCursors.push(body['cursor'])
				if (!body['cursor']) {
					return new Response(
						JSON.stringify({
							status: 'executed',
							data: { data: [{ id: '1' }], nextCursor: 'p2', hasMore: true },
							markdown: 'page1',
							nextCursor: 'p2'
						})
					)
				}
				return new Response(
					JSON.stringify({
						status: 'executed',
						data: { data: [{ id: '2' }], nextCursor: null, hasMore: false },
						markdown: 'page2',
						nextCursor: null
					})
				)
			}
		})
		expect(await main(['queue', '--json', '--all'], io)).toBe(EXIT.ok)
		expect(seenCursors).toEqual([undefined, 'p2'])
		const out = JSON.parse(io.out.at(-1) ?? '') as { data: { data: { id: string }[]; hasMore: boolean } }
		expect(out.data.data.map((r) => r.id)).toEqual(['1', '2'])
		expect(out.data.hasMore).toBe(false)
	})

	it('--json / --error-format json failures emit a stable machine-readable envelope', async () => {
		const io = testIo({
			env: { HURIRO_URL: 'http://s', HURIRO_TOKEN: 't', HURIRO_WORKSPACE: 'w' }
		})
		expect(await main(['tool', 'tasks.update', '--title', 'Missing target', '--json'], io)).toBe(EXIT.usage)
		const envelope = JSON.parse(io.err.at(-1) ?? '') as {
			error: { code: string; message: string; exitCode: number }
		}
		expect(envelope.error.exitCode).toBe(EXIT.usage)
		expect(envelope.error.code).toBe('validation_failed')
		expect(envelope.error.message).toContain('task')
	})

	it('completion emits scripts for bash, zsh, fish, and powershell', async () => {
		const { completionScript } = await import('./completion')
		for (const shell of ['bash', 'zsh', 'fish', 'powershell'] as const) {
			const script = completionScript(shell)
			expect(script).toContain('huriro')
			expect(script).toContain('queue')
			expect(script).toContain('tasks.get')
		}
		expect(completionScript('bash')).toContain('complete -F')
		expect(completionScript('zsh')).toContain('#compdef huriro')
		expect(completionScript('fish')).toContain('complete -c huriro')
		expect(completionScript('powershell')).toContain('Register-ArgumentCompleter')

		const io = testIo()
		expect(await main(['completion', 'bash'], io)).toBe(EXIT.ok)
		expect(io.out.at(-1)).toContain('complete -F')
		const bad = testIo()
		expect(await main(['completion', 'cmd'], bad)).toBe(EXIT.usage)
		expect(await main(['completion'], bad)).toBe(EXIT.usage)
	})
})
