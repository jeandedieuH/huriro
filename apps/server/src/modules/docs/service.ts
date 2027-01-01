/**
 * Docs domain service (§7.3, §8.4, §10):
 *   authorize → validate/version check → domain rows + outbox + audit
 *   → change_log cursor LAST in the same transaction.
 */
import type {
	BoardBackgroundKind,
	CollabTicketResponse,
	CreateDocCommentBody,
	CreateDocPageBody,
	DocAppendBody,
	DocCommentDto,
	DocCoverGradient,
	DocExportMarkdownResponse,
	DocImportMarkdownBody,
	DocPageDetailDto,
	DocPageDto,
	DocPageKind,
	DocPublicShareDto,
	DocSuggestionDto,
	DocVerificationDto,
	DocVersionDetailDto,
	DocVersionDto,
	DuplicateDocPageBody,
	MoveDocPageBody,
	ResolveDocCommentBody,
	SplitDocPageBody,
	UpdateDocCommentBody,
	UpdateDocContentBody,
	UpdateDocPageBody
} from '@huriro/contracts'
import { type Queryable, uuid7 } from '@huriro/db'
import {
	type ActorContext,
	type DeploymentMode,
	generateKeyBetween,
	needsRebalance,
	rebalanceKeys
} from '@huriro/domain'
import {
	appendProseMirrorNodesToYDoc,
	createEmptyYDocState,
	type DocTemplateEmbedRefs,
	diffVersionText,
	extractDocumentContent,
	extractPersonHandleMentions,
	getBuiltinDocTemplate,
	markdownToProseMirrorJson,
	type ProseMirrorNodeJson,
	prosemirrorJsonToYDoc,
	replaceYDocContent,
	resolveProseMirrorAnchor,
	resolveTextAnchor,
	sanitizeProseMirrorJson,
	ydocToMarkdown,
	ydocToProseMirrorJson
} from '@huriro/editor'
import {
	applyBoardTemplate,
	BOARD_MAX_ELEMENTS,
	BOARD_SIZE_MAX_BYTES,
	boardToMarkdownOutline,
	countBoardElements,
	createEmptyBoardState,
	createEmptyBoardYDoc,
	extractBoardText,
	getBoardElementsMap,
	getBuiltinBoardTemplate,
	renderBoardThumbnailSvg,
	replaceBoardContent
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import { appendChange, appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { getWorkspaceEntitlements } from '../../api/entitlements'
import { deleteEntityLinksFor } from '../../api/entity-links'
import { HttpError } from '../../api/error'
import { grantAcl } from '../tenancy'
import {
	type CollabDirectBridge,
	type CollabTicketClaims,
	deriveCollabTicketKey,
	hashCollabTicket,
	signCollabTicket,
	TICKET_TTL_MS,
	verifyCollabTicketSignature
} from './collab-ticket'
import { DOCS_EVENTS } from './events'
import {
	assertPageUnlocked,
	assertValidClientId,
	assertWithinMaxDocSize,
	authorizeLoadedDocPage,
	authorizeWorkspaceDocAction,
	ensureUniqueDocSlug,
	isPlaceholderDocSlug,
	requireDocPageAccess,
	slugifyDocTitle,
	throwStaleVersion
} from './page-access'
import { isAdminDocBypass } from './policy'
import {
	acquireOrRenewRoomLease,
	archiveDocSubtreeRows,
	auditDocsAction,
	consumeCollabTicketRow,
	deleteExpiredCollabTickets,
	emitDocsEvent,
	expireRoomLease,
	getDocCommentById,
	getDocPageById,
	getDocPageBySlug,
	getDocStateRow,
	getDocVersionWithState,
	getLastSiblingDocPosition,
	getLatestAutoDocVersion,
	getPreviousDocVersionPlainText,
	getSubtreeMaxDepth,
	insertCollabTicketRow,
	insertDocCommentRow,
	insertDocPageRow,
	insertDocStateRow,
	insertDocVersionRow,
	listDocCommentsForPage,
	listDocVersionRows,
	listSiblingDocPositions,
	listVisibleDocPageAccessRows,
	listVisibleDocPages,
	resolveDocCommentRow,
	saveFencedDocState,
	saveUnfencedDocState,
	setDocCommentAnchorOrphaned,
	setDocFavoriteRow,
	softDeleteDocCommentRow,
	thinAutoDocVersions,
	updateDocCommentRow,
	updateDocPageParentAndPosition,
	updateDocPageRow,
	updateDocPositionOnly
} from './repo'
import {
	getDocPublicShareByPageId,
	getDocVerificationRow,
	getTeamspaceById,
	listDocSuggestionRows,
	revokeDocPublicShareRow
} from './repo-wiki'
import { reconcileBoardEntityLinks } from './service-board-links'
import { syncDocSuggestionsFromYDoc } from './service-suggestions'
import { applyTeamspaceDefaultAcls, requireTeamspaceWriteAccess } from './service-teamspaces'
import { reconcileDocBacklinks } from './service-wiki'

const MAX_DOC_DEPTH = 20
const AUTO_VERSION_INTERVAL_MS = 10 * 60 * 1000

export {
	type CollabDirectBridge,
	type CollabTicketClaims,
	deriveCollabTicketKey,
	requireDocPageAccess,
	signCollabTicket,
	slugifyDocTitle,
	verifyCollabTicketSignature
}

async function rebalanceDocSiblings(
	tx: Queryable,
	workspaceId: string,
	parentId: string | null
): Promise<void> {
	const siblings = await listSiblingDocPositions(tx, workspaceId, parentId)
	if (siblings.length === 0) return
	const freshKeys = rebalanceKeys(siblings.length)
	for (let i = 0; i < siblings.length; i++) {
		const s = siblings[i]
		const key = freshKeys[i]
		if (s && key && s.position !== key) {
			await updateDocPositionOnly(tx, workspaceId, s.id, key)
		}
	}
}

function buildDetailDto(args: {
	readonly page: DocPageDto
	readonly state: Buffer | Uint8Array
	readonly stateVector: Buffer | Uint8Array
	readonly byteSize: number
	readonly plainText: string
	readonly headings: readonly { blockId: string; level: number; text: string; offset: number }[]
	readonly comments: DocCommentDto[]
	readonly canWrite: boolean
	readonly canComment: boolean
	readonly canShare: boolean
	readonly canVerify: boolean
	readonly canPublish: boolean
	readonly verification: DocVerificationDto | null
	readonly publicShare: DocPublicShareDto | null
	readonly suggestions: DocSuggestionDto[]
}): DocPageDetailDto {
	return {
		page: args.page,
		stateBase64: Buffer.from(args.state).toString('base64'),
		stateVectorBase64: Buffer.from(args.stateVector).toString('base64'),
		byteSize: args.byteSize,
		plainText: args.plainText,
		headings: [...args.headings],
		comments: args.comments,
		canWrite: args.canWrite,
		canComment: args.canComment,
		canShare: args.canShare,
		canVerify: args.canVerify,
		canPublish: args.canPublish,
		verification: args.verification,
		publicShare: args.publicShare,
		suggestions: args.suggestions
	}
}

// ---------- Listing & Sync Helpers ----------

export async function listAccessibleDocPages(
	tx: Queryable,
	actor: ActorContext,
	query?: {
		readonly includeArchived?: boolean
		readonly includeTemplates?: boolean
		readonly parentId?: string
		readonly teamspaceId?: string
	}
): Promise<DocPageDto[]> {
	if (actor.membership !== 'active') return []
	return listVisibleDocPages(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		isGuest: actor.roleKey === 'guest',
		bypassAcl: isAdminDocBypass(actor),
		includeArchived: query?.includeArchived ?? false,
		includeTemplates: query?.includeTemplates ?? false,
		parentId: query?.parentId,
		teamspaceId: query?.teamspaceId
	})
}

/** Id/archive-state-only visibility rows for sync change-feed filtering. */
export async function listAccessibleDocPageAccessRows(
	tx: Queryable,
	actor: ActorContext,
	pageIds: readonly string[]
): Promise<{ readonly id: string; readonly archivedAt: string | null }[]> {
	if (actor.membership !== 'active' || pageIds.length === 0) return []
	return listVisibleDocPageAccessRows(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		isGuest: actor.roleKey === 'guest',
		bypassAcl: isAdminDocBypass(actor),
		pageIds
	})
}

export async function listAccessibleDocPageIds(tx: Queryable, actor: ActorContext): Promise<Set<string>> {
	const pages = await listAccessibleDocPages(tx, actor, { includeTemplates: true })
	return new Set(pages.map((p) => p.id))
}

export async function getDocsSnapshotData(
	tx: Queryable,
	actor: ActorContext,
	scopePageId?: string
): Promise<{ readonly docPages: DocPageDto[] }> {
	const pages = await listAccessibleDocPages(tx, actor, { includeTemplates: true })
	if (!scopePageId) {
		return { docPages: pages }
	}
	return {
		docPages: pages.filter((p) => p.id === scopePageId || p.parentId === scopePageId)
	}
}

export async function getDocPageDetail(
	tx: Queryable,
	actor: ActorContext,
	pageId: string
): Promise<DocPageDetailDto> {
	const { page, canWrite, canComment, canShare, canVerify, canPublish } = await requireDocPageAccess(
		tx,
		actor,
		pageId,
		'doc.read'
	)
	const [stateRow, comments, verification, publicShare, suggestions] = await Promise.all([
		getDocStateRow(tx, actor.workspaceId, page.id),
		listDocCommentsForPage(tx, actor.workspaceId, page.id),
		getDocVerificationRow(tx, actor.workspaceId, page.id),
		getDocPublicShareByPageId(tx, actor.workspaceId, page.id),
		listDocSuggestionRows(tx, actor.workspaceId, page.id)
	])
	if (!stateRow) {
		const empty = page.pageKind === 'whiteboard' ? createEmptyBoardState() : createEmptyYDocState()
		return buildDetailDto({
			page,
			state: empty.state,
			stateVector: empty.stateVector,
			byteSize: empty.state.byteLength,
			plainText: '',
			headings: [],
			comments,
			canWrite,
			canComment,
			canShare,
			canVerify,
			canPublish,
			verification,
			publicShare,
			suggestions
		})
	}
	return buildDetailDto({
		page,
		state: stateRow.state,
		stateVector: stateRow.stateVector,
		byteSize: stateRow.byteSize,
		plainText: stateRow.plainText,
		headings: stateRow.headings,
		comments,
		canWrite,
		canComment,
		canShare,
		canVerify,
		canPublish,
		verification,
		publicShare,
		suggestions
	})
}

