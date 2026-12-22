/**
 * `huriro genapi` — emit checked-in API artifacts (§16.4):
 *
 *   docs/api/openapi.json   — the Elysia OpenAPI doc, built WITHOUT a live DB
 *   docs/api/reference.md   — human reference + registry-generated tool table
 *   docs/api/llms.txt       — agent-facing entry point (served at GET /llms.txt)
 *   src/api/llms-txt.gen.ts — the same llms.txt compiled into the app bundle
 *
 * `--check` diffs instead of writing (CI breaking-change guard). The app is
 * constructed with a lazy sql stub + auth:null — doc generation is static, so
 * no database is needed. Deterministic: paths are emitted in registration
 * order and the doc string is serialized verbatim.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { toolManifest } from '@huriro/agent-tools'
import postgres from 'postgres'
import { createApp } from '../api/app'
import { InProcessPubSub } from '../realtime/pubsub'

const HERE = dirname(fileURLToPath(import.meta.url))
const SERVER = resolve(HERE, '..', '..')
const REPO = resolve(SERVER, '..', '..')
const API_DIR = resolve(REPO, 'docs', 'api')

const LLMS_TXT = `Huriro — a secure, self-hostable, modular workspace platform.

Base URL: <instance>/api/v1 (REST) · <instance>/mcp (Model Context Protocol).

Auth:
- Humans: session cookie (better-auth) + X-Huriro-Client CSRF header; tenant routes also need X-Workspace-Id.
- Agents/MCP/CLI: OAuth 2.0 bearer tokens, audience-separated — tokens minted for /mcp work ONLY on /mcp; tokens for /api/v1/agent work ONLY there. CLI uses the device authorization grant (urn:ietf:params:oauth:grant-type:device_code, client huriro-cli).
- CI/automation: workspace API keys hrk_<prefix>_<secret> (created via POST /api/v1/agents/api-keys, session + agent.manage) are REST-audience only — rejected on /mcp and on session routes.
- Discovery: /.well-known/oauth-protected-resource and /.well-known/oauth-authorization-server (S256 PKCE only, no dynamic registration).

Agent tool calls: POST /api/v1/agent/tools/<tool.name> with {arguments…}-shaped body, X-Workspace-Id (workspace UUID), optional Idempotency-Key. GET /api/v1/agent/tools returns the manifest. On /mcp the same tools are registered on a stateless Streamable-HTTP endpoint (POST only; GET/DELETE answer 405 Allow: POST; 2025-era initialize sessions are rejected). MCP tokens are user-level, accept the optional X-Huriro-Workspace hint (workspace UUID; not X-Workspace-Id), reject workspace API keys (hrk_) and cookie-authenticated requests (cookie + bearer is 400 credential_type_mismatch), and work only on /mcp (REST tokens are audience-separated and rejected there). Unauthenticated /mcp calls return 401 with WWW-Authenticate resource_metadata; discovery is served at /.well-known/oauth-protected-resource and /.well-known/oauth-authorization-server (S256 PKCE, CIMD metadata fetches refuse redirects, no dynamic registration). Agent tool rate limits and API-key failure throttles are in-process per replica for v1.

AI availability: GET /api/v1/ai/availability returns the shared member-safe projection ({available, reason?, defaultModelTier}) used by global assistant, scoped panels, and mobile. Reasons: ai_disabled, ai_provider_unconfigured, ai_credits_exhausted, ai_unavailable.

Markdown representations: GET /api/v1/tasks/<id-or-key>.md and /api/v1/docs/<id-or-slug>.md (agent twins under /api/v1/agent/…) return text/markdown with untrusted-content wrapping.

OpenAPI: docs/api/openapi.json (generated; do not edit by hand). CLI reference: docs/api/cli.md (generated).
`

function asRecord(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {}
}

/** Deterministic example value from a TypeBox/JSON Schema subset. */
function exampleFromSchema(input: unknown): unknown {
	const schema = asRecord(input)
	if ('const' in schema) return schema['const']
	const enumValues = schema['enum']
	if (Array.isArray(enumValues) && enumValues.length > 0) return enumValues[0]
	const rawType = schema['type']
	const type = typeof rawType === 'string' ? rawType : Array.isArray(rawType) ? rawType[0] : undefined
	if (type === 'object' || schema['properties']) {
		const out: Record<string, unknown> = {}
		const properties = asRecord(schema['properties'])
		const required = new Set(
			Array.isArray(schema['required'])
				? schema['required'].filter((k): k is string => typeof k === 'string')
				: []
		)
		for (const [key, child] of Object.entries(properties)) {
			if (required.size > 0 && !required.has(key) && Object.keys(out).length >= 4) continue
			out[key] = exampleFromSchema(child)
		}
		return out
	}
	if (type === 'array') return [exampleFromSchema(schema['items'] ?? { type: 'string' })]
	if (type === 'integer' || type === 'number') {
		return typeof schema['minimum'] === 'number' ? schema['minimum'] : 1
	}
	if (type === 'boolean') return true
	if (type === 'null') return null
	if (typeof schema['format'] === 'string') {
		switch (schema['format']) {
			case 'uuid':
				return '0190a0b1-0000-7000-8000-000000000001'
			case 'date-time':
				return '2026-01-01T12:00:00Z'
			case 'email':
				return 'agent@example.com'
			case 'uri':
				return 'https://example.com/huriro'
		}
	}
	return 'example'
}

