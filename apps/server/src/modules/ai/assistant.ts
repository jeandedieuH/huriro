/**
 * AI Assistant v2 (§7.3): Workspace Assistant panel threads + SSE streaming,
 * permission-filtered citations, R1/R2 tool execution via the `agents` dispatcher,
 * and cross-pillar contextual AI actions.
 */
import { TOOLS } from '@huriro/agent-tools'
import type {
	AiAssistantChatRequest,
	AiAssistantChatResponse,
	AiAssistantCitationDto,
	AiAssistantMessageDto,
	AiAssistantThreadDetailResponse,
	AiAssistantThreadDto,
	AiAssistantToolTraceDto,
	AiContextualActionRequest,
	AiContextualActionResponse,
	SearchHitDto
} from '@huriro/contracts'
import { type Queryable, type Sql, withWorkspace } from '@huriro/db'
import { type ActorContext, type FilterExpr, validateFilter } from '@huriro/domain'
import { HttpError } from '../../api/error'
import { ensureBuiltinAssistantPrincipal, type InvokeResult, invokeTool, resolveAgentActor } from '../agents'
import { dryRunAutomationRuleInTx, listAutomationRules, requireAutomationPermission } from '../automations'
import { listMessages, listThread } from '../chat'
import { type CollabDirectBridge, exportDocPageMarkdown, getDocPageDetail, listDocVersions } from '../docs'
import { getConversationTimeline } from '../mail'
import type { MeetingsModuleConfig } from '../meetings'
import { searchWorkspace } from '../search'
import { getTaskDetail, getTriageSuggestions } from '../tasks'
import { chat, chatStream, type GatewayDeps } from './gateway'
import { requirePerm } from './policy'
import { type AssistantToolObservation, contextualActionPrompt, workspaceAssistantPrompt } from './prompts'
import { assistMail, requireAiReady } from './service'

const TOOL_CALL_OPEN = '<tool_call>'
const TOOL_CALL_CLOSE = '</tool_call>'
const TOOL_CALL_RE = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g

/** Token-budgeted assistant history selection (≈4 chars per token). */
export const ASSISTANT_HISTORY_MAX_MESSAGES = 20
export const ASSISTANT_HISTORY_CHAR_BUDGET = 12_000
export const ASSISTANT_HISTORY_MESSAGE_CHAR_CAP = 1_200
export const ASSISTANT_MAX_TOOL_ROUNDS = 4
const CONVERSATION_UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

