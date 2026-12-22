/**
 * Agents module orchestration: principal CRUD (human, session auth),
 * approval decision + execution, undo, activity feed.
 *
 * Approval execution re-resolves the AGENT principal and runs the STORED
 * args as the agent — never as the deciding human (§13.5, confused-deputy).
 */

import { createHash } from 'node:crypto'
import { getTool } from '@huriro/agent-tools'
import type {
	AgentApprovalDto,
	AgentAuditExportApprovalDto,
	AgentAuditExportResponse,
	AgentAuditExportToolCallDto,
	AgentAuditExportUndoDto,
	AgentInspectorCallDto,
	AgentInspectorResponse,
	AgentPrincipalDto,
	AgentRunSummaryDto,
	CreateAgentBody,
	DecideApprovalBody,
	DecideApprovalResult,
	UpdateAgentBody
} from '@huriro/contracts'
import { decodeCursor, encodeCursor } from '@huriro/contracts'
import type { Sql } from '@huriro/db'
import { type Queryable, withWorkspace } from '@huriro/db'
import type { Action, ActorContext } from '@huriro/domain'
import { AGENT_SCOPES, checkNumericLimit, type DeploymentMode, isAgentScope } from '@huriro/domain'
import { Value } from 'typebox/value'
import { appendChanges } from '../../api/changelog'
import { assertEntitlement, getWorkspaceEntitlements } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import { agentApprovalDecisionsTotal, agentUndoTotal, log, scrubSecrets } from '../../api/observability'
import { updateMyAvailability } from '../availability'
import { updateDocDatabaseRow } from '../doc-databases'
import {
	type CollabDirectBridge,
	deleteDocPage,
	getDocPageDetail,
	prepareRestoreDocVersion,
	writeBoardOps
} from '../docs'
import type { MeetingsModuleConfig } from '../meetings'
import { deleteTask, deleteTaskComment, updateTask } from '../tasks'
import {
	argsHashOf,
	createToolDeadline,
	runToolHandlerWithDeadline,
	toolExecutionTimeoutMs
} from './dispatch'
import { MAX_RESULT_BYTES, truncateBytes } from './markdown'
import { assertRaiseOnlyTierOverrides } from './policy'
import { resolveAgentActor } from './principal'
import type { AgentPrincipalRow } from './repo'
import {
	claimApprovalForExecution,
	claimUndoEntry,
	denyApproval,
	expireApprovals,
	finishApprovalExecution,
	getApproval,
	getPrincipalById,
	getUndoEntry,
	insertPrincipal,
	insertToolCall,
	listApprovals,
	listPrincipals,
	listToolCalls,
	reconcileStaleExecutingApprovals,
	updatePrincipal
} from './repo'
import { getToolHandler } from './tool-handlers'

function toDto(p: {
	id: string
	workspaceId: string
	kind: string
	name: string
	ownerUserId: string
	oauthClientId: string | null
	scopeCeiling: string[]
	tierOverrides: Record<string, string>
	requireApprovalAllWrites: boolean
	status: string
	lastActiveAt: Date | null
	createdAt: Date
}): AgentPrincipalDto {
	return {
		id: p.id,
		workspaceId: p.workspaceId,
		kind: p.kind as AgentPrincipalDto['kind'],
		name: p.name,
		ownerUserId: p.ownerUserId,
		oauthClientId: p.oauthClientId,
		scopeCeiling: p.scopeCeiling,
		tierOverrides: p.tierOverrides,
		requireApprovalAllWrites: p.requireApprovalAllWrites,
		status: p.status as AgentPrincipalDto['status'],
		lastActiveAt: p.lastActiveAt?.toISOString() ?? null,
		createdAt: p.createdAt.toISOString()
	}
}

export async function listAgents(tx: Queryable, actor: ActorContext): Promise<AgentPrincipalDto[]> {
	requirePerm(actor, 'agent.manage')
	return (await listPrincipals(tx, actor.workspaceId)).map(toDto)
}

export async function getAgent(tx: Queryable, actor: ActorContext, id: string): Promise<AgentPrincipalDto> {
	requirePerm(actor, 'agent.manage')
	const p = await getPrincipalById(tx, actor.workspaceId, id)
	if (!p) throw new HttpError(404, 'not_found', 'Agent not found')
	return toDto(p)
}

export async function createAgent(
	tx: Queryable,
	actor: ActorContext,
	body: CreateAgentBody,
	mode: DeploymentMode = 'selfhost'
): Promise<AgentPrincipalDto> {
	requirePerm(actor, 'agent.manage')
	if (mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		const existing = (await listPrincipals(tx, actor.workspaceId)).filter(
			(p) => p.status === 'active' && p.kind !== 'builtin_assistant'
		)
		assertEntitlement(
			checkNumericLimit(ent.agentPrincipalsLimit, existing.length, 'agent_limit_exceeded', 'Agent principals')
		)
	}
	const ownerUserId = body.ownerUserId ?? actor.userId
	const ceiling = body.scopes.filter(isAgentScope)
	const p = await insertPrincipal(tx, {
		workspaceId: actor.workspaceId,
		ownerUserId,
		oauthClientId: null,
		kind: body.kind,
		name: body.name,
		scopeCeiling: ceiling
	})
	return toDto(p)
}

/** Consent-screen seam (stage 3): upsert an OAuth-client principal for an owner. */
export async function connectAgent(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly ownerUserId: string
		readonly clientId: string
		readonly name: string
		readonly scopes: readonly string[]
	}
): Promise<AgentPrincipalDto> {
	const ceiling = args.scopes.filter(isAgentScope)
	const p = await insertPrincipal(tx, {
		workspaceId: args.workspaceId,
		ownerUserId: args.ownerUserId,
		oauthClientId: args.clientId,
		kind: 'external_mcp',
		name: args.name,
		scopeCeiling: ceiling
	})
	return toDto(p)
}