export async function getDocPageBySlugDetail(
	tx: Queryable,
	actor: ActorContext,
	slug: string
): Promise<DocPageDetailDto> {
	const loaded = await getDocPageBySlug(tx, actor.workspaceId, slug, actor.userId)
	if (!loaded || loaded.archivedAt !== null) {
		throw new HttpError(404, 'not_found', 'Document page not found')
	}
	const { page, canWrite, canComment, canShare, canVerify, canPublish } = await authorizeLoadedDocPage(
		tx,
		actor,
		loaded,
		'doc.read'
	)
	const [stateRow, comments, verification, publicShare, suggestions] = await Promise.all([
		getDocStateRow(tx, actor.workspaceId, page.id),
		listDocCommentsForPage(tx, actor.workspaceId, page.id),
		getDocVerificationRow(tx, actor.workspaceId, page.id),
		getDocPublicShareByPageId(tx, actor.workspaceId, page.id),
		listDocSuggestionRows(tx, actor.workspaceId, page.id)
	])
	if (!stateRow) {
		const empty = page.pageKind === 'whiteboard' ? createEmptyBoardState() : createEmptyYDocState()
		return buildDetailDto({
			page,
			state: empty.state,
			stateVector: empty.stateVector,
			byteSize: empty.state.byteLength,
			plainText: '',
			headings: [],
			comments,
			canWrite,
			canComment,
			canShare,
			canVerify,
			canPublish,
			verification,
			publicShare,
			suggestions
		})
	}
	return buildDetailDto({
		page,
		state: stateRow.state,
		stateVector: stateRow.stateVector,
		byteSize: stateRow.byteSize,
		plainText: stateRow.plainText,
		headings: stateRow.headings,
		comments,
		canWrite,
		canComment,
		canShare,
		canVerify,
		canPublish,
		verification,
		publicShare,
		suggestions
	})
}

// ---------- Page CRUD, Tree Move & Favorites ----------

export async function createDocPage(
	tx: Queryable,
	actor: ActorContext,
	input: CreateDocPageBody,
	opts?: {
		readonly skipChangeLog?: boolean
		readonly canvasChannelId?: string | null
		readonly bypassWorkspaceDocWriteAuth?: boolean
		readonly boardBackground?: BoardBackgroundKind | undefined
		readonly docEmbeds?: DocTemplateEmbedRefs | undefined
	}
): Promise<{ readonly data: DocPageDto; readonly cursor: number }> {
	assertValidClientId(input.id, 'doc_page.id')

	let parent: DocPageDto | null = null
	if (input.parentId) {
		const access = await requireDocPageAccess(tx, actor, input.parentId, 'doc.write')
		parent = access.page
		if (parent.canvasChannelId) {
			throw new HttpError(422, 'validation_failed', 'Channel canvases cannot contain child pages')
		}
		if (parent.depth + 1 > MAX_DOC_DEPTH) {
			throw new HttpError(422, 'validation_failed', `Maximum page nesting depth (${MAX_DOC_DEPTH}) reached`)
		}
	} else if (!opts?.bypassWorkspaceDocWriteAuth) {
		await authorizeWorkspaceDocAction(tx, actor, 'doc.write')
	}

	const teamspaceId = input.teamspaceId === undefined ? (parent?.teamspaceId ?? null) : input.teamspaceId
	if (teamspaceId) {
		await requireTeamspaceWriteAccess(tx, actor, teamspaceId)
	}

	const pageId = input.id ?? uuid7()
	const visibility = input.visibility ?? parent?.visibility ?? 'workspace'
	const slug = await ensureUniqueDocSlug(tx, actor.workspaceId, input.slug, input.title, pageId)
	const path = parent ? `${parent.path}/${pageId}` : pageId
	const depth = parent ? parent.depth + 1 : 0

	const lastPos = await getLastSiblingDocPosition(tx, actor.workspaceId, input.parentId ?? null)
	const position = input.position ?? generateKeyBetween(lastPos, null)

	let tplIcon: string | null = null
	let tplCoverGradient: DocCoverGradient | null = null
	let tplFontStyle: DocPageDto['fontStyle']
	let tplFullWidth: boolean | undefined

	const pageKind: DocPageKind = input.pageKind === 'whiteboard' ? 'whiteboard' : 'doc'
	let ydoc = new Y.Doc()
	if (pageKind === 'whiteboard') {
		const builtinBoardTpl = input.templateId ? getBuiltinBoardTemplate(input.templateId) : null
		const resolvedBg = opts?.boardBackground ?? builtinBoardTpl?.recommendedBackground
		ydoc = createEmptyBoardYDoc(resolvedBg ? { background: resolvedBg } : undefined)
		if (input.templateId) {
			if (builtinBoardTpl) {
				applyBoardTemplate(
					ydoc,
					builtinBoardTpl.id,
					`tpl:${builtinBoardTpl.id}`,
					{ x: 0, y: 0 },
					{
						includeSampleContent: input.includeSampleContent ?? true
					}
				)
			} else {
				const tplPage = await getDocPageById(tx, actor.workspaceId, input.templateId, actor.userId)
				if (
					!tplPage ||
					tplPage.archivedAt !== null ||
					!tplPage.isTemplate ||
					tplPage.pageKind !== 'whiteboard'
				) {
					ydoc.destroy()
					throw new HttpError(404, 'not_found', 'Whiteboard template not found')
				}
				await authorizeLoadedDocPage(tx, actor, tplPage, 'doc.read')
				const tplState = await getDocStateRow(tx, actor.workspaceId, tplPage.id)
				if (tplState) {
					replaceBoardContent(ydoc, new Uint8Array(tplState.state), `tpl:${tplPage.id}`)
				}
			}
		}
	} else if (input.markdown && input.markdown.trim().length > 0) {
		const pmJson = markdownToProseMirrorJson(input.markdown, `create:${pageId}`)
		ydoc = prosemirrorJsonToYDoc(pmJson)
	} else if (input.templateId) {
		const builtin = getBuiltinDocTemplate(input.templateId)
		if (builtin) {
			const pmJson = builtin.buildDocument({
				includeSampleContent: input.includeSampleContent ?? true,
				...(opts?.docEmbeds ? { embeds: opts.docEmbeds } : {})
			})
			ydoc = prosemirrorJsonToYDoc(pmJson as unknown as Record<string, unknown>)
			tplIcon = builtin.emoji
			tplCoverGradient = builtin.coverGradient
			tplFontStyle = builtin.fontStyle
			tplFullWidth = builtin.fullWidth
		} else {
			const tplPage = await getDocPageById(tx, actor.workspaceId, input.templateId, actor.userId)
			if (!tplPage || tplPage.archivedAt !== null || !tplPage.isTemplate) {
				throw new HttpError(404, 'not_found', 'Document template not found')
			}
			await authorizeLoadedDocPage(tx, actor, tplPage, 'doc.read')
			const tplState = await getDocStateRow(tx, actor.workspaceId, tplPage.id)
			if (tplState) {
				const sourceDoc = new Y.Doc()
				try {
					Y.applyUpdate(sourceDoc, new Uint8Array(tplState.state))
					const json = ydocToProseMirrorJson(sourceDoc)
					ydoc = prosemirrorJsonToYDoc(json)
				} finally {
					sourceDoc.destroy()
				}
			} else {
				const empty = createEmptyYDocState()
				Y.applyUpdate(ydoc, empty.state)
			}
		}
	} else {
		const empty = createEmptyYDocState()
		Y.applyUpdate(ydoc, empty.state)
	}

	const stateBytes = Y.encodeStateAsUpdate(ydoc)
	const stateVectorBytes = Y.encodeStateVector(ydoc)
	let extracted: ReturnType<typeof extractDocumentContent>
	if (pageKind === 'whiteboard') {
		if (stateBytes.byteLength > BOARD_SIZE_MAX_BYTES) {
			ydoc.destroy()
			throw new HttpError(413, 'board_too_large', 'Whiteboard exceeds maximum size')
		}
		const boardExtracted = extractBoardText(ydoc)
		extracted = {
			plainText: boardExtracted.plainText,
			headings: boardExtracted.headings,
			blocks: boardExtracted.blocks,
			mentions: [],
			referencedLinks: [],
			syncedBlockIds: []
		}
	} else {
		assertWithinMaxDocSize(stateBytes)
		extracted = extractDocumentContent(ydoc)
	}
	ydoc.destroy()

	const page = await insertDocPageRow(tx, {
		id: pageId,
		workspaceId: actor.workspaceId,
		parentId: input.parentId ?? null,
		teamspaceId,
		path,
		depth,
		slug,
		title: input.title,
		icon: input.icon !== undefined ? input.icon : tplIcon,
		coverGradient: input.coverGradient !== undefined ? input.coverGradient : tplCoverGradient,
		fontStyle: input.fontStyle ?? tplFontStyle ?? 'sans',
		fullWidth: input.fullWidth ?? tplFullWidth ?? false,
		smallText: input.smallText ?? false,
		visibility,
		pageKind,
		isTemplate: input.isTemplate ?? false,
		position,
		createdBy: actor.userId,
		byteSize: stateBytes.byteLength,
		canvasChannelId: opts?.canvasChannelId ?? null
	})

	await insertDocStateRow(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		state: stateBytes,
		stateVector: stateVectorBytes,
		byteSize: stateBytes.byteLength,
		plainText: extracted.plainText,
		headings: extracted.headings
	})

	await reconcileDocBacklinks(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		referencedLinks: extracted.referencedLinks,
		mentions: extracted.mentions,
		actorId: actor.principalId
	})

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_page',
		aggregateId: page.id,
		eventType: DOCS_EVENTS.PageCreated,
		payload: {
			pageId: page.id,
			title: page.title,
			slug: page.slug,
			visibility: page.visibility,
			canvasChannelId: page.canvasChannelId ?? null,
			pageKind: page.pageKind,
			plainText: extracted.plainText,
			headings: extracted.headings,
			blocks: extracted.blocks,
			actorId: actor.principalId
		}
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.page.created',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { slug: page.slug, visibility: page.visibility, teamspaceId }
	})

	if (visibility === 'private' && actor.kind === 'user') {
		await grantAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'doc_page',
			resourceId: page.id,
			principalType: 'user',
			principalId: actor.userId,
			permission: 'manage',
			grantedBy: actor.userId
		})
	}

	if (teamspaceId) {
		await applyTeamspaceDefaultAcls(tx, actor.workspaceId, teamspaceId, page.id, actor.userId)
	}

	// Fractional-index rebalancing must complete before cursor allocation so
	// appendChange stays strictly LAST in the write transaction.
	if (needsRebalance([position])) {
		await rebalanceDocSiblings(tx, actor.workspaceId, page.parentId)
	}
	const refreshedPage = (await getDocPageById(tx, actor.workspaceId, page.id, actor.userId)) ?? page

	const cursor = opts?.skipChangeLog
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_page',
				entityId: refreshedPage.id,
				action: 'upsert',
				scope: [`doc_page:${refreshedPage.id}`, `visibility:${refreshedPage.visibility}`],
				payload: refreshedPage as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})

	return { data: refreshedPage, cursor }
}

