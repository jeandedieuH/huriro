/**
 * Scoped AI action runner (metadata-only/ephemeral).
 *
 * This service never writes assistant threads, chat read state, document content,
 * mail drafts, or whiteboard ghost layers. It only reads the explicitly scoped
 * objects, calls the gateway with `retention:'ephemeral'`, validates model output,
 * and returns a typed proposal for client-side review/application.
 */
import type {
	AiScopedAvailabilityResponse,
	AiScopedBlockerItemDto,
	AiScopedRequest,
	AiScopedResponse,
	AiScopedResultDto
} from '@huriro/contracts'
import type { Sql } from '@huriro/db'
import { withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { HttpError } from '../../../api/error'
import type { CollabDirectBridge } from '../../docs'
import { loadCloudAiConfig, resolveEffectiveDefaultTier } from '../cloud-config'
import { hasActiveCloudAiAccess } from '../credits'
import { chat, chatStream, type GatewayDeps } from '../gateway'
import { requirePerm } from '../policy'
import { getAiFlags, getDefaultChatProvider } from '../repo'
import { requireAiReady } from '../service'
import { assertWhiteboardFlagEnabled } from '../whiteboard'
import { brainstormOps, clusterOps, makeProposal, shiftCreateOps, validateProposalOps } from './board'
import {
	computeDocSelectionTargetHash,
	parseBlockersOutput,
	parseBrainstormOutput,
	parseChatDigestOutput,
	parseClusterOutput,
	parseDiagramOpsOutput,
	parseDocEditOutput,
	parseMailTriageOutput,
	parseSubtasksOutput,
	parseTaskFilterOutput,
	ScopedOutputValidationError
} from './output'
import { buildScopedActionPrompt } from './prompts'
import {
	loadChatScope,
	loadDocPageScope,
	loadDocSelectionScope,
	loadMailConversationScope,
	loadMailSelectionScope,
	loadTaskListScope,
	loadTaskScope,
	loadWhiteboardScope
} from './sources'
import type { ScopedPrepared } from './types'

const TEXT_DELTA_ACTIONS = new Set<AiScopedRequest['action']>([
	'tasks.summarize',
	'mail.summarize',
	'mail.handoff',
	'mail.draft_reply',
	'docs.draft',
	'docs.answer',
	'whiteboard.summarize',
	'chat.draft_reply'
])

export interface ScopedAiHooks {
	readonly onEvent?: ((event: string, data: unknown) => void) | undefined
	readonly collabBridge?: CollabDirectBridge | undefined
	/** Aborted when the underlying HTTP client disconnects or the run is stopped. */
	readonly signal?: AbortSignal | undefined
}

function invalidAiOutput(): HttpError {
	return new HttpError(422, 'validation_failed', 'AI response did not match the required structured format')
}

function asInvalidOutput(err: unknown): never {
	if (err instanceof ScopedOutputValidationError) throw invalidAiOutput()
	throw err
}

function adjustedCoverage(prepared: ScopedPrepared, promptSourcesTruncated: boolean) {
	if (!promptSourcesTruncated) return prepared.coverage
	const suffix = 'prompt budget truncated one or more loaded sources'
	const detail = [prepared.coverage.detail, suffix].filter(Boolean).join('; ').slice(0, 500)
	return {
		...prepared.coverage,
		truncated: true,
		...(detail ? { detail } : {})
	}
}

function resultBase(
	prepared: ScopedPrepared,
	model: string,
	promptSourcesTruncated: boolean
): Pick<AiScopedResultDto, 'model' | 'cached' | 'citations' | 'coverage'> {
	return {
		model,
		cached: false,
		citations: [...prepared.citations],
		coverage: adjustedCoverage(prepared, promptSourcesTruncated)
	}
}

function requireNonEmptyText(text: string): string {
	const trimmed = text.trim()
	if (!trimmed) throw invalidAiOutput()
	return trimmed
}

async function prepareScope(
	sql: Sql,
	actor: ActorContext,
	body: AiScopedRequest,
	collabBridge?: CollabDirectBridge
): Promise<ScopedPrepared> {
	return withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
		switch (body.action) {
			case 'tasks.summarize':
			case 'tasks.break_down':
				return loadTaskScope(tx, actor, { taskId: body.scope.taskId, references: body.references })
			case 'tasks.nl_filter':
			case 'tasks.find_blockers':
				return loadTaskListScope(tx, actor, {
					projectId: body.scope.projectId,
					taskIds: body.scope.taskIds,
					references: body.references
				})
			case 'mail.summarize':
			case 'mail.handoff':
				return loadMailConversationScope(tx, actor, {
					conversationId: body.scope.conversationId,
					includeInternal: true,
					references: body.references
				})
			case 'mail.draft_reply': {
				const audience = body.audience ?? 'customer'
				if (audience === 'customer' && (body.references?.length ?? 0) > 0) {
					throw new HttpError(
						422,
						'validation_failed',
						'Customer-facing mail drafts are correspondence-only; linked task/doc references are not allowed'
					)
				}
				return loadMailConversationScope(tx, actor, {
					conversationId: body.scope.conversationId,
					includeInternal: audience === 'internal',
					references: body.references
				})
			}
			case 'mail.triage':
				return loadMailSelectionScope(tx, actor, {
					conversationIds: body.scope.conversationIds,
					references: body.references
				})
			case 'docs.draft':
			case 'docs.answer':
				return loadDocPageScope(tx, actor, { pageId: body.scope.pageId, references: body.references })
			case 'docs.rewrite':
				return loadDocSelectionScope(tx, actor, {
					pageId: body.scope.pageId,
					blockId: body.scope.blockId,
					targetText: body.scope.targetText,
					references: body.references
				})
			case 'whiteboard.brainstorm':
			case 'whiteboard.generate_diagram':
			case 'whiteboard.cluster':
			case 'whiteboard.summarize':
				return loadWhiteboardScope(
					tx,
					actor,
					{
						pageId: body.scope.pageId,
						elementIds: body.scope.elementIds,
						frameId: body.scope.frameId,
						references: body.references
					},
					collabBridge
				)
			case 'chat.catch_up':
			case 'chat.draft_reply':
				return loadChatScope(tx, actor, body.scope, body.references)
		}
	})
}

