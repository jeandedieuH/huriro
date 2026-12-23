/**
 * Scoped AI integration coverage: member-safe availability, typed citations,
 * ephemeral retention in both gateway branches, customer-mail isolation,
 * read-only chat digests/SSE framing, object-permission denial, and scoped
 * whiteboard proposals that never touch the shared Y.Doc ghost layer.
 */
import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { AiScopedResponse } from '@huriro/contracts'
import { ydocToProseMirrorJson } from '@huriro/editor'
import { aProject, type TestDb } from '@huriro/test-utils'
import { getBoardGhostMap } from '@huriro/whiteboard'
import Value from 'typebox/value'
import * as Y from 'yjs'
import { computeDocSelectionTargetHash } from '../modules/ai/scoped/output'
import {
	apiRequest,
	createIntegrationServer,
	getTestDb,
	type M1SeededFixture,
	seedM1Fixture
} from './test-harness'

setDefaultTimeout(120_000)

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

const publicDnsResolver = async () => [{ address: '93.184.216.34', family: 4 as const }]

function selfhostProvider(recordedBodies: string[]): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input)
		const body = typeof init?.body === 'string' ? init.body : ''
		if (!url.endsWith('/v1/chat/completions')) {
			return new Response('not found', { status: 404 })
		}
		recordedBodies.push(body)
		let content = 'Scoped plain-text output.'
		if (body.includes('force malformed structured')) {
			content = '{"summary":"truncated'
		} else if (body.includes('chat.catch_up')) {
			const messageId = /MESSAGE id=([0-9a-f]{8}-[0-9a-f-]{27,})/i.exec(body)?.[1]
			content = JSON.stringify({
				summary: 'Private scoped digest',
				decisions: [{ text: 'Use the frozen range', ...(messageId ? { messageId } : {}) }],
				openQuestions: [],
				actionItems: [{ text: 'Review privately', ...(messageId ? { messageId } : {}) }]
			})
		} else if (body.includes('docs.rewrite')) {
			const prompt = userPromptFrom(body)
			const targetText =
				/Exact target text to rewrite:\n([\s\S]*?)\n\nPage context excerpt:/.exec(prompt)?.[1] ?? ''
			content = JSON.stringify({ originalText: targetText, replacementText: `${targetText} (rewritten)` })
		} else if (body.includes('whiteboard.brainstorm')) {
			content = JSON.stringify({
				summary: 'Brainstormed launch ideas',
				stickies: [{ text: 'Interview beta customers' }, { text: 'Draft migration guide' }]
			})
		}
		return new Response(
			JSON.stringify({
				choices: [{ message: { content }, finish_reason: 'stop' }],
				usage: { prompt_tokens: 21, completion_tokens: 9 }
			}),
			{ status: 200, headers: { 'content-type': 'application/json' } }
		)
	}) as typeof fetch
}

function cloudGatewayFetch(counter: { count: number; fail?: boolean }): typeof fetch {
	return (async (input: RequestInfo | URL) => {
		const url = String(input)
		if (!url.includes('ai-gateway.huriro.test')) return new Response('not found', { status: 404 })
		counter.count += 1
		if (counter.fail) {
			return new Response('upstream exploded while reading private prompt', { status: 500 })
		}
		return new Response(
			JSON.stringify({
				content: [{ type: 'text', text: 'Cloud scoped output.' }],
				finishReason: { unified: 'stop', raw: 'stop' },
				usage: {
					inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
					outputTokens: { total: 50, text: 50, reasoning: 0 }
				},
				providerMetadata: {
					gateway: { generationId: `gen_scoped_${counter.count}`, cost: '0.002' }
				},
				warnings: []
			}),
			{ status: 200, headers: { 'content-type': 'application/json' } }
		)
	}) as typeof fetch
}

function userPromptFrom(body: string): string {
	try {
		const parsed = JSON.parse(body) as { messages?: { role?: unknown; content?: unknown }[] }
		const user = parsed.messages?.find((message) => message.role === 'user')
		return typeof user?.content === 'string' ? user.content : JSON.stringify(user?.content ?? '')
	} catch {
		return body
	}
}

async function waitForCondition(check: () => Promise<boolean> | boolean, timeoutMs = 5000): Promise<void> {
	const deadline = Date.now() + timeoutMs
	let lastError: unknown = null
	while (Date.now() < deadline) {
		try {
			if (await check()) return
		} catch (err) {
			lastError = err
		}
		await new Promise((resolve) => setTimeout(resolve, 25))
	}
	if (lastError instanceof Error) throw lastError
	throw new Error('Timed out waiting for condition')
}

async function enableAiSettings(
	app: ReturnType<typeof createIntegrationServer>['app'],
	fixture: M1SeededFixture
): Promise<void> {
	const enable = await apiRequest(app, {
		method: 'PATCH',
		path: '/api/v1/ai/settings',
		workspaceId: fixture.workspaceId,
		userId: fixture.ownerId,
		body: { aiEnabled: true, aiTracePrompts: true }
	})
	expect(enable.status, JSON.stringify(enable.json)).toBe(200)
}