export async function updateDocPage(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: UpdateDocPageBody
): Promise<{ readonly data: DocPageDto; readonly cursor: number; readonly lockedTransition?: boolean }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')

	if (page.isLocked && input.isLocked !== false) {
		assertPageUnlocked(page)
	}

	if (page.canvasChannelId) {
		if (input.visibility !== undefined && input.visibility !== page.visibility) {
			throw new HttpError(
				422,
				'validation_failed',
				'Channel canvas visibility follows its channel and cannot be changed'
			)
		}
		if (input.teamspaceId !== undefined && input.teamspaceId !== page.teamspaceId) {
			throw new HttpError(422, 'validation_failed', 'Channel canvases cannot be moved into a teamspace')
		}
		if (input.isTemplate !== undefined && input.isTemplate !== page.isTemplate) {
			throw new HttpError(422, 'validation_failed', 'Channel canvases cannot be converted into templates')
		}
		if (input.archived === false && page.archivedAt !== null) {
			throw new HttpError(
				422,
				'validation_failed',
				'Archived channel canvases cannot be restored; create a fresh canvas'
			)
		}
		if (input.isLocked !== undefined && input.isLocked !== (page.isLocked ?? false)) {
			await requireDocPageAccess(tx, actor, pageId, 'doc.verify')
		}
	} else {
		if (input.visibility !== undefined && input.visibility !== page.visibility) {
			await requireDocPageAccess(tx, actor, pageId, 'doc.share')
		}

		if (
			input.teamspaceId !== undefined &&
			input.teamspaceId !== page.teamspaceId &&
			input.teamspaceId !== null
		) {
			await requireTeamspaceWriteAccess(tx, actor, input.teamspaceId)
		}
	}

	if (page.version !== input.version) {
		throwStaleVersion(
			'Document page',
			page.version,
			input.version,
			page as unknown as Record<string, unknown>
		)
	}

	// When a page still carries an auto-generated placeholder slug (e.g. `untitled-514ece`)
	// and gets a meaningful title without an explicit slug override, derive its real slug.
	const shouldRegenerateSlug =
		input.slug === undefined &&
		input.title !== undefined &&
		input.title !== page.title &&
		!page.canvasChannelId &&
		isPlaceholderDocSlug(page.slug) &&
		slugifyDocTitle(input.title) !== 'untitled'

	const nextSlug =
		input.slug !== undefined && input.slug !== page.slug
			? await ensureUniqueDocSlug(tx, actor.workspaceId, input.slug, input.title ?? page.title, page.id)
			: shouldRegenerateSlug
				? await ensureUniqueDocSlug(tx, actor.workspaceId, undefined, input.title ?? page.title, page.id)
				: page.slug

	const nextVisibility = input.visibility ?? page.visibility
	const nextArchivedAt =
		input.archived === true ? new Date().toISOString() : input.archived === false ? null : page.archivedAt
	const nextIsLocked = input.isLocked === undefined ? (page.isLocked ?? false) : input.isLocked
	const lockedTransition = !(page.isLocked ?? false) && nextIsLocked
	const nextLockedBy =
		input.isLocked === undefined ? (page.lockedBy ?? null) : nextIsLocked ? actor.userId : null
	const nextLockedAt =
		input.isLocked === undefined ? (page.lockedAt ?? null) : nextIsLocked ? new Date().toISOString() : null

	if (
		input.coverFileId !== undefined &&
		input.coverFileId !== null &&
		input.coverFileId !== (page.coverFileId ?? null)
	) {
		// `files` has no soft-delete column; the meaningful gate is the
		// antivirus scan verdict instead.
		const [coverFile] = await tx<{ id: string; scanStatus: string }[]>`
			SELECT id, scan_status AS "scanStatus" FROM files
			WHERE workspace_id = ${actor.workspaceId}
				AND id = ${input.coverFileId}
		`
		if (!coverFile) {
			throw new HttpError(404, 'not_found', 'Cover file not found')
		}
		if (coverFile.scanStatus === 'infected') {
			throw new HttpError(422, 'validation_failed', 'Infected file cannot be used as cover')
		}
	}

	const updated = await updateDocPageRow(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		userId: actor.userId,
		expectedVersion: input.version,
		teamspaceId: input.teamspaceId === undefined ? (page.teamspaceId ?? null) : input.teamspaceId,
		title: input.title ?? page.title,
		slug:
			page.canvasChannelId && page.archivedAt === null && nextArchivedAt !== null
				? `${nextSlug}--archived-${page.id}`
				: nextSlug,
		icon: input.icon === undefined ? page.icon : input.icon,
		coverFileId: input.coverFileId === undefined ? (page.coverFileId ?? null) : input.coverFileId,
		coverGradient: input.coverGradient === undefined ? (page.coverGradient ?? null) : input.coverGradient,
		coverPositionY: input.coverPositionY ?? page.coverPositionY ?? 50,
		fontStyle: input.fontStyle ?? page.fontStyle ?? 'sans',
		fullWidth: input.fullWidth ?? page.fullWidth ?? false,
		smallText: input.smallText ?? page.smallText ?? false,
		isLocked: nextIsLocked,
		lockedBy: nextLockedBy,
		lockedAt: nextLockedAt,
		visibility: nextVisibility,
		isTemplate: input.isTemplate ?? page.isTemplate,
		archivedAt: nextArchivedAt
	})

	if (!updated) {
		const latest = await getDocPageById(tx, actor.workspaceId, pageId, actor.userId)
		throwStaleVersion(
			'Document page',
			latest?.version ?? page.version,
			input.version,
			(latest ?? page) as unknown as Record<string, unknown>
		)
	}

	if (nextVisibility === 'private' && page.visibility === 'workspace' && actor.kind === 'user') {
		await grantAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'doc_page',
			resourceId: updated.id,
			principalType: 'user',
			principalId: actor.userId,
			permission: 'manage',
			grantedBy: actor.userId
		})
	}

	const stateRow = await getDocStateRow(tx, actor.workspaceId, updated.id)
	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_page',
		aggregateId: updated.id,
		eventType: DOCS_EVENTS.PageUpdated,
		payload: {
			pageId: updated.id,
			title: updated.title,
			slug: updated.slug,
			visibility: updated.visibility,
			isLocked: updated.isLocked ?? false,
			plainText: stateRow?.plainText ?? '',
			headings: stateRow?.headings ?? [],
			actorId: actor.principalId
		}
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.page.updated',
		targetType: 'doc_page',
		targetId: updated.id,
		metadata: { slug: updated.slug, visibility: updated.visibility, isLocked: updated.isLocked ?? false }
	})

	const isNewlyArchived = page.archivedAt === null && updated.archivedAt !== null
	const becamePrivate = page.visibility === 'workspace' && updated.visibility === 'private'
	let movedIntoPrivateTeamspace = false
	if (updated.teamspaceId && updated.teamspaceId !== (page.teamspaceId ?? null)) {
		const nextTs = await getTeamspaceById(tx, actor.workspaceId, updated.teamspaceId)
		if (nextTs?.visibility === 'private') {
			movedIntoPrivateTeamspace = true
		}
	}
	if (isNewlyArchived || becamePrivate || movedIntoPrivateTeamspace) {
		const revokedShare = await revokeDocPublicShareRow(tx, actor.workspaceId, updated.id)
		if (revokedShare) {
			const reason = isNewlyArchived
				? 'page_archived'
				: becamePrivate
					? 'visibility_private'
					: 'teamspace_private'
			await emitDocsEvent(tx, {
				workspaceId: actor.workspaceId,
				aggregate: 'doc_public_share',
				aggregateId: revokedShare.id,
				eventType: DOCS_EVENTS.PublicShareRevoked,
				payload: {
					pageId: updated.id,
					shareId: revokedShare.id,
					publicSlug: revokedShare.publicSlug,
					reason,
					actorId: actor.principalId
				}
			})
			await auditDocsAction(tx, {
				workspaceId: actor.workspaceId,
				actorType: actor.kind === 'agent' ? 'agent' : 'user',
				actorId: actor.principalId,
				action: 'doc.public_share.auto_revoked',
				targetType: 'doc_page',
				targetId: updated.id,
				metadata: { publicSlug: revokedShare.publicSlug, reason }
			})
		}
	}
	if (isNewlyArchived && updated.canvasChannelId) {
		await tx`
			UPDATE chat_channels
			SET
				canvas_page_id = CASE WHEN canvas_page_id = ${updated.id} THEN NULL ELSE canvas_page_id END,
				whiteboard_page_id = CASE WHEN whiteboard_page_id = ${updated.id} THEN NULL ELSE whiteboard_page_id END
			WHERE workspace_id = ${actor.workspaceId}
				AND id = ${updated.canvasChannelId}
				AND (canvas_page_id = ${updated.id} OR whiteboard_page_id = ${updated.id})
		`
	}
	const changePayload: Record<string, unknown> = {
		...(updated as unknown as Record<string, unknown>),
		...(nextVisibility !== page.visibility ? { previousVisibility: page.visibility } : {})
	}
	const cursor = updated.canvasChannelId
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_page',
				entityId: updated.id,
				action: isNewlyArchived ? 'delete' : 'upsert',
				scope: [`doc_page:${updated.id}`, `visibility:${updated.visibility}`],
				payload: isNewlyArchived ? null : changePayload,
				actorId: actor.principalId
			})

	return { data: updated, cursor, lockedTransition }
}