function buildResult(input: {
	readonly body: AiScopedRequest
	readonly prepared: ScopedPrepared
	readonly rawText: string
	readonly model: string
	readonly promptSourcesTruncated: boolean
	readonly actor: ActorContext
}): AiScopedResultDto {
	const { body, prepared, rawText, model, promptSourcesTruncated, actor } = input
	const base = resultBase(prepared, model, promptSourcesTruncated)
	try {
		switch (body.action) {
			case 'tasks.summarize':
			case 'mail.summarize':
			case 'docs.draft':
			case 'docs.answer':
			case 'whiteboard.summarize':
				return { type: 'text', text: requireNonEmptyText(rawText), ...base }
			case 'mail.handoff':
				// Handoffs are drafts too — the audience marker keeps the internal/customer
				// separation visible in the review UI instead of only in the prompt.
				return { type: 'draft', text: requireNonEmptyText(rawText), audience: 'internal', ...base }
			case 'tasks.break_down':
				return { type: 'subtasks', items: parseSubtasksOutput(rawText), ...base }
			case 'tasks.nl_filter': {
				const parsed = parseTaskFilterOutput(rawText)
				return { type: 'filter', filter: parsed.filter, explanation: parsed.explanation, ...base }
			}
			case 'tasks.find_blockers': {
				const evidence = (prepared.tasks ?? []).map((task) => ({
					taskId: task.task.id,
					identifier: task.task.identifier,
					title: task.task.title,
					recordedBlockingTaskIds: task.recordedBlockingTaskIds
				}))
				const parsed = parseBlockersOutput(rawText, evidence)
				const identifierById = new Map(
					(prepared.tasks ?? []).map((task) => [task.task.id, task.task.identifier] as const)
				)
				const items: AiScopedBlockerItemDto[] = parsed.map((item) => {
					const blockingIdentifier = item.blockingTaskId ? identifierById.get(item.blockingTaskId) : undefined
					return {
						...item,
						...(blockingIdentifier ? { blockingIdentifier } : {})
					}
				})
				return { type: 'blockers', items, ...base }
			}
			case 'mail.draft_reply': {
				const audience = body.audience ?? 'customer'
				return { type: 'draft', text: requireNonEmptyText(rawText), audience, ...base }
			}
			case 'mail.triage': {
				const evidence = (prepared.mailConversations ?? []).map((conversation) => ({
					conversationId: conversation.conversation.id,
					subject: conversation.conversation.subject,
					availableTagNames: conversation.availableTagNames
				}))
				return { type: 'mail_triage', items: parseMailTriageOutput(rawText, evidence), ...base }
			}
			case 'docs.rewrite': {
				const selection = prepared.docSelection
				if (!selection) throw invalidAiOutput()
				const parsed = parseDocEditOutput(rawText, { targetText: selection.targetText })
				const targetHash = computeDocSelectionTargetHash({
					pageId: selection.pageId,
					blockId: selection.blockId,
					targetText: selection.targetText
				})
				if (targetHash !== selection.targetHash) throw invalidAiOutput()
				return {
					type: 'doc_edit',
					originalText: selection.targetText,
					replacementText: parsed.replacementText,
					blockId: selection.blockId,
					targetHash: selection.targetHash,
					...base
				}
			}
			case 'whiteboard.brainstorm': {
				const parsed = parseBrainstormOutput(rawText)
				const offset = body.scope.offset ?? { x: 120, y: 120 }
				const ops = validateProposalOps(brainstormOps(parsed.stickyTexts, actor, offset), 48)
				const proposal = makeProposal({
					kind: 'propose',
					summary: parsed.summary,
					ops,
					actor,
					prompt: body.input ?? body.instruction ?? body.query
				})
				return { type: 'board_proposal', proposal, ...base }
			}
			case 'whiteboard.generate_diagram': {
				const parsed = parseDiagramOpsOutput(rawText)
				if (parsed.ops.some((op) => op.op !== 'create')) throw new ScopedOutputValidationError()
				const offset = body.scope.offset ?? { x: 120, y: 120 }
				const shifted = shiftCreateOps(parsed.ops, offset.x, offset.y, actor.principalId)
				const ops = validateProposalOps(shifted, 160)
				const proposal = makeProposal({
					kind: 'generate_diagram',
					summary: parsed.summary ?? `Diagram proposal for ${prepared.whiteboard?.pageTitle ?? 'whiteboard'}`,
					ops,
					actor,
					prompt: body.input ?? body.instruction ?? body.query
				})
				return { type: 'board_proposal', proposal, ...base }
			}
			case 'whiteboard.cluster': {
				const whiteboard = prepared.whiteboard
				if (!whiteboard) throw invalidAiOutput()
				const stickyIds = whiteboard.elements
					.filter((element) => element.type === 'sticky')
					.map((element) => element.id)
				if (stickyIds.length === 0) {
					throw new HttpError(
						422,
						'validation_failed',
						'No sticky notes found in the scoped whiteboard selection'
					)
				}
				const clusters = parseClusterOutput(rawText, stickyIds)
				const clustered = clusterOps({ clusters, stickyIds, elements: whiteboard.elements, actor })
				const ops = validateProposalOps(clustered.ops, 260)
				const proposal = makeProposal({
					kind: 'cluster_stickies',
					summary: `Cluster ${stickyIds.length} sticky notes into ${clustered.clusterCount} frame(s)`,
					ops,
					actor
				})
				return { type: 'board_proposal', proposal, ...base }
			}
			case 'chat.catch_up': {
				const parsed = parseChatDigestOutput(
					rawText,
					(prepared.chatMessages ?? []).map((message) => message.id)
				)
				return { type: 'chat_digest', ...parsed, ...base }
			}
			case 'chat.draft_reply':
				return { type: 'draft', text: requireNonEmptyText(rawText), audience: 'internal', ...base }
		}
	} catch (err) {
		asInvalidOutput(err)
	}
}

