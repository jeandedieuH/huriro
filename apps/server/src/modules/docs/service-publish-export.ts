/**
 * Docs Publish to Web & Rich Exports domain service (§4.5, Gate G9).
 */
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto'
import type {
	DocExportFormat,
	DocExportHtmlResponse,
	DocExportMarkdownResponse,
	DocPublicShareDto,
	PublicDocChildDto,
	PublicDocResponse,
	UpsertDocPublicShareBody
} from '@huriro/contracts'
import { type Queryable, type Sql, withSystem, withWorkspace } from '@huriro/db'
import { type ActorContext, checkFeatureEnabled, type DeploymentMode } from '@huriro/domain'
import {
	createEmptyYDocState,
	extractDocumentContent,
	markdownToProseMirrorJson,
	proseMirrorJsonToDocxParts,
	proseMirrorJsonToMarkdown,
	proseMirrorJsonToSafeHtml,
	type ResolvedEntityLabel,
	type ResolvedLinkedView,
	type ResolvedWhiteboardEmbed,
	renderStandaloneHtmlDocument,
	ydocToProseMirrorJson
} from '@huriro/editor'
import {
	BOARD_TEXT_FIELD,
	boardToMarkdownOutline,
	boardToSvg,
	createEmptyBoardState,
	createEmptyBoardYDoc,
	extractBoardText,
	getBoardElementsMap,
	getBoardMetaMap,
	listBoardElements,
	readBoardMeta,
	setXmlFragmentPlainText,
	xmlFragmentToPlainText
} from '@huriro/whiteboard'
import { strToU8, zipSync } from 'fflate'
import * as Y from 'yjs'
import { appendChange } from '../../api/changelog'
import { assertEntitlement, getWorkspaceEntitlements } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import { type BlobStorage, loadCleanFileForPublicAsset, sanitizeDisplayFilename } from '../files'
import type { CollabDirectBridge } from './collab-ticket'
import { DOCS_EVENTS } from './events'
import { requireDocPageAccess, slugifyDocTitle } from './page-access'
import { isAdminDocBypass } from './policy'
import { auditDocsAction, emitDocsEvent, getDocPageById, getDocStateRow, listVisibleDocPages } from './repo'
import {
	getDocPublicShareByPageId,
	listDocDescendantsWithState,
	publicShareSlugExists,
	revokeDocPublicShareRow,
	upsertDocPublicShareRow
} from './repo-wiki'

const PUBLIC_DOC_COOKIE_NAME = 'huriro_pub_doc'
const PUBLIC_DOC_UNLOCK_TTL_MS = 12 * 60 * 60 * 1000
const PUBLIC_DOC_CHILDREN_LIMIT = 100
const ZIP_EXPORT_CHILDREN_LIMIT = 200
const ZIP_EXPORT_MAX_ASSET_BYTES = 50 * 1024 * 1024 // 50 MiB total bundled media cap
const WORKSPACE_FILE_URL_RE = /\/api\/v1\/files\/([0-9a-f-]{36})\/download/gi
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const INLINE_SAFE_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'])

export function isInlineSafePublicImageType(contentType: string): boolean {
	return INLINE_SAFE_IMAGE_TYPES.has(contentType.split(';')[0]?.trim().toLowerCase() ?? '')
}

function derivePublicDocCookieKey(secret: string): Buffer {
	return Buffer.from(
		hkdfSync(
			'sha256',
			Buffer.from(secret, 'utf8'),
			Buffer.from('huriro-public-doc-salt', 'utf8'),
			Buffer.from('huriro-public-doc-unlock-v1', 'utf8'),
			32
		)
	)
}

interface UnlockTokenClaims {
	readonly ws: string
	readonly page: string
	readonly ver: number
	readonly exp: number
}

export function signPublicDocUnlockToken(
	secret: string,
	claims: { readonly workspaceId: string; readonly pageId: string; readonly shareVersion: number }
): string {
	const payload: UnlockTokenClaims = {
		ws: claims.workspaceId,
		page: claims.pageId,
		ver: claims.shareVersion,
		exp: Date.now() + PUBLIC_DOC_UNLOCK_TTL_MS
	}
	const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
	const sigB64 = createHmac('sha256', derivePublicDocCookieKey(secret))
		.update(payloadB64, 'utf8')
		.digest('base64url')
	return `${payloadB64}.${sigB64}`
}

export function verifyPublicDocUnlockToken(
	secret: string,
	token: string | undefined,
	expected: { readonly workspaceId: string; readonly pageId: string; readonly shareVersion: number }
): boolean {
	if (!token) return false
	const dot = token.indexOf('.')
	if (dot <= 0 || dot === token.length - 1) return false
	const payloadB64 = token.slice(0, dot)
	const sigB64 = token.slice(dot + 1)
	const expectedSig = createHmac('sha256', derivePublicDocCookieKey(secret))
		.update(payloadB64, 'utf8')
		.digest()
	let providedSig: Buffer
	try {
		providedSig = Buffer.from(sigB64, 'base64url')
	} catch {
		return false
	}
	if (expectedSig.length !== providedSig.length || !timingSafeEqual(expectedSig, providedSig)) {
		return false
	}
	try {
		const claims = JSON.parse(
			Buffer.from(payloadB64, 'base64url').toString('utf8')
		) as Partial<UnlockTokenClaims>
		return (
			claims.ws === expected.workspaceId &&
			claims.page === expected.pageId &&
			claims.ver === expected.shareVersion &&
			typeof claims.exp === 'number' &&
			claims.exp > Date.now()
		)
	} catch {
		return false
	}
}

export function extractPublicDocCookie(cookieHeader: string | null): string | undefined {
	if (!cookieHeader) return undefined
	for (const part of cookieHeader.split(';')) {
		const idx = part.indexOf('=')
		if (idx <= 0) continue
		const name = part.slice(0, idx).trim()
		if (name === PUBLIC_DOC_COOKIE_NAME) {
			return decodeURIComponent(part.slice(idx + 1).trim())
		}
	}
	return undefined
}

export function buildPublicDocSetCookieHeader(token: string, requestUrl: string): string {
	const isHttps = requestUrl.startsWith('https://')
	const maxAge = Math.floor(PUBLIC_DOC_UNLOCK_TTL_MS / 1000)
	return `${PUBLIC_DOC_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/api/v1/public/docs; Max-Age=${maxAge}${isHttps ? '; Secure' : ''}`
}

function excerptPlainText(text: string, maxLen = 160): string {
	const clean = text.replace(/\s+/g, ' ').trim()
	if (!clean) return ''
	if (clean.length <= maxLen) return clean
	return `${clean.slice(0, maxLen - 1).trimEnd()}…`
}

async function readPageStateBytes(
	tx: Queryable,
	workspaceId: string,
	pageId: string,
	collabBridge?: CollabDirectBridge
): Promise<Uint8Array | Buffer | null> {
	const live = collabBridge?.readYDocSnapshot?.(workspaceId, pageId)
	if (live && live.byteLength > 0) return live
	const row = await getDocStateRow(tx, workspaceId, pageId)
	return row?.state ?? null
}