export async function moveDocPage(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: MoveDocPageBody
): Promise<{ readonly data: DocPageDto; readonly rebalanced: boolean; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	assertPageUnlocked(page)
	if (page.canvasChannelId) {
		throw new HttpError(422, 'validation_failed', 'Channel canvases cannot be moved into the docs hierarchy')
	}
	if (page.version !== input.version) {
		throwStaleVersion(
			'Document page',
			page.version,
			input.version,
			page as unknown as Record<string, unknown>
		)
	}

	if (input.parentId === page.id) {
		throw new HttpError(422, 'validation_failed', 'Cannot move a page inside itself')
	}

	let targetParent: DocPageDto | null = null
	if (input.parentId !== null) {
		const parentAccess = await requireDocPageAccess(tx, actor, input.parentId, 'doc.write')
		targetParent = parentAccess.page
		if (targetParent.canvasChannelId) {
			throw new HttpError(422, 'validation_failed', 'Pages cannot be moved under a channel canvas')
		}
		if (targetParent.path === page.path || targetParent.path.startsWith(`${page.path}/`)) {
			throw new HttpError(422, 'validation_failed', 'Cannot move a page into its own descendant')
		}
	}

	const maxSubtreeDepth = await getSubtreeMaxDepth(tx, actor.workspaceId, page.path)
	const subtreeHeight = Math.max(0, maxSubtreeDepth - page.depth)
	const newDepth = targetParent ? targetParent.depth + 1 : 0
	if (newDepth + subtreeHeight > MAX_DOC_DEPTH) {
		throw new HttpError(
			422,
			'validation_failed',
			`Move exceeds maximum page nesting depth (${MAX_DOC_DEPTH})`
		)
	}

	const siblings = await listSiblingDocPositions(tx, actor.workspaceId, input.parentId)
	const otherSiblings = siblings.filter((s) => s.id !== page.id)
	let newPosition: string
	if (input.position) {
		newPosition = input.position
	} else {
		const afterItem = input.afterPageId ? otherSiblings.find((s) => s.id === input.afterPageId) : undefined
		const beforeItem = input.beforePageId ? otherSiblings.find((s) => s.id === input.beforePageId) : undefined
		let lower = afterItem?.position ?? null
		let upper = beforeItem?.position ?? null
		if (!afterItem && !beforeItem) {
			lower = otherSiblings.at(-1)?.position ?? null
		} else if (afterItem && !beforeItem) {
			const idx = otherSiblings.findIndex((s) => s.id === afterItem.id)
			upper = idx >= 0 ? (otherSiblings[idx + 1]?.position ?? null) : null
		} else if (!afterItem && beforeItem) {
			const idx = otherSiblings.findIndex((s) => s.id === beforeItem.id)
			lower = idx > 0 ? (otherSiblings[idx - 1]?.position ?? null) : null
		}
		if (lower !== null && upper !== null && lower >= upper) {
			await rebalanceDocSiblings(tx, actor.workspaceId, input.parentId)
			const rebalancedSibs = (await listSiblingDocPositions(tx, actor.workspaceId, input.parentId)).filter(
				(s) => s.id !== page.id
			)
			const a = input.afterPageId
				? (rebalancedSibs.find((s) => s.id === input.afterPageId)?.position ?? null)
				: null
			const b = input.beforePageId
				? (rebalancedSibs.find((s) => s.id === input.beforePageId)?.position ?? null)
				: null
			newPosition = generateKeyBetween(a, b)
		} else {
			newPosition = generateKeyBetween(lower, upper)
		}
	}

	// Moving across the teamspace boundary re-scopes the whole subtree: the
	// actor needs write access to the destination container.
	// Reordering among root siblings (parentId null) is not a teamspace move:
	// only re-containerize when moving under an explicit target parent. Moving
	// out of a teamspace goes through PATCH with teamspaceId: null instead.
	const nextTeamspaceId =
		targetParent !== null ? (targetParent.teamspaceId ?? null) : (page.teamspaceId ?? null)
	const teamspaceChanged = targetParent !== null && nextTeamspaceId !== (page.teamspaceId ?? null)
	if (teamspaceChanged && targetParent?.teamspaceId) {
		await requireTeamspaceWriteAccess(tx, actor, targetParent.teamspaceId)
	}

	const newPath = targetParent ? `${targetParent.path}/${page.id}` : page.id
	const { updated, movedIds } = await updateDocPageParentAndPosition(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		userId: actor.userId,
		expectedVersion: input.version,
		newParentId: input.parentId,
		newPosition,
		oldPath: page.path,
		newPath,
		oldDepth: page.depth,
		newDepth,
		...(teamspaceChanged ? { newTeamspaceId: nextTeamspaceId } : {})
	})

	if (!updated) {
		const latest = await getDocPageById(tx, actor.workspaceId, pageId, actor.userId)
		throwStaleVersion(
			'Document page',
			latest?.version ?? page.version,
			input.version,
			(latest ?? page) as unknown as Record<string, unknown>
		)
	}

	const didRebalance = needsRebalance([newPosition])
	let finalUpdated = updated
	let rebalancedSiblingIds: string[] = []
	if (didRebalance) {
		const preRebalanceSiblings = await listSiblingDocPositions(tx, actor.workspaceId, input.parentId)
		rebalancedSiblingIds = preRebalanceSiblings.map((sib) => sib.id).filter((id) => !movedIds.includes(id))
		await rebalanceDocSiblings(tx, actor.workspaceId, input.parentId)
		const refreshed = await getDocPageById(tx, actor.workspaceId, pageId, actor.userId)
		if (refreshed) finalUpdated = refreshed
	}

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_page',
		aggregateId: finalUpdated.id,
		eventType: DOCS_EVENTS.PageMoved,
		payload: {
			pageId: updated.id,
			parentId: updated.parentId,
			movedIds,
			actorId: actor.principalId
		}
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.page.moved',
		targetType: 'doc_page',
		targetId: updated.id,
		metadata: { parentId: updated.parentId, movedCount: movedIds.length }
	})

	const changes: ChangeLogEntry[] = []
	const changeIds = [...new Set([...movedIds, ...rebalancedSiblingIds])]
	for (const id of changeIds) {
		const movedRow =
			id === finalUpdated.id ? finalUpdated : await getDocPageById(tx, actor.workspaceId, id, actor.userId)
		if (!movedRow) continue
		changes.push({
			entityType: 'doc_page',
			entityId: movedRow.id,
			action: 'reorder',
			scope: [`doc_page:${movedRow.id}`, `visibility:${movedRow.visibility}`],
			payload: movedRow as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
	}
	const cursor = await appendChanges(tx, actor.workspaceId, changes)

	return { data: finalUpdated, rebalanced: didRebalance, cursor }
}

export async function duplicateDocPage(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input?: DuplicateDocPageBody
): Promise<{ readonly data: DocPageDto; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	if (page.canvasChannelId) {
		throw new HttpError(422, 'validation_failed', 'Channel canvases cannot be duplicated')
	}
	const title = (input?.title?.trim() || `${page.title} (copy)`).slice(0, 200)
	const sourceState = await getDocStateRow(tx, actor.workspaceId, page.id)
	const created = await createDocPage(tx, actor, {
		parentId: page.parentId,
		teamspaceId: page.teamspaceId ?? null,
		title,
		visibility: page.visibility,
		icon: page.icon,
		pageKind: page.pageKind ?? 'doc',
		coverGradient: (page.coverGradient ?? null) as DocCoverGradient | null,
		fontStyle: page.fontStyle ?? 'sans',
		fullWidth: page.fullWidth ?? false,
		smallText: page.smallText ?? false,
		...(input?.position ? { position: input.position } : {})
	})

	if (sourceState) {
		const ydoc = new Y.Doc()
		try {
			Y.applyUpdate(ydoc, new Uint8Array(sourceState.state))
			const nextState = Y.encodeStateAsUpdate(ydoc)
			const nextVector = Y.encodeStateVector(ydoc)
			if (page.pageKind === 'whiteboard') {
				if (nextState.byteLength > BOARD_SIZE_MAX_BYTES) {
					throw new HttpError(413, 'board_too_large', 'Whiteboard exceeds maximum size')
				}
				if (countBoardElements(ydoc) > BOARD_MAX_ELEMENTS) {
					throw new HttpError(422, 'board_element_limit', 'Whiteboard exceeds maximum element limit')
				}
				const extracted = extractBoardText(ydoc)
				await saveUnfencedDocState(tx, {
					workspaceId: actor.workspaceId,
					pageId: created.data.id,
					state: nextState,
					stateVector: nextVector,
					byteSize: nextState.byteLength,
					plainText: extracted.plainText,
					headings: extracted.headings
				})
				await reconcileBoardEntityLinks(tx, {
					workspaceId: actor.workspaceId,
					pageId: created.data.id,
					ydoc,
					actorId: actor.principalId
				})
				await emitDocsEvent(tx, {
					workspaceId: actor.workspaceId,
					aggregate: 'doc_page',
					aggregateId: created.data.id,
					eventType: DOCS_EVENTS.StateSaved,
					payload: {
						pageId: created.data.id,
						title: created.data.title,
						slug: created.data.slug,
						visibility: created.data.visibility,
						pageKind: 'whiteboard',
						plainText: extracted.plainText,
						headings: extracted.headings,
						blocks: extracted.blocks,
						newMentionUserIds: [],
						newMentionHandles: [],
						actorId: actor.principalId
					}
				})
			} else {
				assertWithinMaxDocSize(nextState)
				const extracted = extractDocumentContent(ydoc)
				await saveUnfencedDocState(tx, {
					workspaceId: actor.workspaceId,
					pageId: created.data.id,
					state: nextState,
					stateVector: nextVector,
					byteSize: nextState.byteLength,
					plainText: extracted.plainText,
					headings: extracted.headings
				})
				await reconcileDocBacklinks(tx, {
					workspaceId: actor.workspaceId,
					pageId: created.data.id,
					referencedLinks: extracted.referencedLinks,
					mentions: extracted.mentions,
					actorId: actor.principalId
				})
				await emitDocsEvent(tx, {
					workspaceId: actor.workspaceId,
					aggregate: 'doc_page',
					aggregateId: created.data.id,
					eventType: DOCS_EVENTS.StateSaved,
					payload: {
						pageId: created.data.id,
						title: created.data.title,
						slug: created.data.slug,
						visibility: created.data.visibility,
						pageKind: created.data.pageKind ?? 'doc',
						plainText: extracted.plainText,
						headings: extracted.headings,
						blocks: extracted.blocks,
						newMentionUserIds: [],
						newMentionHandles: [],
						actorId: actor.principalId
					}
				})
			}
		} finally {
			ydoc.destroy()
		}
	}

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.page.duplicated',
		targetType: 'doc_page',
		targetId: created.data.id,
		metadata: { sourcePageId: page.id, pageKind: page.pageKind ?? 'doc' }
	})

	const refreshed =
		(await getDocPageById(tx, actor.workspaceId, created.data.id, actor.userId)) ?? created.data
	return { data: refreshed, cursor: created.cursor }
}

export async function deleteDocPage(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	expectedVersion?: number
): Promise<{ readonly id: string; readonly archivedIds: string[]; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	assertPageUnlocked(page)
	if (expectedVersion !== undefined && page.version !== expectedVersion) {
		throwStaleVersion(
			'Document page',
			page.version,
			expectedVersion,
			page as unknown as Record<string, unknown>
		)
	}

	// Deleting a subtree is a write on every descendant: reject when any
	// descendant is locked or outside the actor's write access.
	const descendants = await tx<{ id: string; isLocked: boolean }[]>`
		SELECT id, is_locked AS "isLocked" FROM doc_pages
		WHERE workspace_id = ${actor.workspaceId}
			AND archived_at IS NULL
			AND path LIKE ${`${page.path}/%`}
	`
	for (const desc of descendants) {
		if (desc.isLocked) {
			throw new HttpError(409, 'doc_locked', 'A locked descendant document cannot be deleted')
		}
		const descPage = await getDocPageById(tx, actor.workspaceId, desc.id, actor.userId)
		if (!descPage) {
			throw new HttpError(403, 'forbidden', 'Cannot delete a subtree containing inaccessible pages')
		}
		await authorizeLoadedDocPage(tx, actor, descPage, 'doc.write')
	}

	const archived = await archiveDocSubtreeRows(tx, actor.workspaceId, page.path)
	if (page.canvasChannelId) {
		await tx`
			UPDATE chat_channels
			SET
				canvas_page_id = CASE WHEN canvas_page_id = ${page.id} THEN NULL ELSE canvas_page_id END,
				whiteboard_page_id = CASE WHEN whiteboard_page_id = ${page.id} THEN NULL ELSE whiteboard_page_id END
			WHERE workspace_id = ${actor.workspaceId}
				AND id = ${page.canvasChannelId}
				AND (canvas_page_id = ${page.id} OR whiteboard_page_id = ${page.id})
		`
	}
	const archivedIds = archived.map((r) => r.id)
	for (const row of archived) {
		const revokedShare = await revokeDocPublicShareRow(tx, actor.workspaceId, row.id)
		if (revokedShare) {
			await emitDocsEvent(tx, {
				workspaceId: actor.workspaceId,
				aggregate: 'doc_public_share',
				aggregateId: revokedShare.id,
				eventType: DOCS_EVENTS.PublicShareRevoked,
				payload: {
					pageId: row.id,
					shareId: revokedShare.id,
					publicSlug: revokedShare.publicSlug,
					reason: 'page_deleted',
					actorId: actor.principalId
				}
			})
			await auditDocsAction(tx, {
				workspaceId: actor.workspaceId,
				actorType: actor.kind === 'agent' ? 'agent' : 'user',
				actorId: actor.principalId,
				action: 'doc.public_share.auto_revoked',
				targetType: 'doc_page',
				targetId: row.id,
				metadata: { publicSlug: revokedShare.publicSlug, reason: 'page_deleted' }
			})
		}
		await emitDocsEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'doc_page',
			aggregateId: row.id,
			eventType: DOCS_EVENTS.PageDeleted,
			payload: { pageId: row.id, title: row.title, slug: row.slug, actorId: actor.principalId }
		})
	}

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.page.deleted',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { archivedCount: archivedIds.length }
	})

	// Archiving a subtree makes every descendant unavailable through the docs
	// access seam, so every archived page's polymorphic edges are cleaned up in
	// this transaction (ADR-0033 — entity_links carries no endpoint FKs).
	for (const archivedId of archivedIds) {
		await deleteEntityLinksFor(tx, {
			workspaceId: actor.workspaceId,
			entityType: 'doc_page',
			entityId: archivedId,
			actorId: actor.principalId
		})
	}

	const changes: ChangeLogEntry[] = archived.map((row) => ({
		entityType: 'doc_page',
		entityId: row.id,
		action: 'delete',
		scope: [`doc_page:${row.id}`, `visibility:${row.visibility}`],
		payload: null,
		actorId: actor.principalId
	}))
	const cursor = page.canvasChannelId ? 0 : await appendChanges(tx, actor.workspaceId, changes)

	return { id: page.id, archivedIds, cursor }
}

