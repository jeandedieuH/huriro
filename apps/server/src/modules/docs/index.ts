/**
 * Docs controller & cross-module seam (§5.4, §7.2, §10, M9).
 */
import { CreateWhiteboardBody } from '@huriro/contracts'
import type { Queryable, Sql } from '@huriro/db'
import type { DeploymentMode } from '@huriro/domain'
import { markdownToProseMirrorJson, replaceYDocContent } from '@huriro/editor'
import { Elysia } from 'elysia'
import { withIdempotency } from '../../api/context'
import type { SafeEgressOptions } from '../../api/egress'
import { HttpError } from '../../api/error'
import { renderDocument, splitMdParam } from '../../api/markdown'
import { ApiRateLimiter } from '../../api/rate-limit'
import type { RealtimePubSub } from '../../realtime/pubsub'
import type { BlobStorage } from '../files'
import type { Auth } from '../identity'
import { workspaceDerive } from '../tenancy'
import { authorizeWorkspaceDocAction } from './page-access'
import {
	AddTeamspaceMemberBody,
	BoardCardsQuery,
	BoardGhostAcceptQuery,
	BoardGhostProposalParam,
	BoardOpsBody,
	BoardPdfHtmlExportQuery,
	BoardSvgExportQuery,
	BoardVoteElementParam,
	BoardVoteSessionActionBody,
	BoardVoteSessionParam,
	BookmarkUnfurlBody,
	CastBoardVoteBody,
	CommentParam,
	ConvertBoardStickiesBody,
	CreateBoardVoteSessionBody,
	CreateDocCommentBody,
	CreateDocPageBody,
	CreateDocVersionBody,
	CreateSyncedBlockBody,
	CreateTeamspaceBody,
	DecideAllSuggestionsBody,
	DecideDocSuggestionBody,
	DocAppendBody,
	DocButtonTriggerBody,
	DocImportMarkdownBody,
	DuplicateDocPageBody,
	ExportDocQuery,
	ListPagesQuery,
	MoveDocPageBody,
	OptionalVersionQuery,
	PageGetParam,
	PageIdParam,
	PageSlugParam,
	ProposeDocSuggestionBody,
	PublicDocAssetParam,
	PublicDocParam,
	PublicDocUnlockBody,
	PublicWorkspaceParam,
	ResolveDocCommentBody,
	RestoreDocVersionBody,
	SetDocVerificationBody,
	SplitDocPageBody,
	SuggestionGroupParam,
	SyncedBlockIdParam,
	TeamspaceIdParam,
	TeamspaceMemberParam,
	UndoStickyConversionBody,
	UpdateDocCommentBody,
	UpdateDocContentBody,
	UpdateDocPageBody,
	UpdateSyncedBlockBody,
	UpdateTeamspaceBody,
	UpsertDocPublicShareBody,
	VersionDetailParam
} from './schema'
import {
	acquireCollabRoomAndState,
	appendToDocPage,
	type CollabDirectBridge,
	consumeAndAuthorizeCollabTicket,
	consumeAndAuthorizeGuestCollabTicket,
	createDocComment,
	createDocPage,
	createNamedDocVersion,
	deleteDocComment,
	deleteDocPage,
	duplicateDocPage,
	exportDocPageMarkdown,
	getDocPageBySlugDetail,
	getDocPageDetail,
	getDocPageForRedirect,
	getDocsSnapshotData,
	getDocVersionDetail,
	importDocPageMarkdown,
	issueCollabTicket,
	listAccessibleDocPageAccessRows,
	listAccessibleDocPageIds,
	listAccessibleDocPages,
	listDocVersions,
	moveDocPage,
	persistCollabDocumentState,
	prepareRestoreDocVersion,
	releaseCollabRoomLease,
	renewCollabRoomLease,
	replaceDocPageContent,
	requireDocPageAccess,
	resolveDocComment,
	runDocMaintenanceOnce,
	setDocFavorite,
	splitDocPage,
	updateDocComment,
	updateDocPage,
	verifyCollabTicketSignature,
	verifyLiveCollabSessionAccess,
	verifyLiveGuestCollabAccess
} from './service'
import {
	castBoardVote,
	createBoardVoteSession,
	listBoardVoteSessions,
	removeBoardVote,
	updateBoardVoteSessionStatus
} from './service-board-votes'
import {
	buildPublicDocSetCookieHeader,
	exportDocRich,
	extractPublicDocCookie,
	getDocPublicShare,
	resolvePublicDoc,
	resolvePublicDocAsset,
	resolvePublicDocHeadMetadata,
	resolvePublicDocWithMeta,
	resolvePublicWorkspaceLlmsTxt,
	revokeDocPublicShare,
	signPublicDocUnlockToken,
	upsertDocPublicShare
} from './service-publish-export'
import {
	decideAllDocSuggestions,
	decideDocSuggestion,
	listDocSuggestions,
	proposeDocSuggestion,
	proposeDocSuggestionInTx
} from './service-suggestions'
import {
	acquireSyncedBlockRoomAndState,
	archiveSyncedBlock,
	consumeAndAuthorizeSyncedBlockTicket,
	createSyncedBlock,
	getSyncedBlockDetail,
	issueSyncedBlockCollabTicket,
	listSyncedBlocks,
	persistSyncedBlockCollabState,
	releaseSyncedBlockRoomLease,
	renewSyncedBlockRoomLease,
	updateSyncedBlock,
	verifyLiveSyncedBlockAccess
} from './service-synced-blocks'
import {
	addTeamspaceMember,
	archiveTeamspace,
	createTeamspace,
	listTeamspaceMembers,
	listVisibleTeamspaces,
	removeTeamspaceMember,
	updateTeamspace
} from './service-teamspaces'
import {
	acceptBoardGhostProposal,
	assertWithinBoardLimits,
	type BoardCardBatchResolver,
	convertStickiesToTasks,
	createWhiteboardPage,
	discardBoardGhostProposal,
	exportWhiteboardPdfHtml,
	exportWhiteboardSvg,
	getWhiteboardPeekMetadata,
	readWhiteboardForAi,
	undoConvertStickiesToTasks,
	writeBoardGhostProposal,
	writeBoardOps
} from './service-whiteboards'
import {
	clearDocVerification,
	getDocVerification,
	listDocVerificationsMap,
	runDocVerificationExpiryCheckOnce,
	setDocVerification,
	triggerDocButton,
	unfurlBookmarkUrl
} from './service-wiki'

