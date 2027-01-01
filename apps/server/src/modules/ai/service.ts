/**
 * AI service — settings, provider config, summarize, semantic search v1
 * (§11.2–§11.4). Network work happens OUTSIDE tenant transactions; each
 * phase opens its own short `withWorkspace` tx.
 */
import type {
	AiCreditsSummaryDto,
	AiDocBlockAssistResponse,
	AiMailAssistCitationDto,
	AiMailAssistMode,
	AiMailAssistResponse,
	AiMemberCapDto,
	AiModelTier,
	AiProviderDto,
	AiProviderUpsert,
	AiSemanticHitDto,
	AiSettingsResponse,
	AiSummaryDto,
	TestAiProviderBody,
	TestAiProviderResponse
} from '@huriro/contracts'
import { taskWebHref } from '@huriro/contracts'
import type { Sql } from '@huriro/db'
import { withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { type ProseMirrorNodeJson, proseMirrorJsonToMarkdown, ydocToProseMirrorJson } from '@huriro/editor'
import * as Y from 'yjs'
import { decryptSecret, encryptSecret } from '../../api/crypto'
import { HttpError } from '../../api/error'
import { exportDocPageMarkdown, getDocPageDetail } from '../docs'
import { getConversationTimeline, listMailTags } from '../mail'
import { assertCanSearch, searchWorkspace } from '../search'
import { getTaskDetail } from '../tasks'
import { projectAiAvailability } from './availability'
import {
	activeCloudModelOptions,
	CLOUD_AI_TIER_ORDER,
	fallbackCloudAiConfig,
	loadCloudAiConfig,
	resolveEffectiveDefaultTier
} from './cloud-config'
import {
	deleteAiMemberCreditCap,
	getAiCreditsSummary,
	hasActiveCloudAiAccess,
	setWorkspaceDefaultModelTier,
	upsertAiMemberCreditCap
} from './credits'
import { chat, embed, type GatewayDeps, testProviderConnection } from './gateway'
import { AiDisabledError, requirePerm } from './policy'
import {
	docBlockAssistPrompt,
	suggestMailReplyPrompt,
	suggestMailTagsPrompt,
	summarizeDocPrompt,
	summarizeMailPrompt,
	summarizeTaskPrompt
} from './prompts'
import {
	type AiProviderRow,
	DEFAULT_PROVIDER_BASE_URLS,
	deleteProvider,
	getAiFlags,
	getDefaultChatProvider,
	getDefaultEmbeddingProvider,
	getEmbeddingModel,
	getProviderById,
	getWorkspaceEmbeddingSearchModel,
	listProviders,
	setAiFlags,
	upsertProvider,
	vectorSearch
} from './repo'

function providerDto(p: AiProviderRow): AiProviderDto {
	return {
		id: p.id,
		kind: p.kind,
		name: p.name,
		baseUrl: p.baseUrl,
		hasApiKey: p.apiKeyEnc !== null,
		chatModel: p.chatModel,
		embeddingModel: p.embeddingModel,
		isDefault: p.isDefault,
		isDefaultChat: p.isDefaultChat,
		isDefaultEmbedding: p.isDefaultEmbedding,
		createdAt: p.createdAt
	}
}

function assertSelfHostByok(deps: GatewayDeps): void {
	if (deps.mode === 'cloud') {
		throw new HttpError(
			404,
			'ai_byok_disabled_cloud',
			'BYOK AI providers are disabled on Huriro Cloud; Cloud AI uses managed credits.'
		)
	}
}

// ---------- settings & credits ----------

export async function getAiSettings(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps
): Promise<AiSettingsResponse> {
	requirePerm(actor, 'ai.manage')
	const isCloud = deps.mode === 'cloud'
	const cloudConfig = isCloud ? await loadCloudAiConfig(deps) : fallbackCloudAiConfig()
	const availableTiers = CLOUD_AI_TIER_ORDER.filter((tier) => cloudConfig.chatModels[tier].active)
	return withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
		const flags = await getAiFlags(tx, actor.workspaceId)
		const providers = isCloud ? [] : await listProviders(tx, actor.workspaceId)
		const credits = isCloud ? await getAiCreditsSummary(tx, actor.workspaceId, availableTiers) : undefined
		const effectiveTier = resolveEffectiveDefaultTier(
			cloudConfig,
			credits?.defaultModelTier ?? flags.defaultModelTier
		)
		return {
			mode: isCloud ? 'cloud' : 'selfhost',
			byokAllowed: !isCloud,
			aiEnabled: flags.aiEnabled,
			aiTracePrompts: flags.aiTracePrompts,
			defaultModelTier: effectiveTier,
			models: activeCloudModelOptions(cloudConfig),
			providers: providers.map(providerDto),
			...(credits
				? {
						credits: {
							...credits,
							defaultModelTier: resolveEffectiveDefaultTier(cloudConfig, credits.defaultModelTier)
						}
					}
				: {})
		}
	})
}