interface OpenApiDoc {
	paths?: Record<string, Record<string, Record<string, unknown>>>
	components?: Record<string, unknown>
	[key: string]: unknown
}

const PROBLEM_DETAILS_SCHEMA = {
	type: 'object',
	description:
		'RFC 9457 problem+json extended with stable machine `code` and `requestId` (branch on `code`, never `title`).',
	required: ['type', 'title', 'status', 'code', 'requestId'],
	properties: {
		type: { type: 'string', format: 'uri' },
		title: { type: 'string' },
		status: { type: 'integer', minimum: 400, maximum: 599 },
		code: { type: 'string' },
		detail: { type: 'string' },
		instance: { type: 'string' },
		requestId: { type: 'string' }
	},
	additionalProperties: true
} as const

const PROBLEM_EXAMPLES: Record<string, Record<string, unknown>> = {
	'400': {
		type: 'https://docs.huriro.xyz/errors/validation_failed',
		title: 'Malformed request body',
		status: 400,
		code: 'validation_failed',
		instance: '/api/v1/agent/tools/tasks.get',
		requestId: 'req_0190a0b1-0000-7000-8000-0000000000aa'
	},
	'401': {
		type: 'https://docs.huriro.xyz/errors/unauthorized',
		title: 'Authentication required',
		status: 401,
		code: 'unauthorized',
		instance: '/api/v1/agent/tools/tasks.get',
		requestId: 'req_0190a0b1-0000-7000-8000-0000000000aa'
	},
	'403': {
		type: 'https://docs.huriro.xyz/errors/insufficient_scope',
		title: 'Missing required scope',
		status: 403,
		code: 'insufficient_scope',
		instance: '/api/v1/agent/tools/tasks.get',
		requestId: 'req_0190a0b1-0000-7000-8000-0000000000aa'
	},
	'404': {
		type: 'https://docs.huriro.xyz/errors/not_found',
		title: 'Task not found',
		status: 404,
		code: 'not_found',
		instance: '/api/v1/agent/tools/tasks.get',
		requestId: 'req_0190a0b1-0000-7000-8000-0000000000aa'
	},
	'422': {
		type: 'https://docs.huriro.xyz/errors/validation_failed',
		title: 'Request failed validation',
		status: 422,
		code: 'validation_failed',
		detail: '$.task: expected string',
		instance: '/api/v1/agent/tools/tasks.get',
		requestId: 'req_0190a0b1-0000-7000-8000-0000000000aa'
	},
	'429': {
		type: 'https://docs.huriro.xyz/errors/rate_limited',
		title: 'Too many requests',
		status: 429,
		code: 'rate_limited',
		detail: 'API rate limit exceeded; retry after the window resets.',
		instance: '/api/v1/agent/tools/tasks.get',
		requestId: 'req_0190a0b1-0000-7000-8000-0000000000aa'
	}
}

