import type {
	CreateRetentionHoldBody,
	CreateWorkspaceExportBody,
	EraseAccountBody,
	EraseAccountResponse,
	RetentionHoldDto,
	RetentionHoldScopeType,
	WorkspaceExportDto,
	WorkspaceExportFormat,
	WorkspaceExportScopeType
} from '@huriro/contracts'
import { type Queryable, type Sql, uuid7 } from '@huriro/db'
import { type ActorContext, checkFeatureEnabled, type DeploymentMode } from '@huriro/domain'
import { assertEntitlement, getWorkspaceEntitlements } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import { log } from '../../api/observability'
import type { EmailPipeline } from '../../email'
import type { RealtimePubSub } from '../../realtime/pubsub'
import type { BlobStorage } from '../files'
import type { AuthSession } from '../identity'
import { GOVERNANCE_EVENTS } from './events'
import { authorizeWorkspaceExport } from './policy'
import {
	collectScopedExportSnapshot,
	emitGovernanceOutbox,
	getWorkspaceExportRow,
	insertGovernanceAudit,
	insertRetentionHoldRow,
	insertWorkspaceExportRow,
	listRetentionHoldRows,
	listWorkspaceExportRows,
	queryActiveRetentionHold,
	releaseRetentionHoldRow,
	runEraseUserIdentity
} from './repo'

const EXPORT_TTL_MS = 24 * 60 * 60 * 1000

function toExportDto(row: WorkspaceExportDto & { storageKey?: string | null }): WorkspaceExportDto {
	return {
		id: row.id,
		workspaceId: row.workspaceId,
		requestedBy: row.requestedBy,
		scopeType: row.scopeType ?? 'workspace',
		scopeId: row.scopeId ?? null,
		format: row.format ?? 'json',
		status: row.status,
		byteSize: row.byteSize,
		manifest: row.manifest,
		expiresAt: row.expiresAt,
		errorDetail: row.errorDetail,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt
	}
}

export function formatSnapshotAsCsv(
	snapshot: Awaited<ReturnType<typeof collectScopedExportSnapshot>>
): string {
	const escapeCsv = (val: unknown) => {
		const text = String(val ?? '').replaceAll('"', '""')
		return `"${text}"`
	}
	const lines = ['section,id,title_or_subject,created_at']
	for (const p of snapshot.docPages) {
		lines.push(['doc_page', escapeCsv(p['id']), escapeCsv(p['title']), escapeCsv(p['createdAt'])].join(','))
	}
	for (const i of snapshot.tasks) {
		lines.push(['task', escapeCsv(i['id']), escapeCsv(i['title']), escapeCsv(i['createdAt'])].join(','))
	}
	for (const c of snapshot.mailConversations) {
		lines.push(
			['mail_conversation', escapeCsv(c['id']), escapeCsv(c['subject']), escapeCsv(c['createdAt'])].join(',')
		)
	}
	for (const m of snapshot.chatMessages) {
		lines.push(
			['chat_message', escapeCsv(m['id']), escapeCsv(m['bodyText']), escapeCsv(m['createdAt'])].join(',')
		)
	}
	return `${lines.join('\n')}\n`
}

export function formatSnapshotAsEmlBundle(
	snapshot: Awaited<ReturnType<typeof collectScopedExportSnapshot>>
): string {
	const blocks = snapshot.mailMessages.map((m) => {
		const fromAddr = (m['fromAddr'] as { email?: string } | null)?.email ?? 'unknown@huriro.local'
		const toAddrs = Array.isArray(m['toAddrs'])
			? (m['toAddrs'] as { email?: string }[])
					.map((a) => a.email ?? '')
					.filter(Boolean)
					.join(', ')
			: ''
		const date = String(m['sentAt'] ?? m['receivedAt'] ?? m['createdAt'] ?? new Date().toISOString())
		const subject = String(m['subject'] ?? '(no subject)').replace(/[\r\n]+/g, ' ')
		const body = String(m['bodyText'] ?? '')
		return [
			`From: ${fromAddr}`,
			`To: ${toAddrs || 'undisclosed-recipients:;'}`,
			`Date: ${date}`,
			`Subject: ${subject}`,
			`Message-ID: <${String(m['id'])}@huriro.local>`,
			'MIME-Version: 1.0',
			'Content-Type: text/plain; charset=utf-8',
			'',
			body
		].join('\r\n')
	})
	return blocks.join('\r\n\r\n--huriro-eml-boundary--\r\n\r\n') || 'X-Huriro-Empty-Mailbox: true\r\n'
}

export async function listWorkspaceExports(
	tx: Queryable,
	actor: ActorContext
): Promise<WorkspaceExportDto[]> {
	authorizeWorkspaceExport(actor)
	return listWorkspaceExportRows(tx, actor.workspaceId)
}