export async function patchAiSettings(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	patch: { aiEnabled?: boolean; aiTracePrompts?: boolean; defaultModelTier?: AiModelTier }
): Promise<{ aiEnabled: boolean; aiTracePrompts: boolean; defaultModelTier: AiModelTier }> {
	requirePerm(actor, 'ai.manage')
	if (deps.mode === 'cloud' && patch.defaultModelTier !== undefined) {
		const cloudConfig = await loadCloudAiConfig(deps)
		if (!cloudConfig.chatModels[patch.defaultModelTier].active) {
			throw new HttpError(422, 'ai_model_unavailable', 'The selected AI model tier is currently unavailable')
		}
	}
	return withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
		const updated = await setAiFlags(tx, actor.workspaceId, patch)
		if (deps.mode === 'cloud' && patch.defaultModelTier !== undefined) {
			await setWorkspaceDefaultModelTier(tx, actor.workspaceId, patch.defaultModelTier)
		}
		return updated
	})
}

export async function upsertAiProvider(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	body: AiProviderUpsert
): Promise<AiProviderDto> {
	requirePerm(actor, 'ai.manage')
	assertSelfHostByok(deps)
	return withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
		if (body.kind === 'claude' && body.embeddingModel) {
			throw new HttpError(422, 'validation_failed', 'Claude does not support embedding models')
		}
		if (body.embeddingModel) {
			const m = await getEmbeddingModel(tx, body.embeddingModel)
			if (!m) {
				throw new HttpError(422, 'ai_provider_unconfigured', `Unknown embedding model ${body.embeddingModel}`)
			}
		}
		const baseUrl = body.baseUrl?.trim() || DEFAULT_PROVIDER_BASE_URLS[body.kind]
		const apiKeyEnc =
			body.apiKey === undefined
				? undefined
				: body.apiKey === null
					? null
					: encryptSecret(deps.rootSecret, `ai-provider:${body.name}`, body.apiKey)
		const row = await upsertProvider(tx, actor.workspaceId, {
			kind: body.kind,
			name: body.name,
			baseUrl,
			apiKeyEnc,
			chatModel: body.chatModel,
			embeddingModel: body.kind === 'claude' ? null : body.embeddingModel,
			isDefaultChat: body.isDefaultChat,
			isDefaultEmbedding: body.kind === 'claude' ? false : body.isDefaultEmbedding
		})
		return providerDto(row)
	})
}

export async function deleteAiProvider(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	id: string
): Promise<void> {
	requirePerm(actor, 'ai.manage')
	assertSelfHostByok(deps)
	const ok = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		deleteProvider(tx, actor.workspaceId, id)
	)
	if (!ok) throw new HttpError(404, 'not_found', 'AI provider not found')
}