function problemResponse(status: string): Record<string, unknown> {
	const example = PROBLEM_EXAMPLES[status] ?? PROBLEM_EXAMPLES['422']
	return {
		description: `RFC 9457 problem+json error response (${status})`,
		content: {
			'application/problem+json': {
				schema: { $ref: '#/components/schemas/ProblemDetails' },
				example
			}
		}
	}
}

/**
 * P2-6: enrich the generated OpenAPI document with contract examples —
 * agent tool results + approval states, problem+json error bodies, and the
 * idempotency replay contract — without hand-editing `openapi.json`.
 */
function augmentOpenApiExamples(
	doc: OpenApiDoc,
	tools: readonly { name: string; title?: string; input: unknown; output: unknown; kind: string }[]
): void {
	doc.components = {
		...(doc.components ?? {}),
		schemas: {
			...(asRecord(doc.components?.['schemas']) as Record<string, unknown>),
			ProblemDetails: PROBLEM_DETAILS_SCHEMA
		}
	}
	doc['x-problem-details'] = {
		mediaType: 'application/problem+json',
		schema: '#/components/schemas/ProblemDetails',
		examples: PROBLEM_EXAMPLES,
		note: 'Every non-2xx API response uses RFC 9457 problem+json with a stable machine `code` and `requestId`; branch on `code`, never on `title`.'
	}
	const paths = doc.paths ?? {}
	const makeUuid = (n: number) => `0190a0b1-0000-7000-8000-${String(n).padStart(12, '0')}`

	for (const tool of tools) {
		const path = `/api/v1/agent/tools/${tool.name}`
		const op = asRecord(paths[path]?.['post'])
		if (Object.keys(op).length === 0) continue
		const responses = asRecord(op['responses'])
		for (const status of ['400', '401', '403', '404', '422', '429'] as const) {
			responses[status] = problemResponse(status)
		}
		const okResponse = asRecord(responses['200'])
		const okContent = asRecord(okResponse['content'])
		const okJson = asRecord(okContent['application/json'])
		responses['200'] = {
			description: 'Tool result, approval handle, or confirmation challenge',
			content: {
				'application/json': {
					...(okJson['schema'] ? { schema: okJson['schema'] } : {}),
					examples: {
						tool_result: {
							summary: 'Executed tool result',
							value: {
								data: exampleFromSchema(tool.output),
								markdown: `### ${tool.title ?? tool.name}\\n\\nResult rendered as sanitized Markdown.`,
								trust: 'trusted',
								nextCursor: null,
								undoId: makeUuid(42)
							}
						},
						approval_required: {
							summary: 'R2 write parked for human approval',
							value: {
								status: 'approval_required',
								approvalId: makeUuid(43),
								approveUrl: `https://app.huriro.xyz/approvals/${makeUuid(43)}`,
								expiresAt: '2026-01-01T12:15:00Z'
							}
						},
						needs_confirmation: {
							summary: 'MCP elicitation challenge (signed state)',
							value: {
								status: 'needs_confirmation',
								previewMd: `### ${tool.title ?? tool.name}\\n\\nRun this write?`,
								requestState: 'signed-request-state'
							}
						}
					}
				}
			}
		}
		const requestBody = asRecord(op['requestBody'])
		const requestContent = asRecord(requestBody['content'])
		const jsonBody = asRecord(requestContent['application/json'])
		if (Object.keys(jsonBody).length > 0) jsonBody['example'] = exampleFromSchema(tool.input)
		op['x-idempotency'] = {
			header: 'Idempotency-Key',
			appliesTo:
				tool.kind === 'write' ? 'writes (recommended)' : 'safe to send; reads are naturally idempotent',
			replayBehavior:
				'Same key + same arguments within the retention window returns the original HTTP response without re-executing the tool; same key + different arguments returns 409 idempotency_conflict.',
			example: {
				request: {
					headers: { 'Idempotency-Key': '8f4b2c1e-0000-7000-8000-000000000001' },
					body: exampleFromSchema(tool.input)
				},
				replayResponse:
					'Identical JSON body and status as the first call; no duplicate write or new audit row.'
			}
		}
	}

	const approvalDecision = asRecord(paths['/api/v1/approvals/{id}/decide']?.['post'])
	if (Object.keys(approvalDecision).length > 0) {
		const decisionResponses = asRecord(approvalDecision['responses'])
		approvalDecision['responses'] = decisionResponses
		for (const status of ['400', '401', '403', '404', '409', '422'] as const) {
			decisionResponses[status] = problemResponse(status)
		}
		decisionResponses['200'] = {
			description: 'Decision recorded; approve returns the terminal execution outcome',
			content: {
				'application/json': {
					examples: {
						executed: {
							summary: 'Approved and executed successfully',
							value: {
								data: {
									status: 'executed',
									executionResult: {
										data: { taskId: makeUuid(51) },
										markdown: '### Task updated'
									}
								}
							}
						},
						failed: {
							summary: 'Approved but handler execution failed (savepoint rolled back)',
							value: { data: { status: 'failed', executionResult: 'tool_timeout' } }
						},
						denied: {
							summary: 'Denied by approver',
							value: { data: { status: 'denied' } }
						},
						idempotent: {
							summary: 'Repeated decision returns the current terminal state',
							value: { data: { status: 'executed', executionResult: { data: {}, markdown: 'ok' } } }
						}
					}
				}
			}
		}
		const decisionBody = asRecord(
			asRecord(asRecord(approvalDecision['requestBody'])['content'])['application/json']
		)
		if (Object.keys(decisionBody).length > 0) {
			decisionBody['example'] = { decision: 'approve', reason: 'Verified against the task description' }
		}
	}

	const approvalDetail = asRecord(paths['/api/v1/approvals/{id}']?.['get'])
	if (Object.keys(approvalDetail).length > 0) {
		const detailResponses = asRecord(approvalDetail['responses'])
		approvalDetail['responses'] = detailResponses
		for (const status of ['401', '403', '404'] as const) {
			detailResponses[status] = problemResponse(status)
		}
		const baseApproval = {
			id: makeUuid(43),
			workspaceId: makeUuid(1),
			agentId: makeUuid(2),
			agentName: 'Release Agent',
			ownerUserId: makeUuid(3),
			tool: 'tasks.bulk_update',
			argsHash: '3f5c0f5f8c3b5c8e9a0d2c5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a',
			tokenScopes: ['tasks.write'],
			previewMd: '### Bulk update tasks\\n\\n```json\\n{ "tasks": ["ENG-1"] }\\n```',
			tier: 'R2',
			status: 'pending',
			decidedBy: null,
			decidedAt: null,
			decisionReason: null,
			expiresAt: '2026-01-01T12:15:00Z',
			errorCode: null,
			createdAt: '2026-01-01T12:00:00Z'
		}
		detailResponses['200'] = {
			description: 'Approval state',
			content: {
				'application/json': {
					examples: {
						pending: { summary: 'Pending approval', value: { data: baseApproval } },
						failed: {
							summary: 'Execution interrupted/failed (never re-executed blindly)',
							value: {
								data: {
									...baseApproval,
									status: 'failed',
									decidedBy: makeUuid(4),
									decidedAt: '2026-01-01T12:01:00Z',
									decisionReason: 'Approved',
									errorCode: 'execution_interrupted'
								}
							}
						}
					}
				}
			}
		}
	}

	const approvalsList = asRecord(paths['/api/v1/approvals']?.['get'])
	if (Object.keys(approvalsList).length > 0) {
		const listResponses = asRecord(approvalsList['responses'])
		approvalsList['responses'] = listResponses
		for (const status of ['401', '403'] as const) listResponses[status] = problemResponse(status)
		listResponses['200'] = {
			description: 'Approval queue page',
			content: {
				'application/json': {
					example: { data: [], nextCursor: null, hasMore: false }
				}
			}
		}
	}
}

