/**
 * Mail controller & cross-module seam (§14, §7.2).
 *
 * Public pre-tenant routes (inbound parse webhook, provider push) mount BEFORE
 * `workspaceDerive`; they route by opaque token → `resolveInboundRoute`, then
 * open `withWorkspace` for the owning tenant. Everything else is a normal
 * workspace-scoped route over `inWorkspace`.
 */

import {
	ApplyMailMacroBody,
	CompleteDraftReviewBody,
	CompleteMailOAuthBody,
	ContactBody,
	ContactOrganizationBody,
	ConversationTagsBody,
	ConvertToTaskBody,
	CreateMailAccountBody,
	CreateMailIdentityBody,
	CreateMailInboxBody,
	CreateMailNoteBody,
	CreateOutboundConversationBody,
	ForwardConversationBody,
	LinkConversationBody,
	ListConversationsQuery,
	MailBulkTriageBody,
	MailInboxSettingsBody,
	MailMacroBody,
	MailRoutingConfigBody,
	MailSlaPolicyBody,
	MailTagBody,
	MailTemplateBody,
	MergeConversationsBody,
	RenderMailTemplateBody,
	RequestDraftReviewBody,
	SendMailDraftBody,
	SplitConversationBody,
	StartMailOAuthBody,
	UpdateConversationBody,
	UpdateMailAccountBody,
	UpsertMailDraftBody
} from '@huriro/contracts'
import { type Queryable, type Sql, withSystem, withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { Elysia } from 'elysia'
import { readWorkspaceCursor } from '../../api/changelog'
import { HttpError } from '../../api/error'
import type { PresenceRegistry } from '../../realtime/presence-registry'
import type { RealtimePubSub } from '../../realtime/pubsub'
import type { BlobStorage } from '../files'
import type { Auth } from '../identity'
import { type WorkspaceScope, workspaceDerive } from '../tenancy'
import * as mailV2 from './advanced-mail-service'
import { MAIL_EVENTS } from './events'
import { MAIL_PARSE_LIMITS } from './mime'
import { getMailDraft } from './repo'
import {
	InboundTokenParam,
	MailDraftParam,
	MailIdentitiesQuery,
	MailIdParam,
	MailImageProxyQuery,
	MailLinkDocParam,
	MailLinkTaskParam,
	MailOAuthProviderParam,
	MailSyncBody,
	WebhookSyncBody
} from './schema'
import type { MailModuleConfig } from './service'
import * as svc from './service'

export { listMailTags, routeNextConversationInInbox } from './advanced-mail-service'
export {
	acquireMailDraftRoomAndState,
	consumeAndAuthorizeMailDraftTicket,
	persistMailDraftCollabState,
	releaseMailDraftRoomLease,
	renewMailDraftRoomLease
} from './collab'
export { MAIL_EVENTS } from './events'
export { runMailFollowupsOnce, runMailSnoozeWakeupOnce } from './followups'
// Worker seam: capture the workspace cursor a mail write allocated inside the
// tx so it can be published post-commit (ADR-0037).
export { readWorkspaceCursor } from './hints'
export { MAIL_PARSE_LIMITS, MimeParseError, parseMime, sanitizeMailHtml } from './mime'
// Cross-module seam for the sync change-feed filter (ADR-0037): the sync
// module permission-filters mail hint rows by inbox access.
export { accessibleInboxIds } from './policy'
export type { DnsLike, MailPoller, MailTransport, OutboundMail } from './providers'
export {
	createImapPoller,
	createSmtpTransport,
	hashInboundToken,
	nodeDnsResolver
} from './providers'
export type { MailConversationEndpoint, MailModuleConfig, MailOutboxEvent, MailWorkerDeps } from './service'
export {
	completeMailOAuth,
	createAgentDraftReply,
	createAgentNote,
	createNote,
	exportConversation,
	getConversationTimeline,
	getOAuthProviderStatus,
	ingestRawMime,
	listAccounts,
	listConversations,
	processMailOutboxEvent,
	proxyMailImage,
	requestAccountSync,
	requireMailConversationAccess,
	resolveInboundRoute,
	runRetentionSweep,
	sendDueDraft,
	setConversationTagsForAgent,
	startMailOAuth,
	syncAccount,
	updateConversation,
	verifyLiveMailDraftAccess
} from './service'

export function mailModule(
	sql: Sql,
	auth: Auth | null,
	storage: BlobStorage,
	cfg: MailModuleConfig,
	pubsub?: RealtimePubSub,
	presence?: PresenceRegistry
) {
	// ADR-0037: mail mutations write change-feed hints inside the tx — the
	// workspace cursor must be published post-commit or connected clients
	// never learn about them in realtime. readWorkspaceCursor is monotonic,
	// so reading it after the hint write can never under-signal.
	const withCursorPublish = async <T>(
		scope: WorkspaceScope,
		fn: (tx: Queryable, actor: ActorContext) => Promise<T>
	): Promise<T> => {
		const { result, cursor } = await scope.inWorkspace(async (tx, actor) => ({
			result: await fn(tx, actor),
			cursor: await readWorkspaceCursor(tx, scope.workspaceCtx.workspaceId)
		}))
		if (pubsub) await pubsub.publishCursor(scope.workspaceCtx.workspaceId, cursor)
		return result
	}
	return (
		new Elysia({ name: 'huriro.mail' })
			// ---- pre-tenant webhook routes (§12.4: token → workspace resolution) ----
			.post(
				'/mail/inbound/:token',
				{ params: InboundTokenParam, parse: 'arrayBuffer' },
				async ({ params, body, request }) => {
					// Raw MIME arrives as the request body (mta→huriro forward).
					const raw =
						body instanceof ArrayBuffer
							? new Uint8Array(body)
							: body instanceof Uint8Array
								? body
								: new Uint8Array(await request.arrayBuffer())
					if (raw.byteLength === 0) {
						throw new HttpError(422, 'validation_failed', 'Empty message body')
					}
					if (raw.byteLength > MAIL_PARSE_LIMITS.maxBytes) {
						throw new HttpError(413, 'mail_message_too_large', 'Message exceeds inbound size limit')
					}
					const route = await withSystem(sql, (tx) => svc.resolveInboundRoute(tx, params.token))
					if (!route) throw new HttpError(404, 'not_found', 'Unknown inbound address')
					const rawBlobKey = `mail-raw/${route.workspaceId}/inbound/${crypto.randomUUID()}.eml`
					await storage.putQuarantine(rawBlobKey, raw)
					const inboxId =
						route.defaultInboxId ??
						(await withWorkspace(sql, { workspaceId: route.workspaceId }, async (tx) => {
							const [row] = await tx<{ id: string }[]>`
								SELECT id FROM mail_inboxes WHERE workspace_id = ${route.workspaceId} ORDER BY position ASC LIMIT 1
							`
							if (row) return row.id
							const [ins] = await tx<{ id: string }[]>`
								INSERT INTO mail_inboxes (workspace_id, name, position, settings)
								VALUES (${route.workspaceId}, 'Inbox', 'a0', '{}'::jsonb)
								RETURNING id
							`
							if (!ins) throw new HttpError(500, 'internal', 'Failed to create default inbox')
							return ins.id
						}))
					await withWorkspace(
						sql,
						{ workspaceId: route.workspaceId },
						(tx) => tx`
						INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
						VALUES (
							${route.workspaceId},
							'mail_account',
							${route.accountId},
							${MAIL_EVENTS.InboundReceived},
							${tx.json({
								rawBlobKey,
								accountId: route.accountId,
								inboxId,
								byteSize: raw.byteLength
							} as never)}
						)
					`
					)
					return { accepted: true }
				}
			)
			// Provider push notifications (Gmail Pub/Sub, Graph subscriptions) share
			// the same token auth: the opaque token resolves to the account, then
			// a sync event is queued. OIDC token validation is a phase-2 hardening
			// task — the sync itself re-fetches from the provider API.
			.post(
				'/mail/webhook/:token',
				{ params: InboundTokenParam, body: WebhookSyncBody },
				async ({ params }) => {
					const route = await withSystem(sql, (tx) => svc.resolveInboundRoute(tx, params.token))
					if (!route) throw new HttpError(404, 'not_found', 'Unknown webhook token')
					await withWorkspace(
						sql,
						{ workspaceId: route.workspaceId },
						(tx) => tx`
						INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
						VALUES (
							${route.workspaceId},
							'mail_account',
							${route.accountId},
							${MAIL_EVENTS.AccountSyncRequested},
							${tx.json({ accountId: route.accountId, reason: 'webhook' } as never)}
						)
					`
					)
					return { accepted: true }
				}
			)
			// ---- workspace-scoped routes ----
			.derive(workspaceDerive(sql, auth))
			// Authenticated SSRF-safe remote image proxy for mail HTML opt-in.
			.get('/mail/image-proxy', { query: MailImageProxyQuery }, async ({ query, inWorkspace }) => {
				const { bytes, contentType } = await inWorkspace((_tx, actor) =>
					svc.proxyMailImage(actor, query.url, cfg)
				)
				return new Response(bytes as unknown as BodyInit, {
					status: 200,
					headers: {
						'content-type': contentType,
						'content-length': String(bytes.byteLength),
						'x-content-type-options': 'nosniff',
						'content-security-policy': "default-src 'none'",
						'cache-control': 'private, max-age=3600',
						'cross-origin-resource-policy': 'same-origin'
					}
				})
			})
			// OAuth mailbox connection (Gmail & Microsoft Graph)
			.get('/mail/oauth/providers', ({ inWorkspace }) =>
				inWorkspace((_tx, actor) => Promise.resolve(svc.getOAuthProviderStatus(actor, cfg)))
			)
			.post(
				'/mail/oauth/:provider/start',
				{ params: MailOAuthProviderParam, body: StartMailOAuthBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => svc.startMailOAuth(tx, actor, params.provider, body, cfg))
			)
			.post('/mail/oauth/complete', { body: CompleteMailOAuthBody }, async ({ body, inWorkspace }) => {
				const actor = await inWorkspace(async (_tx, resolved) => resolved)
				return svc.completeMailOAuth(sql, actor, body, cfg)
			})
			// Accounts
			.get('/mail/accounts', ({ inWorkspace }) =>
				inWorkspace((tx, actor) => svc.listAccounts(tx, actor, cfg).then((data) => ({ data })))
			)
			.post('/mail/accounts', { body: CreateMailAccountBody }, async ({ body, inWorkspace, set }) => {
				const data = await inWorkspace((tx, actor) => svc.createAccount(tx, actor, body, cfg))
				set.status = 201
				return data
			})
			.get('/mail/accounts/:id', { params: MailIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.getAccount(tx, actor, params.id, cfg))
			)
			.delete('/mail/accounts/:id', { params: MailIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.deleteAccount(tx, actor, params.id))
			)
			.patch(
				'/mail/accounts/:id',
				{ params: MailIdParam, body: UpdateMailAccountBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => svc.updateAccount(tx, actor, params.id, body))
			)
			.post('/mail/accounts/:id/verify-domain', { params: MailIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.verifyAccountDomain(tx, actor, params.id, cfg))
			)
			.post(
				'/mail/accounts/:id/sync',
				{ params: MailIdParam, body: MailSyncBody },
				async ({ params, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) => svc.requestAccountSync(tx, actor, params.id, cfg))
					set.status = 202
					return res
				}
			)
			// Identities
			.get('/mail/identities', { query: MailIdentitiesQuery }, ({ query, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.listIdentities(tx, actor, query.accountId).then((data) => ({ data })))
			)
			.post('/mail/identities', { body: CreateMailIdentityBody }, async ({ body, inWorkspace, set }) => {
				const data = await inWorkspace((tx, actor) => svc.createIdentity(tx, actor, body))
				set.status = 201
				return data
			})
			// Inboxes
			.get('/mail/inboxes', ({ inWorkspace }) =>
				inWorkspace((tx, actor) => svc.listInboxes(tx, actor).then((data) => ({ data })))
			)
			.post(
				'/mail/inboxes',
				{ body: CreateMailInboxBody },
				async ({ body, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) => svc.createInbox(tx, actor, body, cfg.mode))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.cursor)
					return res.data
				}
			)
			.delete('/mail/inboxes/:id', { params: MailIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.deleteInbox(tx, actor, params.id))
			)
			// Conversations
			.get('/mail/conversations', { query: ListConversationsQuery }, ({ query, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.listConversations(tx, actor, query))
			)
			.get('/mail/conversations/:id/timeline', { params: MailIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.getConversationTimeline(tx, actor, params.id))
			)
			.patch(
				'/mail/conversations/:id',
				{ params: MailIdParam, body: UpdateConversationBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const res = await inWorkspace((tx, actor) => svc.updateConversation(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.cursor)
					return res.data
				}
			)
			.post('/mail/conversations/:id/merge', { params: MailIdParam, body: MergeConversationsBody }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) => svc.mergeConversations(tx, actor, ctx.params.id, ctx.body))
			)
			.post(
				'/mail/conversations/:id/notes',
				{ params: MailIdParam, body: CreateMailNoteBody },
				async (ctx) => {
					const data = await withCursorPublish(ctx, (tx, actor) =>
						svc.createNote(tx, actor, ctx.params.id, ctx.body)
					)
					ctx.set.status = 201
					return data
				}
			)
			.post(
				'/mail/conversations/:id/links',
				{ params: MailIdParam, body: LinkConversationBody },
				async (ctx) => {
					if (ctx.body.taskId) {
						const taskId = ctx.body.taskId
						await withCursorPublish(ctx, (tx, actor) => svc.linkTask(tx, actor, ctx.params.id, taskId))
					} else if (ctx.body.pageId) {
						const pageId = ctx.body.pageId
						await withCursorPublish(ctx, (tx, actor) => svc.linkDoc(tx, actor, ctx.params.id, pageId))
					} else {
						throw new HttpError(422, 'validation_failed', 'taskId or pageId required')
					}
					ctx.set.status = 204
				}
			)
			.delete('/mail/conversations/:id/links/tasks/:taskId', { params: MailLinkTaskParam }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) => svc.unlinkTask(tx, actor, ctx.params.id, ctx.params.taskId))
			)
			.delete('/mail/conversations/:id/links/docs/:pageId', { params: MailLinkDocParam }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) => svc.unlinkDoc(tx, actor, ctx.params.id, ctx.params.pageId))
			)
			.post(
				'/mail/conversations/:id/convert-to-task',
				{ params: MailIdParam, body: ConvertToTaskBody },
				(ctx) => withCursorPublish(ctx, (tx, actor) => svc.convertToTask(tx, actor, ctx.params.id, ctx.body))
			)
			.get('/mail/conversations/:id/export', { params: MailIdParam }, async ({ params, inWorkspace }) => {
				const { json, emls } = await inWorkspace((tx, actor) =>
					svc.exportConversation(tx, actor, params.id, storage)
				)
				return {
					conversation: json.conversation,
					messages: json.messages,
					emlCount: emls.length,
					exportedAt: new Date().toISOString()
				}
			})
			// Drafts
			.post(
				'/mail/conversations/:id/drafts',
				{ params: MailIdParam, body: UpsertMailDraftBody },
				async ({ params, body, inWorkspace, set }) => {
					const data = await inWorkspace((tx, actor) => svc.upsertDraft(tx, actor, params.id, body))
					set.status = 201
					return data
				}
			)
			.patch(
				'/mail/drafts/:draftId',
				{ params: MailDraftParam, body: UpsertMailDraftBody },
				({ params, body, inWorkspace }) =>
					inWorkspace(async (tx, actor) => {
						const draft = await getMailDraft(tx, actor.workspaceId, params.draftId)
						if (!draft) throw new HttpError(404, 'not_found', 'Draft not found')
						return svc.upsertDraft(tx, actor, draft.conversationId, body, params.draftId)
					})
			)
			.post('/mail/drafts/:draftId/lock', { params: MailDraftParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.lockDraft(tx, actor, params.draftId))
			)
			.delete('/mail/drafts/:draftId/lock', { params: MailDraftParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.unlockDraft(tx, actor, params.draftId))
			)
			.post('/mail/drafts/:draftId/send', { params: MailDraftParam, body: SendMailDraftBody }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) =>
					svc.sendDraft(
						tx,
						actor,
						ctx.params.draftId,
						{
							undoSeconds: ctx.body.undoSeconds,
							scheduledSendAt: ctx.body.scheduledSendAt,
							expectedVersion: ctx.body.expectedVersion
						},
						cfg
					)
				)
			)
			.post('/mail/drafts/:draftId/review', { params: MailDraftParam, body: RequestDraftReviewBody }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) => svc.requestDraftReview(tx, actor, ctx.params.draftId, ctx.body))
			)
			.post(
				'/mail/drafts/:draftId/review/complete',
				{ params: MailDraftParam, body: CompleteDraftReviewBody },
				(ctx) =>
					withCursorPublish(ctx, (tx, actor) =>
						svc.completeDraftReview(tx, actor, ctx.params.draftId, ctx.body)
					)
			)
			.post('/mail/drafts/:draftId/collab-ticket', { params: MailDraftParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => svc.issueDraftCollabTicket(tx, actor, params.draftId, cfg))
			)
			.post('/mail/drafts/:draftId/undo', { params: MailDraftParam }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) => svc.undoSend(tx, actor, ctx.params.draftId))
			)
			.delete('/mail/drafts/:draftId', { params: MailDraftParam }, async ({ params, inWorkspace }) => {
				await inWorkspace((tx, actor) => svc.discardDraft(tx, actor, params.draftId))
				return { deleted: true }
			})
			// M11 proactive compose / forward / thread split.
			.post('/mail/outbound', { body: CreateOutboundConversationBody }, async (ctx) => {
				const data = await withCursorPublish(ctx, (tx, actor) =>
					mailV2.createOutboundConversation(tx, actor, ctx.body)
				)
				ctx.set.status = 201
				return data
			})
			.post(
				'/mail/conversations/:id/forward',
				{ params: MailIdParam, body: ForwardConversationBody },
				async (ctx) => {
					const data = await withCursorPublish(ctx, (tx, actor) =>
						mailV2.forwardConversation(tx, actor, ctx.params.id, ctx.body)
					)
					ctx.set.status = 201
					return data
				}
			)
			.post(
				'/mail/conversations/:id/split',
				{ params: MailIdParam, body: SplitConversationBody },
				async (ctx) => {
					const data = await withCursorPublish(ctx, (tx, actor) =>
						mailV2.splitConversation(tx, actor, ctx.params.id, ctx.body)
					)
					ctx.set.status = 201
					return data
				}
			)
			// Contacts and organizations.
			.get('/mail/contacts', ({ inWorkspace, query }) =>
				inWorkspace((tx, actor) =>
					mailV2.listContacts(tx, actor, typeof query['q'] === 'string' ? query['q'] : undefined)
				)
			)
			.post('/mail/contacts', { body: ContactBody }, async ({ body, inWorkspace, set }) => {
				const data = await inWorkspace((tx, actor) => mailV2.upsertContact(tx, actor, body))
				set.status = 201
				return data
			})
			.patch(
				'/mail/contacts/:id',
				{ params: MailIdParam, body: ContactBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => mailV2.upsertContact(tx, actor, body, params.id))
			)
			.get('/mail/contact-organizations', ({ inWorkspace }) =>
				inWorkspace((tx, actor) => mailV2.listContactOrganizations(tx, actor))
			)
			.post(
				'/mail/contact-organizations',
				{ body: ContactOrganizationBody },
				async ({ body, inWorkspace, set }) => {
					const data = await inWorkspace((tx, actor) => mailV2.upsertContactOrganization(tx, actor, body))
					set.status = 201
					return data
				}
			)
			.patch(
				'/mail/contact-organizations/:id',
				{ params: MailIdParam, body: ContactOrganizationBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => mailV2.upsertContactOrganization(tx, actor, body, params.id))
			)
			// Tags.
			.get('/mail/tags', ({ inWorkspace, query }) =>
				inWorkspace((tx, actor) =>
					mailV2.listMailTags(tx, actor, typeof query['inboxId'] === 'string' ? query['inboxId'] : undefined)
				)
			)
			.post('/mail/tags', { body: MailTagBody }, async ({ body, inWorkspace, set }) => {
				const data = await inWorkspace((tx, actor) => mailV2.createMailTag(tx, actor, body))
				set.status = 201
				return data
			})
			.delete('/mail/tags/:id', { params: MailIdParam }, async ({ params, inWorkspace }) => {
				await inWorkspace((tx, actor) => mailV2.deleteMailTag(tx, actor, params.id))
				return { deleted: true }
			})
			.get('/mail/conversations/:id/tags', { params: MailIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => mailV2.listConversationTags(tx, actor, params.id))
			)
			.put('/mail/conversations/:id/tags', { params: MailIdParam, body: ConversationTagsBody }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) =>
					mailV2.setConversationTags(tx, actor, ctx.params.id, ctx.body.tagIds)
				)
			)
			// Templates/snippets.
			.get('/mail/templates', ({ inWorkspace, query }) =>
				inWorkspace((tx, actor) =>
					mailV2.listMailTemplates(tx, actor, {
						inboxId: typeof query['inboxId'] === 'string' ? query['inboxId'] : undefined
					})
				)
			)
			.post('/mail/templates', { body: MailTemplateBody }, async ({ body, inWorkspace, set }) => {
				const data = await inWorkspace((tx, actor) => mailV2.upsertMailTemplate(tx, actor, body))
				set.status = 201
				return data
			})
			.patch(
				'/mail/templates/:id',
				{ params: MailIdParam, body: MailTemplateBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => mailV2.upsertMailTemplate(tx, actor, body, params.id))
			)
			.delete('/mail/templates/:id', { params: MailIdParam }, async ({ params, inWorkspace }) => {
				await inWorkspace((tx, actor) => mailV2.deleteMailTemplate(tx, actor, params.id))
				return { deleted: true }
			})
			.post(
				'/mail/templates/:id/render',
				{ params: MailIdParam, body: RenderMailTemplateBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => mailV2.renderMailTemplate(tx, actor, params.id, body.variables ?? {}))
			)
			// Macros and bulk triage.
			.get('/mail/macros', ({ inWorkspace, query }) =>
				inWorkspace((tx, actor) =>
					mailV2.listMailMacros(
						tx,
						actor,
						typeof query['inboxId'] === 'string' ? query['inboxId'] : undefined
					)
				)
			)
			.post('/mail/macros', { body: MailMacroBody }, async ({ body, inWorkspace, set }) => {
				const data = await inWorkspace((tx, actor) =>
					mailV2.upsertMailMacro(tx, actor, body, undefined, cfg.mode)
				)
				set.status = 201
				return data
			})
			.patch(
				'/mail/macros/:id',
				{ params: MailIdParam, body: MailMacroBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => mailV2.upsertMailMacro(tx, actor, body, params.id, cfg.mode))
			)
			.delete('/mail/macros/:id', { params: MailIdParam }, async ({ params, inWorkspace }) => {
				await inWorkspace((tx, actor) => mailV2.deleteMailMacro(tx, actor, params.id))
				return { deleted: true }
			})
			.post('/mail/macros/:id/apply', { params: MailIdParam, body: ApplyMailMacroBody }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) =>
					mailV2.applyMailMacro(tx, actor, ctx.params.id, ctx.body.conversationIds)
				)
			)
			.post('/mail/bulk-triage', { body: MailBulkTriageBody }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) => mailV2.bulkTriageConversations(tx, actor, ctx.body))
			)
			// Split-inbox metadata, routing and SLA administration.
			.patch(
				'/mail/inboxes/:id/settings',
				{ params: MailIdParam, body: MailInboxSettingsBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => mailV2.updateInboxSettings(tx, actor, params.id, body))
			)
			.get('/mail/inboxes/:id/routing', { params: MailIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => mailV2.getMailRoutingConfig(tx, actor, params.id))
			)
			.put(
				'/mail/inboxes/:id/routing',
				{ params: MailIdParam, body: MailRoutingConfigBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => mailV2.upsertMailRoutingConfig(tx, actor, params.id, body))
			)
			.post('/mail/conversations/:id/route', { params: MailIdParam }, (ctx) =>
				withCursorPublish(ctx, (tx, actor) =>
					mailV2.routeConversationRoundRobin(tx, actor, ctx.params.id, presence)
				)
			)
			.get('/mail/sla-policies', ({ inWorkspace, query }) =>
				inWorkspace((tx, actor) =>
					mailV2.listMailSlaPolicies(
						tx,
						actor,
						typeof query['inboxId'] === 'string' ? query['inboxId'] : undefined
					)
				)
			)
			.post('/mail/sla-policies', { body: MailSlaPolicyBody }, async ({ body, inWorkspace, set }) => {
				const data = await inWorkspace((tx, actor) =>
					mailV2.upsertMailSlaPolicy(tx, actor, body, undefined, cfg.mode)
				)
				set.status = 201
				return data
			})
			.patch(
				'/mail/sla-policies/:id',
				{ params: MailIdParam, body: MailSlaPolicyBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => mailV2.upsertMailSlaPolicy(tx, actor, body, params.id, cfg.mode))
			)
			.delete('/mail/sla-policies/:id', { params: MailIdParam }, async ({ params, inWorkspace }) => {
				await inWorkspace((tx, actor) => mailV2.deleteMailSlaPolicy(tx, actor, params.id))
				return { deleted: true }
			})
			.get('/mail/sla-analytics', ({ inWorkspace, query }) =>
				inWorkspace((tx, actor) =>
					mailV2.mailSlaAnalytics(
						tx,
						actor,
						typeof query['inboxId'] === 'string' ? query['inboxId'] : undefined
					)
				)
			)
	)
}