export async function testAiProvider(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	body: TestAiProviderBody
): Promise<TestAiProviderResponse> {
	requirePerm(actor, 'ai.manage')
	assertSelfHostByok(deps)
	const resolved = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			if (body.providerId) {
				const existing = await getProviderById(tx, actor.workspaceId, body.providerId)
				if (!existing) throw new HttpError(404, 'not_found', 'AI provider not found')
				const decKey =
					body.apiKey !== undefined
						? body.apiKey
						: existing.apiKeyEnc
							? decryptSecret(deps.rootSecret, `ai-provider:${existing.name}`, existing.apiKeyEnc)
							: null
				return {
					kind: body.kind ?? existing.kind,
					baseUrl: body.baseUrl?.trim() || existing.baseUrl,
					apiKey: decKey,
					chatModel: body.chatModel ?? existing.chatModel,
					embeddingModel: body.embeddingModel ?? existing.embeddingModel
				}
			}
			if (!body.kind) {
				throw new HttpError(422, 'validation_failed', 'kind or providerId is required')
			}
			return {
				kind: body.kind,
				baseUrl: body.baseUrl?.trim() || DEFAULT_PROVIDER_BASE_URLS[body.kind],
				apiKey: body.apiKey ?? null,
				chatModel: body.chatModel ?? null,
				embeddingModel: body.embeddingModel ?? null
			}
		}
	)
	return testProviderConnection(deps, resolved)
}

export async function getCreditsSummaryForActor(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps
): Promise<AiCreditsSummaryDto> {
	requirePerm(actor, 'ai.use')
	if (deps.mode !== 'cloud') {
		throw new HttpError(404, 'not_found', 'AI credit billing is only active on Huriro Cloud')
	}
	const cloudConfig = await loadCloudAiConfig(deps)
	const availableTiers = CLOUD_AI_TIER_ORDER.filter((tier) => cloudConfig.chatModels[tier].active)
	const summary = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		getAiCreditsSummary(tx, actor.workspaceId, availableTiers)
	)
	return {
		...summary,
		defaultModelTier: resolveEffectiveDefaultTier(cloudConfig, summary.defaultModelTier)
	}
}

export async function setMemberCreditCapForActor(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	targetUserId: string,
	monthlyCreditCap: number
): Promise<AiMemberCapDto> {
	if (deps.mode !== 'cloud') {
		throw new HttpError(404, 'not_found', 'AI credit caps are only supported on Huriro Cloud')
	}
	return withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		upsertAiMemberCreditCap(tx, actor, targetUserId, monthlyCreditCap)
	)
}

export async function removeMemberCreditCapForActor(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	targetUserId: string
): Promise<{ removed: boolean; userId: string }> {
	if (deps.mode !== 'cloud') {
		throw new HttpError(404, 'not_found', 'AI credit caps are only supported on Huriro Cloud')
	}
	const removed = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		deleteAiMemberCreditCap(tx, actor, targetUserId)
	)
	return { removed, userId: targetUserId }
}

// ---------- enabled gate ----------

export async function requireAiReady(
	sql: Sql,
	actor: ActorContext,
	deps?: Pick<GatewayDeps, 'mode'> & Partial<GatewayDeps>
): Promise<{
	readonly provider: AiProviderRow | null
	readonly embeddingProvider: AiProviderRow | null
	readonly tracePrompts: boolean
	readonly defaultModelTier: AiModelTier
}> {
	const isCloud = deps?.mode === 'cloud'
	const cloudConfig = isCloud && deps?.sql ? await loadCloudAiConfig(deps as GatewayDeps) : null
	const state = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			const f = await getAiFlags(tx, actor.workspaceId)
			if (!f.aiEnabled) {
				return { f, provider: null, embeddingProvider: null, hasCloudAccess: false, cloudAddon: false }
			}
			if (isCloud) {
				const [active, subRows] = await Promise.all([
					hasActiveCloudAiAccess(tx, actor.workspaceId),
					tx<{ tier: string; status: string; topup: number }[]>`
						SELECT tier, status, topup_credits_balance::float8 AS topup
						FROM billing_ai_subscriptions
						WHERE workspace_id = ${actor.workspaceId}
						LIMIT 1
					`
				])
				const sub = subRows[0]
				const cloudAddon = Boolean(
					(sub && sub.status === 'active' && sub.tier !== 'none') || (sub && sub.topup > 0)
				)
				return { f, provider: null, embeddingProvider: null, hasCloudAccess: active, cloudAddon }
			}
			const [provider, embeddingProvider] = await Promise.all([
				getDefaultChatProvider(tx, actor.workspaceId),
				getDefaultEmbeddingProvider(tx, actor.workspaceId)
			])
			return { f, provider, embeddingProvider, hasCloudAccess: false, cloudAddon: false }
		}
	)
	const availability = projectAiAvailability({
		aiEnabled: state.f.aiEnabled,
		mode: isCloud ? 'cloud' : 'selfhost',
		killSwitch: cloudConfig?.killSwitch ?? false,
		hasCloudAccess: state.hasCloudAccess,
		hasProvider: Boolean(state.provider),
		defaultModelTier: state.f.defaultModelTier
	})
	if (!availability.available) {
		if (availability.reason === 'ai_disabled') throw new AiDisabledError()
		if (availability.reason === 'ai_unavailable') {
			throw new HttpError(503, 'ai_unavailable', 'Cloud AI is temporarily unavailable')
		}
		if (availability.reason === 'ai_provider_unconfigured') {
			throw new HttpError(503, 'ai_provider_unconfigured', 'No AI provider is configured for this workspace')
		}
		if (isCloud && !state.cloudAddon) {
			throw new HttpError(
				402,
				'ai_addon_required',
				'Activate an AI add-on or purchase an AI top-up pack in Workspace Billing to use Cloud AI'
			)
		}
		throw new HttpError(
			402,
			'ai_credits_exhausted',
			'Workspace AI credits exhausted; upgrade AI tier or purchase a prepaid AI top-up pack in Workspace Billing'
		)
	}
	return {
		provider: state.provider,
		embeddingProvider: state.embeddingProvider,
		tracePrompts: state.f.aiTracePrompts,
		defaultModelTier: state.f.defaultModelTier
	}
}