async function upsertSelfhostProvider(
	app: ReturnType<typeof createIntegrationServer>['app'],
	fixture: M1SeededFixture
): Promise<void> {
	const provider = await apiRequest(app, {
		method: 'PUT',
		path: '/api/v1/ai/providers',
		workspaceId: fixture.workspaceId,
		userId: fixture.ownerId,
		body: {
			kind: 'openai_compatible',
			name: 'scoped-test-provider',
			baseUrl: 'https://ai.example.test',
			chatModel: 'gpt-scoped-test'
		}
	})
	expect(provider.status, JSON.stringify(provider.json)).toBe(200)
}

async function configureSelfhostAi(
	app: ReturnType<typeof createIntegrationServer>['app'],
	fixture: M1SeededFixture
): Promise<void> {
	await enableAiSettings(app, fixture)
	await upsertSelfhostProvider(app, fixture)
}

async function createTask(
	app: ReturnType<typeof createIntegrationServer>['app'],
	workspaceId: string,
	userId: string,
	projectId: string,
	title: string
): Promise<string> {
	const res = await apiRequest(app, {
		method: 'POST',
		path: '/api/v1/tasks',
		workspaceId,
		userId,
		headers: { 'idempotency-key': randomUUID() },
		body: { projectId, title, descriptionText: `Description for ${title}` }
	})
	expect(res.status, JSON.stringify(res.json)).toBe(201)
	return String(res.json['id'])
}

function pmNodeText(node: Record<string, unknown>): string {
	if (node['type'] === 'text') return typeof node['text'] === 'string' ? node['text'] : ''
	if (node['type'] === 'hardBreak') return '\n'
	const content = node['content']
	if (!Array.isArray(content)) return ''
	return content
		.filter(
			(child): child is Record<string, unknown> =>
				typeof child === 'object' && child !== null && !Array.isArray(child)
		)
		.map((child) => pmNodeText(child))
		.join('')
}

function findBlockIdContaining(root: Record<string, unknown>, targetText: string): string | null {
	const attrs = root['attrs']
	if (attrs && typeof attrs === 'object') {
		const blockId = (attrs as Record<string, unknown>)['blockId']
		if (typeof blockId === 'string' && pmNodeText(root).includes(targetText)) return blockId
	}
	const content = root['content']
	if (!Array.isArray(content)) return null
	for (const child of content) {
		if (typeof child !== 'object' || child === null || Array.isArray(child)) continue
		const found = findBlockIdContaining(child as Record<string, unknown>, targetText)
		if (found) return found
	}
	return null
}

function docBlockIdFromStateBase64(stateBase64: string, targetText: string): string {
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, new Uint8Array(Buffer.from(stateBase64, 'base64')))
		const blockId = findBlockIdContaining(ydocToProseMirrorJson(ydoc), targetText)
		if (!blockId) throw new Error(`test fixture block containing ${JSON.stringify(targetText)} not found`)
		return blockId
	} finally {
		ydoc.destroy()
	}
}