function collectRefsFromPmNode(
	node: unknown,
	out: {
		syncedBlockIds: Set<string>
		whiteboardIds: Set<string>
		linkedViewDbIds: Set<string>
		docMentionIds: Set<string>
		fileIds: Set<string>
	}
): void {
	if (!node || typeof node !== 'object') return
	const obj = node as Record<string, unknown>
	const type = typeof obj['type'] === 'string' ? obj['type'] : ''
	const attrs = (obj['attrs'] ?? {}) as Record<string, unknown>

	if (type === 'syncedBlock') {
		const id = typeof attrs['syncedBlockId'] === 'string' ? attrs['syncedBlockId'] : ''
		if (UUID_RE.test(id)) out.syncedBlockIds.add(id)
	} else if (type === 'whiteboardEmbed') {
		const id = typeof attrs['pageId'] === 'string' ? attrs['pageId'] : ''
		if (UUID_RE.test(id)) out.whiteboardIds.add(id)
	} else if (type === 'linkedViewBlock') {
		const sourceType = typeof attrs['sourceType'] === 'string' ? attrs['sourceType'] : 'database'
		const id = typeof attrs['sourceId'] === 'string' ? attrs['sourceId'] : ''
		if (sourceType === 'database' && UUID_RE.test(id)) out.linkedViewDbIds.add(id)
	} else if (type === 'entityMention' || type === 'referenceBlock') {
		const rawType = typeof attrs['entityType'] === 'string' ? attrs['entityType'] : ''
		const id = typeof attrs['entityId'] === 'string' ? attrs['entityId'] : ''
		if (rawType === 'doc' && UUID_RE.test(id)) out.docMentionIds.add(id)
	} else if (type === 'embed') {
		const fid = typeof attrs['fileId'] === 'string' ? attrs['fileId'] : ''
		if (UUID_RE.test(fid)) out.fileIds.add(fid)
		const url = typeof attrs['url'] === 'string' ? attrs['url'] : ''
		WORKSPACE_FILE_URL_RE.lastIndex = 0
		for (const m of url.matchAll(WORKSPACE_FILE_URL_RE)) {
			if (m[1]) out.fileIds.add(m[1])
		}
	} else if (type === 'image') {
		const src = typeof attrs['src'] === 'string' ? attrs['src'] : ''
		WORKSPACE_FILE_URL_RE.lastIndex = 0
		for (const m of src.matchAll(WORKSPACE_FILE_URL_RE)) {
			if (m[1]) out.fileIds.add(m[1])
		}
	}

	if (Array.isArray(obj['content'])) {
		for (const child of obj['content']) {
			collectRefsFromPmNode(child, out)
		}
	}
}

interface LoadedDocResolvers {
	readonly syncedBlocks: Map<string, Record<string, unknown>>
	readonly whiteboards: Map<string, ResolvedWhiteboardEmbed>
	readonly linkedViews: Map<string, ResolvedLinkedView>
	readonly publicDocMentions: Map<string, ResolvedEntityLabel>
	readonly referencedFileIds: Set<string>
}

function decodePmJsonFromBytes(stateBytes: Uint8Array | Buffer | null): Record<string, unknown> {
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, stateBytes ? new Uint8Array(stateBytes) : createEmptyYDocState().state)
		return ydocToProseMirrorJson(ydoc)
	} finally {
		ydoc.destroy()
	}
}