// ---------- summarize ----------

export async function summarize(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	args: {
		entityType: 'task' | 'doc_page' | 'mail_conversation'
		entityId: string
		modelTier?: AiModelTier | undefined
	}
): Promise<AiSummaryDto> {
	requirePerm(actor, 'ai.use')
	const { provider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)

	const content = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			if (args.entityType === 'task') {
				const detail = await getTaskDetail(tx, actor, args.entityId)
				return {
					sourceCount: 1 + detail.comments.length,
					prompt: summarizeTaskPrompt({
						title: detail.task.title,
						description: detail.task.descriptionText ?? '',
						comments: detail.comments.map((c) => c.bodyText ?? '')
					})
				}
			}
			if (args.entityType === 'mail_conversation') {
				const timeline = await getConversationTimeline(tx, actor, args.entityId)
				return {
					sourceCount: timeline.messages.length + timeline.notes.length,
					prompt: summarizeMailPrompt({
						subject: timeline.conversation.subject,
						messages: timeline.messages.map((m) => ({
							direction: m.direction,
							sender: m.fromAddr.name ? `${m.fromAddr.name} <${m.fromAddr.email}>` : m.fromAddr.email,
							body: m.bodyText ?? m.snippet
						})),
						notes: timeline.notes.map((n) => n.bodyText)
					})
				}
			}
			const detail = await getDocPageDetail(tx, actor, args.entityId)
			const md = await exportDocPageMarkdown(tx, actor, detail.page.id)
			return {
				sourceCount: 1,
				prompt: summarizeDocPrompt({ title: detail.page.title, markdown: md.markdown })
			}
		}
	)

	const result = await chat(deps, actor.workspaceId, actor.userId, provider, 'summary', {
		...content.prompt,
		tracePrompts,
		modelTier: args.modelTier,
		defaultModelTier,
		...(actor.requestId ? { requestId: actor.requestId } : {})
	})

	return {
		entityType: args.entityType,
		entityId: args.entityId,
		summary: result.text,
		model: result.model,
		sourceCount: content.sourceCount,
		cached: result.cached
	}
}

function findBlockById(nodes: readonly ProseMirrorNodeJson[], blockId: string): ProseMirrorNodeJson | null {
	for (const node of nodes) {
		if (node.attrs?.['blockId'] === blockId) return node
		const nested = node.content ? findBlockById(node.content, blockId) : null
		if (nested) return nested
	}
	return null
}

function base64ToBytes(base64: string): Uint8Array {
	return new Uint8Array(Buffer.from(base64, 'base64'))
}

