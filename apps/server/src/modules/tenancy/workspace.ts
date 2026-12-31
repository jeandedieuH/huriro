/**
 * Request-scoped workspace context — the shared `derive` transform every
 * workspace-scoped controller chains before its routes (§7.2, §12.4).
 *
 * Resolves the caller's session + `X-Workspace-Id` once per request and exposes:
 *
 *   - `workspaceCtx` — `{ session, workspaceId, requestId }` for pubsub and
 *     other post-transaction work.
 *   - `inWorkspace(fn)` — runs `fn(tx, actor)` inside a `withWorkspace`
 *     transaction with `resolveActor` applied; the only door to tenant
 *     queries in request paths.
 *
 * Registered per-module via `.derive(workspaceDerive(sql, auth))`: it runs
 * after validation (a 422 still beats the auth gate's problem+json) and
 * applies only to routes registered after it — session-only routes in the
 * same controller stay unaffected (see tenancy/index.ts ordering).
 */
import { type Sql, type TransactionSql, withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { requireWorkspaceRequest, type WorkspaceRequestContext } from '../../api/context'
import { HttpError } from '../../api/error'
import type { Auth } from '../identity'
import { resolveActor } from './service'

export type WorkspaceScope = {
	readonly workspaceCtx: WorkspaceRequestContext
	readonly inWorkspace: <T>(fn: (tx: TransactionSql, actor: ActorContext) => T | Promise<T>) => Promise<T>
}

function isExportOrPortalBypassPath(pathname: string): boolean {
	return (
		pathname.startsWith('/api/v1/governance/exports') ||
		pathname === '/api/v1/billing/portal' ||
		pathname === '/api/v1/billing/subscription'
	)
}

export function workspaceDerive(
	sql: Sql,
	auth: Auth | null,
	opts?: { readonly allowQueryWorkspaceId?: boolean | undefined }
) {
	return async ({ request, store }: { request: Request; store: unknown }): Promise<WorkspaceScope> => {
		// requestId is written by the app's observability hooks (onRequest);
		// the store isn't in this transform's parameter type, hence the cast.
		const requestId = (store as { requestId?: string } | undefined)?.requestId ?? 'req_unknown'
		const pathname = new URL(request.url).pathname
		const workspaceCtx = await requireWorkspaceRequest(auth, request, requestId, sql, opts)
		const { workspaceId, session } = workspaceCtx
		return {
			workspaceCtx,
			inWorkspace: (fn) =>
				withWorkspace(sql, { workspaceId, userId: session.userId, requestId }, async (tx) => {
					// postgres.js pipelines both statements on the same transaction
					// connection, saving one round trip per workspace request.
					const [wsRows, actor] = await Promise.all([
						tx<{ suspendedAt: string | null; allowExportWhenSuspended: boolean }[]>`
							SELECT
								suspended_at::text AS "suspendedAt",
								allow_export_when_suspended AS "allowExportWhenSuspended"
							FROM workspaces
							WHERE id = ${workspaceId}
						`.catch(() => []),
						resolveActor(tx, { workspaceId, userId: session.userId, requestId })
					])
					const ws = wsRows[0]
					if (ws?.suspendedAt && !(ws.allowExportWhenSuspended && isExportOrPortalBypassPath(pathname))) {
						throw new HttpError(
							403,
							'workspace_suspended',
							'Workspace is suspended',
							'This workspace has been suspended by Huriro Cloud operations. Contact support@huriro.xyz.'
						)
					}
					return fn(tx, actor)
				})
		}
	}
}