export async function updateAgent(
	tx: Queryable,
	actor: ActorContext,
	id: string,
	body: UpdateAgentBody
): Promise<AgentPrincipalDto> {
	requirePerm(actor, 'agent.manage')
	const existing = await getPrincipalById(tx, actor.workspaceId, id)
	if (!existing) throw new HttpError(404, 'not_found', 'Agent not found')
	if (existing.status === 'revoked') {
		throw new HttpError(409, 'conflict', 'A revoked agent cannot be modified')
	}
	if (body.tierOverrides) {
		assertRaiseOnlyTierOverrides(body.tierOverrides, (name) => getTool(name)?.tier)
	}
	const p = await updatePrincipal(tx, actor.workspaceId, id, {
		name: body.name,
		status: body.status,
		tierOverrides: body.tierOverrides ? { ...existing.tierOverrides, ...body.tierOverrides } : undefined,
		requireApprovalAllWrites: body.requireApprovalAllWrites
	})
	if (!p) throw new HttpError(404, 'not_found', 'Agent not found')
	return toDto(p)
}

export async function revokeAgent(
	tx: Queryable,
	actor: ActorContext,
	id: string
): Promise<AgentPrincipalDto> {
	requirePerm(actor, 'agent.manage')
	const p = await updatePrincipal(tx, actor.workspaceId, id, { status: 'revoked' })
	if (!p) throw new HttpError(404, 'not_found', 'Agent not found')
	// OAuth grant revocation (consent + refresh tokens) is handled by the
	// identity seam — wired in stage 3 when the consent screen lands.
	return toDto(p)
}

/** 1-click Pause circuit breaker (§7.3 Live Agent Run Inspector). */
export async function pauseAgent(tx: Queryable, actor: ActorContext, id: string): Promise<AgentPrincipalDto> {
	requirePerm(actor, 'agent.manage')
	const existing = await getPrincipalById(tx, actor.workspaceId, id)
	if (!existing) throw new HttpError(404, 'not_found', 'Agent not found')
	if (existing.status === 'revoked') {
		throw new HttpError(409, 'conflict', 'A revoked agent cannot be paused')
	}
	const updated = await updatePrincipal(tx, actor.workspaceId, id, { status: 'suspended' })
	if (!updated) throw new HttpError(404, 'not_found', 'Agent not found')
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (${actor.workspaceId}, ${actor.kind}, ${actor.principalId}, 'agent.paused', 'agent_principal', ${id},
			${tx.json({ name: updated.name, previousStatus: existing.status } as never)})
	`
	return toDto(updated)
}

/** Resume a paused agent principal. */
export async function resumeAgent(
	tx: Queryable,
	actor: ActorContext,
	id: string
): Promise<AgentPrincipalDto> {
	requirePerm(actor, 'agent.manage')
	const existing = await getPrincipalById(tx, actor.workspaceId, id)
	if (!existing) throw new HttpError(404, 'not_found', 'Agent not found')
	if (existing.status === 'revoked') {
		throw new HttpError(409, 'conflict', 'A revoked agent cannot be resumed')
	}
	const updated = await updatePrincipal(tx, actor.workspaceId, id, { status: 'active' })
	if (!updated) throw new HttpError(404, 'not_found', 'Agent not found')
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (${actor.workspaceId}, ${actor.kind}, ${actor.principalId}, 'agent.resumed', 'agent_principal', ${id},
			${tx.json({ name: updated.name, previousStatus: existing.status } as never)})
	`
	return toDto(updated)
}

/**
 * Ensure the user has an active built-in assistant principal in this workspace.
 * Scoped ceiling spans AGENT_SCOPES and is still intersected with the user's
 * live role permissions on every tool execution.
 */
export async function ensureBuiltinAssistantPrincipal(
	tx: Queryable,
	workspaceId: string,
	userId: string
): Promise<AgentPrincipalRow> {
	return insertPrincipal(tx, {
		workspaceId,
		ownerUserId: userId,
		oauthClientId: 'builtin:assistant',
		kind: 'builtin_assistant',
		name: 'Huriro Assistant',
		scopeCeiling: [...AGENT_SCOPES]
	})
}