export { deriveCollabTicketKey, hashCollabTicket, signCollabTicket, TICKET_TTL_MS } from './collab-ticket'
export { DOCS_EVENTS } from './events'
export type { CollabDirectBridge, CollabTicketClaims } from './service'
export {
	acceptBoardGhostProposal,
	acquireCollabRoomAndState,
	acquireSyncedBlockRoomAndState,
	appendToDocPage,
	assertWithinBoardLimits,
	castBoardVote,
	consumeAndAuthorizeCollabTicket,
	consumeAndAuthorizeGuestCollabTicket,
	consumeAndAuthorizeSyncedBlockTicket,
	createBoardVoteSession,
	createDocComment,
	createDocPage,
	createNamedDocVersion,
	createWhiteboardPage,
	deleteDocPage,
	discardBoardGhostProposal,
	duplicateDocPage,
	exportDocPageMarkdown,
	getDocPageBySlugDetail,
	getDocPageDetail,
	getDocPageForRedirect,
	getDocsSnapshotData,
	getWhiteboardPeekMetadata,
	listAccessibleDocPageAccessRows,
	listAccessibleDocPageIds,
	listAccessibleDocPages,
	listBoardVoteSessions,
	listDocVerificationsMap,
	listDocVersions,
	listVisibleTeamspaces,
	moveDocPage,
	persistCollabDocumentState,
	persistSyncedBlockCollabState,
	prepareRestoreDocVersion,
	proposeDocSuggestion,
	proposeDocSuggestionInTx,
	readWhiteboardForAi,
	releaseCollabRoomLease,
	releaseSyncedBlockRoomLease,
	removeBoardVote,
	renewCollabRoomLease,
	renewSyncedBlockRoomLease,
	replaceDocPageContent,
	requireDocPageAccess,
	resolvePublicDocHeadMetadata,
	runDocMaintenanceOnce,
	runDocVerificationExpiryCheckOnce,
	updateBoardVoteSessionStatus,
	updateDocPage,
	verifyCollabTicketSignature,
	verifyLiveCollabSessionAccess,
	verifyLiveGuestCollabAccess,
	verifyLiveSyncedBlockAccess,
	writeBoardGhostProposal,
	writeBoardOps
}

async function resolveDocRedirectMapping(
	tx: Queryable,
	workspaceId: string,
	slugOrIdentifier: string
): Promise<{ localId: string; localType: string } | null> {
	const [row] = await tx<{ localId: string; localType: string }[]>`
		SELECT local_id AS "localId", local_type AS "localType"
		FROM import_mappings
		WHERE workspace_id = ${workspaceId}
			AND local_type = 'doc_page'
			AND upper(remote_identifier) = upper(${slugOrIdentifier})
		ORDER BY created_at DESC
		LIMIT 1
	`
	return row ?? null
}

function markdownWithRobotsResponse(markdown: string, allowSearchIndexing: boolean, privateCache: boolean) {
	return new Response(markdown, {
		status: 200,
		headers: {
			'content-type': 'text/markdown; charset=utf-8',
			'cache-control': privateCache ? 'private, no-store' : 'public, max-age=60',
			...(allowSearchIndexing ? {} : { 'x-robots-tag': 'noindex, nofollow' })
		}
	})
}