export async function setDocFavorite(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	favorite: boolean
): Promise<{ readonly data: DocPageDto }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	if (page.canvasChannelId) {
		throw new HttpError(
			422,
			'validation_failed',
			'Channel canvases and boards live in Chat and cannot be favorited in Docs'
		)
	}
	await setDocFavoriteRow(tx, actor.workspaceId, actor.userId, pageId, favorite)
	const refreshed = await getDocPageById(tx, actor.workspaceId, pageId, actor.userId)
	if (!refreshed) throw new HttpError(404, 'not_found', 'Document page not found')
	return { data: refreshed }
}

// ---------- Split, Append, Import & Export ----------

export async function splitDocPage(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: SplitDocPageBody
): Promise<{ readonly data: DocPageDto; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	assertPageUnlocked(page)
	if (page.pageKind === 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Whiteboard pages cannot be split')
	}
	if (page.canvasChannelId) {
		throw new HttpError(422, 'validation_failed', 'Channel canvases cannot be split into the docs hierarchy')
	}
	let markdown = input.markdown ?? ''
	if (!markdown && input.headingBlockId) {
		const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
		if (stateRow) {
			const ydoc = new Y.Doc()
			Y.applyUpdate(ydoc, new Uint8Array(stateRow.state))
			const json = ydocToProseMirrorJson(ydoc)
			const content = Array.isArray(json['content']) ? (json['content'] as ProseMirrorNodeJson[]) : []
			const idx = content.findIndex((n) => n.attrs?.['blockId'] === input.headingBlockId)
			if (idx >= 0) {
				const slice: ProseMirrorNodeJson[] = [content[idx]!]
				const startLevel = Number(content[idx]!.attrs?.['level'] ?? 2)
				for (let i = idx + 1; i < content.length; i++) {
					const node = content[i]
					if (!node) break
					if (node.type === 'heading' && Number(node.attrs?.['level'] ?? 2) <= startLevel) break
					slice.push(node)
				}
				const subDoc = prosemirrorJsonToYDoc({ type: 'doc', content: slice })
				markdown = ydocToMarkdown(subDoc)
			}
		}
	}

	const created = await createDocPage(tx, actor, {
		parentId: page.depth < MAX_DOC_DEPTH ? page.id : page.parentId,
		teamspaceId: page.teamspaceId ?? null,
		title: input.title,
		visibility: page.visibility,
		...(markdown.length > 0 ? { markdown } : {})
	})
	return created
}

export async function appendToDocPage(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: DocAppendBody,
	hasCollabBridge: boolean
): Promise<{
	readonly nodes: ProseMirrorNodeJson[]
	readonly cursor: number
	readonly appliedInDb: boolean
}> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	assertPageUnlocked(page)
	if (page.pageKind === 'whiteboard') {
		throw new HttpError(
			422,
			'validation_failed',
			'Whiteboard pages use board operations, not document append'
		)
	}
	let nodes: ProseMirrorNodeJson[]
	if (input.nodes && input.nodes.length > 0) {
		// Strip unsafe URLs (javascript: links, tracking iframes, ...) before
		// anything reaches the collaborative document (§12.6).
		nodes = (input.nodes as unknown as Record<string, unknown>[]).map(
			(n) => sanitizeProseMirrorJson(n) as unknown as ProseMirrorNodeJson
		)
	} else if (input.markdown) {
		const pmJson = markdownToProseMirrorJson(input.markdown, `append:${pageId}:${Date.now()}`)
		nodes = Array.isArray(pmJson['content']) ? (pmJson['content'] as ProseMirrorNodeJson[]) : []
	} else {
		throw new HttpError(422, 'validation_failed', 'Append requires markdown or structured nodes')
	}
	if (nodes.length === 0) {
		throw new HttpError(422, 'validation_failed', 'Append requires at least one block')
	}

	if (hasCollabBridge) {
		await auditDocsAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'doc.page.appended',
			targetType: 'doc_page',
			targetId: page.id,
			metadata: { origin: input.origin ?? 'api:append', nodeCount: nodes.length }
		})
		const { lastCursor } = await getWorkspaceCursorBoundsFast(tx, actor.workspaceId)
		return { nodes, cursor: lastCursor, appliedInDb: false }
	}

	const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
	const ydoc = new Y.Doc()
	let extracted: ReturnType<typeof extractDocumentContent>
	try {
		if (stateRow) {
			Y.applyUpdate(ydoc, new Uint8Array(stateRow.state))
		} else {
			Y.applyUpdate(ydoc, createEmptyYDocState().state)
		}
		try {
			appendProseMirrorNodesToYDoc(
				ydoc,
				nodes as unknown as Record<string, unknown>[],
				input.origin ?? 'api:append'
			)
		} catch (err) {
			if (err instanceof HttpError) throw err
			throw new HttpError(422, 'validation_failed', 'Invalid document block structure')
		}

		const nextState = Y.encodeStateAsUpdate(ydoc)
		const nextVector = Y.encodeStateVector(ydoc)
		assertWithinMaxDocSize(nextState)
		extracted = extractDocumentContent(ydoc)

		await saveUnfencedDocState(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			state: nextState,
			stateVector: nextVector,
			byteSize: nextState.byteLength,
			plainText: extracted.plainText,
			headings: extracted.headings
		})

		await reconcileDocBacklinks(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			referencedLinks: extracted.referencedLinks,
			mentions: extracted.mentions,
			actorId: actor.principalId
		})
		await syncDocSuggestionsFromYDoc(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			pageTitle: page.title,
			pageCreatedBy: page.createdBy ?? actor.userId,
			canvasChannelId: page.canvasChannelId ?? null,
			pageKind: page.pageKind,
			ydoc,
			fallbackActorId: actor.userId
		})
		await syncCommentAnchorOrphanStates(tx, actor.workspaceId, page.id, ydoc)

		await emitDocsEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'doc_page',
			aggregateId: page.id,
			eventType: DOCS_EVENTS.StateSaved,
			payload: {
				pageId: page.id,
				title: page.title,
				slug: page.slug,
				visibility: page.visibility,
				canvasChannelId: page.canvasChannelId ?? null,
				pageKind: page.pageKind,
				plainText: extracted.plainText,
				headings: extracted.headings,
				blocks: extracted.blocks,
				newMentionUserIds: [],
				newMentionHandles: [],
				actorId: actor.principalId
			}
		})
	} finally {
		ydoc.destroy()
	}

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.page.appended',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { origin: input.origin ?? 'api:append', nodeCount: nodes.length }
	})

	const updatedPage = await getDocPageById(tx, actor.workspaceId, page.id, actor.userId)
	const cursor = page.canvasChannelId
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_page',
				entityId: page.id,
				action: 'upsert',
				scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
				payload: (updatedPage ?? page) as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})

	return { nodes, cursor, appliedInDb: true }
}

/**
 * Full-document content replacement (PUT /docs/:id/content).
 * Online rooms apply through the collab bridge so live clients converge; the
 * offline path writes the unfenced state directly, keeping appendChange LAST.
 */
export async function replaceDocPageContent(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: UpdateDocContentBody,
	opts: { readonly hasCollabBridge: boolean }
): Promise<{
	readonly pmJson: Record<string, unknown> | null
	readonly cursor: number
	readonly appliedInDb: boolean
}> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	assertPageUnlocked(page)
	if (page.pageKind === 'whiteboard') {
		throw new HttpError(
			422,
			'validation_failed',
			'Whiteboard pages use board operations, not content replacement'
		)
	}

	if (input.markdown === undefined && input.prosemirrorJson === undefined) {
		throw new HttpError(422, 'validation_failed', 'Content replacement requires markdown or prosemirrorJson')
	}

	let pmJson: Record<string, unknown>
	if (input.prosemirrorJson !== undefined) {
		pmJson = sanitizeProseMirrorJson(input.prosemirrorJson as Record<string, unknown>)
	} else {
		pmJson = markdownToProseMirrorJson(input.markdown ?? '', `content:${pageId}`) as Record<string, unknown>
	}
	const origin = input.origin ?? 'api:content'

	if (opts.hasCollabBridge) {
		await auditDocsAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'doc.page.content_updated',
			targetType: 'doc_page',
			targetId: page.id,
			metadata: { origin, via: 'collab-bridge' }
		})
		const { lastCursor } = await getWorkspaceCursorBoundsFast(tx, actor.workspaceId)
		return { pmJson, cursor: lastCursor, appliedInDb: false }
	}

	const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
	const ydoc = new Y.Doc()
	let extracted: ReturnType<typeof extractDocumentContent>
	try {
		if (stateRow) {
			Y.applyUpdate(ydoc, new Uint8Array(stateRow.state))
		} else {
			Y.applyUpdate(ydoc, createEmptyYDocState().state)
		}
		try {
			replaceYDocContent(ydoc, pmJson, origin)
		} catch (err) {
			if (err instanceof HttpError) throw err
			throw new HttpError(422, 'validation_failed', 'Invalid document block structure')
		}

		const nextState = Y.encodeStateAsUpdate(ydoc)
		const nextVector = Y.encodeStateVector(ydoc)
		assertWithinMaxDocSize(nextState)
		extracted = extractDocumentContent(ydoc)

		await saveUnfencedDocState(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			state: nextState,
			stateVector: nextVector,
			byteSize: nextState.byteLength,
			plainText: extracted.plainText,
			headings: extracted.headings
		})

		await reconcileDocBacklinks(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			referencedLinks: extracted.referencedLinks,
			mentions: extracted.mentions,
			actorId: actor.principalId
		})
		await syncDocSuggestionsFromYDoc(tx, {
			workspaceId: actor.workspaceId,
			pageId: page.id,
			pageTitle: page.title,
			pageCreatedBy: page.createdBy ?? actor.userId,
			canvasChannelId: page.canvasChannelId ?? null,
			pageKind: page.pageKind,
			ydoc,
			fallbackActorId: actor.userId
		})
		await syncCommentAnchorOrphanStates(tx, actor.workspaceId, page.id, ydoc)
	} finally {
		ydoc.destroy()
	}

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_page',
		aggregateId: page.id,
		eventType: DOCS_EVENTS.StateSaved,
		payload: {
			pageId: page.id,
			title: page.title,
			slug: page.slug,
			visibility: page.visibility,
			canvasChannelId: page.canvasChannelId ?? null,
			pageKind: page.pageKind,
			plainText: extracted.plainText,
			headings: extracted.headings,
			blocks: extracted.blocks,
			newMentionUserIds: [],
			newMentionHandles: [],
			actorId: actor.principalId
		}
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.page.content_updated',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { origin }
	})

	const updatedPage = await getDocPageById(tx, actor.workspaceId, page.id, actor.userId)
	const cursor = page.canvasChannelId
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_page',
				entityId: page.id,
				action: 'upsert',
				scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
				payload: (updatedPage ?? page) as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})

	return { pmJson: null, cursor, appliedInDb: true }
}