/** Live Agent Run Inspector (§7.3): principals, recent tool calls, ai_runs, and pending approvals. */
export async function getAgentInspector(
	tx: Queryable,
	actor: ActorContext,
	opts?: { readonly agentId?: string | undefined; readonly limit?: number | undefined }
): Promise<AgentInspectorResponse> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
	const canManageAll = actor.permissions.has('agent.manage')
	const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 100)
	const principals = (
		await listPrincipals(tx, actor.workspaceId, canManageAll ? undefined : { ownerUserId: actor.userId })
	).map(toDto)

	const toolCalls = await tx<AgentInspectorCallDto[]>`
		SELECT
			c.id,
			c.agent_id AS "agentId",
			p.name AS "agentName",
			c.tool,
			c.effective_tier AS "effectiveTier",
			c.status,
			c.error_code AS "errorCode",
			c.approval_id AS "approvalId",
			u.id AS "undoId",
			to_char(u.undone_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "undoneAt",
			c.request_id AS "requestId",
			c.duration_ms AS "durationMs",
			to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
		FROM agent_tool_calls c
		JOIN agent_principals p ON p.workspace_id = c.workspace_id AND p.id = c.agent_id
		LEFT JOIN agent_undo_log u ON u.workspace_id = c.workspace_id AND u.tool_call_id = c.id
		WHERE c.workspace_id = ${actor.workspaceId}
			${!canManageAll ? tx`AND c.owner_user_id = ${actor.userId}` : tx``}
			${opts?.agentId ? tx`AND c.agent_id = ${opts.agentId}` : tx``}
		ORDER BY c.created_at DESC, c.id DESC
		LIMIT ${limit}
	`

	const aiRuns = await tx<AgentRunSummaryDto[]>`
		SELECT
			id,
			run_type AS "runType",
			model,
			model_tier AS "modelTier",
			user_id AS "userId",
			tokens_in AS "tokensIn",
			tokens_out AS "tokensOut",
			latency_ms AS "latencyMs",
			outcome,
			error_code AS "errorCode",
			credits_charged::int AS "creditsCharged",
			gateway_generation_id AS "generationId",
			to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
		FROM ai_runs
		WHERE workspace_id = ${actor.workspaceId}
			${!canManageAll ? tx`AND user_id = ${actor.userId}` : tx``}
		ORDER BY created_at DESC, id DESC
		LIMIT ${limit}
	`

	const pendingApprovals = await listApprovals(tx, actor.workspaceId, {
		status: 'pending',
		...(canManageAll ? {} : { ownerUserId: actor.userId }),
		limit: 50
	})

	const [callStats] = await tx<{ totalCalls24h: number; deniedCalls24h: number }[]>`
		SELECT
			count(*)::int AS "totalCalls24h",
			count(*) FILTER (WHERE status IN ('denied', 'error', 'rate_limited'))::int AS "deniedCalls24h"
		FROM agent_tool_calls
		WHERE workspace_id = ${actor.workspaceId}
			AND created_at >= now() - interval '24 hours'
			${!canManageAll ? tx`AND owner_user_id = ${actor.userId}` : tx``}
	`
	const [aiStats] = await tx<{ totalTokensIn24h: number; totalTokensOut24h: number; avgLatencyMs: number }[]>`
		SELECT
			COALESCE(sum(tokens_in), 0)::int AS "totalTokensIn24h",
			COALESCE(sum(tokens_out), 0)::int AS "totalTokensOut24h",
			COALESCE(round(avg(latency_ms)), 0)::int AS "avgLatencyMs"
		FROM ai_runs
		WHERE workspace_id = ${actor.workspaceId}
			AND created_at >= now() - interval '24 hours'
			${!canManageAll ? tx`AND user_id = ${actor.userId}` : tx``}
	`

	return {
		principals,
		toolCalls,
		aiRuns,
		pendingApprovals,
		telemetry: {
			totalCalls24h: Number(callStats?.totalCalls24h ?? 0),
			deniedCalls24h: Number(callStats?.deniedCalls24h ?? 0),
			totalTokensIn24h: Number(aiStats?.totalTokensIn24h ?? 0),
			totalTokensOut24h: Number(aiStats?.totalTokensOut24h ?? 0),
			avgLatencyMs: Number(aiStats?.avgLatencyMs ?? 0)
		}
	}
}

/**
 * Operator audit export: correlation ids, hashes, tiers, and outcomes only.
 * Raw tool arguments, approval preview markdown, prompts, and provider output
 * are intentionally absent — an export must not leak secrets or carry
 * untrusted content that a downstream tool could treat as instructions.
 */
export async function getAgentAuditExport(
	tx: Queryable,
	actor: ActorContext,
	opts?: { readonly agentId?: string | undefined; readonly limit?: number | undefined }
): Promise<AgentAuditExportResponse> {
	requirePerm(actor, 'agent.manage')
	const limit = Math.min(Math.max(opts?.limit ?? 500, 1), 2000)
	const principals = (await listPrincipals(tx, actor.workspaceId)).map(toDto)

	const toolCalls = await tx<AgentAuditExportToolCallDto[]>`
		SELECT
			c.id,
			c.request_id AS "requestId",
			c.agent_id AS "agentId",
			p.name AS "agentName",
			c.tool,
			c.args_hash AS "argsHash",
			c.requested_tier AS "requestedTier",
			c.effective_tier AS "effectiveTier",
			c.status,
			c.error_code AS "errorCode",
			c.approval_id AS "approvalId",
			u.id AS "undoId",
			c.duration_ms AS "durationMs",
			to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
		FROM agent_tool_calls c
		JOIN agent_principals p ON p.workspace_id = c.workspace_id AND p.id = c.agent_id
		LEFT JOIN agent_undo_log u ON u.workspace_id = c.workspace_id AND u.tool_call_id = c.id
		WHERE c.workspace_id = ${actor.workspaceId}
			${opts?.agentId ? tx`AND c.agent_id = ${opts.agentId}` : tx``}
		ORDER BY c.created_at DESC, c.id DESC
		LIMIT ${limit}
	`

	const approvals = await tx<AgentAuditExportApprovalDto[]>`
		SELECT
			a.id,
			a.request_id AS "requestId",
			a.agent_id AS "agentId",
			a.tool,
			a.tier,
			a.status,
			a.decided_by AS "decidedBy",
			to_char(a.decided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "decidedAt",
			to_char(a.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt",
			a.error_code AS "errorCode",
			to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
		FROM agent_approvals a
		WHERE a.workspace_id = ${actor.workspaceId}
			${opts?.agentId ? tx`AND a.agent_id = ${opts.agentId}` : tx``}
		ORDER BY a.created_at DESC, a.id DESC
		LIMIT ${limit}
	`

	const aiRuns = await tx<AgentRunSummaryDto[]>`
		SELECT
			id,
			run_type AS "runType",
			model,
			model_tier AS "modelTier",
			user_id AS "userId",
			tokens_in AS "tokensIn",
			tokens_out AS "tokensOut",
			latency_ms AS "latencyMs",
			outcome,
			error_code AS "errorCode",
			credits_charged::int AS "creditsCharged",
			gateway_generation_id AS "generationId",
			to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
		FROM ai_runs
		WHERE workspace_id = ${actor.workspaceId}
		ORDER BY created_at DESC, id DESC
		LIMIT ${limit}
	`

	const undos = await tx<AgentAuditExportUndoDto[]>`
		SELECT
			u.id,
			u.tool_call_id AS "toolCallId",
			u.agent_id AS "agentId",
			u.tool,
			u.entity_type AS "entityType",
			u.entity_id AS "entityId",
			to_char(u.undone_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "undoneAt",
			to_char(u.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt",
			to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
		FROM agent_undo_log u
		WHERE u.workspace_id = ${actor.workspaceId}
			${opts?.agentId ? tx`AND u.agent_id = ${opts.agentId}` : tx``}
		ORDER BY u.created_at DESC, u.id DESC
		LIMIT ${limit}
	`

	// Defense-in-depth: never allow a credential-shaped string through even in
	// free-text names/reasons. Scrubbing before JSON round-trip preserves shape.
	const payload = scrubSecrets(
		JSON.stringify({
			formatVersion: 1 as const,
			generatedAt: new Date().toISOString(),
			workspaceId: actor.workspaceId,
			contentPolicy: {
				untrustedContent: 'excluded' as const,
				secrets: 'excluded' as const,
				rawArguments: 'hash_only' as const
			},
			principals,
			toolCalls,
			approvals,
			aiRuns,
			undos
		})
	)
	return JSON.parse(payload) as AgentAuditExportResponse
}