async function loadDocResolvers(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly workspaceSlug: string
		readonly docs: readonly Record<string, unknown>[]
		readonly publicMode: boolean
		readonly accessibleDocIds?: ReadonlySet<string> | undefined
		readonly collabBridge?: CollabDirectBridge | undefined
	}
): Promise<LoadedDocResolvers> {
	const refs = {
		syncedBlockIds: new Set<string>(),
		whiteboardIds: new Set<string>(),
		linkedViewDbIds: new Set<string>(),
		docMentionIds: new Set<string>(),
		fileIds: new Set<string>()
	}
	for (const doc of args.docs) {
		collectRefsFromPmNode(doc, refs)
	}

	const syncedBlocks = new Map<string, Record<string, unknown>>()
	if (refs.syncedBlockIds.size > 0) {
		const ids = [...refs.syncedBlockIds]
		const rows = await tx<{ id: string; state: Buffer }[]>`
			SELECT id, state FROM doc_synced_blocks
			WHERE workspace_id = ${args.workspaceId}
				AND archived_at IS NULL
				AND id = ANY(${ids}::uuid[])
		`
		for (const row of rows) {
			const live = args.collabBridge?.readSyncedBlockSnapshot?.(args.workspaceId, row.id)
			const pm = decodePmJsonFromBytes(live && live.byteLength > 0 ? live : row.state)
			syncedBlocks.set(row.id, pm)
			// Collect nested file/whiteboard/mention refs inside resolved synced blocks.
			collectRefsFromPmNode(pm, refs)
		}
	}

	const whiteboards = new Map<string, ResolvedWhiteboardEmbed>()
	if (refs.whiteboardIds.size > 0) {
		const wbIds = [...refs.whiteboardIds]
		const wbRows = args.publicMode
			? await tx<{ id: string; title: string; publicSlug: string; state: Buffer | null }[]>`
				SELECT dp.id, dp.title, s.public_slug AS "publicSlug", ds.state
				FROM doc_pages dp
				JOIN doc_public_shares s
					ON s.workspace_id = dp.workspace_id AND s.page_id = dp.id
				LEFT JOIN doc_state ds
					ON ds.workspace_id = dp.workspace_id AND ds.page_id = dp.id
				WHERE dp.workspace_id = ${args.workspaceId}
					AND dp.id = ANY(${wbIds}::uuid[])
					AND dp.page_kind = 'whiteboard'
					AND dp.archived_at IS NULL
					AND s.revoked_at IS NULL
					AND s.password_hash IS NULL
					AND (s.expires_at IS NULL OR s.expires_at > now())
			`
			: await tx<{ id: string; title: string; publicSlug: string | null; state: Buffer | null }[]>`
				SELECT dp.id, dp.title, NULL::text AS "publicSlug", ds.state
				FROM doc_pages dp
				LEFT JOIN doc_state ds
					ON ds.workspace_id = dp.workspace_id AND ds.page_id = dp.id
				WHERE dp.workspace_id = ${args.workspaceId}
					AND dp.id = ANY(${wbIds}::uuid[])
					AND dp.page_kind = 'whiteboard'
					AND dp.archived_at IS NULL
			`
		for (const wb of wbRows) {
			if (!args.publicMode && args.accessibleDocIds && !args.accessibleDocIds.has(wb.id)) continue
			const live = args.collabBridge?.readYDocSnapshot?.(args.workspaceId, wb.id)
			const wbBytes = live && live.byteLength > 0 ? live : wb.state
			const ydoc = new Y.Doc()
			try {
				Y.applyUpdate(ydoc, wbBytes ? new Uint8Array(wbBytes) : createEmptyBoardState().state)
				const svg = boardToSvg(ydoc)
				whiteboards.set(wb.id, {
					title: wb.title,
					svg,
					...(args.publicMode && wb.publicSlug
						? { href: `/p/${encodeURIComponent(args.workspaceSlug)}/${encodeURIComponent(wb.publicSlug)}` }
						: {})
				})
			} finally {
				ydoc.destroy()
			}
		}
	}

	const linkedViews = new Map<string, ResolvedLinkedView>()
	if (!args.publicMode && refs.linkedViewDbIds.size > 0) {
		const dbIds = [...refs.linkedViewDbIds]
		const dbRows = await tx<{ id: string; title: string }[]>`
			SELECT id, title FROM doc_databases
			WHERE workspace_id = ${args.workspaceId}
				AND id = ANY(${dbIds}::uuid[])
		`
		for (const db of dbRows) {
			const props = await tx<{ id: string; name: string }[]>`
				SELECT id, name FROM doc_database_properties
				WHERE workspace_id = ${args.workspaceId} AND database_id = ${db.id}
				ORDER BY position COLLATE "C" ASC, id ASC
				LIMIT 12
			`
			const rows = await tx<{ id: string; title: string }[]>`
				SELECT id, title FROM doc_database_rows
				WHERE workspace_id = ${args.workspaceId}
					AND database_id = ${db.id}
					AND archived_at IS NULL
				ORDER BY position COLLATE "C" ASC, id ASC
				LIMIT 100
			`
			const cells =
				rows.length > 0 && props.length > 0
					? await tx<
							{
								rowId: string
								propertyId: string
								valText: string | null
								valNumber: string | null
								valBool: boolean | null
								valDateStart: string | null
								valJson: unknown
							}[]
						>`
						SELECT
							row_id AS "rowId",
							property_id AS "propertyId",
							val_text AS "valText",
							val_number::text AS "valNumber",
							val_bool AS "valBool",
							val_date_start::text AS "valDateStart",
							val_json AS "valJson"
						FROM doc_database_cell_values
						WHERE workspace_id = ${args.workspaceId}
							AND database_id = ${db.id}
							AND row_id = ANY(${rows.map((r) => r.id)}::uuid[])
					`
					: []
			const cellMap = new Map<string, string>()
			for (const c of cells) {
				const value =
					c.valText ??
					c.valNumber ??
					(c.valBool === null ? null : c.valBool ? 'Yes' : 'No') ??
					(c.valDateStart ? c.valDateStart.slice(0, 10) : null) ??
					(c.valJson !== null && c.valJson !== undefined ? String(c.valJson) : '')
				cellMap.set(`${c.rowId}:${c.propertyId}`, value)
			}
			const headers = ['Title', ...props.map((p) => p.name)]
			const matrix = rows.map((r) => [r.title, ...props.map((p) => cellMap.get(`${r.id}:${p.id}`) ?? '')])
			linkedViews.set(db.id, { title: db.title, headers, rows: matrix })
		}
	}

	const publicDocMentions = new Map<string, ResolvedEntityLabel>()
	if (args.publicMode && refs.docMentionIds.size > 0) {
		const docIds = [...refs.docMentionIds]
		const sharedDocs = await tx<{ id: string; title: string; publicSlug: string }[]>`
			SELECT dp.id, dp.title, s.public_slug AS "publicSlug"
			FROM doc_pages dp
			JOIN doc_public_shares s
				ON s.workspace_id = dp.workspace_id AND s.page_id = dp.id
			WHERE dp.workspace_id = ${args.workspaceId}
				AND dp.id = ANY(${docIds}::uuid[])
				AND dp.archived_at IS NULL
				AND s.revoked_at IS NULL
				AND s.password_hash IS NULL
				AND (s.expires_at IS NULL OR s.expires_at > now())
		`
		for (const sd of sharedDocs) {
			publicDocMentions.set(sd.id, {
				label: sd.title,
				href: `/p/${encodeURIComponent(args.workspaceSlug)}/${encodeURIComponent(sd.publicSlug)}`
			})
		}
	}

	return {
		syncedBlocks,
		whiteboards,
		linkedViews,
		publicDocMentions,
		referencedFileIds: refs.fileIds
	}
}

export async function getDocPublicShare(
	tx: Queryable,
	actor: ActorContext,
	pageId: string
): Promise<DocPublicShareDto | null> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	return getDocPublicShareByPageId(tx, actor.workspaceId, page.id)
}

async function ensureUniquePublicSlug(
	tx: Queryable,
	workspaceId: string,
	requested: string | undefined,
	fallbackTitle: string,
	pageId: string
): Promise<string> {
	if (requested) {
		const taken = await publicShareSlugExists(tx, workspaceId, requested, pageId)
		if (taken) {
			throw new HttpError(409, 'conflict', `Public slug "${requested}" is already in use`)
		}
		return requested
	}
	const base = slugifyDocTitle(fallbackTitle)
	if (!(await publicShareSlugExists(tx, workspaceId, base, pageId))) {
		return base
	}
	for (let i = 2; i <= 20; i++) {
		const candidate = `${base.slice(0, 96)}-${i}`
		if (!(await publicShareSlugExists(tx, workspaceId, candidate, pageId))) {
			return candidate
		}
	}
	return `${base.slice(0, 90)}-${pageId.slice(0, 8)}`
}

export async function upsertDocPublicShare(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: UpsertDocPublicShareBody,
	mode: DeploymentMode = 'selfhost'
): Promise<{ readonly data: DocPublicShareDto; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.publish')
	if (page.canvasChannelId) {
		throw new HttpError(422, 'validation_failed', 'Channel canvases cannot be published publicly')
	}
	if (mode === 'cloud' && typeof input.password === 'string' && input.password.length > 0) {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		assertEntitlement(checkFeatureEnabled(ent.passwordPublicShares, 'Password-protected public doc shares'))
	}
	const existing = await getDocPublicShareByPageId(tx, actor.workspaceId, page.id)
	const publicSlug = await ensureUniquePublicSlug(
		tx,
		actor.workspaceId,
		input.publicSlug ?? existing?.publicSlug,
		page.slug || page.title,
		page.id
	)

	let passwordHash: string | null | undefined
	let keepExistingPassword = false
	if (input.password === undefined) {
		keepExistingPassword = true
	} else if (input.password === null) {
		passwordHash = null
	} else {
		passwordHash = await Bun.password.hash(input.password, { algorithm: 'argon2id' })
	}

	const share = await upsertDocPublicShareRow(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		publicSlug,
		includeChildren: input.includeChildren ?? existing?.includeChildren ?? false,
		allowSearchIndexing: input.allowSearchIndexing ?? existing?.allowSearchIndexing ?? false,
		passwordHash,
		keepExistingPassword,
		expiresAt: input.expiresAt === undefined ? (existing?.expiresAt ?? null) : input.expiresAt,
		createdBy: actor.userId
	})

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_public_share',
		aggregateId: share.id,
		eventType: DOCS_EVENTS.PublicShareUpdated,
		payload: {
			pageId: page.id,
			shareId: share.id,
			publicSlug: share.publicSlug,
			allowSearchIndexing: share.allowSearchIndexing,
			hasPassword: share.hasPassword,
			actorId: actor.principalId
		}
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.public_share.updated',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: {
			publicSlug: share.publicSlug,
			allowSearchIndexing: share.allowSearchIndexing,
			hasPassword: share.hasPassword
		}
	})

	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_page',
		entityId: page.id,
		action: 'upsert',
		scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
		payload: page as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})

	return { data: share, cursor }
}