export async function runScopedAiAction(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	body: AiScopedRequest,
	hooks?: ScopedAiHooks
): Promise<AiScopedResponse> {
	requirePerm(actor, 'ai.use')
	if (body.action.startsWith('whiteboard.')) {
		await assertWhiteboardFlagEnabled(sql, 'whiteboards_ai')
	}
	const { provider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)
	const prepared = await prepareScope(sql, actor, body, hooks?.collabBridge)
	const prompt = buildScopedActionPrompt({ body, documents: prepared.documents })

	for (const citation of prepared.citations) hooks?.onEvent?.('citation', citation)
	hooks?.onEvent?.('coverage', adjustedCoverage(prepared, prompt.sourcesTruncated))

	const gatewayArgs = {
		system: prompt.system,
		user: prompt.user,
		tracePrompts,
		modelTier: body.modelTier,
		defaultModelTier,
		retention: 'ephemeral' as const,
		...(hooks?.signal ? { signal: hooks.signal } : {})
	}
	const runType = body.action.endsWith('.summarize') || body.action === 'chat.catch_up' ? 'summary' : 'chat'
	const streamTextDeltas = hooks?.onEvent !== undefined && TEXT_DELTA_ACTIONS.has(body.action)
	const llm = streamTextDeltas
		? await chatStream(deps, actor.workspaceId, actor.userId, provider, runType, gatewayArgs, (delta) =>
				hooks?.onEvent?.('delta', { text: delta })
			)
		: await chat(deps, actor.workspaceId, actor.userId, provider, runType, gatewayArgs)

	if (llm.cached) {
		// The gateway should make this impossible for ephemeral calls. Treat any
		// violation as a server retention bug rather than exposing a cache hit as
		// if it were freshly permission-checked output.
		throw new HttpError(500, 'internal', 'Ephemeral AI retention policy violation')
	}

	const result = buildResult({
		body,
		prepared,
		rawText: llm.text,
		model: llm.model,
		promptSourcesTruncated: prompt.sourcesTruncated,
		actor
	})
	const response: AiScopedResponse = {
		requestId: crypto.randomUUID(),
		action: body.action,
		result
	}
	hooks?.onEvent?.('result', response.result)
	return response
}