// ---------- activity ----------

export async function listAgentActivity(
	tx: Queryable,
	actor: ActorContext,
	agentId: string,
	query: { limit?: number; cursor?: string }
): Promise<{ data: unknown[]; nextCursor: string | null; hasMore: boolean }> {
	requirePerm(actor, 'agent.manage')
	const p = await getPrincipalById(tx, actor.workspaceId, agentId)
	if (!p) throw new HttpError(404, 'not_found', 'Agent not found')
	const limit = query.limit ?? 50
	const cursor = decodeCursor<{ createdAt: string; id: string }>(query.cursor)
	const calls = await listToolCalls(
		tx,
		actor.workspaceId,
		agentId,
		limit + 1,
		cursor ? { createdAt: new Date(cursor.createdAt), id: cursor.id } : undefined
	)
	const reports = await tx<{ id: string; state: string; message: string; createdAt: string }[]>`
		SELECT id, state, message,
			to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
		FROM agent_status_reports
		WHERE workspace_id = ${actor.workspaceId} AND agent_id = ${agentId}
		ORDER BY created_at DESC LIMIT ${limit}
	`
	const undos = await tx<
		{ id: string; tool: string; entityId: string; undoneAt: string; createdAt: string }[]
	>`
		SELECT id, tool, entity_id AS "entityId",
			to_char(undone_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "undoneAt",
			to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
		FROM agent_undo_log
		WHERE workspace_id = ${actor.workspaceId} AND agent_id = ${agentId}
		ORDER BY created_at DESC LIMIT ${limit}
	`

	const items = [
		...calls.map((c) => ({
			kind: 'tool_call' as const,
			id: c.id,
			createdAt: c.createdAt,
			summary: `${c.tool} → ${c.status}`,
			detail: {
				tool: c.tool,
				status: c.status,
				errorCode: c.errorCode,
				approvalId: c.approvalId,
				durationMs: c.durationMs
			}
		})),
		...reports.map((r) => ({
			kind: 'status_report' as const,
			id: r.id,
			createdAt: r.createdAt,
			summary: `status:${r.state}`,
			detail: { state: r.state }
		})),
		...undos.map((u) => ({
			kind: 'undo' as const,
			id: u.id,
			createdAt: u.createdAt,
			summary: `undo of ${u.tool}${u.undoneAt ? ' (used)' : ''}`,
			detail: { tool: u.tool, entityId: u.entityId, used: Boolean(u.undoneAt) }
		}))
	]
		.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
		.slice(0, limit)

	const last = items.at(-1)
	const nextCursor =
		items.length === limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null
	return { data: items, nextCursor, hasMore: nextCursor !== null }
}

// ---------- approvals ----------

function requirePerm(actor: ActorContext, action: 'agent.manage' | 'approval.decide'): void {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active membership required')
	}
	if (!actor.permissions.has(action)) {
		throw new HttpError(403, 'insufficient_role', `Missing ${action} permission`)
	}
}

export async function listWorkspaceApprovals(
	tx: Queryable,
	actor: ActorContext,
	query: { status?: string; limit?: number; cursor?: string }
): Promise<{ data: AgentApprovalDto[]; nextCursor: string | null; hasMore: boolean }> {
	requirePerm(actor, 'approval.decide')
	const limit = query.limit ?? 50
	const cursor = decodeCursor<{ createdAt: string; id: string }>(query.cursor)
	const rows = await listApprovals(tx, actor.workspaceId, {
		status: query.status,
		limit: limit + 1,
		...(cursor ? { cursor: { createdAt: new Date(cursor.createdAt), id: cursor.id } } : {})
	})
	const hasMore = rows.length > limit
	const data = hasMore ? rows.slice(0, limit) : rows
	const last = data.at(-1)
	return {
		data,
		nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
		hasMore
	}
}