export async function revokeDocPublicShare(
	tx: Queryable,
	actor: ActorContext,
	pageId: string
): Promise<{ readonly revoked: boolean; readonly cursor: number }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.publish')
	const share = await revokeDocPublicShareRow(tx, actor.workspaceId, page.id)
	if (!share) {
		throw new HttpError(404, 'not_found', 'Active public share link not found')
	}

	await emitDocsEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'doc_public_share',
		aggregateId: share.id,
		eventType: DOCS_EVENTS.PublicShareRevoked,
		payload: { pageId: page.id, shareId: share.id, publicSlug: share.publicSlug, actorId: actor.principalId }
	})

	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'doc.public_share.revoked',
		targetType: 'doc_page',
		targetId: page.id,
		metadata: { publicSlug: share.publicSlug }
	})

	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_page',
		entityId: page.id,
		action: 'upsert',
		scope: [`doc_page:${page.id}`, `visibility:${page.visibility}`],
		payload: page as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})

	return { revoked: true, cursor }
}

interface PublicShareLookupRow {
	readonly shareId: string
	readonly workspaceId: string
	readonly workspaceSlug: string
	readonly workspaceName: string
	readonly pageId: string
	readonly publicSlug: string
	readonly includeChildren: boolean
	readonly allowSearchIndexing: boolean
	readonly passwordHash: string | null
	readonly expiresAt: string | null
	readonly shareVersion: number
}

async function lookupPublicShare(
	sql: Sql,
	workspaceSlug: string,
	publicSlug: string
): Promise<PublicShareLookupRow | null> {
	return withSystem(sql, async (tx) => {
		const [row] = await tx<PublicShareLookupRow[]>`
			SELECT
				share_id AS "shareId",
				workspace_id AS "workspaceId",
				workspace_slug::text AS "workspaceSlug",
				workspace_name AS "workspaceName",
				page_id AS "pageId",
				public_slug AS "publicSlug",
				include_children AS "includeChildren",
				allow_search_indexing AS "allowSearchIndexing",
				password_hash AS "passwordHash",
				expires_at::text AS "expiresAt",
				COALESCE(share_version, 1) AS "shareVersion"
			FROM resolve_public_doc_share(${workspaceSlug}, ${publicSlug})
		`
		return row ?? null
	})
}

async function renderWhiteboardToPublicArtifacts(
	tx: Queryable,
	workspaceId: string,
	title: string,
	stateBytes: Uint8Array | Buffer | null
): Promise<{
	readonly html: string
	readonly markdown: string
	readonly headings: PublicDocResponse['headings']
	readonly plainText: string
	readonly boardSvg: string
	readonly boardStateBase64: string
	readonly boardPublicCardLabels: Record<string, string>
}> {
	const ydoc = new Y.Doc()
	const sanitized = createEmptyBoardYDoc()
	try {
		Y.applyUpdate(ydoc, stateBytes ? new Uint8Array(stateBytes) : createEmptyBoardState().state)
		const elements = listBoardElements(ydoc)

		// Only entity cards pointing to doc_pages with an active, non-password-protected,
		// non-expired public share in this workspace resolve publicly; everything else stays
		// "Private item" (whiteboard-plan §2 Q13).
		const docPageIds = [
			...new Set(
				elements
					.filter((el): el is Extract<typeof el, { type: 'entity_card' }> => el.type === 'entity_card')
					.filter((el) => el.entityType === 'doc_page')
					.map((el) => el.entityId)
			)
		]
		const publicCardLabels: Record<string, string> = {}
		if (docPageIds.length > 0) {
			const rows = await tx<{ id: string; title: string }[]>`
				SELECT dp.id, dp.title
				FROM doc_pages dp
				JOIN doc_public_shares s
					ON s.workspace_id = dp.workspace_id
					AND s.page_id = dp.id
				WHERE dp.workspace_id = ${workspaceId}
					AND dp.id = ANY(${docPageIds}::uuid[])
					AND dp.archived_at IS NULL
					AND s.revoked_at IS NULL
					AND s.password_hash IS NULL
					AND (s.expires_at IS NULL OR s.expires_at > now())
			`
			for (const r of rows) {
				publicCardLabels[`doc_page:${r.id}`] = r.title
			}
		}

		// Copy ONLY meta + elements into sanitized snapshot (strip ghost & session roots).
		const srcMeta = readBoardMeta(ydoc)
		const srcElementsMap = getBoardElementsMap(ydoc)
		sanitized.transact(() => {
			const dstMeta = getBoardMetaMap(sanitized)
			dstMeta.set('schemaVersion', srcMeta.schemaVersion)
			dstMeta.set('background', srcMeta.background)
			dstMeta.set('gridSize', srcMeta.gridSize)
			const dstEls = getBoardElementsMap(sanitized)
			for (const el of elements) {
				const srcEl = srcElementsMap.get(el.id)
				if (!(srcEl instanceof Y.Map)) continue
				const copy = new Y.Map<unknown>()
				dstEls.set(el.id, copy)
				for (const [k, v] of srcEl.entries()) {
					if (k === BOARD_TEXT_FIELD && v instanceof Y.XmlFragment) {
						const frag = new Y.XmlFragment()
						copy.set(BOARD_TEXT_FIELD, frag)
						const plain = xmlFragmentToPlainText(v)
						if (plain) setXmlFragmentPlainText(frag, plain)
					} else {
						copy.set(k, v)
					}
				}
			}
		}, 'huriro:public-sanitize')

		const cardLabelResolver = (entityType: string, entityId: string) =>
			publicCardLabels[`${entityType}:${entityId}`] ?? null
		const boardSvg = boardToSvg(sanitized, { cardLabelResolver })
		const markdown = boardToMarkdownOutline(sanitized, { title })
		const extracted = extractBoardText(sanitized)
		const boardStateBase64 = Buffer.from(Y.encodeStateAsUpdate(sanitized)).toString('base64')
		return {
			html: '',
			markdown,
			headings: extracted.headings,
			plainText: extracted.plainText,
			boardSvg,
			boardStateBase64,
			boardPublicCardLabels: publicCardLabels
		}
	} finally {
		ydoc.destroy()
		sanitized.destroy()
	}
}