export function formatCurrentDateInTimezone(now: Date, rawTz: string | null | undefined): string {
	const requested = rawTz?.trim() || 'UTC'
	let timeZone = 'UTC'
	let parts: Intl.DateTimeFormatPart[]
	try {
		parts = new Intl.DateTimeFormat('en-US', {
			timeZone: requested,
			weekday: 'long',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).formatToParts(now)
		timeZone = requested
	} catch {
		parts = new Intl.DateTimeFormat('en-US', {
			timeZone: 'UTC',
			weekday: 'long',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).formatToParts(now)
	}
	const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ''
	return `${get('weekday')}, ${get('year')}-${get('month')}-${get('day')} (${timeZone})`
}

function stripMarkdownToSummary(raw: string, maxLen = 200): string {
	const cleaned = raw
		.replace(/^---[\s\S]*?---\s*/, '')
		.replace(/````untrusted\s*\n(?:UNTRUSTED CONTENT[^\n]*\n)?/g, '')
		.replace(/````/g, '')
		.replace(/^#{1,6}\s+/gm, '')
		.replace(/(\*\*|__)/g, '')
		.replace(/\s+/g, ' ')
		.trim()
	if (cleaned.length <= maxLen) return cleaned
	return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`
}

export function summarizeToolResult(toolName: string, res: InvokeResult): string {
	if (res.status === 'approval_required') {
		return `Approval required for ${toolName}`
	}
	if (res.status === 'needs_confirmation') {
		return stripMarkdownToSummary(res.previewMd, 200) || `Confirmation required for ${toolName}`
	}
	const data = res.data
	if (data && typeof data === 'object' && !Array.isArray(data)) {
		const record = data as Record<string, unknown>
		if (toolName === 'workspace.describe') {
			const projects = Array.isArray(record['projects']) ? record['projects'] : null
			const members = Array.isArray(record['members']) ? record['members'] : null
			if (projects) {
				const projectLabel = `${projects.length} project${projects.length === 1 ? '' : 's'}`
				const memberLabel = members ? `, ${members.length} member${members.length === 1 ? '' : 's'}` : ''
				return `Loaded workspace (${projectLabel}${memberLabel})`
			}
		}
		if (toolName === 'tasks.search' || toolName === 'tasks.my_queue') {
			const items = Array.isArray(record['data']) ? record['data'] : null
			if (items) {
				return items.length === 0
					? 'No matching tasks'
					: `Found ${items.length} task${items.length === 1 ? '' : 's'}`
			}
		}
		const list = Array.isArray(record['data'])
			? record['data']
			: Array.isArray(record['rows'])
				? record['rows']
				: null
		if (list) {
			return list.length === 0
				? 'No results found'
				: `Found ${list.length} result${list.length === 1 ? '' : 's'}`
		}
	}
	return stripMarkdownToSummary(res.markdown, 200) || `Executed ${toolName}`
}

function canonicalJsonValue(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value)
	if (Array.isArray(value)) return `[${value.map(canonicalJsonValue).join(',')}]`
	const obj = value as Record<string, unknown>
	return `{${Object.keys(obj)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${canonicalJsonValue(obj[k])}`)
		.join(',')}}`
}

export interface AssistantToolLoopResult {
	readonly finalText: string
	readonly model: string
	readonly toolTraces: readonly AiAssistantToolTraceDto[]
}

export async function runAssistantToolLoop(args: {
	readonly maxRounds?: number | undefined
	readonly allowTools: boolean
	readonly availableToolNames: readonly string[]
	readonly promptBase: {
		readonly message: string
		readonly history: readonly AssistantHistoryTurn[]
		readonly citations: readonly AiAssistantCitationDto[]
		readonly currentDate?: string | undefined
		readonly currentUser?:
			| {
					readonly id: string
					readonly displayName?: string | null
					readonly email?: string | null
			  }
			| undefined
	}
	readonly callModel: (call: {
		readonly prompt: { readonly system: string; readonly user: string }
		readonly onDelta?: (delta: string) => void
	}) => Promise<{ readonly text: string; readonly model: string }>
	readonly executeTool: (intent: ParsedToolCallIntent) => Promise<{
		readonly trace: AiAssistantToolTraceDto
		readonly observation: AssistantToolObservation
	}>
	readonly onEvent?: (event: string, data: unknown) => void
	readonly signal?: AbortSignal | undefined
}): Promise<AssistantToolLoopResult> {
	const maxRounds = Math.max(1, args.maxRounds ?? ASSISTANT_MAX_TOOL_ROUNDS)
	const executedCallKeys = new Set<string>()
	const observations: AssistantToolObservation[] = []
	const toolTraces: AiAssistantToolTraceDto[] = []
	let forceSynthesis = false
	let streamedVisible = false
	let finalCleanText = ''
	let lastRawText = ''
	let lastModel = ''

	for (let round = 0; round < maxRounds; round++) {
		throwIfAssistantCancelled(args.signal)
		const allowToolsThisRound = args.allowTools && !forceSynthesis && round < maxRounds - 1
		if (round > 0 && streamedVisible) {
			args.onEvent?.('reset', {})
			streamedVisible = false
		}
		const prompt = workspaceAssistantPrompt({
			...args.promptBase,
			allowTools: allowToolsThisRound,
			availableTools: allowToolsThisRound ? args.availableToolNames : [],
			...(observations.length > 0 ? { toolObservations: observations } : {})
		})
		const streamRedactor = args.onEvent ? createToolCallStreamRedactor() : null
		const llmRes = await args.callModel({
			prompt,
			...(streamRedactor
				? {
						onDelta: (delta: string) => {
							const visible = streamRedactor.push(delta)
							if (visible) {
								streamedVisible = true
								args.onEvent?.('delta', { text: visible })
							}
						}
					}
				: {})
		})
		if (streamRedactor) {
			const tail = streamRedactor.flush()
			if (tail) {
				streamedVisible = true
				args.onEvent?.('delta', { text: tail })
			}
		}
		throwIfAssistantCancelled(args.signal)

		lastRawText = llmRes.text
		lastModel = llmRes.model
		const parsed = parseToolCallIntents(llmRes.text)
		if (!allowToolsThisRound) {
			finalCleanText = parsed.cleanText
			break
		}

		for (const rejection of parsed.rejected) {
			const trace: AiAssistantToolTraceDto = {
				tool: rejection.tool ?? 'tool_call',
				tier: 'R0',
				status: 'denied',
				summary: `Rejected tool call (${rejection.reason})`,
				errorCode: rejection.reason
			}
			toolTraces.push(trace)
			args.onEvent?.('tool_call', trace)
			observations.push({
				tool: rejection.tool ?? 'tool_call',
				input: {},
				status: 'denied',
				output: `Tool call rejected (${rejection.reason}). Check tool name and JSON input schema.`
			})
		}

		if (parsed.intents.length === 0) {
			if (parsed.rejected.length > 0 && !parsed.cleanText) continue
			finalCleanText = parsed.cleanText
			break
		}

		const freshIntents = parsed.intents.filter((intent) => {
			const key = `${intent.tool}:${canonicalJsonValue(intent.input)}`
			return !executedCallKeys.has(key)
		})
		if (freshIntents.length === 0) {
			if (parsed.cleanText) {
				finalCleanText = parsed.cleanText
				break
			}
			forceSynthesis = true
			continue
		}

		const roundTraces: AiAssistantToolTraceDto[] = []
		for (const intent of freshIntents) {
			throwIfAssistantCancelled(args.signal)
			const key = `${intent.tool}:${canonicalJsonValue(intent.input)}`
			const result = await args.executeTool(intent)
			executedCallKeys.add(key)
			roundTraces.push(result.trace)
			toolTraces.push(result.trace)
			args.onEvent?.('tool_call', result.trace)
			observations.push(result.observation)
		}

		if (roundTraces.length > 0 && roundTraces.every((trace) => trace.status === 'approval_required')) {
			if (parsed.cleanText) {
				finalCleanText = parsed.cleanText
				break
			}
			forceSynthesis = true
		}
	}

	const finalText =
		finalCleanText ||
		(toolTraces.length > 0 ? toolTraces.map((t) => `${t.tool}: ${t.summary}`).join('\n') : lastRawText)
	return { finalText, model: lastModel, toolTraces }
}

export interface AssistantHistoryTurn {
	readonly role: string
	readonly content: string
}

/**
 * Select recent conversation turns within a bounded token budget. `rowsDesc`
 * is newest-first (the DB order); the result is chronological for prompts.
 * The newest turn is always kept, even if it alone exceeds the budget.
 */
export function selectAssistantHistory(
	rowsDesc: readonly AssistantHistoryTurn[],
	opts?: {
		readonly maxMessages?: number | undefined
		readonly charBudget?: number | undefined
		readonly messageCharCap?: number | undefined
	}
): AssistantHistoryTurn[] {
	const maxMessages = Math.max(1, opts?.maxMessages ?? ASSISTANT_HISTORY_MAX_MESSAGES)
	const charBudget = Math.max(1, opts?.charBudget ?? ASSISTANT_HISTORY_CHAR_BUDGET)
	const messageCharCap = Math.max(1, opts?.messageCharCap ?? ASSISTANT_HISTORY_MESSAGE_CHAR_CAP)
	const selected: AssistantHistoryTurn[] = []
	let usedChars = 0
	for (const row of rowsDesc) {
		if (selected.length >= maxMessages) break
		const content = row.content.slice(0, messageCharCap)
		const cost = content.length
		if (selected.length > 0 && usedChars + cost > charBudget) break
		selected.push({ role: row.role, content })
		usedChars += cost
	}
	return selected.reverse()
}

function conversationIdFromDeepLink(deepLink: string): string | null {
	try {
		const url = new URL(deepLink, 'https://huriro.local')
		const raw = url.searchParams.get('conversation') ?? ''
		return CONVERSATION_UUID_RE.exec(raw)?.[0] ?? null
	} catch {
		return null
	}
}

/**
 * Map a permission-filtered workspace search hit to an assistant citation.
 * Unsupported hit shapes (projects, comments) are dropped rather than guessed.
 * Mail-message hits cite the parent conversation, not the message row.
 */
export function searchHitToCitation(hit: SearchHitDto): AiAssistantCitationDto | null {
	switch (hit.entityType) {
		case 'task':
			return {
				entityType: 'task',
				entityId: hit.entityId,
				label: hit.title,
				snippet: hit.snippet,
				deepLink: hit.deepLink
			}
		case 'doc_page':
			return {
				entityType: 'doc_page',
				entityId: hit.entityId,
				label: hit.title,
				snippet: hit.snippet,
				deepLink: hit.deepLink
			}
		case 'message':
			return {
				entityType: 'chat_message',
				entityId: hit.entityId,
				label: hit.title,
				snippet: hit.snippet,
				deepLink: hit.deepLink
			}
		case 'mail_message':
			return {
				entityType: 'mail_conversation',
				entityId: conversationIdFromDeepLink(hit.deepLink) ?? hit.entityId,
				label: hit.title,
				snippet: hit.snippet,
				deepLink: hit.deepLink
			}
		default:
			return null
	}
}

export interface ToolCallStreamRedactor {
	/** Feed one model text delta and get only text safe to render publicly. */
	push(delta: string): string
	/** Drop any unterminated tool block at end of stream, return any literal tail. */
	flush(): string
}

/**
 * Streaming guard for prompt-based tool markup: holds back `<tool_call>` open/
 * close boundaries and their JSON bodies so users never see raw or partial tool
 * protocol text mid-generation.
 */
export function createToolCallStreamRedactor(): ToolCallStreamRedactor {
	let buffer = ''
	let inBlock = false
	return {
		push(delta: string): string {
			buffer += delta
			let out = ''
			for (;;) {
				if (inBlock) {
					const close = buffer.indexOf(TOOL_CALL_CLOSE)
					if (close < 0) return out
					buffer = buffer.slice(close + TOOL_CALL_CLOSE.length)
					inBlock = false
					continue
				}
				const open = buffer.indexOf(TOOL_CALL_OPEN)
				if (open >= 0) {
					out += buffer.slice(0, open)
					buffer = buffer.slice(open + TOOL_CALL_OPEN.length)
					inBlock = true
					continue
				}
				let hold = 0
				for (let len = Math.min(buffer.length, TOOL_CALL_OPEN.length - 1); len >= 1; len--) {
					if (TOOL_CALL_OPEN.startsWith(buffer.slice(buffer.length - len))) {
						hold = len
						break
					}
				}
				const emitLen = buffer.length - hold
				out += buffer.slice(0, emitLen)
				buffer = buffer.slice(emitLen)
				return out
			}
		},
		flush(): string {
			if (inBlock) {
				buffer = ''
				return ''
			}
			const tail = buffer
			buffer = ''
			return tail
		}
	}
}

function throwIfAssistantCancelled(signal: AbortSignal | undefined): void {
	if (signal?.aborted) {
		throw new HttpError(408, 'tool_cancelled', 'Request was cancelled')
	}
}

export interface ParsedToolCallIntent {
	readonly tool: string
	readonly input: Record<string, unknown>
}

export interface ParsedToolCallRejection {
	readonly reason: 'malformed_json' | 'unknown_tool' | 'invalid_input' | 'limit_exceeded'
	readonly tool?: string
}

export function parseToolCallIntents(rawText: string): {
	readonly cleanText: string
	readonly intents: readonly ParsedToolCallIntent[]
	readonly rejected: readonly ParsedToolCallRejection[]
} {
	const intents: ParsedToolCallIntent[] = []
	const rejected: ParsedToolCallRejection[] = []
	const cleaned = rawText
		.replace(TOOL_CALL_RE, (_m, jsonText: string) => {
			if (intents.length >= 3) {
				rejected.push({ reason: 'limit_exceeded' })
				return ''
			}
			let parsed: { tool?: unknown; input?: unknown }
			try {
				parsed = JSON.parse(jsonText) as { tool?: unknown; input?: unknown }
			} catch {
				rejected.push({ reason: 'malformed_json' })
				return ''
			}
			const tool = typeof parsed.tool === 'string' ? parsed.tool : undefined
			if (!tool || !TOOLS.has(tool)) {
				rejected.push({ reason: 'unknown_tool', ...(tool ? { tool } : {}) })
				return ''
			}
			if (!parsed.input || typeof parsed.input !== 'object' || Array.isArray(parsed.input)) {
				rejected.push({ reason: 'invalid_input', tool })
				return ''
			}
			intents.push({
				tool,
				input: parsed.input as Record<string, unknown>
			})
			return ''
		})
		.trim()
	let cleanText = cleaned
	const unclosed = cleanText.indexOf(TOOL_CALL_OPEN)
	if (unclosed >= 0) {
		rejected.push({ reason: 'malformed_json' })
		cleanText = cleanText.slice(0, unclosed).trim()
	}
	return { cleanText, intents, rejected }
}

function mapThread(r: Record<string, unknown>): AiAssistantThreadDto {
	return {
		id: String(r['id']),
		workspaceId: String(r['workspace_id']),
		title: String(r['title']),
		contextType: r['context_type'] ? String(r['context_type']) : null,
		contextId: r['context_id'] ? String(r['context_id']) : null,
		createdAt: r['created_at'] instanceof Date ? r['created_at'].toISOString() : String(r['created_at']),
		updatedAt: r['updated_at'] instanceof Date ? r['updated_at'].toISOString() : String(r['updated_at'])
	}
}

function mapMessage(r: Record<string, unknown>): AiAssistantMessageDto {
	return {
		id: String(r['id']),
		threadId: String(r['thread_id']),
		role: r['role'] === 'user' ? 'user' : 'assistant',
		content: String(r['content']),
		citations: Array.isArray(r['citations']) ? (r['citations'] as AiAssistantCitationDto[]) : [],
		toolCalls: Array.isArray(r['tool_calls']) ? (r['tool_calls'] as AiAssistantToolTraceDto[]) : [],
		model: r['model'] ? String(r['model']) : null,
		createdAt: r['created_at'] instanceof Date ? r['created_at'].toISOString() : String(r['created_at'])
	}
}

export async function listAssistantThreads(
	tx: Queryable,
	actor: ActorContext
): Promise<AiAssistantThreadDto[]> {
	requirePerm(actor, 'ai.use')
	const rows = (await tx`
		SELECT * FROM ai_assistant_threads
		WHERE workspace_id = ${actor.workspaceId} AND user_id = ${actor.userId}
		ORDER BY updated_at DESC
		LIMIT 50
	`) as Record<string, unknown>[]
	return rows.map(mapThread)
}

export async function getAssistantThreadDetail(
	tx: Queryable,
	actor: ActorContext,
	threadId: string
): Promise<AiAssistantThreadDetailResponse> {
	requirePerm(actor, 'ai.use')
	const [threadRow] = (await tx`
		SELECT * FROM ai_assistant_threads
		WHERE workspace_id = ${actor.workspaceId} AND id = ${threadId} AND user_id = ${actor.userId}
		LIMIT 1
	`) as Record<string, unknown>[]
	if (!threadRow) throw new HttpError(404, 'not_found', 'Assistant thread not found')
	// Long threads: keep the newest 200 turns (DESC query then restore
	// chronological order) so recent context is never silently dropped.
	const messageRows = (await tx`
		SELECT * FROM ai_assistant_messages
		WHERE workspace_id = ${actor.workspaceId} AND thread_id = ${threadId}
		ORDER BY created_at DESC, id DESC
		LIMIT 200
	`) as Record<string, unknown>[]
	return {
		thread: mapThread(threadRow),
		messages: [...messageRows].reverse().map(mapMessage)
	}
}

export async function deleteAssistantThread(
	tx: Queryable,
	actor: ActorContext,
	threadId: string
): Promise<{ readonly deleted: boolean }> {
	requirePerm(actor, 'ai.use')
	const rows = await tx`
		DELETE FROM ai_assistant_threads
		WHERE workspace_id = ${actor.workspaceId} AND id = ${threadId} AND user_id = ${actor.userId}
		RETURNING id
	`
	if (rows.length === 0) throw new HttpError(404, 'not_found', 'Assistant thread not found')
	return { deleted: true }
}

/**
 * Retrieve strictly permission-filtered grounded citations for the active user.
 * Any entity the caller lacks permission/ACL to read is never returned.
 */
export async function buildAssistantContextAndCitations(
	tx: Queryable,
	actor: ActorContext,
	req: Pick<AiAssistantChatRequest, 'message' | 'contextType' | 'contextId'>
): Promise<AiAssistantCitationDto[]> {
	const citations: AiAssistantCitationDto[] = []
	const seen = new Set<string>()
	const pushCitation = (c: AiAssistantCitationDto) => {
		const key = `${c.entityType}:${c.entityId}`
		if (seen.has(key)) return
		seen.add(key)
		citations.push(c)
	}

	if (req.contextType && req.contextId) {
		try {
			if (req.contextType === 'task') {
				const d = await getTaskDetail(tx, actor, req.contextId)
				pushCitation({
					entityType: 'task',
					entityId: d.task.id,
					label: `${d.task.identifier} — ${d.task.title}`,
					snippet: d.task.descriptionText ?? d.task.title,
					deepLink: `/tasks?task=${d.task.identifier}`
				})
			} else if (req.contextType === 'doc_page') {
				const d = await getDocPageDetail(tx, actor, req.contextId)
				const md = await exportDocPageMarkdown(tx, actor, d.page.id)
				pushCitation({
					entityType: 'doc_page',
					entityId: d.page.id,
					label: d.page.title,
					snippet: md.markdown.slice(0, 800),
					deepLink: d.page.canvasChannelId
						? `/chat?channel=${d.page.canvasChannelId}&view=${d.page.pageKind === 'whiteboard' ? 'board' : 'canvas'}`
						: `/docs/${d.page.slug}`
				})
			} else if (req.contextType === 'mail_conversation') {
				const t = await getConversationTimeline(tx, actor, req.contextId)
				pushCitation({
					entityType: 'mail_conversation',
					entityId: t.conversation.id,
					label: t.conversation.subject,
					snippet: t.messages
						.slice(-3)
						.map((m) => m.bodyText ?? m.snippet)
						.join('\n')
						.slice(0, 800),
					deepLink: `/mail?conversation=${t.conversation.id}`
				})
			} else if (req.contextType === 'chat_channel') {
				const m = await listMessages(tx, actor, req.contextId, { limit: 15 })
				const firstMsg = m.data[0]
				if (firstMsg) {
					pushCitation({
						entityType: 'chat_message',
						entityId: firstMsg.id,
						label: 'Recent channel messages',
						snippet: m.data
							.map((x) => x.bodyText)
							.join('\n')
							.slice(0, 800),
						deepLink: `/chat?channel=${req.contextId}`
					})
				}
			}
		} catch {
			// Permission denial or missing entity on context hint simply omits context.
		}
	}

	const searchRes = await searchWorkspace(tx, actor, req.message, 8).catch(() => ({ hits: [] }))
	for (const hit of searchRes.hits) {
		const citation = searchHitToCitation(hit)
		if (citation) pushCitation(citation)
	}
	return citations
}

/** Only advertise tools the assistant principal's effective scopes can execute. */
export function assistantAvailableToolNames(
	allowTools: boolean,
	effectiveScopes: readonly string[]
): string[] {
	if (!allowTools) return []
	return [...TOOLS.values()]
		.filter((tool) => tool.scope === 'any' || effectiveScopes.includes(tool.scope))
		.map((tool) => tool.name)
}

export interface AssistantStreamHooks {
	readonly baseUrl: string
	readonly onEvent?: (event: string, data: unknown) => void
	readonly collabBridge?: CollabDirectBridge | undefined
	readonly meetings?: MeetingsModuleConfig | undefined
	readonly signal?: AbortSignal | undefined
}

export async function chatWithAssistant(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	body: AiAssistantChatRequest,
	hooks: AssistantStreamHooks
): Promise<AiAssistantChatResponse> {
	requirePerm(actor, 'ai.use')
	throwIfAssistantCancelled(hooks.signal)
	const { provider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)
	const allowTools = body.allowTools !== false

	const prep = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			let threadRow: Record<string, unknown> | undefined
			if (body.threadId) {
				const rows = (await tx`
					SELECT * FROM ai_assistant_threads
					WHERE workspace_id = ${actor.workspaceId} AND id = ${body.threadId} AND user_id = ${actor.userId}
					LIMIT 1
				`) as Record<string, unknown>[]
				threadRow = rows[0]
				if (!threadRow) throw new HttpError(404, 'not_found', 'Assistant thread not found')
			} else {
				const title = body.message.trim().slice(0, 80) || 'New conversation'
				const rows = (await tx`
					INSERT INTO ai_assistant_threads (workspace_id, user_id, title, context_type, context_id)
					VALUES (${actor.workspaceId}, ${actor.userId}, ${title}, ${body.contextType ?? null}, ${body.contextId ?? null})
					RETURNING *
				`) as Record<string, unknown>[]
				threadRow = rows[0]
			}
			if (!threadRow) throw new Error('failed to resolve assistant thread')
			const thread = mapThread(threadRow)

			const historyRows = (await tx`
				SELECT role, content FROM ai_assistant_messages
				WHERE workspace_id = ${actor.workspaceId} AND thread_id = ${thread.id}
				ORDER BY created_at DESC, id DESC LIMIT 40
			`) as AssistantHistoryTurn[]

			// Partial persistence policy: the user turn commits before provider
			// execution. A provider error/abort leaves only the user row (no partial
			// assistant text or cache write); the client surfaces the error to retry.
			const [userMsgRow] = (await tx`
				INSERT INTO ai_assistant_messages (workspace_id, thread_id, role, content)
				VALUES (${actor.workspaceId}, ${thread.id}, 'user', ${body.message})
				RETURNING *
			`) as Record<string, unknown>[]
			if (!userMsgRow) throw new Error('failed to persist user assistant message')

			const citations = await buildAssistantContextAndCitations(tx, actor, body)
			const principal = allowTools
				? await ensureBuiltinAssistantPrincipal(tx, actor.workspaceId, actor.userId)
				: null
			let effectiveScopes: readonly string[] = []
			if (principal) {
				const resolved = await resolveAgentActor(
					tx,
					{
						userId: actor.userId,
						clientId: 'builtin:assistant',
						principalId: principal.id,
						scopes: principal.scopeCeiling,
						tokenId: undefined,
						audience: 'rest'
					},
					actor.workspaceId
				)
				effectiveScopes = resolved.effectiveScopes
			}

			const [userRow] = (await tx`
				SELECT display_name AS "displayName", email, timezone
				FROM users
				WHERE id = ${actor.userId}
				LIMIT 1
			`) as { displayName: string | null; email: string | null; timezone: string | null }[]

			return {
				thread,
				userMessage: mapMessage(userMsgRow),
				history: selectAssistantHistory(historyRows),
				citations,
				principal,
				effectiveScopes,
				currentUser: {
					id: actor.userId,
					displayName: userRow?.displayName ?? null,
					email: userRow?.email ?? null
				},
				currentDate: formatCurrentDateInTimezone(new Date(), userRow?.timezone)
			}
		}
	)

	if (hooks.onEvent) {
		for (const c of prep.citations) hooks.onEvent('citation', c)
	}

	const availableToolNames =
		allowTools && prep.principal ? assistantAvailableToolNames(true, prep.effectiveScopes) : []
	const gatewaySignal = hooks.signal ? { signal: hooks.signal } : {}
	const requestId = actor.requestId ? { requestId: actor.requestId } : {}

	const loopResult = await runAssistantToolLoop({
		allowTools: Boolean(allowTools && prep.principal),
		availableToolNames,
		promptBase: {
			message: body.message,
			history: prep.history,
			citations: prep.citations,
			currentDate: prep.currentDate,
			currentUser: prep.currentUser
		},
		...(hooks.onEvent ? { onEvent: hooks.onEvent } : {}),
		...(hooks.signal ? { signal: hooks.signal } : {}),
		callModel: async ({ prompt, onDelta }) => {
			if (onDelta) {
				const res = await chatStream(
					deps,
					actor.workspaceId,
					actor.userId,
					provider,
					'chat',
					{
						...prompt,
						tracePrompts,
						modelTier: body.modelTier,
						defaultModelTier,
						...gatewaySignal,
						...requestId
					},
					onDelta
				)
				return { text: res.text, model: res.model }
			}
			const res = await chat(deps, actor.workspaceId, actor.userId, provider, 'chat', {
				...prompt,
				tracePrompts,
				modelTier: body.modelTier,
				defaultModelTier,
				...gatewaySignal,
				...requestId
			})
			return { text: res.text, model: res.model }
		},
		executeTool: async (intent) => {
			const principal = prep.principal
			if (!principal) {
				throw new HttpError(403, 'agent_scope_exceeded', 'Assistant tools are disabled for this turn')
			}
			const spec = TOOLS.get(intent.tool)
			try {
				const res = await invokeTool({
					sql,
					credential: {
						userId: actor.userId,
						clientId: 'builtin:assistant',
						principalId: principal.id,
						scopes: principal.scopeCeiling,
						tokenId: undefined,
						audience: 'rest'
					},
					workspaceId: actor.workspaceId,
					toolName: intent.tool,
					rawInput: intent.input,
					transport: 'rest',
					deps: {
						hasCollabBridge: Boolean(hooks.collabBridge),
						...(hooks.collabBridge ? { collabBridge: hooks.collabBridge } : {}),
						...(hooks.meetings ? { meetings: hooks.meetings } : {}),
						automations: {
							listRules: listAutomationRules,
							requirePermission: requireAutomationPermission,
							dryRunRuleInTx: dryRunAutomationRuleInTx
						}
					},
					baseUrl: hooks.baseUrl,
					...(hooks.signal ? { signal: hooks.signal } : {})
				})
				const summary = summarizeToolResult(intent.tool, res)
				const trace: AiAssistantToolTraceDto =
					res.status === 'ok'
						? {
								tool: intent.tool,
								tier: spec?.tier ?? 'R0',
								status: 'ok',
								summary,
								...(res.undoId ? { undoId: res.undoId } : {})
							}
						: res.status === 'approval_required'
							? {
									tool: intent.tool,
									tier: 'R2',
									status: 'approval_required',
									summary,
									approvalId: res.approvalId,
									approveUrl: res.approveUrl
								}
							: {
									tool: intent.tool,
									tier: 'R1',
									status: 'ok',
									summary
								}
				const observation: AssistantToolObservation =
					res.status === 'ok'
						? { tool: intent.tool, input: intent.input, status: 'ok', output: res.markdown }
						: res.status === 'approval_required'
							? {
									tool: intent.tool,
									input: intent.input,
									status: 'approval_required',
									output: `Approval required for ${intent.tool} (approvalId: ${res.approvalId}). Inform the user they can approve or deny this action in the card below.`
								}
							: { tool: intent.tool, input: intent.input, status: 'ok', output: res.previewMd }
				return { trace, observation }
			} catch (err) {
				const message = err instanceof Error ? err.message : 'Tool execution failed'
				const status: 'denied' | 'error' = err instanceof HttpError && err.status < 500 ? 'denied' : 'error'
				const trace: AiAssistantToolTraceDto = {
					tool: intent.tool,
					tier: spec?.tier ?? 'R0',
					status,
					summary: message,
					errorCode: err instanceof HttpError ? err.code : 'internal'
				}
				return {
					trace,
					observation: {
						tool: intent.tool,
						input: intent.input,
						status,
						output: `${status}: ${message}`
					}
				}
			}
		}
	})

	// Suppress late persistence if the client disconnected while tools/provider
	// ran: the user turn remains and the client retries cleanly.
	throwIfAssistantCancelled(hooks.signal)
	const saved = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			const [assistantMsgRow] = (await tx`
				INSERT INTO ai_assistant_messages (workspace_id, thread_id, role, content, citations, tool_calls, model)
				VALUES (
					${actor.workspaceId},
					${prep.thread.id},
					'assistant',
					${loopResult.finalText},
					${tx.json(prep.citations as never)},
					${tx.json(loopResult.toolTraces as never)},
					${loopResult.model}
				)
				RETURNING *
			`) as Record<string, unknown>[]
			const [updatedThreadRow] = (await tx`
				UPDATE ai_assistant_threads SET updated_at = now()
				WHERE workspace_id = ${actor.workspaceId} AND id = ${prep.thread.id}
				RETURNING *
			`) as Record<string, unknown>[]
			if (!assistantMsgRow || !updatedThreadRow) {
				throw new Error('failed to persist assistant response')
			}
			return {
				thread: mapThread(updatedThreadRow),
				userMessage: prep.userMessage,
				assistantMessage: mapMessage(assistantMsgRow)
			}
		}
	)

	hooks.onEvent?.('done', saved)
	return saved
}

/** Deterministic heuristic compiler for natural-language queries → FilterExpr AST. */
export function compileNlFilterFallback(query: string): FilterExpr {
	const q = query.toLowerCase()
	const children: FilterExpr[] = []
	if (/\b(urgent|p0)\b/.test(q)) children.push({ kind: 'pred', field: 'priority', op: 'eq', value: 4 })
	else if (/\b(high|p1)\b/.test(q)) children.push({ kind: 'pred', field: 'priority', op: 'eq', value: 3 })
	else if (/\b(medium|p2)\b/.test(q)) children.push({ kind: 'pred', field: 'priority', op: 'eq', value: 2 })
	else if (/\b(low|p3)\b/.test(q)) children.push({ kind: 'pred', field: 'priority', op: 'eq', value: 1 })

	if (/\b(open|active|in progress|started)\b/.test(q)) {
		children.push({ kind: 'pred', field: 'status_category', op: 'in', value: ['unstarted', 'started'] })
	} else if (/\b(done|completed|closed)\b/.test(q)) {
		children.push({ kind: 'pred', field: 'status_category', op: 'eq', value: 'completed' })
	} else if (/\bbacklog\b/.test(q)) {
		children.push({ kind: 'pred', field: 'status_category', op: 'eq', value: 'backlog' })
	}

	if (/\bunassigned\b/.test(q)) {
		children.push({ kind: 'pred', field: 'assignee_id', op: 'is_null' })
	}
	if (/\boverdue\b/.test(q)) {
		children.push({ kind: 'pred', field: 'due_date', op: 'lt', value: { relative: '+0d' } })
	} else if (/\bdue\s+(this\s+week|soon)\b/.test(q)) {
		children.push({ kind: 'pred', field: 'due_date', op: 'lte', value: { relative: '+7d' } })
	}

	if (children.length === 0) {
		const cleaned = query.trim().slice(0, 120)
		if (cleaned) children.push({ kind: 'pred', field: 'title', op: 'contains', value: cleaned })
	}
	return children.length === 1 && children[0] ? children[0] : { kind: 'and', args: children }
}

export async function runContextualAiAction(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	body: AiContextualActionRequest
): Promise<AiContextualActionResponse> {
	requirePerm(actor, 'ai.use')

	if (body.action === 'mail.handoff_summary' || body.action === 'mail.grounded_reply') {
		if (!body.entityId) throw new HttpError(422, 'validation_failed', 'entityId is required for mail actions')
		const res = await assistMail(sql, actor, deps, {
			conversationId: body.entityId,
			mode: body.action === 'mail.handoff_summary' ? 'summarize' : 'suggest_reply',
			instruction: body.instruction
		})
		return {
			action: body.action,
			text: res.text,
			model: res.model,
			cached: res.cached,
			citations: res.citations.map((c) => ({
				entityType: c.entityType,
				entityId: c.entityId,
				label: c.label,
				deepLink: c.entityType === 'doc_page' ? `/docs/${c.slug ?? c.entityId}` : `/tasks?task=${c.entityId}`
			}))
		}
	}

	const { provider: ctxProvider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)
	const citations: AiAssistantCitationDto[] = []
	let contextTitle: string = body.action
	let contextBody = body.query ?? body.instruction ?? ''
	let structured: Record<string, unknown> | undefined

	await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
		if (body.action === 'tasks.triage_suggest') {
			if (!body.entityId) throw new HttpError(422, 'validation_failed', 'entityId is required')
			const detail = await getTaskDetail(tx, actor, body.entityId)
			const suggestions = await getTriageSuggestions(tx, actor, body.entityId)
			contextTitle = `${detail.task.identifier}: ${detail.task.title}`
			contextBody = `${detail.task.descriptionText ?? ''}\n\nCandidate duplicates: ${suggestions.duplicates
				.map((d) => `${d.identifier} (${d.title})`)
				.join(', ')}`
			structured = suggestions as unknown as Record<string, unknown>
			citations.push({
				entityType: 'task',
				entityId: detail.task.id,
				label: `${detail.task.identifier} — ${detail.task.title}`,
				deepLink: `/tasks?task=${detail.task.identifier}`
			})
		} else if (body.action === 'tasks.nl_filter') {
			const q = body.query?.trim() || body.instruction?.trim() || ''
			if (!q) throw new HttpError(422, 'validation_failed', 'query is required for tasks.nl_filter')
			contextTitle = 'Natural language task filter'
			contextBody = q
		} else if (
			body.action === 'tasks.spec_to_subtasks' ||
			body.action === 'docs.suggest_edit' ||
			body.action === 'docs.catch_up'
		) {
			if (!body.entityId) throw new HttpError(422, 'validation_failed', 'entityId is required')
			const detail = await getDocPageDetail(tx, actor, body.entityId)
			const md = await exportDocPageMarkdown(tx, actor, detail.page.id)
			contextTitle = detail.page.title
			contextBody = md.markdown.slice(0, 12_000)
			if (body.action === 'docs.catch_up') {
				const versions = await listDocVersions(tx, actor, detail.page.id)
				contextBody += `\n\nRecent versions (${versions.length}): ${versions
					.slice(0, 5)
					.map((v) => `${v.createdAt}: ${v.label ?? v.kind}`)
					.join('; ')}`
			}
			citations.push({
				entityType: 'doc_page',
				entityId: detail.page.id,
				label: detail.page.title,
				deepLink: detail.page.canvasChannelId
					? `/chat?channel=${detail.page.canvasChannelId}&view=${detail.page.pageKind === 'whiteboard' ? 'board' : 'canvas'}`
					: `/docs/${detail.page.slug}`
			})
		} else if (body.action === 'chat.catch_up') {
			if (!body.entityId) throw new HttpError(422, 'validation_failed', 'entityId is required')
			try {
				const thread = await listThread(tx, actor, body.entityId)
				contextTitle = 'Chat thread catch-up'
				contextBody = [thread.parent, ...thread.replies].map((m) => `${m.authorId}: ${m.bodyText}`).join('\n')
			} catch {
				const msgs = await listMessages(tx, actor, body.entityId, { limit: 30 })
				contextTitle = 'Chat channel catch-up'
				contextBody = msgs.data.map((m) => `${m.authorId}: ${m.bodyText}`).join('\n')
			}
		}
	})

	const prompt = contextualActionPrompt({
		action: body.action,
		contextTitle,
		contextBody,
		instruction: body.instruction
	})

	const llm = await chat(deps, actor.workspaceId, actor.userId, ctxProvider, 'summary', {
		...prompt,
		tracePrompts,
		modelTier: body.modelTier,
		defaultModelTier,
		...(actor.requestId ? { requestId: actor.requestId } : {})
	})

	if (body.action === 'tasks.nl_filter') {
		let filterExpr = compileNlFilterFallback(body.query ?? body.instruction ?? '')
		try {
			const match = llm.text.match(/\{[\s\S]*\}/)
			if (match) {
				const parsed = JSON.parse(match[0]) as FilterExpr
				if (validateFilter(parsed).ok) filterExpr = parsed
			}
		} catch {
			// Fall back to deterministic AST compiler.
		}
		structured = { filterExpr }
	}

	return {
		action: body.action,
		text: llm.text,
		model: llm.model,
		cached: llm.cached,
		citations,
		...(structured ? { structured } : {})
	}
}