export async function getWorkspaceApproval(
	tx: Queryable,
	actor: ActorContext,
	id: string
): Promise<AgentApprovalDto> {
	requirePerm(actor, 'approval.decide')
	const a = await getApproval(tx, actor.workspaceId, id)
	if (!a) throw new HttpError(404, 'not_found', 'Approval not found')
	return {
		id: a.id,
		workspaceId: a.workspaceId,
		agentId: a.agentId,
		agentName: '',
		ownerUserId: a.ownerUserId,
		tool: a.tool,
		argsHash: a.argsHash,
		tokenScopes: a.tokenScopes,
		previewMd: a.previewMd,
		tier: a.tier,
		status: a.status as AgentApprovalDto['status'],
		decidedBy: a.decidedBy,
		decidedAt: a.decidedAt?.toISOString() ?? null,
		decisionReason: a.decisionReason,
		expiresAt: a.expiresAt.toISOString(),
		errorCode: a.errorCode,
		createdAt: a.createdAt.toISOString()
	}
}

export type DecideResult = DecideApprovalResult

/**
 * Human decision. Approve = atomic pending→executing CAS, then the STORED
 * args execute AS THE AGENT in a fresh tx that re-resolves principal status,
 * owner membership/role, and scopes at execution time (§13.5). Deny is a
 * pending→denied CAS. Both paths are idempotent: acting on a non-pending
 * row returns its current state (double-approve is a no-op).
 */