async function getWorkspaceCursorBoundsFast(
	tx: Queryable,
	workspaceId: string
): Promise<{ lastCursor: number }> {
	const [row] = await tx<{ lastCursor: string | number }[]>`
		SELECT last_cursor AS "lastCursor" FROM workspace_seq WHERE workspace_id = ${workspaceId}
	`
	return { lastCursor: row ? Number(row.lastCursor) : 0 }
}

export async function exportDocPageMarkdown(
	tx: Queryable,
	actor: ActorContext,
	pageId: string
): Promise<DocExportMarkdownResponse> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	const stateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
	const ydoc = new Y.Doc()
	try {
		if (stateRow) {
			Y.applyUpdate(ydoc, new Uint8Array(stateRow.state))
		} else {
			Y.applyUpdate(
				ydoc,
				page.pageKind === 'whiteboard' ? createEmptyBoardState().state : createEmptyYDocState().state
			)
		}
		return {
			pageId: page.id,
			slug: page.slug,
			title: page.title,
			markdown:
				page.pageKind === 'whiteboard'
					? boardToMarkdownOutline(ydoc, { title: page.title })
					: ydocToMarkdown(ydoc)
		}
	} finally {
		ydoc.destroy()
	}
}

export async function importDocPageMarkdown(
	tx: Queryable,
	actor: ActorContext,
	input: DocImportMarkdownBody
): Promise<{ readonly data: DocPageDto; readonly cursor: number }> {
	let inferredTitle = input.title
	if (!inferredTitle) {
		const headingMatch = /^\s*#\s+(.+)$/m.exec(input.markdown)
		inferredTitle = headingMatch?.[1]?.trim() || 'Imported Document'
	}
	return createDocPage(tx, actor, {
		parentId: input.parentId ?? null,
		teamspaceId: input.teamspaceId ?? null,
		title: inferredTitle.slice(0, 200),
		visibility: input.visibility ?? 'workspace',
		markdown: input.markdown
	})
}

// ---------- Collab Tickets & Room Lease Persistence ----------

export async function issueCollabTicket(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	rawSecret: string,
	collabPath = '/collab'
): Promise<CollabTicketResponse> {
	const { page, canWrite } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	const permission: 'read' | 'write' = canWrite && !(page.isLocked ?? false) ? 'write' : 'read'
	const jti = uuid7()
	const expiresAt = new Date(Date.now() + TICKET_TTL_MS)
	const key = deriveCollabTicketKey(rawSecret)
	const ticket = signCollabTicket(key, {
		jti,
		ws: actor.workspaceId,
		page: page.id,
		kind: 'doc_page',
		uid: actor.userId,
		perm: permission,
		exp: expiresAt.getTime()
	})

	await insertCollabTicketRow(tx, {
		id: jti,
		workspaceId: actor.workspaceId,
		roomKind: 'doc_page',
		pageId: page.id,
		syncedBlockId: null,
		userId: actor.userId,
		permission,
		tokenHash: hashCollabTicket(ticket),
		expiresAt
	})

	return {
		ticket,
		documentName: `${actor.workspaceId}:${page.id}`,
		permission,
		expiresAt: expiresAt.toISOString(),
		collabUrl: collabPath
	}
}

export async function consumeAndAuthorizeCollabTicket(
	tx: Queryable,
	actor: ActorContext,
	claims: CollabTicketClaims,
	rawToken: string
): Promise<{ readonly permission: 'read' | 'write'; readonly readOnly: boolean }> {
	const consumed = await consumeCollabTicketRow(tx, {
		workspaceId: claims.ws,
		ticketId: claims.jti,
		roomKind: 'doc_page',
		pageId: claims.page,
		userId: claims.uid,
		tokenHash: hashCollabTicket(rawToken)
	})
	if (!consumed) {
		throw new HttpError(401, 'collab_ticket_invalid', 'Collaboration ticket is invalid, expired, or reused')
	}

	const { page, canWrite } = await requireDocPageAccess(tx, actor, claims.page, 'doc.read')
	const effectivePerm: 'read' | 'write' =
		canWrite && !(page.isLocked ?? false) && consumed.permission === 'write' ? 'write' : 'read'
	return {
		permission: effectivePerm,
		readOnly: effectivePerm !== 'write'
	}
}

export async function consumeAndAuthorizeGuestCollabTicket(
	tx: Queryable,
	claims: CollabTicketClaims,
	rawToken: string
): Promise<{ readonly permission: 'read'; readonly readOnly: true }> {
	if (!claims.guest || claims.perm !== 'read') {
		throw new HttpError(401, 'collab_ticket_invalid', 'Guest collaboration ticket is invalid')
	}
	const [consumed] = await tx<{ permission: 'read' | 'write' }[]>`
		UPDATE collab_tickets
		SET consumed_at = now()
		WHERE workspace_id = ${claims.ws}
			AND id = ${claims.jti}
			AND room_kind = 'doc_page'
			AND page_id = ${claims.page}
			AND user_id IS NULL
			AND meeting_guest_request_id = ${claims.uid}
			AND permission = 'read'
			AND token_hash = ${hashCollabTicket(rawToken)}
			AND consumed_at IS NULL
			AND expires_at > now()
		RETURNING permission
	`
	if (!consumed) {
		throw new HttpError(
			401,
			'collab_ticket_invalid',
			'Guest collaboration ticket is invalid, expired, or reused'
		)
	}
	const access = await verifyLiveGuestCollabAccess(tx, claims.ws, claims.uid, claims.page)
	if (!access.allowed) {
		throw new HttpError(403, 'forbidden', 'Guest board access is no longer active')
	}
	return { permission: 'read', readOnly: true }
}

/** Meeting-guest board access is re-checked on every live collaboration reauth tick. */
export async function verifyLiveGuestCollabAccess(
	tx: Queryable,
	workspaceId: string,
	guestRequestId: string,
	pageId: string
): Promise<{ readonly allowed: boolean; readonly canWrite: false }> {
	const [row] = await tx<{ ok: boolean }[]>`
		SELECT true AS ok
		FROM meeting_guest_requests gr
		JOIN meetings m
			ON m.workspace_id = gr.workspace_id
			AND m.id = gr.meeting_id
		JOIN entity_links l
			ON l.workspace_id = gr.workspace_id
			AND l.source_type = 'meeting'
			AND l.source_id = gr.meeting_id
			AND l.target_type = 'doc_page'
			AND l.target_id = ${pageId}
			AND l.relation_kind IN ('originated_from', 'references')
		WHERE gr.workspace_id = ${workspaceId}
			AND gr.id = ${guestRequestId}
			AND gr.status = 'admitted'
			AND m.status IN ('active', 'scheduled')
		LIMIT 1
	`
	return { allowed: row?.ok === true, canWrite: false }
}

export async function verifyLiveCollabSessionAccess(
	tx: Queryable,
	actor: ActorContext,
	pageId: string
): Promise<{ readonly allowed: boolean; readonly canWrite: boolean }> {
	try {
		const { page, canWrite } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
		return { allowed: true, canWrite: canWrite && !(page.isLocked ?? false) }
	} catch {
		return { allowed: false, canWrite: false }
	}
}

export async function acquireCollabRoomAndState(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly pageId: string
		readonly nodeId: string
		readonly ttlMs: number
	}
): Promise<
	| {
			readonly acquired: true
			readonly epoch: number
			readonly pageKind: DocPageKind
			readonly state: Uint8Array
	  }
	| {
			readonly acquired: false
			readonly ownerNodeId: string
			readonly epoch: number
	  }
> {
	const [page] = await tx<{ id: string; pageKind: DocPageKind }[]>`
		SELECT id, page_kind AS "pageKind" FROM doc_pages
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.pageId} AND archived_at IS NULL
	`
	if (!page) {
		throw new HttpError(404, 'not_found', 'Document page not found')
	}

	const lease = await acquireOrRenewRoomLease(tx, {
		workspaceId: args.workspaceId,
		pageId: args.pageId,
		nodeId: args.nodeId,
		ttlMs: args.ttlMs
	})
	if (!lease.acquired) {
		return { acquired: false, ownerNodeId: lease.nodeId, epoch: lease.epoch }
	}

	const stateRow = await getDocStateRow(tx, args.workspaceId, args.pageId)
	const emptyState =
		page.pageKind === 'whiteboard' ? createEmptyBoardState().state : createEmptyYDocState().state
	return {
		acquired: true,
		epoch: lease.epoch,
		pageKind: page.pageKind,
		state: stateRow ? new Uint8Array(stateRow.state) : emptyState
	}
}

export async function renewCollabRoomLease(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly pageId: string
		readonly nodeId: string
		readonly ttlMs: number
	}
): Promise<{ readonly acquired: boolean; readonly epoch: number; readonly ownerNodeId: string }> {
	const res = await acquireOrRenewRoomLease(tx, args)
	return { acquired: res.acquired, epoch: res.epoch, ownerNodeId: res.nodeId }
}

export async function releaseCollabRoomLease(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly pageId: string
		readonly nodeId: string
		readonly epoch: number
	}
): Promise<void> {
	await expireRoomLease(tx, args)
}