function renderYDocToArtifacts(
	stateBytes: Uint8Array | Buffer | null,
	opts: {
		readonly publicMode: boolean
		readonly resolvers?: LoadedDocResolvers | undefined
		readonly resolveFileUrl?: ((fileId: string, kind: string, title: string) => string | null) | undefined
	}
) {
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, stateBytes ? new Uint8Array(stateBytes) : createEmptyYDocState().state)
		const pmJson = ydocToProseMirrorJson(ydoc)
		const extracted = extractDocumentContent(ydoc)
		const resolveEntityMention = opts.publicMode
			? (entityType: string, entityId: string, label: string): ResolvedEntityLabel | null => {
					if (entityType === 'person') return { label: label || 'Member' }
					if (entityType === 'doc')
						return (
							opts.resolvers?.publicDocMentions.get(entityId) ?? { label: 'Private page', redacted: true }
						)
					return { label: 'Private task', redacted: true }
				}
			: undefined
		const resolveReferenceBlock = opts.publicMode
			? (entityType: string, entityId: string): ResolvedEntityLabel | null => {
					if (entityType === 'doc')
						return (
							opts.resolvers?.publicDocMentions.get(entityId) ?? { label: 'Private page', redacted: true }
						)
					return { label: 'Private item', redacted: true }
				}
			: undefined
		const html = proseMirrorJsonToSafeHtml(pmJson, {
			includeSuggestions: false,
			publicMode: opts.publicMode,
			headings: extracted.headings,
			resolveFileUrl: opts.resolveFileUrl,
			resolveSyncedBlock: (id) => opts.resolvers?.syncedBlocks.get(id) ?? null,
			resolveWhiteboardEmbed: (id) => opts.resolvers?.whiteboards.get(id) ?? null,
			resolveLinkedView: (sourceType, sourceId) =>
				sourceType === 'database' ? (opts.resolvers?.linkedViews.get(sourceId) ?? null) : null,
			resolveEntityMention,
			resolveReferenceBlock
		})
		const markdown = proseMirrorJsonToMarkdown(pmJson, {
			publicMode: opts.publicMode,
			resolveFileUrl: opts.resolveFileUrl,
			resolveSyncedBlock: (id) => opts.resolvers?.syncedBlocks.get(id) ?? null,
			resolveWhiteboardEmbed: (id) => opts.resolvers?.whiteboards.get(id) ?? null,
			resolveLinkedView: (sourceType, sourceId) =>
				sourceType === 'database' ? (opts.resolvers?.linkedViews.get(sourceId) ?? null) : null,
			resolveEntityMention,
			resolveReferenceBlock
		})
		return { pmJson, html, markdown, headings: extracted.headings, plainText: extracted.plainText }
	} finally {
		ydoc.destroy()
	}
}

/** Whole-board artifacts for rich exports (safe entity cards render as "Private item"). */
function renderWhiteboardExportArtifacts(title: string, stateBytes: Uint8Array | Buffer | null) {
	const ydoc = new Y.Doc()
	try {
		Y.applyUpdate(ydoc, stateBytes ? new Uint8Array(stateBytes) : createEmptyBoardState().state)
		const markdown = boardToMarkdownOutline(ydoc, { title })
		const svg = boardToSvg(ydoc)
		const extracted = extractBoardText(ydoc)
		return {
			pmJson: { type: 'doc', content: [] } as Record<string, unknown>,
			markdown,
			html: `<div class="whiteboard-export">${svg}</div>`,
			headings: extracted.headings,
			plainText: extracted.plainText,
			svg
		}
	} finally {
		ydoc.destroy()
	}
}

export interface ResolvePublicDocOptions {
	readonly password?: string | undefined
	readonly unlockCookie?: string | undefined
	readonly secret?: string | undefined
	readonly collabBridge?: CollabDirectBridge | undefined
}

export interface ResolvedPublicDocResult {
	readonly doc: PublicDocResponse
	readonly shareVersion: number
	readonly workspaceId: string
	readonly pageId: string
}

export async function resolvePublicDoc(
	sql: Sql,
	workspaceSlug: string,
	publicSlug: string,
	passwordOrOpts?: string | ResolvePublicDocOptions
): Promise<PublicDocResponse> {
	const result = await resolvePublicDocWithMeta(sql, workspaceSlug, publicSlug, passwordOrOpts)
	return result.doc
}

