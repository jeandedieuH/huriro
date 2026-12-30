/**
 * Graph controller & cross-module seam (§7.1, ADR-0033).
 * Reads traverse through each owning module's access seam; writes use the
 * shared `api/entity-links` helper so other modules never import this module.
 */
import type { Sql } from '@huriro/db'
import { Elysia } from 'elysia'
import { withIdempotency } from '../../api/context'
import { HttpError } from '../../api/error'
import type { RealtimePubSub } from '../../realtime/pubsub'
import type { CollabDirectBridge } from '../docs'
import type { Auth } from '../identity'
import { workspaceDerive } from '../tenancy'
import {
	CreateEntityLinkBody,
	GraphLinksQuery,
	GraphPeekQuery,
	KnowledgeGraphQuery,
	LinkIdParam
} from './schema'
import {
	createEntityLink,
	deleteEntityLinkForActor,
	getKnowledgeGraph,
	listEntityLinksFor,
	peekEntity
} from './service'

export { listEntityLinksFor, resolveEntityCards } from './service'

/**
 * Recovery seam (§3.5): tasks restore rebuilds soft-deleted graph edges through
 * this injected wrapper — never through a graph import inside tasks. Only
 * EXPECTED failures skip (forbidden, missing/404, unsupported/422); everything
 * else propagates so a broken graph write can never be silently swallowed.
 */
export async function restoreEntityLink(
	tx: Parameters<typeof createEntityLink>[0],
	actor: Parameters<typeof createEntityLink>[1],
	input: {
		readonly sourceType: string
		readonly sourceId: string
		readonly targetType: string
		readonly targetId: string
		readonly relationKind: string
	}
): Promise<'restored' | 'skipped'> {
	try {
		await createEntityLink(tx, actor, {
			sourceType: input.sourceType as never,
			sourceId: input.sourceId,
			targetType: input.targetType as never,
			targetId: input.targetId,
			relationKind: input.relationKind as never
		})
		return 'restored'
	} catch (err) {
		if (err instanceof HttpError && (err.status === 403 || err.status === 404 || err.status === 422)) {
			return 'skipped'
		}
		throw err
	}
}

export function graphModule(
	sql: Sql,
	auth: Auth | null,
	pubsub?: RealtimePubSub,
	opts?: { readonly collabBridge?: CollabDirectBridge | undefined }
) {
	return new Elysia({ name: 'huriro.graph' })
		.derive(workspaceDerive(sql, auth))
		.get('/graph/knowledge', { query: KnowledgeGraphQuery }, ({ query, inWorkspace }) =>
			inWorkspace((tx, actor) => getKnowledgeGraph(tx, actor, query))
		)
		.post(
			'/graph/links',
			{ body: CreateEntityLinkBody },
			async ({ body, headers, workspaceCtx, inWorkspace, set }) => {
				const res = await inWorkspace((tx, actor) =>
					withIdempotency(tx, {
						workspaceId: workspaceCtx.workspaceId,
						key: headers['idempotency-key'],
						endpoint: 'POST /api/v1/graph/links',
						requestBody: body,
						successStatus: 201,
						execute: () => createEntityLink(tx, actor, body)
					})
				)
				set.status = res.status
				if (!res.replayed && res.body.created && res.body.cursor !== null && pubsub) {
					await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
				}
				return res.body.data
			}
		)
		.delete('/graph/links/:linkId', { params: LinkIdParam }, async ({ params, inWorkspace }) => {
			const deleted = await inWorkspace((tx, actor) => deleteEntityLinkForActor(tx, actor, params.linkId))
			if (!deleted) throw new HttpError(404, 'not_found', 'Link not found')
			return { deleted: true, id: params.linkId }
		})
		.get('/graph/links', { query: GraphLinksQuery }, ({ query, inWorkspace }) =>
			inWorkspace(async (tx, actor) => ({ data: await listEntityLinksFor(tx, actor, query.type, query.id) }))
		)
		.get('/graph/peek', { query: GraphPeekQuery }, ({ query, inWorkspace }) =>
			inWorkspace((tx, actor) =>
				peekEntity(tx, actor, query.type, query.id, { collabBridge: opts?.collabBridge })
			)
		)
}