export async function decideApproval(
	sql: Sql,
	actor: ActorContext,
	approvalId: string,
	body: DecideApprovalBody,
	deps: {
		readonly baseUrl: string
		readonly hasCollabBridge: boolean
		readonly collabBridge?: CollabDirectBridge | undefined
		readonly automations?: import('./tool-handlers').AutomationToolBridge | undefined
		readonly meetings?: MeetingsModuleConfig | undefined
		/** Test/operator override for the approval execution deadline. */
		readonly executionTimeoutMs?: number | undefined
	}
): Promise<DecideResult> {
	requirePerm(actor, 'approval.decide')

	if (body.decision === 'deny') {
		const denied = await withWorkspace(
			sql,
			{ workspaceId: actor.workspaceId, userId: actor.userId },
			async (tx) => {
				const ok = await denyApproval(tx, actor.workspaceId, approvalId, actor.userId, body.reason ?? null)
				if (!ok) {
					const a = await getApproval(tx, actor.workspaceId, approvalId)
					if (!a) throw new HttpError(404, 'not_found', 'Approval not found')
					return {
						status: a.status as DecideResult['status'],
						...(a.status === 'failed' && a.errorCode ? { executionResult: a.errorCode } : {})
					}
				}
				// ADR-0037: hint so other approvers' queues drop the item live
				// (last write in tx).
				await appendChanges(tx, actor.workspaceId, [
					{
						entityType: 'agent_approval',
						entityId: approvalId,
						action: 'upsert',
						scope: [`perm:approval.decide`],
						payload: { id: approvalId, status: 'denied' },
						actorId: actor.principalId
					}
				])
				return { status: 'denied' as const }
			}
		)
		agentApprovalDecisionsTotal.inc({ decision: 'deny', outcome: denied.status })
		log.info(
			{
				request_id: actor.requestId ?? null,
				workspace_id: actor.workspaceId,
				approval_id: approvalId,
				decision: 'deny',
				outcome: denied.status
			},
			'approval.decide'
		)
		return { ...denied, status: denied.status as DecideResult['status'] }
	}

	// approve — claim + execute
	const executionStarted = Date.now()
	const claimed = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			const a = await getApproval(tx, actor.workspaceId, approvalId)
			if (!a) throw new HttpError(404, 'not_found', 'Approval not found')
			if (a.status !== 'pending') {
				// Idempotent: already decided/executed → return current status.
				return { approval: a, claimedNow: false }
			}
			if (a.expiresAt <= new Date()) {
				await tx`UPDATE agent_approvals SET status = 'expired'
					WHERE workspace_id = ${actor.workspaceId} AND id = ${approvalId} AND status = 'pending'`
				throw new HttpError(409, 'approval_expired', 'Approval expired and cannot be approved')
			}
			const ok = await claimApprovalForExecution(
				tx,
				actor.workspaceId,
				approvalId,
				actor.userId,
				body.reason ?? null
			)
			return { approval: a, claimedNow: ok }
		}
	)

	if (!claimed.claimedNow) {
		const current = claimed.approval
		agentApprovalDecisionsTotal.inc({ decision: 'approve', outcome: 'idempotent' })
		log.info(
			{
				request_id: actor.requestId ?? null,
				workspace_id: actor.workspaceId,
				approval_id: approvalId,
				tool: current.tool,
				decision: 'approve',
				outcome: 'idempotent',
				status: current.status
			},
			'approval.decide'
		)
		return {
			status: current.status as DecideResult['status'],
			...(current.status === 'failed' && current.errorCode
				? { executionResult: current.errorCode }
				: current.result !== null && current.result !== undefined
					? { executionResult: current.result }
					: {})
		}
	}

	// Execute the STORED validated args as the AGENT — fresh tx, live re-resolve.
	const a = claimed.approval
	const tool = getTool(a.tool)
	const executionDeadline = createToolDeadline(
		deps.executionTimeoutMs ?? toolExecutionTimeoutMs('approval', a.tool)
	)
	const outcome = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: a.ownerUserId },
		async (tx) => {
			let resolved: Awaited<ReturnType<typeof resolveAgentActor>> | null = null
			let clientId = 'approval'
			try {
				if (!tool) throw new HttpError(404, 'tool_unknown', `Unknown tool ${a.tool}`)
				// Tamper check: stored args must hash to stored hash (§13.5).
				if (argsHashOf(a.args) !== a.argsHash) {
					throw new HttpError(409, 'conflict', 'Stored args failed integrity check')
				}
				if (!Value.Check(tool.input, a.args)) {
					throw new HttpError(422, 'validation_failed', 'Stored args no longer satisfy the tool schema')
				}
				const principal = await getPrincipalById(tx, actor.workspaceId, a.agentId)
				clientId = principal?.oauthClientId ?? 'approval'
				const credential: import('../identity').VerifiedAgentCredential = {
					userId: a.ownerUserId,
					clientId,
					// API-key principals have no OAuth client — resolve by id.
					principalId: a.agentId,
					// Execute with the SCOPES THE TOKEN HAD when the call was
					// parked — never wider. resolveAgentActor intersects with the
					// current ceiling, so a narrowed ceiling still wins.
					scopes: a.tokenScopes,
					tokenId: a.tokenId ?? undefined,
					audience: 'rest'
				}
				const agent = await resolveAgentActor(tx, credential, actor.workspaceId, a.requestId ?? undefined)
				resolved = agent
				const handler = getToolHandler(tool)
				// Savepoint: a mid-handler failure must roll back EVERY domain
				// write — the approval then lands 'failed', never half-applied.
				const handlerDeps = {
					hasCollabBridge: deps.hasCollabBridge,
					...(deps.collabBridge ? { collabBridge: deps.collabBridge } : {}),
					...(deps.automations ? { automations: deps.automations } : {}),
					...(deps.meetings ? { meetings: deps.meetings } : {}),
					signal: executionDeadline.signal
				}
				const executed = await tx.begin(async (sp) => {
					await sp`SELECT set_config('statement_timeout', ${String(executionDeadline.timeoutMs)}, true)`
					const r = await runToolHandlerWithDeadline(sp, executionDeadline, (guarded) =>
						handler(guarded, agent, a.args, handlerDeps)
					)
					await sp`SELECT set_config('statement_timeout', '0', true)`
					const toolCallId = await insertToolCall(sp, {
						workspaceId: actor.workspaceId,
						agentId: agent.principal.id,
						ownerUserId: agent.actor.userId,
						oauthClientId: credential.clientId,
						tokenId: credential.tokenId ?? null,
						tool: tool.name,
						argsHash: a.argsHash,
						requestedScopes: credential.scopes,
						effectiveScopes: agent.effectiveScopes,
						requestedTier: a.tier,
						effectiveTier: a.tier,
						status: 'ok',
						errorCode: null,
						durationMs: Date.now() - executionStarted,
						approvalId: a.id,
						requestId: a.requestId
					})
					return { result: r, toolCallId }
				})
				return {
					ok: true as const,
					toolCallId: executed.toolCallId,
					result: {
						data: executed.result.data,
						markdown: truncateBytes(executed.result.markdown, MAX_RESULT_BYTES).text
					}
				}
			} catch (e) {
				await tx`SELECT set_config('statement_timeout', '0', true)`.catch(() => {})
				const code = e instanceof HttpError ? e.code : 'internal'
				// Record the failed execution as a tool call — the savepoint
				// already rolled the handler's writes back, so this row is the
				// only trace (§13.3).
				let toolCallId: string | undefined
				if (resolved) {
					const r: Awaited<ReturnType<typeof resolveAgentActor>> = resolved
					toolCallId = await insertToolCall(tx, {
						workspaceId: actor.workspaceId,
						agentId: r.principal.id,
						ownerUserId: r.actor.userId,
						oauthClientId: clientId,
						tokenId: a.tokenId,
						tool: a.tool,
						argsHash: a.argsHash,
						requestedScopes: a.tokenScopes,
						effectiveScopes: r.effectiveScopes,
						requestedTier: a.tier,
						effectiveTier: a.tier,
						status: 'error',
						errorCode: code,
						durationMs: Date.now() - executionStarted,
						approvalId: a.id,
						requestId: a.requestId
					})
				}
				return { ok: false as const, errorCode: code, ...(toolCallId ? { toolCallId } : {}) }
			}
		}
	).finally(() => executionDeadline.dispose())

	await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
		await finishApprovalExecution(
			tx,
			actor.workspaceId,
			approvalId,
			outcome.ok ? { ok: true, result: outcome.result } : { ok: false, errorCode: outcome.errorCode }
		)
		// ADR-0037: the approval left 'pending' at claim time and now has a
		// terminal status — hint so open queues invalidate (last write in tx).
		await appendChanges(tx, actor.workspaceId, [
			{
				entityType: 'agent_approval',
				entityId: approvalId,
				action: 'upsert',
				scope: [`perm:approval.decide`],
				payload: { id: approvalId, status: outcome.ok ? 'executed' : 'failed' },
				actorId: actor.principalId
			}
		])
	})
	const outcomeStatus = outcome.ok ? 'executed' : 'failed'
	agentApprovalDecisionsTotal.inc({ decision: 'approve', outcome: outcomeStatus })
	log.info(
		{
			request_id: actor.requestId ?? a.requestId ?? null,
			workspace_id: actor.workspaceId,
			approval_id: approvalId,
			tool_call_id: outcome.toolCallId ?? null,
			tool: a.tool,
			decision: 'approve',
			outcome: outcomeStatus,
			...(outcome.ok ? {} : { error_code: outcome.errorCode }),
			duration_ms: Date.now() - executionStarted
		},
		'approval.execute'
	)
	return outcome.ok
		? { status: 'executed', executionResult: outcome.result }
		: { status: 'failed', executionResult: outcome.errorCode }
}

// ---------- undo ----------

function undoStaleError(): HttpError {
	return new HttpError(
		409,
		'conflict',
		'Undo is stale — the item changed after the agent write. Nothing was overwritten. Refresh and retry if needed.',
		undefined
	)
}

function throwAsUndoStale(err: unknown): never {
	if (err instanceof HttpError && err.code === 'stale_version') throw undoStaleError()
	throw err
}

function docFingerprint(stateBase64: string): string {
	return createHash('sha256').update(stateBase64, 'utf8').digest('hex')
}