export async function createWorkspaceExport(
	tx: Queryable,
	actor: ActorContext,
	storage: BlobStorage,
	body?: CreateWorkspaceExportBody,
	mode: DeploymentMode = 'selfhost'
): Promise<WorkspaceExportDto> {
	authorizeWorkspaceExport(actor)
	if (mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		assertEntitlement(checkFeatureEnabled(ent.auditExport, 'Workspace & Audit Exports'))
	}
	const scopeType: WorkspaceExportScopeType = body?.scopeType ?? 'workspace'
	const scopeId = scopeType === 'workspace' ? null : (body?.scopeId ?? null)
	if (scopeType !== 'workspace' && !scopeId) {
		throw new HttpError(422, 'validation_failed', `scopeId is required for ${scopeType} exports`)
	}
	const format: WorkspaceExportFormat = body?.format ?? 'json'
	if (format === 'eml' && scopeType === 'teamspace') {
		throw new HttpError(
			422,
			'validation_failed',
			'EML format is supported only for mail_inbox or workspace exports'
		)
	}

	const exportId = uuid7()
	const snapshot = await collectScopedExportSnapshot(tx, actor.workspaceId, scopeType, scopeId)
	const exportedAt = new Date().toISOString()
	const expiresAt = new Date(Date.now() + EXPORT_TTL_MS).toISOString()

	const payloadText =
		format === 'csv'
			? formatSnapshotAsCsv(snapshot)
			: format === 'eml'
				? formatSnapshotAsEmlBundle(snapshot)
				: `${JSON.stringify(
						{
							version: '2.0',
							exportedAt,
							workspaceId: actor.workspaceId,
							scopeType,
							scopeId,
							requestedBy: actor.userId,
							...snapshot
						},
						null,
						2
					)}\n`

	const bytes = new TextEncoder().encode(payloadText)
	const storageKey = `exports/${actor.workspaceId}/${exportId}.${format}`
	const tmpKey = `exports/${actor.workspaceId}/.tmp-${exportId}`
	await storage.promoteToFiles(tmpKey, storageKey, bytes)

	const manifest = {
		scopeType,
		scopeId,
		format,
		members: snapshot.members.length,
		projects: snapshot.projects.length,
		tasks: snapshot.tasks.length,
		docPages: snapshot.docPages.length,
		chatChannels: snapshot.chatChannels.length,
		chatMessages: snapshot.chatMessages.length,
		mailConversations: snapshot.mailConversations.length,
		mailMessages: snapshot.mailMessages.length,
		auditSummary: snapshot.auditSummary.length
	}

	const created = await insertWorkspaceExportRow(tx, {
		id: exportId,
		workspaceId: actor.workspaceId,
		requestedBy: actor.userId,
		scopeType,
		scopeId,
		format,
		status: 'completed',
		storageKey,
		byteSize: bytes.byteLength,
		manifest,
		expiresAt
	})

	await insertGovernanceAudit(tx, {
		workspaceId: actor.workspaceId,
		actorId: actor.userId,
		action: 'governance.export.created',
		targetType: 'workspace_export',
		targetId: exportId,
		metadata: { byteSize: bytes.byteLength, manifest }
	})

	await emitGovernanceOutbox(tx, {
		workspaceId: actor.workspaceId,
		aggregateId: exportId,
		eventType: GOVERNANCE_EVENTS.WorkspaceExportCompleted,
		payload: {
			exportId,
			workspaceId: actor.workspaceId,
			requestedBy: actor.userId,
			byteSize: bytes.byteLength,
			manifest
		}
	})

	return toExportDto(created)
}

export async function downloadWorkspaceExport(
	tx: Queryable,
	actor: ActorContext,
	exportId: string,
	storage: BlobStorage
): Promise<{ readonly exportRow: WorkspaceExportDto; readonly bytes: Uint8Array }> {
	authorizeWorkspaceExport(actor)
	const row = await getWorkspaceExportRow(tx, actor.workspaceId, exportId)
	if (!row || !row.storageKey || row.status !== 'completed') {
		throw new HttpError(404, 'not_found', 'Workspace export not found or not ready')
	}
	if (row.expiresAt && Date.parse(row.expiresAt) <= Date.now()) {
		throw new HttpError(404, 'not_found', 'Workspace export has expired')
	}
	const bytes = await storage.readFile(row.storageKey).catch(() => {
		throw new HttpError(404, 'export_failed', 'Workspace export payload unavailable')
	})
	return { exportRow: toExportDto(row), bytes }
}

/**
 * GDPR Art. 17 self-service erasure (§22.2): validates explicit email
 * confirmation, executes `erase_user_identity`, audits, and revokes realtime
 * sockets across all affected workspaces.
 */
