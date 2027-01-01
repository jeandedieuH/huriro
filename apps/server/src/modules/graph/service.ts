import type {
	BoardCardDto,
	CreateEntityLinkBody,
	EntityLinkDto,
	EntityType,
	KnowledgeGraphEdgeDto,
	KnowledgeGraphNodeDto,
	KnowledgeGraphResponse,
	PeekCardDto
} from '@huriro/contracts'
import { taskWebHref } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import {
	deleteEntityLink as deleteEntityLinkRow,
	type EntityLinkWriteResult,
	insertEntityLink
} from '../../api/entity-links'
import { HttpError } from '../../api/error'
import { getChatMessageEndpoint } from '../chat'
import {
	type CollabDirectBridge,
	getWhiteboardPeekMetadata,
	listAccessibleDocPages,
	listVisibleTeamspaces,
	requireDocPageAccess
} from '../docs'
import { requireMailConversationAccess } from '../mail'
import { listProjectStatuses, requireTaskAccess } from '../tasks'
import { getEntityLinkRow, listEntityLinksForDocSources, listEntityLinksTouching } from './repo'

const UNSUPPORTED_IN_M7 = new Set<EntityType>(['doc_database_row', 'contact_org', 'vcs_pr'])

function notFound(): never {
	throw new HttpError(404, 'not_found', 'Entity not found')
}

function hidden(err: unknown): never {
	if (err instanceof HttpError && (err.status === 403 || err.status === 404)) notFound()
	throw err
}

/** Read one endpoint through its owning module's seam — never through foreign tables/policies. */
async function readEndpoint(
	tx: Queryable,
	actor: ActorContext,
	type: EntityType,
	id: string
): Promise<unknown> {
	if (UNSUPPORTED_IN_M7.has(type)) notFound()
	if (type === 'task') return requireTaskAccess(tx, actor, id, 'task.read')
	if (type === 'doc_page') return (await requireDocPageAccess(tx, actor, id, 'doc.read')).page
	if (type === 'mail_conversation') return requireMailConversationAccess(tx, actor, id, 'mail.read')
	if (type === 'chat_message') return getChatMessageEndpoint(tx, actor, id)
	notFound()
}

async function assertEndpointVisible(
	tx: Queryable,
	actor: ActorContext,
	type: EntityType,
	id: string
): Promise<void> {
	try {
		await readEndpoint(tx, actor, type, id)
	} catch (err) {
		hidden(err)
	}
}

async function isEndpointVisible(
	tx: Queryable,
	actor: ActorContext,
	type: EntityType,
	id: string
): Promise<boolean> {
	if (UNSUPPORTED_IN_M7.has(type)) return false
	try {
		await readEndpoint(tx, actor, type, id)
		return true
	} catch (err) {
		if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return false
		throw err
	}
}

async function requireSourceWriteAccess(
	tx: Queryable,
	actor: ActorContext,
	type: EntityType,
	id: string
): Promise<void> {
	if (type === 'task') {
		await requireTaskAccess(tx, actor, id, 'task.write')
		return
	}
	if (type === 'doc_page') {
		await requireDocPageAccess(tx, actor, id, 'doc.write')
		return
	}
	if (type === 'mail_conversation') {
		await requireMailConversationAccess(tx, actor, id, 'mail.assign')
		return
	}
	throw new HttpError(422, 'validation_failed', 'Entity type is not linkable yet')
}

/**
 * Visibility-filtered neighborhood of one entity. Rows whose counterpart is
 * invisible are omitted entirely: even their type/id pair must not leak.
 */