function expectedUndoVersion(before: Record<string, unknown>): number | undefined {
	const raw = before['afterVersion'] ?? before['version']
	return typeof raw === 'number' ? raw : undefined
}

/** Human undo of an R1 write (§13.5): one-shot token, ≤7d, agent attribution. */
export async function undoAgentAction(
	sql: Sql,
	actor: ActorContext,
	undoId: string
): Promise<{ readonly undone: boolean }> {
	const started = Date.now()
	try {
		const result = await withWorkspace(
			sql,
			{ workspaceId: actor.workspaceId, userId: actor.userId },
			async (tx) => {
				const entry = await getUndoEntry(tx, actor.workspaceId, undoId)
				if (!entry) throw new HttpError(404, 'not_found', 'Undo token not found')
				if (entry.undoneAt) throw new HttpError(409, 'conflict', 'Undo token already used')
				if (entry.expiresAt <= new Date()) {
					throw new HttpError(409, 'conflict', 'Undo window expired')
				}

				// Execute the inverse AS THE ORIGINAL AGENT so attribution + ACLs match
				// the original call (§13.5).
				const principal = await getPrincipalById(tx, actor.workspaceId, entry.agentId)
				if (principal?.status !== 'active') {
					throw new HttpError(403, 'agent_suspended', 'The owning agent is no longer active')
				}
				if (!(principal.kind === 'builtin_assistant' && principal.ownerUserId === actor.userId)) {
					requirePerm(actor, 'agent.manage')
				}
				const credential: import('../identity').VerifiedAgentCredential = {
					userId: principal.ownerUserId,
					clientId: principal.oauthClientId ?? 'undo',
					// API-key principals have no OAuth client — resolve by id.
					principalId: principal.id,
					scopes: principal.scopeCeiling,
					tokenId: undefined,
					audience: 'rest'
				}
				const resolved = await resolveAgentActor(tx, credential, actor.workspaceId, undefined)

				// The inverse op (delete a created task/comment, restore a doc version)
				// needs actions beyond the write scopes that produced it — the undo is
				// human-authorized via agent.manage (or owner on builtin_assistant), so widen ONLY this actor's ceiling.
				const undoActor: ActorContext = {
					...resolved.actor,
					agentScopeCeiling: new Set([
						...(resolved.actor.agentScopeCeiling ?? []),
						'task.delete',
						'task.write',
						'doc.write',
						'database.write'
					] as Action[])
				}

				const claimed = await claimUndoEntry(tx, actor.workspaceId, undoId, actor.userId)
				if (!claimed) throw new HttpError(409, 'conflict', 'Undo token already used or expired')

				const before = (entry.before ?? {}) as Record<string, unknown>
				if (entry.entityType === 'task' && entry.tool === 'tasks.create') {
					await deleteTask(tx, undoActor, entry.entityId)
				} else if (
					entry.entityType === 'task' &&
					(entry.tool === 'tasks.update' || entry.tool === 'tasks.triage')
				) {
					const expectedVersion = expectedUndoVersion(before)
					if (expectedVersion === undefined) throw undoStaleError()
					const restoreTriage =
						entry.tool === 'tasks.triage' && typeof before['triageStatus'] === 'string'
							? {
									status: before['triageStatus'],
									snoozedUntil:
										typeof before['triageSnoozedUntil'] === 'string' ? before['triageSnoozedUntil'] : null,
									declinedReason:
										typeof before['triageDeclinedReason'] === 'string' ? before['triageDeclinedReason'] : null
								}
							: undefined
					try {
						await updateTask(
							tx,
							undoActor,
							entry.entityId,
							{
								...(before['title'] !== undefined ? { title: before['title'] as string } : {}),
								...(before['descriptionText'] !== undefined
									? { descriptionText: before['descriptionText'] as string }
									: {}),
								...(before['statusId'] !== undefined ? { statusId: before['statusId'] as string } : {}),
								...(before['priority'] !== undefined ? { priority: before['priority'] as number } : {}),
								...(before['assigneeId'] !== undefined
									? { assigneeId: before['assigneeId'] as string | null }
									: {}),
								...(before['assigneeType'] !== undefined
									? { assigneeType: before['assigneeType'] as 'user' | 'agent' | null }
									: {}),
								version: expectedVersion
							},
							restoreTriage ? { restoreTriage } : undefined
						)
					} catch (err) {
						throwAsUndoStale(err)
					}
				} else if (entry.entityType === 'doc_database_row') {
					const databaseId = before['databaseId'] as string | undefined
					if (!databaseId) throw new HttpError(409, 'conflict', 'Undo entry lacks the parent database')
					const expectedVersion = expectedUndoVersion(before)
					if (expectedVersion === undefined) throw undoStaleError()
					try {
						if (before['action'] === 'create') {
							await updateDocDatabaseRow(tx, undoActor, databaseId, entry.entityId, {
								archived: true,
								version: expectedVersion
							})
						} else {
							await updateDocDatabaseRow(tx, undoActor, databaseId, entry.entityId, {
								...(before['title'] !== undefined ? { title: before['title'] as string } : {}),
								...(before['archived'] !== undefined ? { archived: Boolean(before['archived']) } : {}),
								...(before['cells'] !== undefined ? { cells: before['cells'] as never } : {}),
								version: expectedVersion
							})
						}
					} catch (err) {
						throwAsUndoStale(err)
					}
				} else if (entry.entityType === 'user_availability') {
					const expectedVersion = expectedUndoVersion(before)
					if (expectedVersion === undefined) throw undoStaleError()
					try {
						await updateMyAvailability(tx, undoActor, {
							...(before['manualState'] !== undefined
								? {
										manualState: before['manualState'] as
											| 'auto'
											| 'available'
											| 'busy'
											| 'dnd'
											| 'away'
											| 'ooo'
									}
								: {}),
							...(before['manualStateExpiresAt'] !== undefined
								? { manualStateExpiresAt: before['manualStateExpiresAt'] as string | null }
								: {}),
							...(before['statusEmoji'] !== undefined
								? { statusEmoji: before['statusEmoji'] as string | null }
								: {}),
							...(before['statusText'] !== undefined ? { statusText: before['statusText'] as string } : {}),
							...(before['statusExpiresAt'] !== undefined
								? { statusExpiresAt: before['statusExpiresAt'] as string | null }
								: {}),
							...(before['dndUntil'] !== undefined ? { dndUntil: before['dndUntil'] as string | null } : {}),
							expectedVersion
						})
					} catch (err) {
						throwAsUndoStale(err)
					}
				} else if (entry.entityType === 'task_comment') {
					const taskId = (before['taskId'] ?? undefined) as string | undefined
					if (!taskId) throw new HttpError(409, 'conflict', 'Undo entry lacks the parent task')
					await deleteTaskComment(tx, undoActor, taskId, entry.entityId)
				} else if (entry.entityType === 'doc_page' && Array.isArray(before['boardAddedElementIds'])) {
					const expectedHash = before['afterStateHash']
					if (typeof expectedHash === 'string') {
						const current = await getDocPageDetail(tx, undoActor, entry.entityId)
						if (docFingerprint(current.stateBase64) !== expectedHash) throw undoStaleError()
					}
					const ids = before['boardAddedElementIds'].filter((id): id is string => typeof id === 'string')
					if (ids.length > 0) {
						await writeBoardOps(tx, undoActor, entry.entityId, [{ op: 'delete', ids }], {
							origin: `agent undo ${undoId}`
						})
					}
				} else if (entry.entityType === 'doc_page' && before['versionId']) {
					// append → restore pre-write version checkpoint only when the
					// document still matches the post-append fingerprint.
					const expectedHash = before['afterStateHash']
					if (typeof expectedHash === 'string') {
						const current = await getDocPageDetail(tx, undoActor, entry.entityId)
						if (docFingerprint(current.stateBase64) !== expectedHash) throw undoStaleError()
					}
					await prepareRestoreDocVersion(
						tx,
						undoActor,
						entry.entityId,
						before['versionId'] as string,
						false,
						`agent undo ${undoId}`
					)
				} else if (entry.entityType === 'doc_page') {
					// create → archive/delete if untouched
					await deleteDocPage(tx, undoActor, entry.entityId)
				} else {
					throw new HttpError(422, 'validation_failed', `No undo path for ${entry.tool}`)
				}
				agentUndoTotal.inc({ outcome: 'ok' })
				log.info(
					{
						request_id: actor.requestId ?? null,
						workspace_id: actor.workspaceId,
						undo_id: undoId,
						tool_call_id: entry.toolCallId,
						agent_id: entry.agentId,
						tool: entry.tool,
						entity_type: entry.entityType,
						entity_id: entry.entityId,
						duration_ms: Date.now() - started
					},
					'agent.undo'
				)
				return { undone: true }
			}
		)
		return result
	} catch (err) {
		const errorCode = err instanceof HttpError ? err.code : 'internal'
		agentUndoTotal.inc({ outcome: 'failed' })
		log.warn(
			{
				request_id: actor.requestId ?? null,
				workspace_id: actor.workspaceId,
				undo_id: undoId,
				error_code: errorCode,
				duration_ms: Date.now() - started
			},
			'agent.undo'
		)
		throw err
	}
}