/**
 * Guarded block-level document assistant. The server reloads the authoritative
 * block from the page CRDT instead of trusting client-supplied content, then
 * returns text for a human/editor-controlled insertion decision.
 */
export async function assistDocBlock(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	args: { pageId: string; blockId: string; instruction: string; modelTier?: AiModelTier | undefined }
): Promise<AiDocBlockAssistResponse> {
	requirePerm(actor, 'ai.use')
	const { provider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)
	const content = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			const detail = await getDocPageDetail(tx, actor, args.pageId)
			const ydoc = new Y.Doc()
			Y.applyUpdate(ydoc, base64ToBytes(detail.stateBase64))
			const json = ydocToProseMirrorJson(ydoc)
			const nodes = Array.isArray(json['content']) ? (json['content'] as ProseMirrorNodeJson[]) : []
			const block = findBlockById(nodes, args.blockId)
			if (!block) throw new HttpError(404, 'not_found', 'Document block not found')
			const markdown = proseMirrorJsonToMarkdown({ type: 'doc', content: [block] })
			return {
				markdown: markdown || JSON.stringify(block),
				promptInput: { instruction: args.instruction, markdown: markdown || JSON.stringify(block) }
			}
		}
	)
	const result = await chat(deps, actor.workspaceId, actor.userId, provider, 'chat', {
		...docBlockAssistPrompt(content.promptInput),
		tracePrompts,
		modelTier: args.modelTier,
		defaultModelTier,
		...(actor.requestId ? { requestId: actor.requestId } : {})
	})
	return {
		pageId: args.pageId,
		blockId: args.blockId,
		text: result.text,
		model: result.model,
		cached: result.cached
	}
}

/**
 * Guarded Mail AI assistant (§6.5): summarizes threads, drafts human-reviewed
 * replies, or suggests existing inbox tags. Never sends email or mutates state.
 */
export async function assistMail(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	args: {
		conversationId: string
		mode: AiMailAssistMode
		instruction?: string | undefined
		modelTier?: AiModelTier | undefined
	}
): Promise<AiMailAssistResponse> {
	requirePerm(actor, 'ai.use')
	const { provider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)

	const context = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			const timeline = await getConversationTimeline(tx, actor, args.conversationId)
			const tagRows = await listMailTags(tx, actor, timeline.conversation.inboxId)
			const availableTags = tagRows
				.map((r) => (typeof r['name'] === 'string' ? r['name'] : ''))
				.filter(Boolean)

			const citations: AiMailAssistCitationDto[] = [
				...timeline.linkedDocs.map((d) => ({
					entityType: 'doc_page' as const,
					entityId: d.pageId,
					label: d.title ?? d.slug ?? d.pageId.slice(0, 8),
					slug: d.slug
				})),
				...timeline.linkedTasks.map((tItem) => ({
					entityType: 'task' as const,
					entityId: tItem.taskId,
					label: tItem.identifier
						? `${tItem.identifier}${tItem.title ? ` — ${tItem.title}` : ''}`
						: (tItem.title ?? tItem.taskId.slice(0, 8)),
					slug: null
				}))
			]

			const messages = timeline.messages.map((m) => ({
				direction: m.direction,
				sender: m.fromAddr.name ? `${m.fromAddr.name} <${m.fromAddr.email}>` : m.fromAddr.email,
				body: m.bodyText ?? m.snippet
			}))
			const notes = timeline.notes.map((n) => n.bodyText)

			const prompt =
				args.mode === 'summarize'
					? summarizeMailPrompt({
							subject: timeline.conversation.subject,
							messages,
							notes
						})
					: args.mode === 'suggest_reply'
						? suggestMailReplyPrompt({
								subject: timeline.conversation.subject,
								messages,
								notes,
								linkedContext: citations.map((c) => `${c.entityType}: ${c.label}`),
								instruction: args.instruction
							})
						: suggestMailTagsPrompt({
								subject: timeline.conversation.subject,
								messages,
								availableTags
							})

			return { prompt, citations, availableTags }
		}
	)

	const result = await chat(
		deps,
		actor.workspaceId,
		actor.userId,
		provider,
		args.mode === 'summarize' ? 'summary' : 'chat',
		{
			...context.prompt,
			tracePrompts,
			modelTier: args.modelTier,
			defaultModelTier
		}
	)

	// Extract matching workspace/inbox tag names conservatively so suggestions stay grounded.
	const suggestedTags =
		args.mode === 'suggest_tags'
			? context.availableTags.filter((tagName) =>
					result.text.toLowerCase().includes(tagName.trim().toLowerCase())
				)
			: []

	return {
		conversationId: args.conversationId,
		mode: args.mode,
		text: result.text,
		suggestedTags,
		citations: context.citations,
		model: result.model,
		cached: result.cached
	}
}