export async function resolvePublicDocWithMeta(
	sql: Sql,
	workspaceSlug: string,
	publicSlug: string,
	passwordOrOpts?: string | ResolvePublicDocOptions
): Promise<ResolvedPublicDocResult> {
	const opts: ResolvePublicDocOptions =
		typeof passwordOrOpts === 'string' ? { password: passwordOrOpts } : (passwordOrOpts ?? {})
	const lookup = await lookupPublicShare(sql, workspaceSlug, publicSlug)

	if (!lookup) {
		throw new HttpError(404, 'not_found', 'Public document not found')
	}

	if (lookup.passwordHash) {
		const cookieOk =
			Boolean(opts.secret) &&
			verifyPublicDocUnlockToken(opts.secret!, opts.unlockCookie, {
				workspaceId: lookup.workspaceId,
				pageId: lookup.pageId,
				shareVersion: lookup.shareVersion
			})
		if (!cookieOk) {
			if (!opts.password) {
				return {
					shareVersion: lookup.shareVersion,
					workspaceId: lookup.workspaceId,
					pageId: lookup.pageId,
					doc: {
						workspaceSlug: lookup.workspaceSlug,
						workspaceName: lookup.workspaceName,
						publicSlug: lookup.publicSlug,
						pageId: lookup.pageId,
						title: 'Protected document',
						description: '',
						icon: null,
						coverGradient: null,
						coverUrl: null,
						fontStyle: 'sans',
						fullWidth: false,
						smallText: false,
						allowSearchIndexing: false,
						passwordRequired: true,
						html: '',
						markdown: '',
						headings: [],
						children: [],
						updatedAt: new Date(0).toISOString()
					}
				}
			}
			const ok = await Bun.password.verify(opts.password, lookup.passwordHash)
			if (!ok) {
				throw new HttpError(403, 'invalid_public_doc_password', 'Incorrect password for public document')
			}
		}
	}

	const doc = await withWorkspace<PublicDocResponse>(sql, { workspaceId: lookup.workspaceId }, async (tx) => {
		const page = await getDocPageById(tx, lookup.workspaceId, lookup.pageId, lookup.workspaceId)
		if (!page || page.archivedAt !== null || page.canvasChannelId) {
			throw new HttpError(404, 'not_found', 'Public document not found')
		}
		const stateBytes = await readPageStateBytes(tx, lookup.workspaceId, page.id, opts.collabBridge)
		const assetUrl = (fileId: string) =>
			`/api/v1/public/docs/${encodeURIComponent(lookup.workspaceSlug)}/${encodeURIComponent(lookup.publicSlug)}/assets/${encodeURIComponent(fileId)}`

		const rawDesc = lookup.includeChildren
			? await listDocDescendantsWithState(tx, lookup.workspaceId, page.path, {
					publicOnly: true,
					limit: PUBLIC_DOC_CHILDREN_LIMIT
				})
			: []
		const truncatedChildren = rawDesc.length > PUBLIC_DOC_CHILDREN_LIMIT
		const descendants = truncatedChildren ? rawDesc.slice(0, PUBLIC_DOC_CHILDREN_LIMIT) : rawDesc

		const docPmSnapshots: Record<string, unknown>[] = []
		const rootPm = page.pageKind === 'whiteboard' ? null : decodePmJsonFromBytes(stateBytes)
		if (rootPm) docPmSnapshots.push(rootPm)
		const descStateById = new Map<string, Uint8Array | Buffer | null>()
		for (const child of descendants) {
			const live = opts.collabBridge?.readYDocSnapshot?.(lookup.workspaceId, child.id)
			const childBytes = live && live.byteLength > 0 ? live : child.state
			descStateById.set(child.id, childBytes)
			if (child.pageKind !== 'whiteboard') {
				docPmSnapshots.push(decodePmJsonFromBytes(childBytes))
			}
		}

		const resolvers = await loadDocResolvers(tx, {
			workspaceId: lookup.workspaceId,
			workspaceSlug: lookup.workspaceSlug,
			docs: docPmSnapshots,
			publicMode: true,
			collabBridge: opts.collabBridge
		})

		const boardRendered =
			page.pageKind === 'whiteboard'
				? await renderWhiteboardToPublicArtifacts(tx, lookup.workspaceId, page.title, stateBytes)
				: null
		const rendered =
			boardRendered ??
			renderYDocToArtifacts(stateBytes, {
				publicMode: true,
				resolvers,
				resolveFileUrl: (fileId) => assetUrl(fileId)
			})

		const children: PublicDocChildDto[] = []
		for (const child of descendants) {
			const childBytes = descStateById.get(child.id) ?? null
			if (child.pageKind === 'whiteboard') {
				const childRendered = await renderWhiteboardToPublicArtifacts(
					tx,
					lookup.workspaceId,
					child.title,
					childBytes
				)
				children.push({
					id: child.id,
					title: child.title,
					slug: child.slug,
					icon: child.icon,
					parentId: child.parentId,
					depth: child.depth,
					path: child.path,
					updatedAt: child.updatedAt,
					html: childRendered.html,
					markdown: childRendered.markdown,
					headings: childRendered.headings,
					pageKind: 'whiteboard',
					boardSvg: childRendered.boardSvg,
					boardStateBase64: childRendered.boardStateBase64,
					boardPublicCardLabels: childRendered.boardPublicCardLabels
				})
			} else {
				const childRendered = renderYDocToArtifacts(childBytes, {
					publicMode: true,
					resolvers,
					resolveFileUrl: (fileId) => assetUrl(fileId)
				})
				children.push({
					id: child.id,
					title: child.title,
					slug: child.slug,
					icon: child.icon,
					parentId: child.parentId,
					depth: child.depth,
					path: child.path,
					updatedAt: child.updatedAt,
					html: childRendered.html,
					markdown: childRendered.markdown,
					headings: childRendered.headings,
					pageKind: 'doc'
				})
			}
		}

		return {
			workspaceSlug: lookup.workspaceSlug,
			workspaceName: lookup.workspaceName,
			publicSlug: lookup.publicSlug,
			pageId: page.id,
			title: page.title,
			description: excerptPlainText(rendered.plainText),
			icon: page.icon,
			coverGradient: page.coverGradient ?? null,
			coverUrl: page.coverFileId ? assetUrl(page.coverFileId) : null,
			fontStyle: page.fontStyle ?? 'sans',
			fullWidth: page.fullWidth ?? false,
			smallText: page.smallText ?? false,
			allowSearchIndexing: lookup.allowSearchIndexing,
			passwordRequired: false,
			html: rendered.html,
			markdown: rendered.markdown,
			headings: rendered.headings,
			children,
			...(truncatedChildren ? { truncatedChildren: true } : {}),
			updatedAt: page.updatedAt,
			pageKind: page.pageKind ?? 'doc',
			...(boardRendered
				? {
						boardSvg: boardRendered.boardSvg,
						boardStateBase64: boardRendered.boardStateBase64,
						boardPublicCardLabels: boardRendered.boardPublicCardLabels
					}
				: {})
		}
	})

	return {
		doc,
		shareVersion: lookup.shareVersion,
		workspaceId: lookup.workspaceId,
		pageId: lookup.pageId
	}
}

export async function resolvePublicDocAsset(
	sql: Sql,
	args: {
		readonly workspaceSlug: string
		readonly publicSlug: string
		readonly fileId: string
		readonly blobStorage: BlobStorage
		readonly password?: string | undefined
		readonly unlockCookie?: string | undefined
		readonly secret?: string | undefined
		readonly collabBridge?: CollabDirectBridge | undefined
	}
): Promise<{
	readonly filename: string
	readonly contentType: string
	readonly bytes: Uint8Array
	readonly inline: boolean
}> {
	const lookup = await lookupPublicShare(sql, args.workspaceSlug, args.publicSlug)
	if (!lookup) throw new HttpError(404, 'not_found', 'Public asset not found')

	if (lookup.passwordHash) {
		const cookieOk =
			Boolean(args.secret) &&
			verifyPublicDocUnlockToken(args.secret!, args.unlockCookie, {
				workspaceId: lookup.workspaceId,
				pageId: lookup.pageId,
				shareVersion: lookup.shareVersion
			})
		if (!cookieOk) {
			if (!args.password || !(await Bun.password.verify(args.password, lookup.passwordHash))) {
				throw new HttpError(403, 'invalid_public_doc_password', 'Password required for public document asset')
			}
		}
	}

	return withWorkspace(sql, { workspaceId: lookup.workspaceId }, async (tx) => {
		const page = await getDocPageById(tx, lookup.workspaceId, lookup.pageId, lookup.workspaceId)
		if (!page || page.archivedAt !== null || page.canvasChannelId) {
			throw new HttpError(404, 'not_found', 'Public asset not found')
		}

		const allowedFileIds = new Set<string>()
		if (page.coverFileId) allowedFileIds.add(page.coverFileId)

		const docsToScan: Record<string, unknown>[] = []
		if (page.pageKind !== 'whiteboard') {
			const bytes = await readPageStateBytes(tx, lookup.workspaceId, page.id, args.collabBridge)
			docsToScan.push(decodePmJsonFromBytes(bytes))
		}
		if (lookup.includeChildren) {
			const desc = await listDocDescendantsWithState(tx, lookup.workspaceId, page.path, {
				publicOnly: true,
				limit: PUBLIC_DOC_CHILDREN_LIMIT
			})
			for (const child of desc) {
				if (child.coverFileId) allowedFileIds.add(child.coverFileId)
				if (child.pageKind !== 'whiteboard') {
					const live = args.collabBridge?.readYDocSnapshot?.(lookup.workspaceId, child.id)
					docsToScan.push(decodePmJsonFromBytes(live && live.byteLength > 0 ? live : child.state))
				}
			}
		}

		const resolvers = await loadDocResolvers(tx, {
			workspaceId: lookup.workspaceId,
			workspaceSlug: lookup.workspaceSlug,
			docs: docsToScan,
			publicMode: true,
			collabBridge: args.collabBridge
		})
		for (const fid of resolvers.referencedFileIds) allowedFileIds.add(fid)

		if (!allowedFileIds.has(args.fileId)) {
			throw new HttpError(404, 'not_found', 'Asset is not referenced by this public document')
		}

		const { file, bytes } = await loadCleanFileForPublicAsset(
			tx,
			lookup.workspaceId,
			args.fileId,
			args.blobStorage
		)
		return {
			filename: sanitizeDisplayFilename(file.filename),
			contentType: file.contentType,
			bytes,
			inline: isInlineSafePublicImageType(file.contentType)
		}
	})
}