/**
 * Member-safe scoped availability probe. It exposes only coarse availability —
 * never provider names, base URLs, key presence, credit ledger details, or
 * ai.manage-only configuration.
 */
export async function getScopedAiAvailability(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps
): Promise<AiScopedAvailabilityResponse> {
	requirePerm(actor, 'ai.use')
	const cloudConfig = deps.mode === 'cloud' ? await loadCloudAiConfig(deps) : null
	const state = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			const flags = await getAiFlags(tx, actor.workspaceId)
			if (!flags.aiEnabled) return { flags, available: false as const, reason: 'ai_disabled' as const }
			if (deps.mode === 'cloud') {
				if (cloudConfig?.killSwitch) {
					return { flags, available: false as const, reason: 'ai_unavailable' as const }
				}
				const active = await hasActiveCloudAiAccess(tx, actor.workspaceId)
				return active
					? { flags, available: true as const }
					: { flags, available: false as const, reason: 'ai_credits_exhausted' as const }
			}
			const provider = await getDefaultChatProvider(tx, actor.workspaceId)
			return provider
				? { flags, available: true as const }
				: { flags, available: false as const, reason: 'ai_provider_unconfigured' as const }
		}
	)
	return {
		available: state.available,
		...('reason' in state ? { reason: state.reason } : {}),
		defaultModelTier: cloudConfig
			? resolveEffectiveDefaultTier(cloudConfig, state.flags.defaultModelTier)
			: state.flags.defaultModelTier
	}
}