// ---------- semantic search v1 ----------

export async function semanticSearch(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	query: string,
	limit: number
): Promise<{ query: string; mode: 'semantic'; hits: AiSemanticHitDto[] }> {
	requirePerm(actor, 'ai.use')
	const { isGuest, bypassAcl } = assertCanSearch(actor)
	const { embeddingProvider } = await requireAiReady(sql, actor, deps)

	if (deps.mode === 'cloud') {
		const hasCloudAccess = await withWorkspace(
			sql,
			{ workspaceId: actor.workspaceId, userId: actor.userId },
			(tx) => hasActiveCloudAiAccess(tx, actor.workspaceId)
		)
		if (!hasCloudAccess) {
			const fts = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
				searchWorkspace(tx, actor, query, limit)
			)
			return {
				query,
				mode: 'semantic',
				hits: fts.hits.map((h) => ({
					entityType: h.entityType,
					entityId: h.entityId,
					title: h.title,
					snippet: h.snippet,
					score: 1,
					deepLink: h.deepLink
				}))
			}
		}
	}

	let modelId: string | null
	if (deps.mode === 'cloud') {
		const cloudConfig = await loadCloudAiConfig(deps)
		const pendingModel = await withWorkspace(
			sql,
			{ workspaceId: actor.workspaceId, userId: actor.userId },
			(tx) => getWorkspaceEmbeddingSearchModel(tx, actor.workspaceId)
		)
		modelId = pendingModel ?? cloudConfig.activeEmbeddingModelId
	} else {
		modelId = embeddingProvider?.embeddingModel ?? null
	}
	if (!modelId) {
		// Self-hosted chat-only providers (e.g. Claude) gracefully degrade to PostgreSQL FTS.
		const fts = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
			searchWorkspace(tx, actor, query, limit)
		)
		return {
			query,
			mode: 'semantic',
			hits: fts.hits.map((h) => ({
				entityType: h.entityType,
				entityId: h.entityId,
				title: h.title,
				snippet: h.snippet,
				score: 1,
				deepLink: h.deepLink
			}))
		}
	}

	const model = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		getEmbeddingModel(tx, modelId)
	)
	if (!model) {
		throw new HttpError(503, 'ai_provider_unconfigured', 'Configured embedding model is not in the registry')
	}

	const [queryVec] = await embed(deps, actor.workspaceId, actor.userId, embeddingProvider, [query], model.id)
	if (!queryVec) throw new HttpError(502, 'ai_provider_error', 'Provider returned no embedding')

	const rows = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		vectorSearch(tx, {
			workspaceId: actor.workspaceId,
			userId: actor.userId,
			isGuest,
			bypassAcl,
			modelId: model.id,
			dimensions: model.dimensions,
			queryEmbedding: queryVec,
			limit
		})
	)

	return {
		query,
		mode: 'semantic',
		hits: rows.map((r) => ({
			entityType: r.entityType,
			entityId: r.entityId,
			title: r.title,
			snippet: r.snippet,
			score: 1 - r.distance,
			deepLink:
				r.entityType === 'doc_page'
					? r.canvasChannelId
						? `/chat?channel=${r.canvasChannelId}&view=${r.pageKind === 'whiteboard' ? 'board' : 'canvas'}`
						: `/docs/${r.slug ?? r.entityId}`
					: taskWebHref(actor.workspaceId, r.entityId)
		}))
	}
}