export async function persistCollabDocumentState(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly pageId: string
		readonly nodeId: string
		readonly leaseEpoch: number
		readonly ydoc: Y.Doc
		readonly authorUserIds: readonly string[]
		readonly actorId: string | null
	}
): Promise<{
	readonly fenced: boolean
	readonly currentEpoch: number
	readonly cursor: number | null
	readonly commentOrphansChanged?: boolean
}> {
	const [page] = await tx<
		{
			id: string
			title: string
			slug: string
			visibility: 'workspace' | 'private'
			pageKind: DocPageKind
			createdBy: string
			canvasChannelId: string | null
		}[]
	>`
		SELECT
			id,
			title,
			slug,
			visibility,
			page_kind AS "pageKind",
			created_by AS "createdBy",
			canvas_channel_id AS "canvasChannelId"
		FROM doc_pages
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.pageId} AND archived_at IS NULL
	`

	const isWhiteboard = page?.pageKind === 'whiteboard'
	const stateBytes = Y.encodeStateAsUpdate(args.ydoc)
	const stateVectorBytes = Y.encodeStateVector(args.ydoc)
	if (isWhiteboard) {
		if (stateBytes.byteLength > BOARD_SIZE_MAX_BYTES) {
			throw new HttpError(
				413,
				'board_too_large',
				`Whiteboard exceeds maximum Yjs state size of ${BOARD_SIZE_MAX_BYTES} bytes`
			)
		}
		if (countBoardElements(args.ydoc) > BOARD_MAX_ELEMENTS) {
			throw new HttpError(
				422,
				'board_element_limit',
				`Whiteboard exceeds maximum element limit of ${BOARD_MAX_ELEMENTS}`
			)
		}
	} else {
		assertWithinMaxDocSize(stateBytes)
	}

	const prevState = await getDocStateRow(tx, args.workspaceId, args.pageId)
	let prevMentions = new Set<string>()
	let prevHandles = new Set<string>()
	if (prevState) {
		if (!isWhiteboard) {
			const prevDoc = new Y.Doc()
			try {
				Y.applyUpdate(prevDoc, new Uint8Array(prevState.state))
				const prevExtracted = extractDocumentContent(prevDoc)
				prevMentions = new Set(
					prevExtracted.mentions.filter((m) => m.entityType === 'person').map((m) => m.entityId)
				)
			} finally {
				prevDoc.destroy()
			}
		}
		prevHandles = new Set(extractPersonHandleMentions(prevState.plainText))
	}

	// doc_versions.created_by / doc_suggestions fallback FK target users(id):
	// collab persistence can be triggered by agent principals, which are not
	// users — fall back to null instead of violating the FK.
	let safeActorId: string | null = null
	if (args.actorId) {
		const [userRow] = await tx<{ id: string }[]>`SELECT id FROM users WHERE id = ${args.actorId}`
		safeActorId = userRow ? args.actorId : null
	}

	let extracted: ReturnType<typeof extractDocumentContent>
	if (isWhiteboard) {
		const boardExtracted = extractBoardText(args.ydoc)
		extracted = {
			plainText: boardExtracted.plainText,
			headings: boardExtracted.headings,
			blocks: boardExtracted.blocks,
			mentions: [],
			referencedLinks: [],
			syncedBlockIds: []
		}
	} else {
		extracted = extractDocumentContent(args.ydoc)
	}

	const saved = await saveFencedDocState(tx, {
		workspaceId: args.workspaceId,
		pageId: args.pageId,
		nodeId: args.nodeId,
		leaseEpoch: args.leaseEpoch,
		state: stateBytes,
		stateVector: stateVectorBytes,
		byteSize: stateBytes.byteLength,
		plainText: extracted.plainText,
		headings: extracted.headings
	})

	if (saved.fenced) {
		return { fenced: true, currentEpoch: saved.currentEpoch, cursor: null }
	}

	if (!page) {
		return { fenced: false, currentEpoch: args.leaseEpoch, cursor: null }
	}

	const latestAuto = await getLatestAutoDocVersion(tx, args.workspaceId, args.pageId)
	const hasBoardContent = isWhiteboard && countBoardElements(args.ydoc) > 0
	const shouldAutoCheckpoint =
		(extracted.plainText.trim().length > 0 || hasBoardContent) &&
		(!latestAuto ||
			(Date.now() - latestAuto.createdAtMs >= AUTO_VERSION_INTERVAL_MS &&
				(latestAuto.plainText !== extracted.plainText || hasBoardContent)))
	if (shouldAutoCheckpoint) {
		const previewSvg = isWhiteboard ? renderBoardThumbnailSvg(args.ydoc) : null
		await insertDocVersionRow(tx, {
			workspaceId: args.workspaceId,
			pageId: args.pageId,
			kind: 'auto',
			label: null,
			state: stateBytes,
			byteSize: stateBytes.byteLength,
			plainText: extracted.plainText,
			previewSvg,
			authors: args.authorUserIds,
			createdBy: safeActorId
		})
	}

	let commentOrphansChanged = false
	if (isWhiteboard) {
		commentOrphansChanged = await syncCommentAnchorOrphanStates(tx, args.workspaceId, args.pageId, args.ydoc)
		await reconcileBoardEntityLinks(tx, {
			workspaceId: args.workspaceId,
			pageId: args.pageId,
			ydoc: args.ydoc,
			actorId: args.actorId
		})
	} else {
		commentOrphansChanged = await syncCommentAnchorOrphanStates(tx, args.workspaceId, args.pageId, args.ydoc)
		await syncDocSuggestionsFromYDoc(tx, {
			workspaceId: args.workspaceId,
			pageId: args.pageId,
			pageTitle: page.title,
			pageCreatedBy: page.createdBy,
			canvasChannelId: page.canvasChannelId ?? null,
			pageKind: page.pageKind,
			ydoc: args.ydoc,
			fallbackActorId: safeActorId
		})
		await reconcileDocBacklinks(tx, {
			workspaceId: args.workspaceId,
			pageId: args.pageId,
			referencedLinks: extracted.referencedLinks,
			mentions: extracted.mentions,
			actorId: args.actorId
		})
	}

	const nextMentionUserIds = extracted.mentions
		.filter((m) => m.entityType === 'person' && !prevMentions.has(m.entityId))
		.map((m) => m.entityId)
	const nextMentionHandles = extractPersonHandleMentions(extracted.plainText).filter(
		(h) => !prevHandles.has(h)
	)
	const boardMentionTargets = isWhiteboard
		? nextMentionHandles.flatMap((handle) => {
				const needle = `@${handle}`.toLowerCase()
				const block = extracted.blocks.find((b) => b.text.toLowerCase().includes(needle))
				return block ? [{ handle, elementId: block.blockId }] : []
			})
		: []

	await emitDocsEvent(tx, {
		workspaceId: args.workspaceId,
		aggregate: 'doc_page',
		aggregateId: args.pageId,
		eventType: DOCS_EVENTS.StateSaved,
		payload: {
			pageId: page.id,
			title: page.title,
			slug: page.slug,
			visibility: page.visibility,
			pageKind: page.pageKind,
			canvasChannelId: page.canvasChannelId ?? null,
			plainText: extracted.plainText,
			headings: extracted.headings,
			blocks: extracted.blocks,
			newMentionUserIds: nextMentionUserIds,
			newMentionHandles: nextMentionHandles,
			boardMentionTargets,
			actorId: args.actorId
		}
	})

	const updatedPage = page.canvasChannelId
		? null
		: await getDocPageById(tx, args.workspaceId, args.pageId, args.actorId ?? args.workspaceId)
	const cursor = page.canvasChannelId
		? null
		: await appendChange(tx, args.workspaceId, {
				entityType: 'doc_page',
				entityId: args.pageId,
				action: 'upsert',
				scope: [`doc_page:${args.pageId}`, `visibility:${page.visibility}`],
				payload: (updatedPage ?? page) as unknown as Record<string, unknown>,
				actorId: args.actorId
			})

	return { fenced: false, currentEpoch: args.leaseEpoch, cursor, commentOrphansChanged }
}

async function syncCommentAnchorOrphanStates(
	tx: Queryable,
	workspaceId: string,
	pageId: string,
	ydoc: Y.Doc
): Promise<boolean> {
	let changed = false
	const comments = await listDocCommentsForPage(tx, workspaceId, pageId)
	const boardElements = getBoardElementsMap(ydoc)
	for (const c of comments) {
		if (c.anchorKind === 'board') {
			if (!c.boardElementId) continue
			const orphaned = !boardElements.has(c.boardElementId)
			if (orphaned !== c.anchorOrphaned) {
				await setDocCommentAnchorOrphaned(tx, workspaceId, c.id, orphaned)
				changed = true
			}
			continue
		}
		if (!c.anchorFrom || !c.anchorTo) continue
		const resolved = resolveTextAnchor(ydoc, c.anchorFrom, c.anchorTo)
		const orphaned = resolved.status === 'orphaned'
		if (orphaned !== c.anchorOrphaned) {
			await setDocCommentAnchorOrphaned(tx, workspaceId, c.id, orphaned)
			changed = true
		}
	}
	return changed
}

// ---------- Versions & Non-Destructive Restore (§10.4) ----------

export async function listDocVersions(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	mode: DeploymentMode = 'selfhost'
): Promise<DocVersionDto[]> {
	await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	const versions = await listDocVersionRows(tx, actor.workspaceId, pageId)
	if (mode !== 'cloud') return versions
	const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
	if (ent.docHistoryDays === null) return versions
	const cutoffMs = Date.now() - ent.docHistoryDays * 24 * 60 * 60_000
	return versions.filter((v) => Date.parse(v.createdAt) >= cutoffMs)
}

export async function createNamedDocVersion(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	label: string,
	opts?: { readonly collabBridge?: CollabDirectBridge | undefined }
): Promise<{ readonly data: DocVersionDto }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	const liveSnapshot = opts?.collabBridge?.isRoomLoaded?.(actor.workspaceId, page.id)
		? opts.collabBridge.readYDocSnapshot?.(actor.workspaceId, page.id)
		: null
	const stateRow = liveSnapshot ? null : await getDocStateRow(tx, actor.workspaceId, page.id)
	const stateBytes = liveSnapshot
		? liveSnapshot
		: stateRow
			? new Uint8Array(stateRow.state)
			: page.pageKind === 'whiteboard'
				? createEmptyBoardState().state
				: createEmptyYDocState().state
	let plainText = stateRow?.plainText ?? ''
	let previewSvg: string | null = null
	if (page.pageKind === 'whiteboard') {
		const ydoc = new Y.Doc()
		try {
			Y.applyUpdate(ydoc, stateBytes)
			previewSvg = renderBoardThumbnailSvg(ydoc)
			if (liveSnapshot) plainText = extractBoardText(ydoc).plainText
		} finally {
			ydoc.destroy()
		}
	} else if (liveSnapshot) {
		const ydoc = new Y.Doc()
		try {
			Y.applyUpdate(ydoc, stateBytes)
			plainText = extractDocumentContent(ydoc).plainText
		} finally {
			ydoc.destroy()
		}
	}

	const version = await insertDocVersionRow(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		kind: 'named',
		label,
		state: stateBytes,
		byteSize: stateBytes.byteLength,
		plainText,
		previewSvg,
		authors: [actor.principalId],
		createdBy: actor.userId
	})

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_version',
		aggregateId: version.id,
		eventType: DOCS_EVENTS.VersionCreated,
		payload: { pageId: page.id, versionId: version.id, label, actorId: actor.principalId }
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.version.created',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { versionId: version.id, label }
	})

	return { data: version }
}

export async function getDocVersionDetail(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	versionId: string
): Promise<DocVersionDetailDto> {
	await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	const ver = await getDocVersionWithState(tx, actor.workspaceId, pageId, versionId)
	if (!ver) throw new HttpError(404, 'not_found', 'Document version not found')
	const prevText = await getPreviousDocVersionPlainText(tx, actor.workspaceId, pageId, ver.createdAt, ver.id)
	const { state: _state, ...dto } = ver
	return {
		version: dto,
		diff: diffVersionText(prevText, dto.plainText)
	}
}

