/**
 * Chat-read → inbox notification projection helpers.
 *
 * They live in `api/` for the same reason as entity-link writes: chat owns the
 * read cursors while notifications owns the rows, and importing either module
 * from the other would create a circular dependency. The `mark*` wrappers append
 * change-feed rows and must be the final write of a tenant transaction. The
 * lower-level `update*` helpers only update rows so the notifications worker can
 * fold them into its existing batched change-feed append.
 */
import type { NotificationDto } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { appendChanges } from './changelog'

const NOTIFICATION_COLUMNS = `
	target.id,
	target.workspace_id AS "workspaceId",
	target.recipient_user_id AS "recipientUserId",
	target.actor_type AS "actorType",
	target.actor_id AS "actorId",
	target.kind,
	target.entity_type AS "entityType",
	target.entity_id AS "entityId",
	target.title,
	target.body,
	target.metadata,
	target.read_at::text AS "readAt",
	target.archived_at::text AS "archivedAt",
	target.created_at::text AS "createdAt"
`

export interface ChatNotificationReadSyncResult {
	readonly updatedCount: number
	readonly cursor: number | null
}

export interface ChannelChatNotificationReadArgs {
	readonly workspaceId: string
	readonly userId: string
	readonly channelId: string
	readonly lastReadSeq: number
	readonly actorId: string
}

export interface ThreadChatNotificationReadArgs {
	readonly workspaceId: string
	readonly userId: string
	readonly channelId: string
	readonly threadParentId: string
	readonly lastReadThreadSeq: number
	readonly actorId: string
}

async function appendReadChanges(
	tx: Queryable,
	workspaceId: string,
	rows: readonly NotificationDto[],
	actorId: string
): Promise<ChatNotificationReadSyncResult> {
	if (rows.length === 0) return { updatedCount: 0, cursor: null }
	const cursor = await appendChanges(
		tx,
		workspaceId,
		rows.map((n) => ({
			entityType: 'notification' as const,
			entityId: n.id,
			action: 'upsert' as const,
			scope: [`user:${n.recipientUserId}`],
			payload: n as unknown as Record<string, unknown>,
			actorId
		}))
	)
	return { updatedCount: rows.length, cursor }
}

/**
 * Clear chat notifications whose latest represented message is covered by a
 * channel read cursor. Non-broadcast thread replies are excluded because they
 * are read through thread cursors. Does not append change-feed rows; use the
 * `mark*` wrapper unless the caller already batches notification changes itself.
 */
export async function updateChannelChatNotificationsRead(
	tx: Queryable,
	args: ChannelChatNotificationReadArgs
): Promise<readonly NotificationDto[]> {
	return tx<NotificationDto[]>`
		WITH matched AS (
			SELECT n.id
			FROM notifications n
			JOIN chat_messages m
				ON m.workspace_id = n.workspace_id
				AND m.channel_id = ${args.channelId}::uuid
				AND (
					(
						n.entity_type = 'channel'
						AND n.entity_id = ${args.channelId}::uuid
						AND n.metadata->>'messageId' = m.id::text
					)
					OR (n.entity_type = 'chat_message' AND n.entity_id = m.id)
				)
			WHERE n.workspace_id = ${args.workspaceId}
				AND n.recipient_user_id = ${args.userId}
				AND n.read_at IS NULL
				AND n.archived_at IS NULL
				AND n.kind LIKE 'chat.%'
				AND (m.thread_parent_id IS NULL OR m.broadcast_to_channel = true)
				AND m.channel_seq IS NOT NULL
				AND m.channel_seq <= ${args.lastReadSeq}
		)
		UPDATE notifications target
		SET read_at = now()
		FROM matched
		WHERE target.workspace_id = ${args.workspaceId}
			AND target.id = matched.id
			AND target.read_at IS NULL
		RETURNING ${tx.unsafe(NOTIFICATION_COLUMNS)}
	`
}

/**
 * Clear chat notifications whose latest represented reply is covered by a
 * thread read cursor. Does not append change-feed rows; use the `mark*` wrapper
 * unless the caller already batches notification changes itself.
 */
export async function updateThreadChatNotificationsRead(
	tx: Queryable,
	args: ThreadChatNotificationReadArgs
): Promise<readonly NotificationDto[]> {
	return tx<NotificationDto[]>`
		WITH matched AS (
			SELECT n.id
			FROM notifications n
			JOIN chat_messages m
				ON m.workspace_id = n.workspace_id
				AND m.channel_id = ${args.channelId}::uuid
				AND (
					(
						n.entity_type = 'channel'
						AND n.entity_id = ${args.channelId}::uuid
						AND n.metadata->>'messageId' = m.id::text
					)
					OR (n.entity_type = 'chat_message' AND n.entity_id = m.id)
				)
			WHERE n.workspace_id = ${args.workspaceId}
				AND n.recipient_user_id = ${args.userId}
				AND n.read_at IS NULL
				AND n.archived_at IS NULL
				AND n.kind LIKE 'chat.%'
				AND m.thread_parent_id = ${args.threadParentId}::uuid
				AND m.thread_seq IS NOT NULL
				AND m.thread_seq <= ${args.lastReadThreadSeq}
		)
		UPDATE notifications target
		SET read_at = now()
		FROM matched
		WHERE target.workspace_id = ${args.workspaceId}
			AND target.id = matched.id
			AND target.read_at IS NULL
		RETURNING ${tx.unsafe(NOTIFICATION_COLUMNS)}
	`
}

/** Clear channel-covered chat notifications and replicate that fact as the transaction's final write. */
export async function markChannelChatNotificationsRead(
	tx: Queryable,
	args: ChannelChatNotificationReadArgs
): Promise<ChatNotificationReadSyncResult> {
	const rows = await updateChannelChatNotificationsRead(tx, args)
	return appendReadChanges(tx, args.workspaceId, rows, args.actorId)
}

/** Clear thread-covered chat notifications and replicate that fact as the transaction's final write. */
export async function markThreadChatNotificationsRead(
	tx: Queryable,
	args: ThreadChatNotificationReadArgs
): Promise<ChatNotificationReadSyncResult> {
	const rows = await updateThreadChatNotificationsRead(tx, args)
	return appendReadChanges(tx, args.workspaceId, rows, args.actorId)
}