export async function resolvePublicDocHeadMetadata(
	sql: Sql,
	workspaceSlug: string,
	publicSlug: string
): Promise<{
	readonly found: boolean
	readonly title: string
	readonly description: string
	readonly workspaceName: string
	readonly allowSearchIndexing: boolean
	readonly coverUrl?: string | null
}> {
	const lookup = await lookupPublicShare(sql, workspaceSlug, publicSlug)
	if (!lookup) {
		return {
			found: false,
			title: 'Not found',
			description: 'This public page was not found or has expired.',
			workspaceName: 'Huriro',
			allowSearchIndexing: false,
			coverUrl: null
		}
	}
	if (lookup.passwordHash) {
		return {
			found: true,
			title: 'Protected document',
			description: 'Enter the password to view this shared page.',
			workspaceName: lookup.workspaceName,
			allowSearchIndexing: false,
			coverUrl: null
		}
	}
	return withWorkspace(sql, { workspaceId: lookup.workspaceId }, async (tx) => {
		const page = await getDocPageById(tx, lookup.workspaceId, lookup.pageId, lookup.workspaceId)
		if (!page || page.archivedAt !== null || page.canvasChannelId) {
			return {
				found: false,
				title: 'Not found',
				description: 'This public page was not found or has expired.',
				workspaceName: lookup.workspaceName,
				allowSearchIndexing: false,
				coverUrl: null
			}
		}
		const stateRow = await getDocStateRow(tx, lookup.workspaceId, page.id)
		return {
			found: true,
			title: page.title,
			description: excerptPlainText(stateRow?.plainText ?? ''),
			workspaceName: lookup.workspaceName,
			allowSearchIndexing: lookup.allowSearchIndexing,
			coverUrl: page.coverFileId
				? `/api/v1/public/docs/${encodeURIComponent(lookup.workspaceSlug)}/${encodeURIComponent(lookup.publicSlug)}/assets/${encodeURIComponent(page.coverFileId)}`
				: null
		}
	})
}

export async function resolvePublicWorkspaceLlmsTxt(
	sql: Sql,
	workspaceSlug: string,
	baseUrl: string
): Promise<string | null> {
	const rows = await withSystem(
		sql,
		(tx) =>
			tx<
				Array<{
					readonly workspaceId: string
					readonly workspaceName: string
					readonly publicSlug: string
					readonly title: string
					readonly updatedAt: string
				}>
			>`
			SELECT
				workspace_id AS "workspaceId",
				workspace_name AS "workspaceName",
				public_slug AS "publicSlug",
				title,
				updated_at::text AS "updatedAt"
			FROM list_public_workspace_shares(${workspaceSlug})
		`
	)
	if (rows.length === 0) return null
	const cleanBase = baseUrl.replace(/\/+$/g, '')
	const workspaceName = rows[0]?.workspaceName ?? workspaceSlug
	const lines = [
		`# ${workspaceName} — Public Documentation`,
		'',
		'> Indexable public pages exposed in AI-friendly Markdown.',
		'',
		...rows.map(
			(r) =>
				`- [${r.title}](${cleanBase}/api/v1/public/docs/${workspaceSlug}/${r.publicSlug}.md) — updated ${r.updatedAt}`
		)
	]
	return `${lines.join('\n')}\n`
}

export type RichDocExportResult =
	| { readonly kind: 'markdown'; readonly data: DocExportMarkdownResponse }
	| { readonly kind: 'html'; readonly data: DocExportHtmlResponse }
	| { readonly kind: 'docx'; readonly filename: string; readonly bytes: Uint8Array }
	| {
			readonly kind: 'zip'
			readonly filename: string
			readonly bytes: Uint8Array
			readonly truncated: boolean
	  }