export async function listEntityLinksFor(
	tx: Queryable,
	actor: ActorContext,
	type: EntityType,
	id: string
): Promise<EntityLinkDto[]> {
	await assertEndpointVisible(tx, actor, type, id)
	const rows = await listEntityLinksTouching(tx, actor.workspaceId, type, id)
	const visible: EntityLinkDto[] = []
	for (const row of rows) {
		const isSource = row.sourceType === type && row.sourceId === id
		const counterpartType = isSource ? row.targetType : row.sourceType
		const counterpartId = isSource ? row.targetId : row.sourceId
		if (await isEndpointVisible(tx, actor, counterpartType, counterpartId)) {
			visible.push(row)
		}
	}
	return visible
}

export async function createEntityLink(
	tx: Queryable,
	actor: ActorContext,
	input: CreateEntityLinkBody
): Promise<EntityLinkWriteResult> {
	if (input.sourceType === input.targetType && input.sourceId === input.targetId) {
		throw new HttpError(422, 'validation_failed', 'An entity cannot link to itself')
	}
	if (UNSUPPORTED_IN_M7.has(input.sourceType) || input.sourceType === 'chat_message') {
		throw new HttpError(422, 'validation_failed', 'Entity type is not linkable yet')
	}

	// Both endpoints must exist and be readable before the write check, and
	// every read denial is collapsed to 404 so existence never leaks.
	await assertEndpointVisible(tx, actor, input.sourceType, input.sourceId)
	await assertEndpointVisible(tx, actor, input.targetType, input.targetId)
	await requireSourceWriteAccess(tx, actor, input.sourceType, input.sourceId)

	return insertEntityLink(tx, {
		workspaceId: actor.workspaceId,
		sourceType: input.sourceType,
		sourceId: input.sourceId,
		targetType: input.targetType,
		targetId: input.targetId,
		...(input.relationKind ? { relationKind: input.relationKind } : {}),
		createdBy: actor.userId,
		actorId: actor.principalId
	})
}

export async function deleteEntityLinkForActor(
	tx: Queryable,
	actor: ActorContext,
	linkId: string
): Promise<boolean> {
	const row = await getEntityLinkRow(tx, actor.workspaceId, linkId)
	if (!row) return false
	await assertEndpointVisible(tx, actor, row.sourceType, row.sourceId)
	await requireSourceWriteAccess(tx, actor, row.sourceType, row.sourceId)
	return deleteEntityLinkRow(tx, { workspaceId: actor.workspaceId, linkId, actorId: actor.principalId })
}

/** Uniform live metadata projection behind hover peek cards (§7.1). */
export async function peekEntity(
	tx: Queryable,
	actor: ActorContext,
	type: EntityType,
	id: string,
	opts?: { readonly collabBridge?: CollabDirectBridge | undefined }
): Promise<PeekCardDto> {
	if (UNSUPPORTED_IN_M7.has(type)) {
		throw new HttpError(422, 'validation_failed', 'Entity type does not support peek yet')
	}

	try {
		if (type === 'task') {
			const task = await requireTaskAccess(tx, actor, id, 'task.read')
			const statuses = await listProjectStatuses(tx, actor, task.projectId)
			const status = statuses.find((s) => s.id === task.statusId)
			return {
				type,
				id,
				title: task.title,
				subtitle: task.identifier,
				...(status ? { status: { kind: status.category, label: status.name } } : {}),
				meta: {
					identifier: task.identifier,
					projectId: task.projectId,
					statusId: task.statusId,
					priority: task.priority,
					assigneeType: task.assigneeType,
					assigneeId: task.assigneeId,
					dueDate: task.dueDate,
					triageStatus: task.triageStatus
				},
				updatedAt: task.updatedAt
			}
		}

		if (type === 'doc_page') {
			const { page } = await requireDocPageAccess(tx, actor, id, 'doc.read')
			const boardMeta =
				page.pageKind === 'whiteboard'
					? await getWhiteboardPeekMetadata(tx, actor, id, { collabBridge: opts?.collabBridge })
					: null
			return {
				type,
				id,
				title: page.title,
				subtitle: page.path,
				meta: {
					slug: page.slug,
					path: page.path,
					visibility: page.visibility,
					parentId: page.parentId,
					pageKind: page.pageKind,
					canvasChannelId: page.canvasChannelId ?? null,
					...(boardMeta
						? {
								boardElementCount: boardMeta.elementCount,
								boardPreviewSvg: boardMeta.previewSvg,
								boardLastEditorId: boardMeta.lastEditorId,
								boardLastEditedAt: boardMeta.lastEditedAt
							}
						: {})
				},
				updatedAt: page.updatedAt
			}
		}

		if (type === 'mail_conversation') {
			const conversation = await requireMailConversationAccess(tx, actor, id, 'mail.read')
			return {
				type,
				id,
				title: conversation.subject,
				subtitle: conversation.inboxName,
				status: { kind: conversation.status, label: conversation.status },
				meta: {
					inboxId: conversation.inboxId,
					inboxName: conversation.inboxName,
					accountId: conversation.accountId,
					customerEmail: conversation.customerEmail
				},
				updatedAt: conversation.updatedAt
			}
		}

		const message = await getChatMessageEndpoint(tx, actor, id)
		return {
			type,
			id,
			title: message.excerpt,
			subtitle: message.channelName,
			meta: {
				channelId: message.channelId,
				channelName: message.channelName,
				excerpt: message.excerpt
			},
			updatedAt: message.updatedAt
		}
	} catch (err) {
		hidden(err)
	}
}

