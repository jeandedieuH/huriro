import type { Sql } from '@huriro/db'
import type { DeploymentMode } from '@huriro/domain'
import { Elysia } from 'elysia'
import { Type } from 'typebox'
import { HttpError } from '../../api/error'
import type { EmailPipeline } from '../../email'
import type { RealtimePubSub } from '../../realtime/pubsub'
import { type BlobStorage, MemoryBlobStorage } from '../files'
import { type Auth, requireSession } from '../identity'
import { workspaceDerive } from '../tenancy'
import {
	CreateRetentionHoldBody,
	EraseAccountBody,
	ExportIdParam,
	HoldIdParam,
	OptionalCreateWorkspaceExportBody
} from './schema'
import {
	createRetentionHold,
	createWorkspaceExport,
	downloadWorkspaceExport,
	eraseMyAccount,
	hasActiveRetentionHold,
	listRetentionHolds,
	listWorkspaceAuditLog,
	listWorkspaceExports,
	releaseRetentionHold
} from './service'

export { hasActiveRetentionHold }

export function governanceModule(
	sql: Sql,
	auth: Auth | null,
	storage: BlobStorage = new MemoryBlobStorage(),
	pubsub?: RealtimePubSub,
	opts?: { readonly email?: EmailPipeline | undefined; readonly mode?: DeploymentMode | undefined }
) {
	const mode = opts?.mode ?? 'selfhost'
	return (
		new Elysia({ name: 'huriro.governance' })
			// GDPR Art. 17 self-erasure works with a session even after leaving/before joining a workspace.
			.post('/governance/erase-me', { body: EraseAccountBody }, async ({ body, request }) => {
				if (!auth) {
					throw new HttpError(501, 'not_implemented', 'Auth not configured')
				}
				const session = await requireSession(auth, request)
				return eraseMyAccount(sql, session, body, pubsub, opts?.email)
			})
			.derive(workspaceDerive(sql, auth))
			.get('/governance/exports', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listWorkspaceExports(tx, actor) }))
			)
			.post(
				'/governance/exports',
				{ body: OptionalCreateWorkspaceExportBody },
				async ({ body, inWorkspace, set }) => {
					const created = await inWorkspace((tx, actor) =>
						createWorkspaceExport(tx, actor, storage, body ?? undefined, mode)
					)
					set.status = 201
					return created
				}
			)
			.get('/governance/exports/:id/download', { params: ExportIdParam }, async ({ params, inWorkspace }) => {
				const { exportRow, bytes } = await inWorkspace((tx, actor) =>
					downloadWorkspaceExport(tx, actor, params.id, storage)
				)
				const contentType =
					exportRow.format === 'csv'
						? 'text/csv; charset=utf-8'
						: exportRow.format === 'eml'
							? 'message/rfc822'
							: 'application/json; charset=utf-8'
				return new Response(bytes as unknown as BodyInit, {
					status: 200,
					headers: {
						'content-type': contentType,
						'content-length': String(bytes.byteLength),
						'content-disposition': `attachment; filename="huriro-export-${exportRow.id}.${exportRow.format}"`,
						'content-security-policy': 'sandbox',
						'x-content-type-options': 'nosniff',
						'cache-control': 'no-store'
					}
				})
			})
			.get('/governance/holds', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listRetentionHolds(tx, actor) }))
			)
			.post('/governance/holds', { body: CreateRetentionHoldBody }, async ({ body, inWorkspace, set }) => {
				const created = await inWorkspace((tx, actor) => createRetentionHold(tx, actor, body, mode))
				set.status = 201
				return created
			})
			.post('/governance/holds/:id/release', { params: HoldIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => releaseRetentionHold(tx, actor, params.id))
			)
			.get(
				'/governance/audit-log',
				{ query: Type.Object({ limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })) }) },
				({ query, inWorkspace }) =>
					inWorkspace(async (tx, actor) => ({
						data: await listWorkspaceAuditLog(tx, actor, { limit: query.limit, mode })
					}))
			)
	)
}