/** Build every generated artifact (openapi.json, reference.md, llms.txt,
 * llms-txt.gen.ts) keyed by target path — shared by `gen`, `gen:check`, and
 * the snapshot contract test. */
export async function buildArtifacts(): Promise<[string, string][]> {
	const sql = postgres('postgres://127.0.0.1:1/genapi', { max: 0 })
	const app = createApp({
		sql,
		migrationsDir: resolve(REPO, 'packages', 'db', 'migrations'),
		mode: 'selfhost',
		auth: null,
		pubsub: new InProcessPubSub(),
		allowedOrigins: ['https://app.example'],
		rootSecret: 'g'.repeat(48)
	})
	const res = await app.handle(new Request('http://localhost/openapi/json'))
	if (!res.ok) throw new Error(`openapi doc generation failed: ${res.status}`)
	const doc = (await res.json()) as OpenApiDoc

	// reference.md — generated table from the registry; never hand-edited.
	const tools = toolManifest() as readonly {
		name: string
		title?: string
		scope: string
		tier: string
		kind: string
		description: string
		input: unknown
		output: unknown
	}[]
	augmentOpenApiExamples(doc, tools)
	// Registry ↔ OpenAPI contract: every tool must have exactly one POST
	// operation at /api/v1/agent/tools/<name> with its derived operationId.
	for (const tool of tools) {
		const expectedPath = `/api/v1/agent/tools/${tool.name}`
		const matchingPaths = Object.keys(doc.paths ?? {}).filter(
			(path) => path === expectedPath || path.toLowerCase() === expectedPath.toLowerCase()
		)
		if (matchingPaths.length !== 1) {
			throw new Error(
				`OpenAPI contract violation: tool ${tool.name} expected exactly one path ${expectedPath}, found ${matchingPaths.length}`
			)
		}
		const matchedPath = matchingPaths[0]
		if (!matchedPath) throw new Error(`OpenAPI contract violation: tool ${tool.name} path missing`)
		const operations = doc.paths?.[matchedPath] ?? {}
		const post = operations['post'] as { operationId?: string } | undefined
		if (!post) {
			throw new Error(`OpenAPI contract violation: tool ${tool.name} is missing POST ${expectedPath}`)
		}
		const expectedOperationId = tool.name.replaceAll('.', '_')
		if (post.operationId !== expectedOperationId) {
			throw new Error(
				`OpenAPI contract violation: tool ${tool.name} operationId ${post.operationId ?? '(missing)'} != ${expectedOperationId}`
			)
		}
	}

	const openapi = `${JSON.stringify(doc, null, '\t')}\n`
	const toolRows = tools
		.map(
			(t) =>
				`| \`${t.name}\` | ${t.scope} | ${t.tier} | ${t.kind} | ${t.title ?? ''} — ${t.description.split('\n')[0]} |`
		)
		.join('\n')
	const pathRows = Object.keys(doc.paths ?? {})
		.sort()
		.map((p) => `- \`${p}\``)
		.join('\n')
	const reference = `# Huriro API reference (generated — do not edit)

OpenAPI document: \`docs/api/openapi.json\`. Auth and conventions: \`docs/api/llms.txt\`.

## Paths

${pathRows}

## Agent tools

| Tool | Scope | Tier | Kind | Description |
| ---- | ----- | ---- | ---- | ----------- |
${toolRows}
`
	// Emit in biome's format (single-quoted, wrapped) so `lint` stays green.
	const escaped = LLMS_TXT.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')
	const genTs = `// GENERATED by src/cli/genapi.ts — do not edit (gen:check enforces).
export const LLMS_TXT =
	'${escaped}'
`

	const outputs: [string, string][] = [
		[resolve(API_DIR, 'openapi.json'), openapi],
		[resolve(API_DIR, 'reference.md'), reference],
		[resolve(API_DIR, 'llms.txt'), LLMS_TXT],
		[resolve(SERVER, 'src', 'api', 'llms-txt.gen.ts'), genTs]
	]
	await sql.end({ timeout: 1 }).catch(() => {})
	return outputs
}

export async function genapi(args: string[]): Promise<void> {
	const check = args.includes('--check')
	const outputs = await buildArtifacts()

	let stale = false
	for (const [file, content] of outputs) {
		if (check) {
			let existing = ''
			try {
				existing = readFileSync(file, 'utf8')
			} catch {
				existing = ''
			}
			if (existing !== content) {
				console.error(`${file} is stale — run \`bun run --cwd apps/server gen\``)
				stale = true
			}
		} else {
			mkdirSync(dirname(file), { recursive: true })
			writeFileSync(file, content)
		}
	}
	if (stale) process.exit(1)
}

// Direct invocation: `bun src/cli/genapi.ts [--check]`
if (import.meta.main) await genapi(Bun.argv.slice(2))