describe('scoped AI integration (PostgreSQL)', () => {
	test('self-host scoped calls are typed, permission-checked, ephemeral, metered, and no-store', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const bodies: string[] = []
		const { app } = createIntegrationServer(db, {
			mode: 'selfhost',
			egressFetch: selfhostProvider(bodies),
			egressResolver: publicDnsResolver
		})
		const ws = fixture.workspaceId

		const initialAvailability = await apiRequest(app, {
			path: '/api/v1/ai/scoped/availability',
			workspaceId: ws,
			userId: fixture.memberAId
		})
		expect(initialAvailability.status).toBe(200)
		expect(initialAvailability.json).toMatchObject({ available: false, reason: 'ai_disabled' })
		expect(initialAvailability.json['provider']).toBeUndefined()
		expect(initialAvailability.res.headers.get('cache-control')).toBe('no-store')
		const sharedAvailability = await apiRequest(app, {
			path: '/api/v1/ai/availability',
			workspaceId: ws,
			userId: fixture.memberAId
		})
		expect(sharedAvailability.status).toBe(200)
		expect(sharedAvailability.json).toEqual(initialAvailability.json)
		expect(sharedAvailability.res.headers.get('cache-control')).toBe('no-store')

		await enableAiSettings(app, fixture)
		const beforeProvider = await apiRequest(app, {
			path: '/api/v1/ai/scoped/availability',
			workspaceId: ws,
			userId: fixture.memberAId
		})
		expect(beforeProvider.json).toMatchObject({ available: false, reason: 'ai_provider_unconfigured' })
		await upsertSelfhostProvider(app, fixture)
		const available = await apiRequest(app, {
			path: '/api/v1/ai/scoped/availability',
			workspaceId: ws,
			userId: fixture.memberAId
		})
		expect(available.json).toMatchObject({ available: true, defaultModelTier: 'balanced' })
		expect(JSON.stringify(available.json)).not.toContain('scoped-test-provider')

		const project = await aProject(db.owner, {
			workspaceId: ws,
			key: 'SAI',
			name: 'Scoped AI',
			createdBy: fixture.ownerId
		})
		const taskId = await createTask(app, ws, fixture.ownerId, project.id, 'Scoped summary task')
		const body = {
			action: 'tasks.summarize',
			scope: { type: 'task', taskId },
			input: 'summarize the current state'
		}
		const assistantEscape = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: { ...body, threadId: randomUUID(), tool: 'tasks.create', role: 'system' }
		})
		expect(assistantEscape.status).toBe(422)
		expect(bodies).toHaveLength(0)

		const first = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body
		})
		expect(first.status, JSON.stringify(first.json)).toBe(200)
		expect(first.res.headers.get('cache-control')).toBe('no-store')
		expect(Value.Check(AiScopedResponse, first.json)).toBe(true)
		const firstResult = first.json['result'] as Record<string, unknown>
		expect(firstResult['type']).toBe('text')
		expect(firstResult['cached']).toBe(false)
		expect((firstResult['citations'] as Record<string, unknown>[])[0]).toMatchObject({
			entityType: 'task',
			entityId: taskId
		})
		expect((firstResult['coverage'] as Record<string, unknown>)['label']).toContain('SAI-')

		const second = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body
		})
		expect(second.status).toBe(200)
		expect((second.json['result'] as Record<string, unknown>)['cached']).toBe(false)
		expect(bodies).toHaveLength(2) // repeat identical scoped work is never a cache hit

		const [cacheRows] = await db.owner<{ count: number }[]>`
			SELECT count(*)::int AS count FROM ai_cache WHERE workspace_id = ${ws}
		`
		expect(cacheRows?.count).toBe(0)
		const runRows = await db.owner<{ outcome: string; promptTrace: unknown; promptHash: string | null }[]>`
			SELECT outcome, prompt_trace AS "promptTrace", prompt_hash AS "promptHash"
			FROM ai_runs WHERE workspace_id = ${ws} ORDER BY created_at ASC
		`
		expect(runRows).toHaveLength(2)
		expect(runRows.every((row) => row.outcome === 'ok')).toBe(true)
		expect(runRows.every((row) => row.promptTrace === null)).toBe(true)
		expect(runRows.every((row) => typeof row.promptHash === 'string' && row.promptHash.length === 64)).toBe(
			true
		)
		const [threadRows] = await db.owner<{ count: number }[]>`
			SELECT count(*)::int AS count FROM ai_assistant_threads WHERE workspace_id = ${ws}
		`
		expect(threadRows?.count).toBe(0)

		// Object permissions are re-checked for the scoped target: a private owner
		// document is not silently broadened into the member's prompt.
		const privateDoc = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/docs',
			workspaceId: ws,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { title: 'Private scoped secret', visibility: 'private', markdown: 'owner-only secret' }
		})
		expect(privateDoc.status).toBe(201)
		const callsBeforeDenied = bodies.length
		const denied = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: {
				action: 'docs.answer',
				scope: { type: 'doc_page', pageId: String(privateDoc.json['id']) },
				query: 'what does it say?'
			}
		})
		expect([403, 404]).toContain(denied.status)
		expect(bodies).toHaveLength(callsBeforeDenied)

		const privateChannel = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/chat/channels',
			workspaceId: ws,
			userId: fixture.ownerId,
			body: {
				kind: 'private',
				name: `scoped-private-${randomUUID().slice(0, 8)}`,
				memberIds: [fixture.ownerId]
			}
		})
		expect(privateChannel.status, JSON.stringify(privateChannel.json)).toBe(201)
		const deniedChannel = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: {
				action: 'chat.catch_up',
				scope: { type: 'chat_channel', channelId: String(privateChannel.json['id']), fromSeq: 1, toSeq: 1 }
			}
		})
		expect([403, 404]).toContain(deniedChannel.status)
		expect(bodies).toHaveLength(callsBeforeDenied)

		const guestAvailability = await apiRequest(app, {
			path: '/api/v1/ai/scoped/availability',
			workspaceId: ws,
			userId: fixture.guestId
		})
		expect(guestAvailability.status).toBe(403)
	})

	test('customer mail drafts exclude notes and linked titles while internal handoff may include them', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const bodies: string[] = []
		const { app } = createIntegrationServer(db, {
			mode: 'selfhost',
			egressFetch: selfhostProvider(bodies),
			egressResolver: publicDnsResolver
		})
		const ws = fixture.workspaceId
		await configureSelfhostAi(app, fixture)

		const account = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/mail/accounts',
			workspaceId: ws,
			userId: fixture.ownerId,
			body: {
				provider: 'inbound_parse',
				address: `support-${randomUUID().slice(0, 6)}@test.huriro.xyz`,
				displayName: 'Support',
				visibility: 'workspace'
			}
		})
		expect(account.status).toBe(201)
		const accountId = String(account.json['id'])
		const identity = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/mail/identities',
			workspaceId: ws,
			userId: fixture.ownerId,
			body: {
				accountId,
				address: String(account.json['address'] ?? 'support@test.huriro.xyz'),
				displayName: 'Support',
				isDefault: true
			}
		})
		expect(identity.status).toBe(201)
		const inbox = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/mail/inboxes',
			workspaceId: ws,
			userId: fixture.ownerId,
			body: { name: 'Support' }
		})
		expect(inbox.status).toBe(201)
		const outbound = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/mail/outbound',
			workspaceId: ws,
			userId: fixture.ownerId,
			body: {
				inboxId: String(inbox.json['id']),
				identityId: String(identity.json['id']),
				subject: 'Invoice question',
				recipients: { to: [{ email: 'customer@example.test', name: 'Customer' }] },
				bodyText: 'We are checking your invoice.'
			}
		})
		expect(outbound.status).toBe(201)
		const conversationId = String(outbound.json['conversationId'])

		await db.owner`
			INSERT INTO mail_messages (
				workspace_id, conversation_id, account_id, direction, from_addr, to_addrs,
				subject, snippet, body_text, received_at
			) VALUES (
				${ws}, ${conversationId}, ${accountId}, 'inbound',
				${db.owner.json({ name: 'Customer', email: 'customer@example.test' } as never)},
				${db.owner.json([{ name: 'Support', email: 'support@test.huriro.xyz' }] as never)},
				'Invoice question', 'invoice discrepancy', 'The invoice total does not match our purchase order.', now()
			)
		`
		await db.owner`
			INSERT INTO mail_conversation_comments (workspace_id, conversation_id, author_id, body, body_text)
			VALUES (
				${ws}, ${conversationId}, ${fixture.ownerId},
				${db.owner.json({ type: 'doc', content: [] } as never)},
				'PRIVATE INTERNAL NOTE: customer must never see the escalation workaround'
			)
		`
		const project = await aProject(db.owner, {
			workspaceId: ws,
			key: 'MLK',
			name: 'Mail links',
			createdBy: fixture.ownerId
		})
		const linkedTaskId = await createTask(
			app,
			ws,
			fixture.ownerId,
			project.id,
			'SECRET linked launch-plan task title'
		)
		await db.owner`
			INSERT INTO mail_conversation_tasks (workspace_id, conversation_id, task_id, created_by)
			VALUES (${ws}, ${conversationId}, ${linkedTaskId}, ${fixture.ownerId})
		`

		const customerDraft = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: {
				action: 'mail.draft_reply',
				scope: { type: 'mail_conversation', conversationId },
				audience: 'customer',
				instruction: 'Acknowledge the mismatch'
			}
		})
		expect(customerDraft.status, JSON.stringify(customerDraft.json)).toBe(200)
		expect(Value.Check(AiScopedResponse, customerDraft.json)).toBe(true)
		expect((customerDraft.json['result'] as Record<string, unknown>)['type']).toBe('draft')
		const customerPrompt = userPromptFrom(bodies.at(-1) ?? '')
		expect(customerPrompt).toContain('invoice total does not match')
		expect(customerPrompt).not.toContain('PRIVATE INTERNAL NOTE')
		expect(customerPrompt).not.toContain('SECRET linked launch-plan')
		expect(customerPrompt).not.toContain('priority=')
		expect(customerPrompt).not.toContain('status=')

		const internalHandoff = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: {
				action: 'mail.handoff',
				scope: { type: 'mail_conversation', conversationId }
			}
		})
		expect(internalHandoff.status).toBe(200)
		const internalPrompt = userPromptFrom(bodies.at(-1) ?? '')
		expect(internalPrompt).toContain('PRIVATE INTERNAL NOTE')
		expect(internalPrompt).toContain('SECRET linked launch-plan')

		// A conversation in an owner-private inbox remains denied to another member;
		// scoped loading must fail before any provider egress rather than narrowing silently.
		const privateInbox = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/mail/inboxes',
			workspaceId: ws,
			userId: fixture.ownerId,
			body: { name: 'Owner private', visibility: 'private', ownerUserId: fixture.ownerId }
		})
		expect(privateInbox.status, JSON.stringify(privateInbox.json)).toBe(201)
		const privateOutbound = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/mail/outbound',
			workspaceId: ws,
			userId: fixture.ownerId,
			body: {
				inboxId: String(privateInbox.json['id']),
				identityId: String(identity.json['id']),
				subject: 'Restricted private inbox conversation',
				recipients: { to: [{ email: 'restricted@example.test' }] },
				bodyText: 'restricted body'
			}
		})
		expect(privateOutbound.status, JSON.stringify(privateOutbound.json)).toBe(201)
		const callsBeforeRestricted = bodies.length
		const restricted = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: {
				action: 'mail.summarize',
				scope: { type: 'mail_conversation', conversationId: String(privateOutbound.json['conversationId']) }
			}
		})
		expect([403, 404]).toContain(restricted.status)
		expect(bodies).toHaveLength(callsBeforeRestricted)
	})

	test('chat digests use frozen read-only ranges/threads and SSE never exposes partial structured JSON', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const bodies: string[] = []
		const { app } = createIntegrationServer(db, {
			mode: 'selfhost',
			egressFetch: selfhostProvider(bodies),
			egressResolver: publicDnsResolver
		})
		const ws = fixture.workspaceId
		await configureSelfhostAi(app, fixture)

		const channel = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/chat/channels',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: { kind: 'public', name: `scoped-${randomUUID().slice(0, 8)}` }
		})
		expect(channel.status).toBe(201)
		const channelId = String(channel.json['id'])
		const send = async (body: Record<string, unknown>) => {
			const res = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/chat/channels/${channelId}/messages`,
				workspaceId: ws,
				userId: fixture.memberAId,
				body
			})
			expect(res.status).toBe(201)
			return res.json
		}
		const first = await send({ bodyText: 'first frozen channel message' })
		const second = await send({ bodyText: 'second frozen channel message' })
		const parent = await send({ bodyText: 'thread parent for private digest' })
		await send({ bodyText: 'thread reply evidence', threadParentId: String(parent['id']) })

		const reversedRange = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberBId,
			body: {
				action: 'chat.catch_up',
				scope: {
					type: 'chat_channel',
					channelId,
					fromSeq: Number(second['channelSeq']),
					toSeq: Number(first['channelSeq'])
				}
			}
		})
		expect(reversedRange.status).toBe(422)
		expect(bodies).toHaveLength(0)

		const beforeReadRows = await db.owner<{ count: number }[]>`
			SELECT count(*)::int AS count FROM chat_read_state
			WHERE workspace_id = ${ws} AND channel_id = ${channelId} AND user_id = ${fixture.memberBId}
		`
		const beforeThreadRows = await db.owner<{ count: number }[]>`
			SELECT count(*)::int AS count FROM chat_thread_read_state
			WHERE workspace_id = ${ws} AND thread_parent_id = ${String(parent['id'])} AND user_id = ${fixture.memberBId}
		`

		const sse = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberBId,
			headers: { accept: 'text/event-stream' },
			body: {
				action: 'chat.catch_up',
				scope: {
					type: 'chat_channel',
					channelId,
					fromSeq: Number(first['channelSeq']),
					toSeq: Number(second['channelSeq'])
				}
			}
		})
		expect(sse.status).toBe(200)
		expect(sse.res.headers.get('cache-control')).toBe('no-store')
		const raw = String(sse.json['raw'] ?? '')
		expect(raw).toContain('event: citation')
		expect(raw).toContain('event: coverage')
		expect(raw).toContain('event: result')
		expect(raw).toContain('event: done')
		expect(raw).not.toContain('event: delta') // structured JSON is emitted only after validation
		expect(raw).toContain('chat_digest')

		const malformedSse = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberBId,
			headers: { accept: 'text/event-stream' },
			body: {
				action: 'chat.catch_up',
				scope: {
					type: 'chat_channel',
					channelId,
					fromSeq: Number(first['channelSeq']),
					toSeq: Number(second['channelSeq'])
				},
				input: 'force malformed structured'
			}
		})
		expect(malformedSse.status).toBe(200)
		const malformedRaw = String(malformedSse.json['raw'] ?? '')
		expect(malformedRaw).toContain('event: error')
		expect(malformedRaw).toContain('validation_failed')
		expect(malformedRaw).not.toContain('event: result')
		expect(malformedRaw).not.toContain('event: done')

		const threadDigest = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberBId,
			body: {
				action: 'chat.catch_up',
				scope: { type: 'chat_thread', parentMessageId: String(parent['id']) }
			}
		})
		expect(threadDigest.status, JSON.stringify(threadDigest.json)).toBe(200)
		expect(Value.Check(AiScopedResponse, threadDigest.json)).toBe(true)
		const threadPrompt = userPromptFrom(bodies.at(-1) ?? '')
		expect(threadPrompt).toContain('thread parent for private digest')
		expect(threadPrompt).toContain('thread reply evidence')

		const afterReadRows = await db.owner<{ count: number }[]>`
			SELECT count(*)::int AS count FROM chat_read_state
			WHERE workspace_id = ${ws} AND channel_id = ${channelId} AND user_id = ${fixture.memberBId}
		`
		const afterThreadRows = await db.owner<{ count: number }[]>`
			SELECT count(*)::int AS count FROM chat_thread_read_state
			WHERE workspace_id = ${ws} AND thread_parent_id = ${String(parent['id'])} AND user_id = ${fixture.memberBId}
		`
		expect(afterReadRows[0]?.count).toBe(beforeReadRows[0]?.count)
		expect(afterThreadRows[0]?.count).toBe(beforeThreadRows[0]?.count)
	})

	test('docs.rewrite validates against authoritative block text and returns an exact-hash non-mutating proposal', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const bodies: string[] = []
		const { app } = createIntegrationServer(db, {
			mode: 'selfhost',
			egressFetch: selfhostProvider(bodies),
			egressResolver: publicDnsResolver
		})
		const ws = fixture.workspaceId
		await configureSelfhostAi(app, fixture)

		const targetText = 'The rollout target is ambitious but unclear.'
		const doc = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/docs',
			workspaceId: ws,
			userId: fixture.memberAId,
			headers: { 'idempotency-key': randomUUID() },
			body: {
				title: 'Scoped rewrite source',
				visibility: 'workspace',
				markdown: `# Rollout\n\n${targetText}\n\nAdditional context stays outside the selection.`
			}
		})
		expect(doc.status).toBe(201)
		const pageId = String(doc.json['id'])
		const beforeDetail = await apiRequest(app, {
			path: `/api/v1/docs/${pageId}`,
			workspaceId: ws,
			userId: fixture.memberBId
		})
		expect(beforeDetail.status).toBe(200)
		const beforeStateBase64 = String(beforeDetail.json['stateBase64'])
		const blockId = docBlockIdFromStateBase64(beforeStateBase64, targetText)

		const rewrite = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberBId,
			body: {
				action: 'docs.rewrite',
				scope: { type: 'doc_selection', pageId, blockId, targetText },
				instruction: 'Make it decisive'
			}
		})
		expect(rewrite.status, JSON.stringify(rewrite.json)).toBe(200)
		expect(Value.Check(AiScopedResponse, rewrite.json)).toBe(true)
		const result = rewrite.json['result'] as Record<string, unknown>
		expect(result['type']).toBe('doc_edit')
		expect(result['originalText']).toBe(targetText)
		expect(result['replacementText']).toBe(`${targetText} (rewritten)`)
		expect(result['blockId']).toBe(blockId)
		expect(result['targetHash']).toBe(computeDocSelectionTargetHash({ pageId, blockId, targetText }))

		const callsBeforeStaleTarget = bodies.length
		const stale = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberBId,
			body: {
				action: 'docs.rewrite',
				scope: { type: 'doc_selection', pageId, blockId, targetText: 'stale text that is not in the block' },
				instruction: 'Make it decisive'
			}
		})
		expect(stale.status).toBe(409)
		expect(bodies).toHaveLength(callsBeforeStaleTarget)

		const afterDetail = await apiRequest(app, {
			path: `/api/v1/docs/${pageId}`,
			workspaceId: ws,
			userId: fixture.memberBId
		})
		expect(afterDetail.status).toBe(200)
		expect(String(afterDetail.json['stateBase64'])).toBe(beforeStateBase64)
	})

	test('scoped whiteboard brainstorm returns proposal ops without mutating board state or writing ghost proposals', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const bodies: string[] = []
		let liveSnapshot: Uint8Array | null = null
		let liveSnapshotReads = 0
		const { app } = createIntegrationServer(db, {
			mode: 'selfhost',
			egressFetch: selfhostProvider(bodies),
			egressResolver: publicDnsResolver,
			collabBridge: {
				isRoomLoaded: () => true,
				readYDocSnapshot: () => {
					liveSnapshotReads += 1
					return liveSnapshot
				}
			}
		})
		const ws = fixture.workspaceId
		await configureSelfhostAi(app, fixture)
		await db.owner`UPDATE feature_flags SET enabled = true WHERE key IN ('whiteboards', 'whiteboards_ai')`

		const board = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/docs/whiteboards',
			workspaceId: ws,
			userId: fixture.memberAId,
			headers: { 'idempotency-key': randomUUID() },
			body: { title: 'Scoped AI board', visibility: 'workspace' }
		})
		expect(board.status).toBe(201)
		const boardId = String(board.json['id'])
		const seedOps = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/ops`,
			workspaceId: ws,
			userId: fixture.memberAId,
			body: {
				ops: [
					{
						op: 'create',
						element: { id: 'sticky-seed', type: 'sticky', x: 0, y: 0, w: 200, h: 200 },
						text: 'seed idea'
					}
				]
			}
		})
		expect(seedOps.status).toBe(200)
		const [beforeState] = await db.owner<{ state: Uint8Array }[]>`
			SELECT state FROM doc_state WHERE workspace_id = ${ws} AND page_id = ${boardId}
		`
		expect(beforeState).toBeTruthy()
		liveSnapshot = new Uint8Array(beforeState?.state ?? [])

		const brainstorm = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: {
				action: 'whiteboard.brainstorm',
				scope: {
					type: 'whiteboard',
					pageId: boardId,
					elementIds: ['sticky-seed'],
					offset: { x: 300, y: 40 }
				},
				input: 'ideas for launch'
			}
		})
		expect(brainstorm.status, JSON.stringify(brainstorm.json)).toBe(200)
		expect(Value.Check(AiScopedResponse, brainstorm.json)).toBe(true)
		expect(liveSnapshotReads).toBeGreaterThan(0)
		const result = brainstorm.json['result'] as Record<string, unknown>
		expect(result['type']).toBe('board_proposal')
		const proposal = result['proposal'] as { ops?: { op: string; element?: Record<string, unknown> }[] }
		expect(proposal.ops?.length).toBe(2)
		expect(proposal.ops?.every((op) => op.op === 'create' && op.element?.['type'] === 'sticky')).toBe(true)

		const [afterState] = await db.owner<{ state: Uint8Array }[]>`
			SELECT state FROM doc_state WHERE workspace_id = ${ws} AND page_id = ${boardId}
		`
		expect(Buffer.from(afterState?.state ?? []).equals(Buffer.from(beforeState?.state ?? []))).toBe(true)
		const ydoc = new Y.Doc()
		try {
			Y.applyUpdate(ydoc, new Uint8Array(afterState?.state ?? []))
			expect(getBoardGhostMap(ydoc).size).toBe(0)
		} finally {
			ydoc.destroy()
		}
	})

	test('SSE client cancellation reaches the self-host provider and leaves only metadata', async () => {
		if (!db) return
		const testDb = db
		const fixture = await seedM1Fixture(testDb.owner)
		let providerStarted: (() => void) | null = null
		const started = new Promise<void>((resolve) => {
			providerStarted = resolve
		})
		let providerAborted = false
		const hangingProvider = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			providerStarted?.()
			return await new Promise<Response>((resolve, reject) => {
				const fallbackTimer = setTimeout(() => {
					resolve(
						new Response(
							JSON.stringify({
								choices: [{ message: { content: 'late provider completion' }, finish_reason: 'stop' }],
								usage: { prompt_tokens: 1, completion_tokens: 1 }
							}),
							{ status: 200, headers: { 'content-type': 'application/json' } }
						)
					)
				}, 2500)
				init?.signal?.addEventListener(
					'abort',
					() => {
						clearTimeout(fallbackTimer)
						providerAborted = true
						reject(new DOMException('provider request aborted', 'AbortError'))
					},
					{ once: true }
				)
			})
		}) as typeof fetch
		const { app } = createIntegrationServer(db, {
			mode: 'selfhost',
			egressFetch: hangingProvider,
			egressResolver: publicDnsResolver
		})
		const ws = fixture.workspaceId
		await configureSelfhostAi(app, fixture)
		const project = await aProject(testDb.owner, {
			workspaceId: ws,
			key: 'CXL',
			name: 'Cancellation',
			createdBy: fixture.ownerId
		})
		const taskId = await createTask(app, ws, fixture.ownerId, project.id, 'Cancellation scoped task')

		const clientAbort = new AbortController()
		const responsePromise = app.handle(
			new Request('http://localhost/api/v1/ai/scoped', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					accept: 'text/event-stream',
					'x-huriro-client': 'huriro-test',
					'x-workspace-id': ws,
					'x-test-user-id': fixture.memberAId
				},
				body: JSON.stringify({
					action: 'tasks.summarize',
					scope: { type: 'task', taskId },
					input: 'cancel this generation'
				}),
				signal: clientAbort.signal
			})
		)

		const response = await responsePromise
		expect(response.status).toBe(200)
		await started
		clientAbort.abort(new Error('test client disconnected'))
		await waitForCondition(() => providerAborted, 1000)

		if (response.body) {
			const reader = response.body.getReader()
			const drained = (async () => {
				while (!(await reader.read()).done) {
					// Drain until the cancellation path closes the SSE stream.
				}
			})()
			await Promise.race([drained, new Promise((resolve) => setTimeout(resolve, 1000))])
			await reader.cancel().catch(() => {})
		}

		await waitForCondition(async () => {
			const rows = await testDb.owner<{ count: number }[]>`
				SELECT count(*)::int AS count FROM ai_runs
				WHERE workspace_id = ${ws} AND outcome = 'error'
			`
			return (rows[0]?.count ?? 0) > 0
		}, 1000)
		const [cacheRows] = await testDb.owner<{ count: number }[]>`
			SELECT count(*)::int AS count FROM ai_cache WHERE workspace_id = ${ws}
		`
		expect(cacheRows?.count).toBe(0)
		const runRows = await testDb.owner<{ promptTrace: unknown; errorCode: string | null }[]>`
			SELECT prompt_trace AS "promptTrace", error_code AS "errorCode"
			FROM ai_runs WHERE workspace_id = ${ws}
		`
		expect(runRows.length).toBeGreaterThan(0)
		expect(runRows.every((row) => row.promptTrace === null)).toBe(true)
	})

	test('cloud scoped calls bypass cache/traces in the cloud branch while preserving credit metering', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const counter: { count: number; fail?: boolean } = { count: 0 }
		const { app } = createIntegrationServer(db, {
			mode: 'cloud',
			egressFetch: cloudGatewayFetch(counter),
			egressResolver: publicDnsResolver,
			ai: {
				vercelAiGatewayApiKey: 'gw_test_key',
				vercelAiGatewayUrl: 'https://ai-gateway.huriro.test/v4/ai',
				aiCostMultiplier: 1.5
			}
		})
		const ws = fixture.workspaceId
		const enable = await apiRequest(app, {
			method: 'PATCH',
			path: '/api/v1/ai/settings',
			workspaceId: ws,
			userId: fixture.ownerId,
			body: { aiEnabled: true, aiTracePrompts: true }
		})
		expect(enable.status).toBe(200)
		await db.owner`
			INSERT INTO billing_ai_subscriptions (
				workspace_id, tier, status, provider, monthly_included_credits,
				current_period_start, current_period_end
			) VALUES (
				${ws}, 'starter', 'active', 'manual', 10000, now() - interval '1 day', now() + interval '29 days'
			)
			ON CONFLICT (workspace_id) DO UPDATE SET
				tier = 'starter', status = 'active', monthly_included_credits = 10000,
				period_credits_used = 0, reserved_credits = 0
		`

		const project = await aProject(db.owner, {
			workspaceId: ws,
			key: 'CLAI',
			name: 'Cloud scoped',
			createdBy: fixture.ownerId
		})
		const taskId = await createTask(app, ws, fixture.ownerId, project.id, 'Cloud scoped ephemeral task')
		const requestBody = {
			action: 'tasks.summarize',
			scope: { type: 'task', taskId },
			input: 'cloud ephemeral check'
		}
		for (let attempt = 0; attempt < 2; attempt += 1) {
			const res = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/ai/scoped',
				workspaceId: ws,
				userId: fixture.memberAId,
				body: requestBody
			})
			expect(res.status, JSON.stringify(res.json)).toBe(200)
			expect((res.json['result'] as Record<string, unknown>)['cached']).toBe(false)
		}
		expect(counter.count).toBe(2)

		const [cacheRows] = await db.owner<{ count: number }[]>`
			SELECT count(*)::int AS count FROM ai_cache WHERE workspace_id = ${ws}
		`
		expect(cacheRows?.count).toBe(0)
		const runRows = await db.owner<{ promptTrace: unknown; creditsCharged: number | null }[]>`
			SELECT prompt_trace AS "promptTrace", credits_charged::float8 AS "creditsCharged"
			FROM ai_runs WHERE workspace_id = ${ws} ORDER BY created_at ASC
		`
		expect(runRows.length).toBe(2)
		expect(runRows.every((row) => row.promptTrace === null)).toBe(true)
		expect(runRows.every((row) => Number(row.creditsCharged) > 0)).toBe(true)
		const [subscription] = await db.owner<{ used: number; reserved: number }[]>`
			SELECT period_credits_used::float8 AS used, reserved_credits::float8 AS reserved
			FROM billing_ai_subscriptions WHERE workspace_id = ${ws}
		`
		expect(Number(subscription?.used)).toBeGreaterThan(0)
		expect(Number(subscription?.reserved)).toBe(0)

		// Ephemeral failure handling still refunds the reservation, but the refund
		// metadata must not preserve provider errors that can echo private prompt text.
		const usedBeforeFailure = Number(subscription?.used)
		counter.fail = true
		const failingTaskId = await createTask(app, ws, fixture.ownerId, project.id, 'Cloud scoped refund task')
		const failed = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/scoped',
			workspaceId: ws,
			userId: fixture.memberAId,
			body: {
				action: 'tasks.summarize',
				scope: { type: 'task', taskId: failingTaskId },
				input: 'private refund check'
			}
		})
		expect(failed.status).toBe(502)
		counter.fail = false
		const [afterFailure] = await db.owner<{ used: number; reserved: number }[]>`
			SELECT period_credits_used::float8 AS used, reserved_credits::float8 AS reserved
			FROM billing_ai_subscriptions WHERE workspace_id = ${ws}
		`
		expect(Number(afterFailure?.used)).toBe(usedBeforeFailure)
		expect(Number(afterFailure?.reserved)).toBe(0)
		const refundRows = await db.owner<{ reason: string | null }[]>`
			SELECT metadata->>'reason' AS reason
			FROM ai_credit_ledger
			WHERE workspace_id = ${ws} AND entry_type = 'refund'
		`
		expect(refundRows.length).toBeGreaterThan(0)
		expect(refundRows.every((row) => row.reason === 'gateway_error')).toBe(true)
	})
})
