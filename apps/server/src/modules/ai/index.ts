/**
 * AI module (§11.3) — workspace AI settings + provider config (session-only,
 * ai.manage), summarize + semantic search (session, ai.use). The embedding
 * pipeline runs as an outbox consumer via processEmbeddingOutboxEvent.
 */
import type { Sql } from '@huriro/db'
import { Elysia } from 'elysia'
import { HttpError } from '../../api/error'
import type { CollabDirectBridge } from '../docs'
import type { Auth } from '../identity'
import type { MeetingsModuleConfig } from '../meetings'
import { workspaceDerive } from '../tenancy'
import {
	chatWithAssistant,
	deleteAssistantThread,
	getAssistantThreadDetail,
	listAssistantThreads,
	runContextualAiAction
} from './assistant'
import { getAiAvailability } from './availability'
import { processEmbeddingOutboxEvent, runEmbeddingBackfillOnce } from './embeddings'
import type { GatewayDeps } from './gateway'
import {
	AiAssistantChatRequest,
	AiContextualActionRequest,
	AiDocBlockAssistRequest,
	AiMailAssistRequest,
	AiMemberCapUserParam,
	AiProviderIdParam,
	AiProviderUpsert,
	AiScopedRequest,
	AiSemanticSearchQuery,
	AiSettingsPatch,
	AiSummarizeRequest,
	AiThreadIdParam,
	BoardAiClusterBody,
	BoardAiGenerateBody,
	BoardAiSummarizeBody,
	TestAiProviderBody,
	UpsertAiMemberCapBody
} from './schema'
import { getScopedAiAvailability, runScopedAiAction } from './scoped/service'
import {
	assistDocBlock,
	assistMail,
	deleteAiProvider,
	getAiSettings,
	getCreditsSummaryForActor,
	patchAiSettings,
	removeMemberCreditCapForActor,
	semanticSearch,
	setMemberCreditCapForActor,
	summarize,
	testAiProvider,
	upsertAiProvider
} from './service'
import { clusterBoardStickies, generateBoardDiagram, summarizeBoard } from './whiteboard'

export {
	DEFAULT_AI_COST_MULTIPLIER,
	DEFAULT_CLOUD_EMBEDDING_CHAR_CAP,
	invalidateCloudAiConfigCache
} from './cloud-config'
export type { GatewayDeps }
export { processEmbeddingOutboxEvent, runEmbeddingBackfillOnce }