/** Unauthenticated public docs endpoints (§4.5 Publish to Web). */
export function docsPublicModule(
	sql: Sql,
	opts?: {
		readonly blobStorage?: BlobStorage | undefined
		readonly collabBridge?: CollabDirectBridge | undefined
		readonly rootSecret?: string | undefined
	}
) {
	// Brute-force protection for password-protected public docs:
	// 10 attempts/min per trusted proxy IP+workspace+slug AND
	// 60 attempts/min aggregate per workspace+slug (§12.6).
	const unlockIpLimiter = new ApiRateLimiter({ limitPerMinute: 10 })
	const unlockSlugLimiter = new ApiRateLimiter({ limitPerMinute: 60 })
	const trustedClientIp = (request: Request): string => {
		const fwdParts = request.headers
			.get('x-forwarded-for')
			?.split(',')
			.map((p) => p.trim())
			.filter(Boolean)
		// Use the rightmost entry (appended by our edge reverse proxy) rather than
		// the spoofable leftmost client-supplied value.
		if (fwdParts && fwdParts.length > 0) {
			return fwdParts[fwdParts.length - 1] ?? 'local'
		}
		return request.headers.get('x-real-ip')?.trim() || 'local'
	}
	const assertUnlockAllowed = (request: Request, workspaceSlug: string, slug: string) => {
		const ipKey = `${trustedClientIp(request)}:${workspaceSlug}:${slug}`
		const ipRl = unlockIpLimiter.check(ipKey)
		if (!ipRl.allowed) {
			throw new HttpError(
				429,
				'rate_limited',
				'Too many unlock attempts',
				'Public document unlock rate limit exceeded; retry after the window resets.',
				undefined,
				{ 'retry-after': String(ipRl.resetSeconds) }
			)
		}
		const slugRl = unlockSlugLimiter.check(`${workspaceSlug}:${slug}`)
		if (!slugRl.allowed) {
			throw new HttpError(
				429,
				'rate_limited',
				'Too many unlock attempts',
				'Too many unlock attempts for this document; retry after the window resets.',
				undefined,
				{ 'retry-after': String(slugRl.resetSeconds) }
			)
		}
	}
	const unlockSecret = opts?.rootSecret ?? 'huriro-dev-public-doc-cookie'
	return new Elysia({ name: 'huriro.docs.public' })
		.get(
			'/public/docs/:workspaceSlug/llms.txt',
			{ params: PublicWorkspaceParam },
			async ({ params, request }) => {
				const origin = new URL(request.url).origin
				const txt = await resolvePublicWorkspaceLlmsTxt(sql, params.workspaceSlug, origin)
				if (!txt) {
					throw new HttpError(404, 'not_found', 'No indexable public documents found for workspace')
				}
				return new Response(txt, {
					status: 200,
					headers: {
						'content-type': 'text/plain; charset=utf-8',
						'cache-control': 'public, max-age=60'
					}
				})
			}
		)
		.get(
			'/public/docs/:workspaceSlug/:publicSlug/assets/:fileId',
			{ params: PublicDocAssetParam },
			async ({ params, headers, request }) => {
				if (!opts?.blobStorage) {
					throw new HttpError(404, 'not_found', 'Asset storage is not configured')
				}
				const headerPassword = headers['x-public-doc-password']
				if (headerPassword) {
					assertUnlockAllowed(request, params.workspaceSlug, params.publicSlug)
				}
				const unlockCookie = extractPublicDocCookie(request.headers.get('cookie'))
				const asset = await resolvePublicDocAsset(sql, {
					workspaceSlug: params.workspaceSlug,
					publicSlug: params.publicSlug,
					fileId: params.fileId,
					blobStorage: opts.blobStorage,
					password: headerPassword,
					unlockCookie,
					secret: unlockSecret,
					collabBridge: opts.collabBridge
				})
				const isProtected = Boolean(headerPassword || unlockCookie)
				const responseHeaders: Record<string, string> = {
					'content-type': asset.contentType,
					'content-disposition': `${asset.inline ? 'inline' : 'attachment'}; filename="${asset.filename}"`,
					'x-content-type-options': 'nosniff',
					'cache-control': isProtected ? 'private, no-store' : 'public, max-age=300',
					...(!asset.inline ? { 'content-security-policy': "default-src 'none'; sandbox" } : {})
				}
				return new Response(Buffer.from(asset.bytes), { status: 200, headers: responseHeaders })
			}
		)
		.get(
			'/public/docs/:workspaceSlug/:publicSlug',
			{ params: PublicDocParam },
			async ({ params, headers, set, request }) => {
				const { id: cleanSlug, markdown } = splitMdParam(params.publicSlug)
				const headerPassword = headers['x-public-doc-password']
				if (headerPassword) {
					assertUnlockAllowed(request, params.workspaceSlug, cleanSlug)
				}
				const unlockCookie = extractPublicDocCookie(request.headers.get('cookie'))
				const doc = await resolvePublicDoc(sql, params.workspaceSlug, cleanSlug, {
					password: headerPassword,
					unlockCookie,
					secret: unlockSecret,
					collabBridge: opts?.collabBridge
				})

				const isProtected = doc.passwordRequired || Boolean(headerPassword) || Boolean(unlockCookie)
				if (!doc.allowSearchIndexing) {
					set.headers['x-robots-tag'] = 'noindex, nofollow'
				}
				set.headers['cache-control'] = isProtected ? 'private, no-store' : 'public, max-age=60'

				if (markdown) {
					if (doc.passwordRequired) {
						throw new HttpError(403, 'invalid_public_doc_password', 'Password required for public document')
					}
					return markdownWithRobotsResponse(doc.markdown, doc.allowSearchIndexing, isProtected)
				}
				return doc
			}
		)
		.post(
			'/public/docs/:workspaceSlug/:publicSlug/unlock',
			{ params: PublicDocParam, body: PublicDocUnlockBody },
			async ({ params, body, set, request }) => {
				assertUnlockAllowed(request, params.workspaceSlug, params.publicSlug)
				const resolved = await resolvePublicDocWithMeta(sql, params.workspaceSlug, params.publicSlug, {
					password: body.password,
					secret: unlockSecret,
					collabBridge: opts?.collabBridge
				})
				if (!resolved.doc.allowSearchIndexing) {
					set.headers['x-robots-tag'] = 'noindex, nofollow'
				}
				set.headers['cache-control'] = 'private, no-store'
				const token = signPublicDocUnlockToken(unlockSecret, {
					workspaceId: resolved.workspaceId,
					pageId: resolved.pageId,
					shareVersion: resolved.shareVersion
				})
				set.headers['set-cookie'] = buildPublicDocSetCookieHeader(token, request.url)
				return resolved.doc
			}
		)
}