function entityDeepLink(workspaceId: string, type: EntityType, id: string, peek: PeekCardDto): string | null {
	if (type === 'task') {
		const identifier = typeof peek.meta['identifier'] === 'string' ? peek.meta['identifier'] : id
		return taskWebHref(workspaceId, identifier)
	}
	if (type === 'doc_page') {
		const canvasChannelId =
			typeof peek.meta['canvasChannelId'] === 'string' && peek.meta['canvasChannelId']
				? peek.meta['canvasChannelId']
				: null
		if (canvasChannelId) {
			const view = peek.meta['pageKind'] === 'whiteboard' ? 'board' : 'canvas'
			return `/chat?channel=${canvasChannelId}&view=${view}`
		}
		const slug = typeof peek.meta['slug'] === 'string' ? peek.meta['slug'] : id
		return `/docs/${slug}`
	}
	if (type === 'mail_conversation') return `/mail?conversation=${id}`
	if (type === 'chat_message') {
		const channelId = typeof peek.meta['channelId'] === 'string' ? peek.meta['channelId'] : null
		return channelId ? `/chat?channel=${channelId}&message=${id}` : `/chat?message=${id}`
	}
	return null
}

/**
 * Batch card projection used by whiteboard live cards and SVG export (W3 sec. 8).
 * Invisible targets deliberately collapse to `{visible:false}` with no type-specific
 * metadata beyond the client-supplied type/id pair the board already stores.
 */
export async function resolveEntityCards(
	tx: Queryable,
	actor: ActorContext,
	refs: readonly { readonly entityType: string; readonly entityId: string }[]
): Promise<BoardCardDto[]> {
	const seen = new Set<string>()
	const out: BoardCardDto[] = []
	for (const ref of refs.slice(0, 100)) {
		const key = `${ref.entityType}:${ref.entityId}`
		if (seen.has(key)) continue
		seen.add(key)
		const type = ref.entityType as EntityType
		const invisible: BoardCardDto = {
			entityType: ref.entityType,
			entityId: ref.entityId,
			visible: false
		}
		try {
			const peek = await peekEntity(tx, actor, type, ref.entityId)
			out.push({
				entityType: ref.entityType,
				entityId: ref.entityId,
				visible: true,
				title: peek.title,
				subtitle: peek.subtitle ?? null,
				...(peek.status ? { status: peek.status } : {}),
				deepLink: entityDeepLink(actor.workspaceId, type, ref.entityId, peek),
				updatedAt: peek.updatedAt
			})
		} catch (err) {
			if (err instanceof HttpError && (err.status === 403 || err.status === 404 || err.status === 422)) {
				out.push(invisible)
				continue
			}
			throw err
		}
	}
	return out
}