export function aiModule(
	sql: Sql,
	auth: Auth | null,
	deps: GatewayDeps,
	collabBridge?: CollabDirectBridge,
	meetings?: MeetingsModuleConfig
) {
	const toolBridges = {
		...(collabBridge ? { collabBridge } : {}),
		...(meetings ? { meetings } : {})
	}
	return (
		new Elysia({ name: 'huriro.ai' })
			.derive(workspaceDerive(sql, auth))
			// Settings + provider config — ai.manage (owner/admin).
			.get('/ai/settings', ({ inWorkspace }) => inWorkspace((_tx, actor) => getAiSettings(sql, actor, deps)))
			.patch('/ai/settings', { body: AiSettingsPatch }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => patchAiSettings(sql, actor, deps, body))
			)
			.put('/ai/providers', { body: AiProviderUpsert }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => upsertAiProvider(sql, actor, deps, body))
			)
			.delete('/ai/providers/:id', { params: AiProviderIdParam }, ({ inWorkspace, params }) =>
				inWorkspace((_tx, actor) => deleteAiProvider(sql, actor, deps, params.id))
			)
			.post('/ai/providers/test', { body: TestAiProviderBody }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => testAiProvider(sql, actor, deps, body))
			)
			// Cloud AI Smart Credits & per-member caps
			.get('/ai/credits', ({ inWorkspace }) =>
				inWorkspace((_tx, actor) => getCreditsSummaryForActor(sql, actor, deps))
			)
			.put(
				'/ai/credits/member-caps/:userId',
				{ params: AiMemberCapUserParam, body: UpsertAiMemberCapBody },
				({ inWorkspace, params, body }) =>
					inWorkspace((_tx, actor) =>
						setMemberCreditCapForActor(sql, actor, deps, params.userId, body.monthlyCreditCap)
					)
			)
			.delete(
				'/ai/credits/member-caps/:userId',
				{ params: AiMemberCapUserParam },
				({ inWorkspace, params }) =>
					inWorkspace((_tx, actor) => removeMemberCreditCapForActor(sql, actor, deps, params.userId))
			)
			// AI use — ai.use (members+).
			.post('/ai/summarize', { body: AiSummarizeRequest }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => summarize(sql, actor, deps, body))
			)
			.post('/ai/docs/block-assist', { body: AiDocBlockAssistRequest }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => assistDocBlock(sql, actor, deps, body))
			)
			.post('/ai/mail/assist', { body: AiMailAssistRequest }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => assistMail(sql, actor, deps, body))
			)
			.get('/ai/search', { query: AiSemanticSearchQuery }, ({ inWorkspace, query }) =>
				inWorkspace((_tx, actor) => semanticSearch(sql, actor, deps, query.q, query.limit ?? 20))
			)
			// Shared member-safe availability for every AI entry point (assistant,
			// scoped panels, mobile sheet). Never exposes provider/credit internals.
			.get('/ai/availability', ({ inWorkspace, set }) =>
				inWorkspace(async (_tx, actor) => {
					set.headers['cache-control'] = 'no-store'
					return getAiAvailability(sql, actor, deps)
				})
			)
			// Scoped assistance (metadata-only): one bounded action over one explicit
			// object scope. Responses and SSE streams are never cacheable or persisted.
			.get('/ai/scoped/availability', ({ inWorkspace, set }) =>
				inWorkspace(async (_tx, actor) => {
					set.headers['cache-control'] = 'no-store'
					return getScopedAiAvailability(sql, actor, deps)
				})
			)
			.post('/ai/scoped', { body: AiScopedRequest }, async ({ inWorkspace, body, request }) => {
				const wantsStream = request.headers.get('accept')?.includes('text/event-stream') ?? false
				if (!wantsStream) {
					const response = await inWorkspace((_tx, actor) =>
						runScopedAiAction(sql, actor, deps, body, { collabBridge, signal: request.signal })
					)
					return new Response(JSON.stringify(response), {
						status: 200,
						headers: {
							'content-type': 'application/json; charset=utf-8',
							'cache-control': 'no-store'
						}
					})
				}

				const actorSnapshot = await inWorkspace(async (_tx, actor) => actor)
				const encoder = new TextEncoder()
				const runAbort = new AbortController()
				const abortRun = (reason?: unknown) => {
					if (runAbort.signal.aborted) return
					runAbort.abort(reason instanceof Error ? reason : new Error('Scoped AI client disconnected'))
				}
				const onRequestAbort = () => abortRun(request.signal.reason)
				if (request.signal.aborted) onRequestAbort()
				else request.signal.addEventListener('abort', onRequestAbort, { once: true })
				let streamCancelled = false
				const stream = new ReadableStream<Uint8Array>({
					async start(controller) {
						const emit = (event: string, data: unknown) => {
							if (streamCancelled || runAbort.signal.aborted) return
							try {
								controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
							} catch {
								streamCancelled = true
								abortRun()
							}
						}
						try {
							if (runAbort.signal.aborted) throw runAbort.signal.reason
							const response = await runScopedAiAction(sql, actorSnapshot, deps, body, {
								collabBridge,
								onEvent: emit,
								signal: runAbort.signal
							})
							// `result` carries the typed proposal; `done` is the transport-level
							// completion envelope the web client validates before rendering.
							emit('done', response)
						} catch (err) {
							// Once the client is gone there is no useful error frame to write;
							// cancellation mainly exists to stop provider work and trigger refunds.
							if (!streamCancelled && !runAbort.signal.aborted) {
								if (err instanceof HttpError) {
									emit('error', { message: err.message, code: err.code })
								} else {
									emit('error', { message: 'Scoped AI request failed', code: 'internal' })
								}
							}
						} finally {
							request.signal.removeEventListener('abort', onRequestAbort)
							if (!streamCancelled) {
								try {
									controller.close()
								} catch {
									// A racing client disconnect may already have closed the stream.
								}
							}
						}
					},
					cancel(reason) {
						streamCancelled = true
						abortRun(reason)
					}
				})
				return new Response(stream, {
					status: 200,
					headers: {
						'content-type': 'text/event-stream; charset=utf-8',
						'cache-control': 'no-store',
						connection: 'keep-alive'
					}
				})
			})
			// AI Assistant v2 (§7.3) — threads, streaming chat, contextual actions.
			.get('/ai/assistant/threads', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listAssistantThreads(tx, actor) }))
			)
			.get('/ai/assistant/threads/:id', { params: AiThreadIdParam }, ({ inWorkspace, params }) =>
				inWorkspace((tx, actor) => getAssistantThreadDetail(tx, actor, params.id))
			)
			.delete('/ai/assistant/threads/:id', { params: AiThreadIdParam }, ({ inWorkspace, params }) =>
				inWorkspace((tx, actor) => deleteAssistantThread(tx, actor, params.id))
			)
			.post(
				'/ai/assistant/chat',
				{ body: AiAssistantChatRequest },
				async ({ inWorkspace, body, request }) => {
					const baseUrl = deps.baseUrl ?? new URL(request.url).origin
					const wantsStream = request.headers.get('accept')?.includes('text/event-stream') ?? false
					if (!wantsStream) {
						return inWorkspace((_tx, actor) =>
							chatWithAssistant(sql, actor, deps, body, {
								baseUrl,
								signal: request.signal,
								...toolBridges
							})
						)
					}
					const actorSnapshot = await inWorkspace(async (_tx, actor) => actor)
					const encoder = new TextEncoder()
					const runAbort = new AbortController()
					const abortRun = (reason?: unknown) => {
						if (runAbort.signal.aborted) return
						runAbort.abort(reason instanceof Error ? reason : new Error('Assistant client disconnected'))
					}
					const onRequestAbort = () => abortRun(request.signal.reason)
					if (request.signal.aborted) onRequestAbort()
					else request.signal.addEventListener('abort', onRequestAbort, { once: true })
					let streamCancelled = false
					const stream = new ReadableStream<Uint8Array>({
						async start(controller) {
							const emit = (event: string, data: unknown) => {
								if (streamCancelled || runAbort.signal.aborted) return
								try {
									controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
								} catch {
									streamCancelled = true
									abortRun()
								}
							}
							try {
								if (runAbort.signal.aborted) throw runAbort.signal.reason
								await chatWithAssistant(sql, actorSnapshot, deps, body, {
									baseUrl,
									onEvent: emit,
									signal: runAbort.signal,
									...toolBridges
								})
							} catch (err) {
								if (!streamCancelled && !runAbort.signal.aborted) {
									emit('error', {
										message: err instanceof Error ? err.message : 'Assistant request failed'
									})
								}
							} finally {
								request.signal.removeEventListener('abort', onRequestAbort)
								if (!streamCancelled) {
									try {
										controller.close()
									} catch {
										// A racing client disconnect may already have closed the stream.
									}
								}
							}
						},
						cancel(reason) {
							streamCancelled = true
							abortRun(reason)
						}
					})
					return new Response(stream, {
						status: 200,
						headers: {
							'content-type': 'text/event-stream; charset=utf-8',
							'cache-control': 'no-cache, no-transform',
							connection: 'keep-alive'
						}
					})
				}
			)
			.post('/ai/contextual', { body: AiContextualActionRequest }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => runContextualAiAction(sql, actor, deps, body))
			)
			.post('/ai/whiteboard/generate-diagram', { body: BoardAiGenerateBody }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => generateBoardDiagram(sql, actor, deps, body, collabBridge))
			)
			.post('/ai/whiteboard/cluster-stickies', { body: BoardAiClusterBody }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => clusterBoardStickies(sql, actor, deps, body, collabBridge))
			)
			.post('/ai/whiteboard/summarize', { body: BoardAiSummarizeBody }, ({ inWorkspace, body }) =>
				inWorkspace((_tx, actor) => summarizeBoard(sql, actor, deps, body, collabBridge))
			)
	)
}