export function docsModule(
	sql: Sql,
	auth: Auth | null,
	pubsub?: RealtimePubSub,
	collabBridge?: CollabDirectBridge,
	ticketSecret = 'huriro-dev-collab',
	egressOpts?: SafeEgressOptions,
	integrations?: {
		readonly resolveBoardCards?: BoardCardBatchResolver | undefined
		readonly mode?: DeploymentMode | undefined
		readonly tasksSeam?: import('./service-whiteboards').DocsTaskSeam | undefined
		readonly blobStorage?: BlobStorage | undefined
	}
) {
	const mode = integrations?.mode ?? 'selfhost'
	return (
		new Elysia({ name: 'huriro.docs' })
			.derive(workspaceDerive(sql, auth))
			// ---- Teamspaces (§4.4) ----
			.get('/teamspaces', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listVisibleTeamspaces(tx, actor)
				}))
			)
			.post(
				'/teamspaces',
				{ body: CreateTeamspaceBody },
				async ({ body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: 'POST /api/v1/teamspaces',
							requestBody: body,
							successStatus: 201,
							execute: () => createTeamspace(tx, actor, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body.data
				}
			)
			.patch(
				'/teamspaces/:id',
				{ params: TeamspaceIdParam, body: UpdateTeamspaceBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => updateTeamspace(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					if (body.visibility !== undefined || body.archived === true) {
						await pubsub?.publishCollabReauth?.(workspaceCtx.workspaceId, { reason: 'teamspace_changed' })
					}
					return result.data
				}
			)
			.delete(
				'/teamspaces/:id',
				{ params: TeamspaceIdParam, query: OptionalVersionQuery },
				async ({ params, query, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						archiveTeamspace(tx, actor, params.id, query.version)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					await pubsub?.publishCollabReauth?.(workspaceCtx.workspaceId, { reason: 'teamspace_changed' })
					return { archived: true, data: result.data }
				}
			)
			.get('/teamspaces/:id/members', { params: TeamspaceIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listTeamspaceMembers(tx, actor, params.id)
				}))
			)
			.post(
				'/teamspaces/:id/members',
				{ params: TeamspaceIdParam, body: AddTeamspaceMemberBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => addTeamspaceMember(tx, actor, params.id, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/teamspaces/:id/members/:userId',
				{ params: TeamspaceMemberParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						removeTeamspaceMember(tx, actor, params.id, params.userId)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					await pubsub?.publishCollabReauth?.(workspaceCtx.workspaceId, {
						userId: params.userId,
						reason: 'teamspace_member_removed'
					})
					return { removed: result.removed, userId: params.userId }
				}
			)
			// ---- Synced Blocks & Bookmark Unfurl (must precede /docs/:id) ----
			.get('/docs/synced-blocks', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listSyncedBlocks(tx, actor)
				}))
			)
			.post('/docs/synced-blocks', { body: CreateSyncedBlockBody }, async ({ body, inWorkspace, set }) => {
				const block = await inWorkspace((tx, actor) => createSyncedBlock(tx, actor, body))
				set.status = 201
				return block
			})
			.get('/docs/synced-blocks/:id', { params: SyncedBlockIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getSyncedBlockDetail(tx, actor, params.id))
			)
			.patch(
				'/docs/synced-blocks/:id',
				{ params: SyncedBlockIdParam, body: UpdateSyncedBlockBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const applyTransform = collabBridge?.applySyncedBlockTransform?.bind(collabBridge)
					const deferToBridge = body.markdown !== undefined && Boolean(applyTransform)
					// Step 1: metadata + outbox + audit commit inside the workspace tx.
					await inWorkspace((tx, actor) =>
						updateSyncedBlock(tx, actor, params.id, body, { deferMarkdownToBridge: deferToBridge })
					)
					// Step 2: the live-room content replacement runs only AFTER the tx
					// commits — inside it would self-deadlock on the row lock.
					if (deferToBridge && body.markdown !== undefined && applyTransform) {
						const pmJson = markdownToProseMirrorJson(body.markdown, `synced:${params.id}`)
						await applyTransform(
							workspaceCtx.workspaceId,
							params.id,
							'huriro:synced_block:update',
							workspaceCtx.session.userId,
							(liveDoc) => replaceYDocContent(liveDoc, pmJson, 'huriro:synced_block:update')
						)
						return inWorkspace((tx, actor) => getSyncedBlockDetail(tx, actor, params.id))
					}
					return inWorkspace((tx, actor) => getSyncedBlockDetail(tx, actor, params.id))
				}
			)
			.delete(
				'/docs/synced-blocks/:id',
				{ params: SyncedBlockIdParam, query: OptionalVersionQuery },
				async ({ params, query, inWorkspace }) => {
					const data = await inWorkspace((tx, actor) =>
						archiveSyncedBlock(tx, actor, params.id, query.version)
					)
					return { archived: true, data }
				}
			)
			.post(
				'/docs/synced-blocks/:id/collab-ticket',
				{ params: SyncedBlockIdParam },
				({ params, inWorkspace }) =>
					inWorkspace((tx, actor) => issueSyncedBlockCollabTicket(tx, actor, params.id, ticketSecret))
			)
			.post('/docs/bookmarks/unfurl', { body: BookmarkUnfurlBody }, async ({ body, inWorkspace }) => {
				await inWorkspace((tx, actor) => authorizeWorkspaceDocAction(tx, actor, 'doc.read'))
				return unfurlBookmarkUrl(body.url, egressOpts)
			})
			// ---- Page list, create & read ----
			.get('/docs', { query: ListPagesQuery }, ({ query, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listAccessibleDocPages(tx, actor, query)
				}))
			)
			.post(
				'/docs',
				{ body: CreateDocPageBody },
				async ({ body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: 'POST /api/v1/docs',
							requestBody: body,
							successStatus: 201,
							execute: () => createDocPage(tx, actor, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body.data
				}
			)
			.post(
				'/docs/whiteboards',
				{ body: CreateWhiteboardBody },
				async ({ body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: 'POST /api/v1/docs/whiteboards',
							requestBody: body,
							successStatus: 201,
							execute: () => createWhiteboardPage(tx, actor, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body.data
				}
			)
			.post(
				'/docs/pages/:id/board/ops',
				{ params: PageIdParam, body: BoardOpsBody },
				async ({ params, body, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						writeBoardOps(tx, actor, params.id, body.ops, { collabBridge })
					)
					if (result.cursor > 0 && pubsub) await pubsub.publishCursor(result.page.workspaceId, result.cursor)
					return { data: { appliedInDb: result.appliedInDb, cursor: result.cursor } }
				}
			)
			.get('/docs/pages/:id/board/vote-sessions', { params: PageIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => listBoardVoteSessions(tx, actor, params.id))
			)
			.post(
				'/docs/pages/:id/board/vote-sessions',
				{ params: PageIdParam, body: CreateBoardVoteSessionBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) =>
						createBoardVoteSession(tx, actor, params.id, body, { collabBridge })
					)
					set.status = 201
					await pubsub?.publishCollabSignal?.(workspaceCtx.workspaceId, params.id, 'votes')
					return result
				}
			)
			.post(
				'/docs/pages/:id/board/vote-sessions/:sessionId/votes',
				{ params: BoardVoteSessionParam, body: CastBoardVoteBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) =>
						castBoardVote(tx, actor, params.id, params.sessionId, body.elementId, { collabBridge })
					)
			)
			.delete(
				'/docs/pages/:id/board/vote-sessions/:sessionId/votes/:elementId',
				{ params: BoardVoteElementParam },
				({ params, inWorkspace }) =>
					inWorkspace((tx, actor) =>
						removeBoardVote(tx, actor, params.id, params.sessionId, params.elementId)
					)
			)
			.post(
				'/docs/pages/:id/board/vote-sessions/:sessionId/actions',
				{ params: BoardVoteSessionParam, body: BoardVoteSessionActionBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						updateBoardVoteSessionStatus(tx, actor, params.id, params.sessionId, body.action)
					)
					await pubsub?.publishCollabSignal?.(workspaceCtx.workspaceId, params.id, 'votes')
					return result
				}
			)
			.get(
				'/docs/pages/:id/board/cards',
				{ params: PageIdParam, query: BoardCardsQuery },
				async ({ params, query, inWorkspace }) => {
					const refs = query.ids
						.split(',')
						.map((part) => part.trim())
						.filter(Boolean)
						.slice(0, 100)
						.map((part) => {
							const sep = part.indexOf(':')
							return sep > 0 ? { entityType: part.slice(0, sep), entityId: part.slice(sep + 1) } : null
						})
						.filter((ref): ref is { entityType: string; entityId: string } => ref !== null)
					if (!integrations?.resolveBoardCards) {
						throw new HttpError(501, 'not_implemented', 'Board card metadata resolution is not configured')
					}
					return inWorkspace(async (tx, actor) => {
						await getDocPageDetail(tx, actor, params.id)
						return { data: await integrations.resolveBoardCards?.(tx, actor, refs) }
					})
				}
			)
			.post(
				'/docs/pages/:id/board/convert-stickies',
				{ params: PageIdParam, body: ConvertBoardStickiesBody },
				async ({ params, body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: 'POST /api/v1/docs/pages/:id/board/convert-stickies',
							requestBody: { pageId: params.id, ...body },
							successStatus: 200,
							execute: async () => ({
								data: await convertStickiesToTasks(tx, actor, params.id, body, {
									collabBridge,
									tasksSeam: integrations?.tasksSeam
								})
							})
						})
					)
					set.status = res.status
					return res.body['data']
				}
			)
			.post(
				'/docs/pages/:id/board/undo-sticky-conversion',
				{ params: PageIdParam, body: UndoStickyConversionBody },
				async ({ params, body, inWorkspace }) => ({
					data: await inWorkspace((tx, actor) =>
						undoConvertStickiesToTasks(tx, actor, params.id, body.undoToken, {
							collabBridge,
							tasksSeam: integrations?.tasksSeam
						})
					)
				})
			)
			.get(
				'/docs/pages/:id/board.svg',
				{
					params: PageIdParam,
					query: BoardSvgExportQuery
				},
				async ({ params, query, inWorkspace }) => {
					const svg = await inWorkspace((tx, actor) =>
						exportWhiteboardSvg(tx, actor, params.id, {
							...(integrations?.resolveBoardCards ? { resolveCards: integrations.resolveBoardCards } : {}),
							collabBridge,
							dark: query.dark === '1' || query.dark === 'true',
							transparent: query.transparent === '1' || query.transparent === 'true',
							frameId: query.frameId
						})
					)
					return new Response(svg, {
						status: 200,
						headers: {
							'content-type': 'image/svg+xml; charset=utf-8',
							'cache-control': 'private, no-store'
						}
					})
				}
			)
			.get(
				'/docs/pages/:id/board.pdf-html',
				{
					params: PageIdParam,
					query: BoardPdfHtmlExportQuery
				},
				async ({ params, query, inWorkspace }) => {
					const html = await inWorkspace((tx, actor) =>
						exportWhiteboardPdfHtml(tx, actor, params.id, {
							...(integrations?.resolveBoardCards ? { resolveCards: integrations.resolveBoardCards } : {}),
							collabBridge,
							dark: query.dark === '1' || query.dark === 'true',
							autoPrint: query.autoPrint === '1' || query.autoPrint === 'true'
						})
					)
					return new Response(html, {
						status: 200,
						headers: {
							'content-type': 'text/html; charset=utf-8',
							'cache-control': 'private, no-store'
						}
					})
				}
			)
			.post(
				'/docs/pages/:id/board/ghost/:proposalId/accept',
				{ params: BoardGhostProposalParam, query: BoardGhostAcceptQuery },
				async ({ params, query, workspaceCtx, inWorkspace }) => {
					const appliedLocally = query.appliedLocally === '1' || query.appliedLocally === 'true'
					const res = await inWorkspace((tx, actor) =>
						acceptBoardGhostProposal(tx, actor, params.id, params.proposalId, {
							collabBridge,
							appliedLocally
						})
					)
					if (pubsub && res.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, res.cursor)
					return { accepted: res.accepted, opsCount: res.opsCount }
				}
			)
			.delete(
				'/docs/pages/:id/board/ghost/:proposalId',
				{ params: BoardGhostProposalParam },
				async ({ params, inWorkspace }) =>
					inWorkspace((tx, actor) =>
						discardBoardGhostProposal(tx, actor, params.id, params.proposalId, { collabBridge })
					)
			)
			.post(
				'/docs/import/markdown',
				{ body: DocImportMarkdownBody },
				async ({ body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => importDocPageMarkdown(tx, actor, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.get('/docs/by-slug/:slug', { params: PageSlugParam }, ({ params, workspaceCtx, inWorkspace }) =>
				inWorkspace(async (tx, actor) => {
					try {
						// `.md` representation (§13.1b) — see tasks by-key for why the
						// suffix is detected inside the param.
						const { id: ref, markdown } = splitMdParam(params.slug)
						if (markdown) {
							const page = /^[0-9a-f-]{36}$/i.test(ref)
								? await getDocPageDetail(tx, actor, ref)
								: await getDocPageBySlugDetail(tx, actor, ref)
							const md = await exportDocPageMarkdown(tx, actor, page.page.id)
							return markdownWithRobotsResponse(
								renderDocument({
									id: page.page.id,
									title: page.page.title,
									slug: page.page.slug,
									markdown: md.markdown
								}),
								true,
								true
							)
						}
						const detail = await getDocPageBySlugDetail(tx, actor, params.slug)
						return { ...detail, redirectedFrom: null as string | null }
					} catch (err) {
						if (err instanceof HttpError && err.status === 404) {
							const mapping = await resolveDocRedirectMapping(tx, workspaceCtx.workspaceId, params.slug)
							if (mapping?.localType === 'doc_page') {
								const detail = await getDocPageDetail(tx, actor, mapping.localId)
								return { ...detail, redirectedFrom: params.slug }
							}
						}
						throw err
					}
				})
			)
			// GET /docs/:id accepts `<uuid>.md` too — same pattern as tasks.
			.get('/docs/:id', { params: PageGetParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => {
					const { id: ref, markdown } = splitMdParam(params.id)
					if (!markdown && !/^[0-9a-f-]{36}$/i.test(ref)) {
						throw new HttpError(422, 'validation_failed', 'id must be a uuid (optionally suffixed .md)')
					}
					const detail = /^[0-9a-f-]{36}$/i.test(ref)
						? await getDocPageDetail(tx, actor, ref)
						: await getDocPageBySlugDetail(tx, actor, ref)
					if (!markdown) return detail
					const md = await exportDocPageMarkdown(tx, actor, detail.page.id)
					return markdownWithRobotsResponse(
						renderDocument({
							id: detail.page.id,
							title: detail.page.title,
							slug: detail.page.slug,
							markdown: md.markdown
						}),
						true,
						true
					)
				})
			)
			.patch(
				'/docs/:id',
				{ params: PageIdParam, body: UpdateDocPageBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => updateDocPage(tx, actor, params.id, body))
					// ADR-0037: visibility/lock/archive transitions travel as cursor
					// bumps + delete-tombstone change rows (the sync filter emits a
					// tombstone when visibility tightens past the reader). The old
					// '*' socket revoke matched no socket and never fired.
					if (pubsub && result.cursor > 0) {
						await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					}
					if (
						result.lockedTransition ||
						body.isLocked !== undefined ||
						body.visibility !== undefined ||
						body.teamspaceId !== undefined ||
						body.archived === true
					) {
						await pubsub?.publishCollabReauth?.(workspaceCtx.workspaceId, {
							pageId: params.id,
							reason: 'doc_access_changed'
						})
					}
					return result.data
				}
			)
			.post(
				'/docs/:id/move',
				{ params: PageIdParam, body: MoveDocPageBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => moveDocPage(tx, actor, params.id, body))
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { page: result.data, rebalanced: result.rebalanced }
				}
			)
			.post(
				'/docs/:id/duplicate',
				{ params: PageIdParam, body: DuplicateDocPageBody },
				async ({ params, body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: 'POST /api/v1/docs/:id/duplicate',
							requestBody: { ...body, pageId: params.id },
							successStatus: 201,
							execute: () => duplicateDocPage(tx, actor, params.id, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub && res.body.cursor > 0) {
						await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					}
					return res.body.data
				}
			)
			.delete('/docs/:id', { params: PageIdParam }, async ({ params, workspaceCtx, inWorkspace }) => {
				const result = await inWorkspace((tx, actor) => deleteDocPage(tx, actor, params.id))
				// ADR-0037: delete tombstones flow through the change feed; the old
				// '*' socket revoke matched no socket and never fired.
				if (pubsub && result.cursor > 0) {
					await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				}
				for (const archivedId of result.archivedIds.length > 0 ? result.archivedIds : [params.id]) {
					await pubsub?.publishCollabReauth?.(workspaceCtx.workspaceId, {
						pageId: archivedId,
						reason: 'doc_deleted'
					})
				}
				return { deleted: true, id: result.id, archivedIds: result.archivedIds }
			})
			.post('/docs/:id/favorite', { params: PageIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => setDocFavorite(tx, actor, params.id, true))
			)
			.delete('/docs/:id/favorite', { params: PageIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => setDocFavorite(tx, actor, params.id, false))
			)
			.post(
				'/docs/:id/split',
				{ params: PageIdParam, body: SplitDocPageBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => splitDocPage(tx, actor, params.id, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.post(
				'/docs/:id/append',
				{ params: PageIdParam, body: DocAppendBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const hasBridge = Boolean(collabBridge?.appendNodes)
					const prep = await inWorkspace((tx, actor) =>
						appendToDocPage(tx, actor, params.id, body, hasBridge)
					)
					let finalCursor = prep.cursor
					if (!prep.appliedInDb && collabBridge?.appendNodes) {
						await collabBridge.appendNodes(
							workspaceCtx.workspaceId,
							params.id,
							prep.nodes,
							body.origin ?? 'api:append',
							workspaceCtx.session.userId
						)
						const bounds = await inWorkspace(async (tx) => {
							const [seq] = await tx<{ lastCursor: string | number }[]>`
								SELECT last_cursor AS "lastCursor" FROM workspace_seq WHERE workspace_id = ${workspaceCtx.workspaceId}
							`
							return seq ? Number(seq.lastCursor) : prep.cursor
						})
						finalCursor = bounds
					}
					if (pubsub && finalCursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, finalCursor)
					return inWorkspace((tx, actor) => getDocPageDetail(tx, actor, params.id))
				}
			)
			.put(
				'/docs/:id/content',
				{ params: PageIdParam, body: UpdateDocContentBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const origin = body.origin ?? 'api:content'
					const hasBridge =
						Boolean(collabBridge?.applyYDocTransform) &&
						Boolean(collabBridge?.isRoomLoaded?.(workspaceCtx.workspaceId, params.id))
					const prep = await inWorkspace((tx, actor) =>
						replaceDocPageContent(tx, actor, params.id, body, { hasCollabBridge: hasBridge })
					)
					let finalCursor = prep.cursor
					if (!prep.appliedInDb && prep.pmJson && collabBridge?.applyYDocTransform) {
						const pmJson = prep.pmJson
						await collabBridge.applyYDocTransform(
							workspaceCtx.workspaceId,
							params.id,
							origin,
							workspaceCtx.session.userId,
							(liveDoc) => replaceYDocContent(liveDoc, pmJson, origin)
						)
						const bounds = await inWorkspace(async (tx) => {
							const [seq] = await tx<{ lastCursor: string | number }[]>`
								SELECT last_cursor AS "lastCursor" FROM workspace_seq WHERE workspace_id = ${workspaceCtx.workspaceId}
							`
							return seq ? Number(seq.lastCursor) : prep.cursor
						})
						finalCursor = bounds
					}
					if (pubsub && finalCursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, finalCursor)
					return inWorkspace((tx, actor) => getDocPageDetail(tx, actor, params.id))
				}
			)
			.get(
				'/docs/:id/export',
				{ params: PageIdParam, query: ExportDocQuery },
				async ({ params, query, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						exportDocRich(tx, actor, params.id, query.format ?? 'markdown', query.includeChildren ?? false, {
							includeAssets: query.includeAssets ?? false,
							blobStorage: integrations?.blobStorage,
							collabBridge
						})
					)
					if (result.kind === 'docx') {
						return new Response(Buffer.from(result.bytes), {
							status: 200,
							headers: {
								'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
								'content-disposition': `attachment; filename="${result.filename}"`,
								'cache-control': 'private, no-store'
							}
						})
					}
					if (result.kind === 'zip') {
						return new Response(Buffer.from(result.bytes), {
							status: 200,
							headers: {
								'content-type': 'application/zip',
								'content-disposition': `attachment; filename="${result.filename}"`,
								'cache-control': 'private, no-store',
								...(result.truncated ? { 'x-huriro-export-truncated': 'true' } : {})
							}
						})
					}
					return result.data
				}
			)
			.post('/docs/:id/collab-ticket', { params: PageIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => issueCollabTicket(tx, actor, params.id, ticketSecret))
			)
			.post(
				'/docs/:id/button-trigger',
				{ params: PageIdParam, body: DocButtonTriggerBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const hasBridge = Boolean(collabBridge?.appendNodes)
					const res = await inWorkspace((tx, actor) =>
						triggerDocButton(tx, actor, params.id, body, hasBridge)
					)
					if (res.nodesToAppend && res.nodesToAppend.length > 0 && collabBridge?.appendNodes) {
						await collabBridge.appendNodes(
							workspaceCtx.workspaceId,
							params.id,
							res.nodesToAppend,
							`button:${body.buttonId}`,
							workspaceCtx.session.userId
						)
					}
					if (pubsub && res.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, res.cursor)
					return { triggered: true }
				}
			)
			// ---- Suggestion Mode (§4.3, ADR-0027) ----
			.get('/docs/:id/suggestions', { params: PageIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listDocSuggestions(tx, actor, params.id)
				}))
			)
			.post(
				'/docs/:id/suggestions',
				{ params: PageIdParam, body: ProposeDocSuggestionBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await proposeDocSuggestion(
						inWorkspace,
						workspaceCtx.workspaceId,
						params.id,
						body,
						collabBridge
					)
					set.status = 201
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.post(
				'/docs/:id/suggestions/decide-all',
				{ params: PageIdParam, body: DecideAllSuggestionsBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await decideAllDocSuggestions(
						inWorkspace,
						workspaceCtx.workspaceId,
						params.id,
						body.decision,
						collabBridge
					)
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { updatedCount: result.updatedCount }
				}
			)
			.post(
				'/docs/:id/suggestions/:groupId/decision',
				{ params: SuggestionGroupParam, body: DecideDocSuggestionBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await decideDocSuggestion(
						inWorkspace,
						workspaceCtx.workspaceId,
						params.id,
						params.groupId,
						body.decision,
						collabBridge
					)
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			// ---- Wiki Verification (§4.3) ----
			.get('/docs/:id/verification', { params: PageIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					verification: await getDocVerification(tx, actor, params.id)
				}))
			)
			.put(
				'/docs/:id/verification',
				{ params: PageIdParam, body: SetDocVerificationBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => setDocVerification(tx, actor, params.id, body))
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/docs/:id/verification',
				{ params: PageIdParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => clearDocVerification(tx, actor, params.id))
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { cleared: result.cleared }
				}
			)
			// ---- Publish to Web (§4.5) ----
			.get('/docs/:id/public-share', { params: PageIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					share: await getDocPublicShare(tx, actor, params.id)
				}))
			)
			.put(
				'/docs/:id/public-share',
				{ params: PageIdParam, body: UpsertDocPublicShareBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						upsertDocPublicShare(tx, actor, params.id, body, mode)
					)
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/docs/:id/public-share',
				{ params: PageIdParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => revokeDocPublicShare(tx, actor, params.id))
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { revoked: result.revoked }
				}
			)
			// ---- Versions ----
			.get('/docs/:id/versions', { params: PageIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listDocVersions(tx, actor, params.id, mode)
				}))
			)
			.post(
				'/docs/:id/versions',
				{ params: PageIdParam, body: CreateDocVersionBody },
				async ({ params, body, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) =>
						createNamedDocVersion(tx, actor, params.id, body.label, { collabBridge })
					)
					set.status = 201
					return result.data
				}
			)
			.get('/docs/:id/versions/:versionId', { params: VersionDetailParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getDocVersionDetail(tx, actor, params.id, params.versionId))
			)
			.post(
				'/docs/:id/versions/:versionId/restore',
				{ params: VersionDetailParam, body: RestoreDocVersionBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const roomLoaded = collabBridge?.isRoomLoaded?.(workspaceCtx.workspaceId, params.id) ?? false
					const prep = await inWorkspace((tx, actor) =>
						prepareRestoreDocVersion(tx, actor, params.id, params.versionId, roomLoaded, body.label)
					)
					if (!prep.appliedInDb && collabBridge?.replaceDocument) {
						await collabBridge.replaceDocument(
							workspaceCtx.workspaceId,
							params.id,
							prep.targetState,
							'huriro:restore',
							workspaceCtx.session.userId
						)
					}
					if (pubsub && prep.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, prep.cursor)
					const detail = await inWorkspace((tx, actor) => getDocPageDetail(tx, actor, params.id))
					return { detail, checkpointVersion: prep.checkpointVersion }
				}
			)
			// ---- Anchored comments ----
			.post(
				'/docs/:id/comments',
				{ params: PageIdParam, body: CreateDocCommentBody },
				async ({ params, body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: `POST /api/v1/docs/${params.id}/comments`,
							requestBody: body,
							successStatus: 201,
							execute: () => createDocComment(tx, actor, params.id, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub && res.body.cursor > 0) {
						await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					}
					if (!res.replayed) {
						await pubsub?.publishCollabSignal?.(workspaceCtx.workspaceId, params.id, 'comments')
					}
					return res.body.data
				}
			)
			.patch(
				'/docs/:id/comments/:commentId',
				{ params: CommentParam, body: UpdateDocCommentBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						updateDocComment(tx, actor, params.id, params.commentId, body)
					)
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					await pubsub?.publishCollabSignal?.(workspaceCtx.workspaceId, params.id, 'comments')
					return result.data
				}
			)
			.post(
				'/docs/:id/comments/:commentId/resolve',
				{ params: CommentParam, body: ResolveDocCommentBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						resolveDocComment(tx, actor, params.id, params.commentId, body)
					)
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					await pubsub?.publishCollabSignal?.(workspaceCtx.workspaceId, params.id, 'comments')
					return result.data
				}
			)
			.delete(
				'/docs/:id/comments/:commentId',
				{ params: CommentParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						deleteDocComment(tx, actor, params.id, params.commentId)
					)
					if (pubsub && result.cursor > 0) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					await pubsub?.publishCollabSignal?.(workspaceCtx.workspaceId, params.id, 'comments')
					return { deleted: true, id: result.id }
				}
			)
	)
}