/** Visibility-filtered workspace Knowledge Graph across teamspaces, docs, and backlinks. */
export async function getKnowledgeGraph(
	tx: Queryable,
	actor: ActorContext,
	query?: { readonly teamspaceId?: string | undefined }
): Promise<KnowledgeGraphResponse> {
	if (actor.membership !== 'active') {
		return { nodes: [], edges: [] }
	}

	const [allTeamspaces, docs] = await Promise.all([
		listVisibleTeamspaces(tx, actor),
		listAccessibleDocPages(tx, actor, {
			includeTemplates: false,
			...(query?.teamspaceId ? { teamspaceId: query.teamspaceId } : {})
		})
	])

	const teamspaces = query?.teamspaceId
		? allTeamspaces.filter((t) => t.id === query.teamspaceId)
		: allTeamspaces

	const visibleTeamspaceIds = new Set(teamspaces.map((t) => t.id))
	const visibleDocIds = new Set(docs.map((d) => d.id))

	const nodes: KnowledgeGraphNodeDto[] = []
	const edges: KnowledgeGraphEdgeDto[] = []
	const seenEdgeKeys = new Set<string>()

	for (const ts of teamspaces) {
		nodes.push({
			id: ts.id,
			kind: 'teamspace',
			label: ts.name,
			subtitle: ts.visibility,
			slug: ts.slug
		})
	}

	for (const doc of docs) {
		nodes.push({
			id: doc.id,
			kind: 'doc_page',
			label: doc.title,
			subtitle: doc.visibility,
			slug: doc.slug,
			teamspaceId: doc.teamspaceId ?? null,
			verificationStatus: doc.verificationStatus ?? null
		})
		if (doc.teamspaceId && visibleTeamspaceIds.has(doc.teamspaceId)) {
			const edgeKey = `${doc.teamspaceId}->${doc.id}:contains`
			if (!seenEdgeKeys.has(edgeKey)) {
				seenEdgeKeys.add(edgeKey)
				edges.push({
					id: `ts:${doc.teamspaceId}:${doc.id}`,
					sourceId: doc.teamspaceId,
					targetId: doc.id,
					relationKind: 'contains'
				})
			}
		}
	}

	const docLinks = await listEntityLinksForDocSources(
		tx,
		actor.workspaceId,
		docs.map((d) => d.id)
	)
	const addedTaskNodes = new Set<string>()

	for (const link of docLinks) {
		if (link.targetType === 'doc_page') {
			if (!visibleDocIds.has(link.targetId)) continue
			const edgeKey = `${link.sourceId}->${link.targetId}:${link.relationKind}`
			if (!seenEdgeKeys.has(edgeKey)) {
				seenEdgeKeys.add(edgeKey)
				edges.push({
					id: link.id,
					sourceId: link.sourceId,
					targetId: link.targetId,
					relationKind: link.relationKind
				})
			}
		} else if (link.targetType === 'task') {
			if (!(await isEndpointVisible(tx, actor, 'task', link.targetId))) continue
			if (!addedTaskNodes.has(link.targetId)) {
				const task = await requireTaskAccess(tx, actor, link.targetId, 'task.read')
				addedTaskNodes.add(link.targetId)
				nodes.push({
					id: task.id,
					kind: 'task',
					label: task.title,
					subtitle: task.identifier,
					slug: null
				})
			}
			const edgeKey = `${link.sourceId}->${link.targetId}:${link.relationKind}`
			if (!seenEdgeKeys.has(edgeKey)) {
				seenEdgeKeys.add(edgeKey)
				edges.push({
					id: link.id,
					sourceId: link.sourceId,
					targetId: link.targetId,
					relationKind: link.relationKind
				})
			}
		}
	}

	return { nodes, edges }
}