export async function eraseMyAccount(
	sql: Sql,
	session: AuthSession,
	body: EraseAccountBody,
	pubsub?: RealtimePubSub,
	email?: EmailPipeline
): Promise<EraseAccountResponse> {
	if (body.confirmEmail.trim().toLowerCase() !== session.email.toLowerCase()) {
		throw new HttpError(422, 'validation_failed', 'Confirmation email does not match your account email')
	}

	const recipientEmail = session.email
	const revokedWorkspaceIds = await sql.begin(async (tx) => {
		await tx`SELECT set_config('app.user_id', ${session.userId}, true)`
		const workspaceIds = await runEraseUserIdentity(tx, session.userId)
		await insertGovernanceAudit(tx, {
			workspaceId: null,
			actorId: session.userId,
			action: 'governance.account.erased',
			targetType: 'user',
			targetId: session.userId,
			metadata: { revokedWorkspaceCount: workspaceIds.length }
		})
		return workspaceIds
	})

	if (pubsub) {
		for (const wsId of revokedWorkspaceIds) {
			await pubsub.publishRevoke(wsId, session.userId, 'account_erased').catch(() => {})
		}
	}

	if (email?.configured) {
		await email
			.sendAccountErased({
				to: recipientEmail,
				revokedWorkspaceCount: revokedWorkspaceIds.length
			})
			.catch((err) => log.warn({ err }, 'failed to deliver account erasure receipt email'))
	}

	return {
		erased: true,
		userId: session.userId,
		revokedWorkspaceIds
	}
}

export async function listRetentionHolds(tx: Queryable, actor: ActorContext): Promise<RetentionHoldDto[]> {
	authorizeWorkspaceExport(actor)
	return listRetentionHoldRows(tx, actor.workspaceId)
}

export async function createRetentionHold(
	tx: Queryable,
	actor: ActorContext,
	body: CreateRetentionHoldBody,
	mode: DeploymentMode = 'selfhost'
): Promise<RetentionHoldDto> {
	authorizeWorkspaceExport(actor)
	if (mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		assertEntitlement(checkFeatureEnabled(ent.legalHolds, 'Legal Retention Holds'))
	}
	const scopeId = body.scopeType === 'workspace' ? null : (body.scopeId ?? null)
	if (body.scopeType !== 'workspace' && !scopeId) {
		throw new HttpError(422, 'validation_failed', `scopeId is required for ${body.scopeType} holds`)
	}
	const created = await insertRetentionHoldRow(tx, {
		workspaceId: actor.workspaceId,
		name: body.name.trim(),
		reason: body.reason?.trim() ?? '',
		scopeType: body.scopeType,
		scopeId,
		createdBy: actor.userId
	})
	await insertGovernanceAudit(tx, {
		workspaceId: actor.workspaceId,
		actorId: actor.userId,
		action: 'governance.retention_hold.created',
		targetType: 'retention_hold',
		targetId: created.id,
		metadata: { scopeType: created.scopeType, scopeId: created.scopeId, name: created.name }
	})
	return created
}

export async function releaseRetentionHold(
	tx: Queryable,
	actor: ActorContext,
	holdId: string
): Promise<RetentionHoldDto> {
	authorizeWorkspaceExport(actor)
	const released = await releaseRetentionHoldRow(tx, actor.workspaceId, holdId, actor.userId)
	if (!released) throw new HttpError(404, 'not_found', 'Active retention hold not found')
	await insertGovernanceAudit(tx, {
		workspaceId: actor.workspaceId,
		actorId: actor.userId,
		action: 'governance.retention_hold.released',
		targetType: 'retention_hold',
		targetId: holdId,
		metadata: { name: released.name }
	})
	return released
}

export async function hasActiveRetentionHold(
	tx: Queryable,
	workspaceId: string,
	scopeType: RetentionHoldScopeType,
	scopeId?: string | null
): Promise<boolean> {
	return queryActiveRetentionHold(tx, workspaceId, scopeType, scopeId)
}

export async function listWorkspaceAuditLog(
	tx: Queryable,
	actor: ActorContext,
	opts: { readonly limit?: number | undefined; readonly mode?: DeploymentMode | undefined }
): Promise<
	{
		readonly id: string
		readonly actorType: string
		readonly actorId: string | null
		readonly action: string
		readonly targetType: string | null
		readonly targetId: string | null
		readonly metadata: Record<string, unknown>
		readonly createdAt: string
	}[]
> {
	authorizeWorkspaceExport(actor)
	const limit = Math.min(200, Math.max(1, opts.limit ?? 50))
	let sinceIso: string | null = null
	if (opts.mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		if (ent.auditLogDays !== null) {
			sinceIso = new Date(Date.now() - ent.auditLogDays * 24 * 60 * 60_000).toISOString()
		}
	}
	return tx<
		{
			id: string
			actorType: string
			actorId: string | null
			action: string
			targetType: string | null
			targetId: string | null
			metadata: Record<string, unknown>
			createdAt: string
		}[]
	>`
		SELECT
			id,
			actor_type AS "actorType",
			actor_id AS "actorId",
			action,
			target_type AS "targetType",
			target_id AS "targetId",
			metadata,
			created_at::text AS "createdAt"
		FROM audit_log
		WHERE workspace_id = ${actor.workspaceId}
			${sinceIso ? tx`AND created_at >= ${sinceIso}::timestamptz` : tx``}
		ORDER BY created_at DESC
		LIMIT ${limit}
	`
}