export async function exportDocRich(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	format: DocExportFormat,
	includeChildren = false,
	opts?: {
		readonly includeAssets?: boolean | undefined
		readonly blobStorage?: BlobStorage | undefined
		readonly collabBridge?: CollabDirectBridge | undefined
	}
): Promise<RichDocExportResult> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	const stateBytes = await readPageStateBytes(tx, actor.workspaceId, page.id, opts?.collabBridge)

	const visiblePages =
		includeChildren ||
		format === 'docx' ||
		format === 'html' ||
		format === 'pdf-html' ||
		format === 'markdown'
			? await listVisibleDocPages(tx, {
					workspaceId: actor.workspaceId,
					userId: actor.userId,
					isGuest: actor.roleKey === 'guest',
					bypassAcl: isAdminDocBypass(actor),
					includeArchived: false,
					includeTemplates: true
				})
			: []
	const accessibleIds = new Set(visiblePages.map((p) => p.id))

	let truncated = false
	const descendants =
		format === 'zip' && includeChildren
			? (() => {
					return listDocDescendantsWithState(tx, actor.workspaceId, page.path, {
						limit: ZIP_EXPORT_CHILDREN_LIMIT
					})
				})()
			: Promise.resolve([])

	const loadedDescendantsRaw = await descendants
	if (loadedDescendantsRaw.length > ZIP_EXPORT_CHILDREN_LIMIT) {
		truncated = true
	}
	const accessibleDescendants = loadedDescendantsRaw
		.slice(0, ZIP_EXPORT_CHILDREN_LIMIT)
		.filter((child) => accessibleIds.has(child.id))

	const pmSnapshots: Record<string, unknown>[] = []
	if (page.pageKind !== 'whiteboard') pmSnapshots.push(decodePmJsonFromBytes(stateBytes))
	const descStateById = new Map<string, Uint8Array | Buffer | null>()
	for (const child of accessibleDescendants) {
		const live = opts?.collabBridge?.readYDocSnapshot?.(actor.workspaceId, child.id)
		const childBytes = live && live.byteLength > 0 ? live : child.state
		descStateById.set(child.id, childBytes)
		if (child.pageKind !== 'whiteboard') {
			pmSnapshots.push(decodePmJsonFromBytes(childBytes))
		}
	}

	const resolvers = await loadDocResolvers(tx, {
		workspaceId: actor.workspaceId,
		workspaceSlug: '',
		docs: pmSnapshots,
		publicMode: false,
		accessibleDocIds: accessibleIds,
		collabBridge: opts?.collabBridge
	})

	// Optional attachment bundling for ZIP exports.
	const bundledAssets = new Map<string, string>() // fileId -> relative zip path under assets/
	const assetFiles: Record<string, Uint8Array> = {}
	if (format === 'zip' && opts?.includeAssets && opts.blobStorage) {
		let totalBytes = 0
		const candidateFileIds = new Set<string>(resolvers.referencedFileIds)
		if (page.coverFileId) candidateFileIds.add(page.coverFileId)
		for (const child of accessibleDescendants) {
			if (child.coverFileId) candidateFileIds.add(child.coverFileId)
		}
		for (const fileId of candidateFileIds) {
			if (totalBytes >= ZIP_EXPORT_MAX_ASSET_BYTES) break
			try {
				const { file, bytes } = await loadCleanFileForPublicAsset(
					tx,
					actor.workspaceId,
					fileId,
					opts.blobStorage
				)
				if (totalBytes + bytes.byteLength > ZIP_EXPORT_MAX_ASSET_BYTES) continue
				const safeName = sanitizeDisplayFilename(file.filename).replace(/\s+/g, '_')
				const relPath = `assets/${fileId.slice(0, 8)}-${safeName}`
				bundledAssets.set(fileId, relPath)
				assetFiles[relPath] = bytes
				totalBytes += bytes.byteLength
			} catch {
				// Skip missing/pending/infected files gracefully so the doc export still completes.
			}
		}
	}

	const resolveFileUrl = (fileId: string, _kind: string, _title: string, depthPrefix = ''): string => {
		const bundled = bundledAssets.get(fileId)
		if (bundled) return `${depthPrefix}${bundled}`
		return `/api/v1/files/${encodeURIComponent(fileId)}/download`
	}

	const boardRendered =
		page.pageKind === 'whiteboard' ? renderWhiteboardExportArtifacts(page.title, stateBytes) : null
	const rendered =
		boardRendered ??
		renderYDocToArtifacts(stateBytes, {
			publicMode: false,
			resolvers,
			resolveFileUrl: (fileId, kind, title) => resolveFileUrl(fileId, kind, title, '')
		})

	if (format === 'markdown') {
		return {
			kind: 'markdown',
			data: { pageId: page.id, slug: page.slug, title: page.title, markdown: rendered.markdown }
		}
	}

	const buildStandaloneHtml = (title: string, htmlBody: string, autoPrint: boolean, trustedHtml = true) =>
		renderStandaloneHtmlDocument({
			title,
			html: htmlBody,
			fontStyle: page.fontStyle ?? 'sans',
			fullWidth: page.fullWidth ?? false,
			smallText: page.smallText ?? false,
			allowSearchIndexing: false,
			printAuto: autoPrint,
			trustedHtml
		})

	if (format === 'html' || format === 'pdf-html') {
		return {
			kind: 'html',
			data: {
				pageId: page.id,
				slug: page.slug,
				title: page.title,
				html: buildStandaloneHtml(page.title, rendered.html, format === 'pdf-html', true)
			}
		}
	}

	if (format === 'docx') {
		const docxDoc = boardRendered ? markdownToProseMirrorJson(boardRendered.markdown) : rendered.pmJson
		const xmlParts = proseMirrorJsonToDocxParts({
			title: page.title,
			subtitle: `Exported from Huriro · ${page.updatedAt.slice(0, 10)}`,
			doc: docxDoc,
			resolveSyncedBlock: (id) => resolvers.syncedBlocks.get(id) ?? null,
			resolveLinkedView: (sourceType, sourceId) =>
				sourceType === 'database' ? (resolvers.linkedViews.get(sourceId) ?? null) : null
		})
		const entries: Record<string, Uint8Array> = {}
		for (const [name, xml] of Object.entries(xmlParts)) {
			entries[name] = strToU8(xml)
		}
		const docxBytes = zipSync(entries, { level: 6 })
		return {
			kind: 'docx',
			filename: `${page.slug}.docx`,
			bytes: docxBytes
		}
	}

	// format === 'zip' — preserve nested folder hierarchy via ancestor slug path.
	const files: Record<string, Uint8Array> = { ...assetFiles }
	files[`${page.slug}.md`] = strToU8(rendered.markdown)
	files[`${page.slug}.html`] = strToU8(buildStandaloneHtml(page.title, rendered.html, false, true))
	if (boardRendered) files[`${page.slug}.svg`] = strToU8(boardRendered.svg)

	if (includeChildren && accessibleDescendants.length > 0) {
		const slugById = new Map<string, string>([[page.id, page.slug]])
		const parentById = new Map<string, string | null>([[page.id, null]])
		for (const child of accessibleDescendants) {
			slugById.set(child.id, child.slug)
			parentById.set(child.id, child.parentId)
		}
		const folderPathFor = (childId: string): { readonly dir: string; readonly depthPrefix: string } => {
			const segments: string[] = []
			let cur = parentById.get(childId) ?? page.id
			const seen = new Set<string>()
			while (cur && !seen.has(cur)) {
				seen.add(cur)
				const seg = slugById.get(cur)
				if (seg) segments.unshift(seg)
				if (cur === page.id) break
				cur = parentById.get(cur) ?? page.id
			}
			const dir = segments.length > 0 ? segments.join('/') : page.slug
			const depthPrefix = '../'.repeat(Math.max(1, segments.length))
			return { dir, depthPrefix }
		}

		for (const child of accessibleDescendants) {
			const { dir, depthPrefix } = folderPathFor(child.id)
			const childBytes = descStateById.get(child.id) ?? null
			if (child.pageKind === 'whiteboard') {
				const childRendered = renderWhiteboardExportArtifacts(child.title, childBytes)
				files[`${dir}/${child.slug}.md`] = strToU8(childRendered.markdown)
				files[`${dir}/${child.slug}.html`] = strToU8(
					buildStandaloneHtml(child.title, childRendered.html, false, true)
				)
				files[`${dir}/${child.slug}.svg`] = strToU8(childRendered.svg)
			} else {
				const childRendered = renderYDocToArtifacts(childBytes, {
					publicMode: false,
					resolvers,
					resolveFileUrl: (fileId, kind, title) => resolveFileUrl(fileId, kind, title, depthPrefix)
				})
				files[`${dir}/${child.slug}.md`] = strToU8(childRendered.markdown)
				files[`${dir}/${child.slug}.html`] = strToU8(
					buildStandaloneHtml(child.title, childRendered.html, false, true)
				)
			}
		}
	}

	files['export-manifest.json'] = strToU8(
		JSON.stringify(
			{
				rootPageId: page.id,
				rootSlug: page.slug,
				exportedAt: new Date().toISOString(),
				pageCount: 1 + accessibleDescendants.length,
				assetCount: Object.keys(assetFiles).length,
				truncated
			},
			null,
			2
		)
	)

	const zipBytes = zipSync(files, { level: 6 })
	return {
		kind: 'zip',
		filename: `${page.slug}.zip`,
		bytes: zipBytes,
		truncated
	}
}
