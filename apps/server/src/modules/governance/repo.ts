import type {
	RetentionHoldDto,
	RetentionHoldScopeType,
	WorkspaceExportDto,
	WorkspaceExportFormat,
	WorkspaceExportScopeType,
	WorkspaceExportStatus
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'

export interface WorkspaceExportRecord extends WorkspaceExportDto {
	readonly storageKey: string | null
}

export async function insertWorkspaceExportRow(
	tx: Queryable,
	args: {
		readonly id: string
		readonly workspaceId: string
		readonly requestedBy: string
		readonly scopeType: WorkspaceExportScopeType
		readonly scopeId: string | null
		readonly format: WorkspaceExportFormat
		readonly status: WorkspaceExportStatus
		readonly storageKey: string
		readonly byteSize: number
		readonly manifest: Record<string, unknown>
		readonly expiresAt: string
	}
): Promise<WorkspaceExportRecord> {
	const [row] = await tx<WorkspaceExportRecord[]>`
		INSERT INTO workspace_exports (
			id, workspace_id, requested_by, scope_type, scope_id, format, status, storage_key, byte_size, manifest, expires_at
		)
		VALUES (
			${args.id},
			${args.workspaceId},
			${args.requestedBy},
			${args.scopeType},
			${args.scopeId},
			${args.format},
			${args.status},
			${args.storageKey},
			${args.byteSize},
			${tx.json(args.manifest as never)},
			${args.expiresAt}::timestamptz
		)
		RETURNING
			id,
			workspace_id AS "workspaceId",
			requested_by AS "requestedBy",
			scope_type AS "scopeType",
			scope_id AS "scopeId",
			format,
			status,
			storage_key AS "storageKey",
			byte_size::double precision AS "byteSize",
			manifest,
			expires_at::text AS "expiresAt",
			error_detail AS "errorDetail",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt"
	`
	if (!row) throw new Error('Failed to create workspace export row')
	return row
}

export async function listWorkspaceExportRows(
	tx: Queryable,
	workspaceId: string
): Promise<WorkspaceExportDto[]> {
	return tx<WorkspaceExportDto[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			requested_by AS "requestedBy",
			scope_type AS "scopeType",
			scope_id AS "scopeId",
			format,
			status,
			byte_size::double precision AS "byteSize",
			manifest,
			expires_at::text AS "expiresAt",
			error_detail AS "errorDetail",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt"
		FROM workspace_exports
		WHERE workspace_id = ${workspaceId}
		ORDER BY created_at DESC
		LIMIT 50
	`
}

export async function getWorkspaceExportRow(
	tx: Queryable,
	workspaceId: string,
	exportId: string
): Promise<WorkspaceExportRecord | null> {
	const [row] = await tx<WorkspaceExportRecord[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			requested_by AS "requestedBy",
			scope_type AS "scopeType",
			scope_id AS "scopeId",
			format,
			status,
			storage_key AS "storageKey",
			byte_size::double precision AS "byteSize",
			manifest,
			expires_at::text AS "expiresAt",
			error_detail AS "errorDetail",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt"
		FROM workspace_exports
		WHERE workspace_id = ${workspaceId} AND id = ${exportId}
	`
	return row ?? null
}

export async function collectWorkspaceExportSnapshot(tx: Queryable, workspaceId: string) {
	const [workspace] = await tx<Record<string, unknown>[]>`
		SELECT id, slug, name, plan, created_at::text AS "createdAt"
		FROM workspaces
		WHERE id = ${workspaceId}
	`
	const members = await tx<Record<string, unknown>[]>`
		SELECT
			m.user_id AS "userId",
			u.email::text AS email,
			u.display_name AS "displayName",
			r.key AS "roleKey",
			m.status,
			m.joined_at::text AS "joinedAt"
		FROM memberships m
		JOIN users u ON u.id = m.user_id
		JOIN roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
		WHERE m.workspace_id = ${workspaceId}
		ORDER BY m.joined_at ASC
	`
	const projects = await tx<Record<string, unknown>[]>`
		SELECT id, key, name, description, visibility, archived_at::text AS "archivedAt", created_at::text AS "createdAt"
		FROM projects
		WHERE workspace_id = ${workspaceId}
		ORDER BY created_at ASC
	`
	const issues = await tx<Record<string, unknown>[]>`
		SELECT
			id, project_id AS "projectId", number, title, description_text AS "descriptionText",
			status_id AS "statusId", priority, assignee_type AS "assigneeType", assignee_id AS "assigneeId",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt"
		FROM issues
		WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL
		ORDER BY created_at ASC
	`
	const docPages = await tx<Record<string, unknown>[]>`
		SELECT
			id, parent_id AS "parentId", slug, title, visibility, is_template AS "isTemplate",
			archived_at::text AS "archivedAt", created_at::text AS "createdAt", updated_at::text AS "updatedAt"
		FROM doc_pages
		WHERE workspace_id = ${workspaceId}
		ORDER BY created_at ASC
	`
	const chatChannels = await tx<Record<string, unknown>[]>`
		SELECT id, kind, name, topic, archived_at::text AS "archivedAt", created_at::text AS "createdAt"
		FROM chat_channels
		WHERE workspace_id = ${workspaceId}
		ORDER BY created_at ASC
	`
	const chatMessages = await tx<Record<string, unknown>[]>`
		SELECT
			id, channel_id AS "channelId", thread_parent_id AS "threadParentId",
			author_type AS "authorType", author_id AS "authorId", body_text AS "bodyText",
			created_at::text AS "createdAt"
		FROM chat_messages
		WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL
		ORDER BY created_at ASC
	`
	const mailConversations = await tx<Record<string, unknown>[]>`
		SELECT
			id, inbox_id AS "inboxId", subject, status, customer_email::text AS "customerEmail",
			last_message_at::text AS "lastMessageAt", created_at::text AS "createdAt"
		FROM mail_conversations
		WHERE workspace_id = ${workspaceId}
		ORDER BY created_at ASC
	`
	const mailMessages = await tx<Record<string, unknown>[]>`
		SELECT
			id, conversation_id AS "conversationId", direction,
			from_addr AS "fromAddr", to_addrs AS "toAddrs", subject, body_text AS "bodyText",
			sent_at::text AS "sentAt", received_at::text AS "receivedAt", created_at::text AS "createdAt"
		FROM mail_messages
		WHERE workspace_id = ${workspaceId}
		ORDER BY created_at ASC
	`
	const auditSummary = await tx<Record<string, unknown>[]>`
		SELECT
			id, actor_type AS "actorType", actor_id AS "actorId", action,
			target_type AS "targetType", target_id AS "targetId", created_at::text AS "createdAt"
		FROM audit_log
		WHERE workspace_id = ${workspaceId}
		ORDER BY created_at DESC
		LIMIT 1000
	`

	return {
		workspace: workspace ?? null,
		members,
		projects,
		issues,
		docPages,
		chatChannels,
		chatMessages,
		mailConversations,
		mailMessages,
		auditSummary
	}
}

export async function runEraseUserIdentity(tx: Queryable, userId: string): Promise<string[]> {
	const rows = await tx<{ workspaceId: string }[]>`
		SELECT workspace_id AS "workspaceId" FROM erase_user_identity(${userId})
	`
	return rows.map((r) => r.workspaceId)
}

export async function insertGovernanceAudit(
	tx: Queryable,
	args: {
		readonly workspaceId?: string | null
		readonly actorId: string
		readonly action: string
		readonly targetType?: string
		readonly targetId?: string
		readonly metadata?: Record<string, unknown>
	}
): Promise<void> {
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (
			${args.workspaceId ?? null},
			'user',
			${args.actorId},
			${args.action},
			${args.targetType ?? null},
			${args.targetId ?? null},
			${tx.json((args.metadata ?? {}) as never)}
		)
	`
}

export async function emitGovernanceOutbox(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly aggregateId: string
		readonly eventType: string
		readonly payload: Record<string, unknown>
	}
): Promise<void> {
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${args.workspaceId},
			'governance',
			${args.aggregateId},
			${args.eventType},
			${tx.json(args.payload as never)}
		)
	`
}

export interface ExportSnapshot {
	readonly workspace: Record<string, unknown> | null
	readonly members: Record<string, unknown>[]
	readonly projects: Record<string, unknown>[]
	readonly issues: Record<string, unknown>[]
	readonly docPages: Record<string, unknown>[]
	readonly chatChannels: Record<string, unknown>[]
	readonly chatMessages: Record<string, unknown>[]
	readonly mailConversations: Record<string, unknown>[]
	readonly mailMessages: Record<string, unknown>[]
	readonly auditSummary: Record<string, unknown>[]
}

export async function collectScopedExportSnapshot(
	tx: Queryable,
	workspaceId: string,
	scopeType: WorkspaceExportScopeType,
	scopeId: string | null
): Promise<ExportSnapshot> {
	if (scopeType === 'teamspace' && scopeId) {
		const docPages = await tx<Record<string, unknown>[]>`
			SELECT
				id, parent_id AS "parentId", teamspace_id AS "teamspaceId", slug, title, visibility,
				is_template AS "isTemplate", archived_at::text AS "archivedAt",
				created_at::text AS "createdAt", updated_at::text AS "updatedAt"
			FROM doc_pages
			WHERE workspace_id = ${workspaceId} AND teamspace_id = ${scopeId}
			ORDER BY created_at ASC
		`
		return {
			workspace: null,
			members: [],
			projects: [],
			issues: [],
			docPages,
			chatChannels: [],
			chatMessages: [],
			mailConversations: [],
			mailMessages: [],
			auditSummary: []
		}
	}
	if (scopeType === 'mail_inbox' && scopeId) {
		const mailConversations = await tx<Record<string, unknown>[]>`
			SELECT
				id, inbox_id AS "inboxId", subject, status, customer_email::text AS "customerEmail",
				last_message_at::text AS "lastMessageAt", created_at::text AS "createdAt"
			FROM mail_conversations
			WHERE workspace_id = ${workspaceId} AND inbox_id = ${scopeId}
			ORDER BY created_at ASC
		`
		const mailMessages = await tx<Record<string, unknown>[]>`
			SELECT
				m.id, m.conversation_id AS "conversationId", m.direction,
				m.from_addr AS "fromAddr", m.to_addrs AS "toAddrs", m.subject, m.body_text AS "bodyText",
				m.sent_at::text AS "sentAt", m.received_at::text AS "receivedAt", m.created_at::text AS "createdAt"
			FROM mail_messages m
			JOIN mail_conversations c ON c.workspace_id = m.workspace_id AND c.id = m.conversation_id
			WHERE m.workspace_id = ${workspaceId} AND c.inbox_id = ${scopeId}
			ORDER BY m.created_at ASC
		`
		return {
			workspace: null,
			members: [],
			projects: [],
			issues: [],
			docPages: [],
			chatChannels: [],
			chatMessages: [],
			mailConversations,
			mailMessages,
			auditSummary: []
		}
	}
	return collectWorkspaceExportSnapshot(tx, workspaceId)
}

export async function listRetentionHoldRows(tx: Queryable, workspaceId: string): Promise<RetentionHoldDto[]> {
	return tx<RetentionHoldDto[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			name,
			reason,
			scope_type AS "scopeType",
			scope_id AS "scopeId",
			active,
			created_by AS "createdBy",
			released_by AS "releasedBy",
			released_at::text AS "releasedAt",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt"
		FROM retention_holds
		WHERE workspace_id = ${workspaceId}
		ORDER BY active DESC, created_at DESC
		LIMIT 100
	`
}

export async function insertRetentionHoldRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly name: string
		readonly reason: string
		readonly scopeType: RetentionHoldScopeType
		readonly scopeId: string | null
		readonly createdBy: string
	}
): Promise<RetentionHoldDto> {
	const [row] = await tx<RetentionHoldDto[]>`
		INSERT INTO retention_holds (workspace_id, name, reason, scope_type, scope_id, active, created_by)
		VALUES (${args.workspaceId}, ${args.name}, ${args.reason}, ${args.scopeType}, ${args.scopeId}, true, ${args.createdBy})
		RETURNING
			id,
			workspace_id AS "workspaceId",
			name,
			reason,
			scope_type AS "scopeType",
			scope_id AS "scopeId",
			active,
			created_by AS "createdBy",
			released_by AS "releasedBy",
			released_at::text AS "releasedAt",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt"
	`
	if (!row) throw new Error('Failed to create retention hold')
	return row
}

export async function releaseRetentionHoldRow(
	tx: Queryable,
	workspaceId: string,
	holdId: string,
	releasedBy: string
): Promise<RetentionHoldDto | null> {
	const [row] = await tx<RetentionHoldDto[]>`
		UPDATE retention_holds
		SET active = false, released_by = ${releasedBy}, released_at = now()
		WHERE workspace_id = ${workspaceId} AND id = ${holdId} AND active = true
		RETURNING
			id,
			workspace_id AS "workspaceId",
			name,
			reason,
			scope_type AS "scopeType",
			scope_id AS "scopeId",
			active,
			created_by AS "createdBy",
			released_by AS "releasedBy",
			released_at::text AS "releasedAt",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt"
	`
	return row ?? null
}

export async function queryActiveRetentionHold(
	tx: Queryable,
	workspaceId: string,
	scopeType: RetentionHoldScopeType,
	scopeId?: string | null
): Promise<boolean> {
	const [row] = await tx<{ held: boolean }[]>`
		SELECT EXISTS (
			SELECT 1 FROM retention_holds
			WHERE workspace_id = ${workspaceId}
				AND active = true
				AND (
					scope_type = 'workspace'
					OR (scope_type = ${scopeType} AND (${scopeId ?? null}::uuid IS NULL OR scope_id = ${scopeId ?? null}::uuid))
				)
		) AS held
	`
	return Boolean(row?.held)
}