export async function prepareRestoreDocVersion(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	versionId: string,
	hasLiveRoomBridge: boolean,
	customLabel?: string
): Promise<{
	readonly checkpointVersion: DocVersionDto
	readonly targetState: Uint8Array
	readonly cursor: number
	readonly appliedInDb: boolean
}> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	assertPageUnlocked(page)
	const targetVer = await getDocVersionWithState(tx, actor.workspaceId, page.id, versionId)
	if (!targetVer) throw new HttpError(404, 'not_found', 'Document version not found')

	const currentStateRow = await getDocStateRow(tx, actor.workspaceId, page.id)
	const isWhiteboard = page.pageKind === 'whiteboard'
	const currentBytes = currentStateRow
		? new Uint8Array(currentStateRow.state)
		: isWhiteboard
			? createEmptyBoardState().state
			: createEmptyYDocState().state
	const currentPlainText = currentStateRow?.plainText ?? ''

	const checkpointLabel =
		customLabel ?? `Pre-restore snapshot (${targetVer.label ?? targetVer.id.slice(0, 8)})`
	const checkpoint = await insertDocVersionRow(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		kind: 'pre_restore',
		label: checkpointLabel,
		state: currentBytes,
		byteSize: currentBytes.byteLength,
		plainText: currentPlainText,
		authors: [actor.principalId],
		createdBy: actor.userId
	})

	const targetStateBytes = new Uint8Array(targetVer.state)
	let appliedInDb = false

	if (!hasLiveRoomBridge) {
		const liveDoc = new Y.Doc()
		const targetDoc = new Y.Doc()
		try {
			Y.applyUpdate(liveDoc, currentBytes)
			let extracted: ReturnType<typeof extractDocumentContent>
			if (isWhiteboard) {
				replaceBoardContent(liveDoc, targetStateBytes, 'huriro:restore')
				const boardExtracted = extractBoardText(liveDoc)
				extracted = {
					plainText: boardExtracted.plainText,
					headings: boardExtracted.headings,
					blocks: boardExtracted.blocks,
					mentions: [],
					referencedLinks: [],
					syncedBlockIds: []
				}
			} else {
				Y.applyUpdate(targetDoc, targetStateBytes)
				const targetJson = ydocToProseMirrorJson(targetDoc)
				replaceYDocContent(liveDoc, targetJson, 'huriro:restore')
				extracted = extractDocumentContent(liveDoc)
			}

			const nextState = Y.encodeStateAsUpdate(liveDoc)
			const nextVector = Y.encodeStateVector(liveDoc)

			await saveUnfencedDocState(tx, {
				workspaceId: actor.workspaceId,
				pageId: page.id,
				state: nextState,
				stateVector: nextVector,
				byteSize: nextState.byteLength,
				plainText: extracted.plainText,
				headings: extracted.headings
			})
			if (!isWhiteboard) {
				await syncCommentAnchorOrphanStates(tx, actor.workspaceId, page.id, liveDoc)
				await syncDocSuggestionsFromYDoc(tx, {
					workspaceId: actor.workspaceId,
					pageId: page.id,
					pageTitle: page.title,
					pageCreatedBy: page.createdBy ?? actor.userId,
					ydoc: liveDoc,
					fallbackActorId: actor.userId
				})
				await reconcileDocBacklinks(tx, {
					workspaceId: actor.workspaceId,
					pageId: page.id,
					referencedLinks: extracted.referencedLinks,
					mentions: extracted.mentions,
					actorId: actor.principalId
				})
			}

			await emitDocsEvent(tx, {
				workspaceId: actor.workspaceId,
				aggregate: 'doc_page',
				aggregateId: page.id,
				eventType: DOCS_EVENTS.StateSaved,
				payload: {
					pageId: page.id,
					title: page.title,
					slug: page.slug,
					visibility: page.visibility,
					plainText: extracted.plainText,
					headings: extracted.headings,
					blocks: extracted.blocks,
					newMentionUserIds: [],
					newMentionHandles: [],
					actorId: actor.principalId
				}
			})
			appliedInDb = true
		} finally {
			liveDoc.destroy()
			targetDoc.destroy()
		}
	}

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_version',
		aggregateId: targetVer.id,
		eventType: DOCS_EVENTS.VersionRestored,
		payload: {
			pageId: page.id,
			restoredVersionId: targetVer.id,
			preRestoreVersionId: checkpoint.id,
			actorId: actor.principalId
		}
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.version.restored',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { restoredVersionId: targetVer.id, preRestoreVersionId: checkpoint.id }
	})

	const updatedPage = await getDocPageById(tx, actor.workspaceId, page.id, actor.userId)
	const cursor = page.canvasChannelId
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_page',
				entityId: page.id,
				action: 'upsert',
				scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
				payload: (updatedPage ?? page) as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})

	return {
		checkpointVersion: checkpoint,
		targetState: targetStateBytes,
		cursor,
		appliedInDb
	}
}

// ---------- Anchored Comments (§10.2) ----------

export async function createDocComment(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: CreateDocCommentBody
): Promise<{ readonly data: DocCommentDto; readonly cursor: number }> {
	assertValidClientId(input.id, 'doc_comment.id')
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.comment')

	if (input.parentId) {
		const parent = await getDocCommentById(tx, actor.workspaceId, page.id, input.parentId)
		if (!parent || parent.deletedAt !== null) {
			throw new HttpError(404, 'not_found', 'Parent comment not found')
		}
	}

	const anchorKind = input.anchorKind === 'board' ? 'board' : 'text'
	if (anchorKind === 'board') {
		if (
			typeof input.boardX !== 'number' ||
			!Number.isFinite(input.boardX) ||
			typeof input.boardY !== 'number' ||
			!Number.isFinite(input.boardY)
		) {
			throw new HttpError(
				422,
				'validation_failed',
				'Board comments require finite boardX and boardY coordinates'
			)
		}
	}

	const comment = await insertDocCommentRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		pageId: page.id,
		parentId: input.parentId ?? null,
		authorType: actor.kind === 'agent' ? 'agent' : 'user',
		authorId: actor.principalId,
		anchorFrom: anchorKind === 'board' ? null : (input.anchorFrom ?? null),
		anchorTo: anchorKind === 'board' ? null : (input.anchorTo ?? null),
		anchorQuote: input.anchorQuote ?? '',
		anchorBlockId: anchorKind === 'board' ? null : (input.anchorBlockId ?? null),
		anchorKind,
		boardElementId: anchorKind === 'board' ? (input.boardElementId ?? null) : null,
		boardX: anchorKind === 'board' ? (input.boardX ?? 0) : null,
		boardY: anchorKind === 'board' ? (input.boardY ?? 0) : null,
		body: input.body ?? { type: 'text', text: input.bodyText },
		bodyText: input.bodyText
	})

	const mentions = extractPersonHandleMentions(input.bodyText)
	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_comment',
		aggregateId: comment.id,
		eventType: DOCS_EVENTS.CommentCreated,
		payload: {
			pageId: page.id,
			pageTitle: page.title,
			pageSlug: page.slug,
			pageCreatedBy: page.createdBy,
			commentId: comment.id,
			parentId: comment.parentId,
			bodyText: comment.bodyText,
			mentions,
			anchorKind: comment.anchorKind,
			boardElementId: comment.boardElementId,
			boardX: comment.boardX,
			boardY: comment.boardY,
			pageKind: page.pageKind,
			canvasChannelId: page.canvasChannelId ?? null,
			actorType: comment.authorType,
			actorId: actor.principalId
		}
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.comment.created',
		targetType: 'doc_comment',
		targetId: comment.id,
		metadata: { pageId: page.id, anchorBlockId: comment.anchorBlockId }
	})

	const cursor = page.canvasChannelId
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_comment',
				entityId: comment.id,
				action: 'upsert',
				scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
				payload: comment as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})

	return { data: comment, cursor }
}

export async function updateDocComment(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	commentId: string,
	input: UpdateDocCommentBody
): Promise<{ readonly data: DocCommentDto; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.comment')
	const existing = await getDocCommentById(tx, actor.workspaceId, page.id, commentId)
	if (!existing || existing.deletedAt !== null) {
		throw new HttpError(404, 'not_found', 'Document comment not found')
	}
	if (existing.authorId !== actor.principalId && !isAdminDocBypass(actor)) {
		throw new HttpError(403, 'insufficient_role', 'Only the author or an admin can edit this comment')
	}
	if (existing.version !== input.version) {
		throwStaleVersion(
			'Document comment',
			existing.version,
			input.version,
			existing as unknown as Record<string, unknown>
		)
	}

	const updated = await updateDocCommentRow(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		commentId,
		expectedVersion: input.version,
		body: input.body ?? { type: 'text', text: input.bodyText },
		bodyText: input.bodyText
	})
	if (!updated) {
		const latest = await getDocCommentById(tx, actor.workspaceId, page.id, commentId)
		throwStaleVersion(
			'Document comment',
			latest?.version ?? existing.version,
			input.version,
			(latest ?? existing) as unknown as Record<string, unknown>
		)
	}

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_comment',
		aggregateId: updated.id,
		eventType: DOCS_EVENTS.CommentUpdated,
		payload: {
			pageId: page.id,
			commentId: updated.id,
			bodyText: updated.bodyText,
			actorId: actor.principalId
		}
	})

	const cursor = page.canvasChannelId
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_comment',
				entityId: updated.id,
				action: 'upsert',
				scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
				payload: updated as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})

	return { data: updated, cursor }
}

export async function resolveDocComment(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	commentId: string,
	input: ResolveDocCommentBody
): Promise<{ readonly data: DocCommentDto; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.comment')
	const existing = await getDocCommentById(tx, actor.workspaceId, page.id, commentId)
	if (!existing || existing.deletedAt !== null) {
		throw new HttpError(404, 'not_found', 'Document comment not found')
	}

	const updated = await resolveDocCommentRow(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		commentId,
		resolved: input.resolved,
		resolvedBy: actor.userId
	})
	if (!updated) throw new HttpError(404, 'not_found', 'Document comment not found')

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_comment',
		aggregateId: updated.id,
		eventType: DOCS_EVENTS.CommentResolved,
		payload: {
			pageId: page.id,
			pageTitle: page.title,
			pageSlug: page.slug,
			pageKind: page.pageKind,
			canvasChannelId: page.canvasChannelId ?? null,
			commentId: updated.id,
			commentAuthorId: updated.authorId,
			resolved: input.resolved,
			actorId: actor.principalId
		}
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: input.resolved ? 'doc.comment.resolved' : 'doc.comment.reopened',
		targetType: 'doc_comment',
		targetId: updated.id,
		metadata: { pageId: page.id }
	})

	const cursor = page.canvasChannelId
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_comment',
				entityId: updated.id,
				action: 'upsert',
				scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
				payload: updated as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})

	return { data: updated, cursor }
}

export async function deleteDocComment(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	commentId: string
): Promise<{ readonly id: string; readonly cursor: number }> {
	const { page, canWrite } = await requireDocPageAccess(tx, actor, pageId, 'doc.comment')
	const existing = await getDocCommentById(tx, actor.workspaceId, page.id, commentId)
	if (!existing || existing.deletedAt !== null) {
		throw new HttpError(404, 'not_found', 'Document comment not found')
	}
	if (existing.authorId !== actor.principalId && !canWrite && !isAdminDocBypass(actor)) {
		throw new HttpError(403, 'insufficient_role', 'Cannot delete another user comment')
	}

	const ok = await softDeleteDocCommentRow(tx, actor.workspaceId, page.id, commentId)
	if (!ok) throw new HttpError(404, 'not_found', 'Document comment not found')

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_comment',
		aggregateId: commentId,
		eventType: DOCS_EVENTS.CommentDeleted,
		payload: { pageId: page.id, commentId, actorId: actor.principalId }
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.comment.deleted',
		targetType: 'doc_comment',
		targetId: commentId,
		metadata: { pageId: page.id }
	})

	const cursor = page.canvasChannelId
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_comment',
				entityId: commentId,
				action: 'delete',
				scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
				payload: null,
				actorId: actor.principalId
			})

	return { id: commentId, cursor }
}

// ---------- Worker Maintenance ----------

export async function runDocMaintenanceOnce(tx: Queryable): Promise<{
	readonly thinnedVersions: number
	readonly deletedTickets: number
}> {
	const thinnedVersions = await thinAutoDocVersions(tx)
	const deletedTickets = await deleteExpiredCollabTickets(tx)
	return { thinnedVersions, deletedTickets }
}

export async function getDocPageForRedirect(
	tx: Queryable,
	workspaceId: string,
	pageId: string
): Promise<{ readonly id: string; readonly slug: string } | null> {
	const [row] = await tx<{ id: string; slug: string }[]>`
		SELECT id, slug FROM doc_pages
		WHERE workspace_id = ${workspaceId} AND id = ${pageId} AND archived_at IS NULL
	`
	return row ?? null
}

export { resolveProseMirrorAnchor }