/** Grace period before an 'executing' approval is treated as interrupted. */
export const STALE_APPROVAL_EXECUTION_MS = 5 * 60_000

/**
 * Worker job: expire pending approvals past expires_at and reconcile approvals
 * stranded in 'executing' by an interrupted process.
 */
export async function sweepExpiredApprovals(
	sql: Sql,
	opts?: { readonly now?: () => number; readonly staleExecutingMs?: number }
): Promise<number> {
	// System context: approvals across tenants — worker-safe.
	const { withSystem } = await import('@huriro/db')
	const nowMs = opts?.now?.() ?? Date.now()
	const staleBefore = new Date(nowMs - (opts?.staleExecutingMs ?? STALE_APPROVAL_EXECUTION_MS))
	return withSystem(sql, async (tx) => {
		const expired = await expireApprovals(tx)
		const reconciled = await reconcileStaleExecutingApprovals(tx, staleBefore)
		return expired + reconciled.length
	})
}

/** Connected apps (§13.1b): the owner's own principals — any active member may see/revoke their own. */
export async function listConnectedApps(tx: Queryable, actor: ActorContext): Promise<AgentPrincipalRow[]> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active membership required')
	}
	return (await listPrincipals(tx, actor.workspaceId, { ownerUserId: actor.userId })).filter(
		(p) => p.status !== 'revoked' && p.oauthClientId !== null
	)
}

/**
 * Owner-scoped revoke: only the principal's owner may disconnect the app
 * (any member, no agent.manage needed — it's their credential). Returns the
 * revoked row so the caller can tear down OAuth grants via the identity seam.
 */
export async function revokeConnectedApp(
	tx: Queryable,
	actor: ActorContext,
	agentId: string
): Promise<AgentPrincipalRow> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active membership required')
	}
	const p = await getPrincipalById(tx, actor.workspaceId, agentId)
	if (!p || p.ownerUserId !== actor.userId) {
		throw new HttpError(404, 'not_found', 'Connected app not found')
	}
	const updated = await updatePrincipal(tx, actor.workspaceId, agentId, { status: 'revoked' })
	if (!updated) throw new HttpError(404, 'not_found', 'Connected app not found')
	return updated
}
