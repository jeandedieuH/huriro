/**
 * Change-feed hint writers for mail (ADR-0037). Mail is NOT replicated into
 * client collections — these rows are pure invalidation hints that tell
 * permissioned clients "a conversation/inbox in this inbox changed, refetch".
 * The `mail_inbox:<id>` scope is what the sync filter authorizes against;
 * rows without it fail closed and are never delivered.
 *
 * Like every change-log write, these MUST be the last write in the tx
 * (cursor allocation serializes on `workspace_seq`).
 */
import type { Queryable } from '@huriro/db'
import { appendChanges } from '../../api/changelog'

/**
 * Append a `mail_conversation` hint. Payload is deliberately minimal — clients
 * treat it as an invalidation signal and refetch the timeline/list; nothing
 * content-bearing needs to ride the change feed.
 */
export async function appendMailConversationHint(
	tx: Queryable,
	workspaceId: string,
	args: {
		readonly conversationId: string
		readonly inboxId: string
		readonly actorId?: string | null
	}
): Promise<number> {
	return appendChanges(tx, workspaceId, [
		{
			entityType: 'mail_conversation',
			entityId: args.conversationId,
			action: 'upsert',
			scope: [`mail_inbox:${args.inboxId}`],
			payload: { conversationId: args.conversationId, inboxId: args.inboxId },
			actorId: args.actorId ?? null
		}
	])
}

/** Append a `mail_inbox` hint (settings/rename/openCount-affecting changes). */
export async function appendMailInboxHint(
	tx: Queryable,
	workspaceId: string,
	args: {
		readonly inboxId: string
		readonly actorId?: string | null
	}
): Promise<number> {
	return appendChanges(tx, workspaceId, [
		{
			entityType: 'mail_inbox',
			entityId: args.inboxId,
			action: 'upsert',
			scope: [`mail_inbox:${args.inboxId}`],
			payload: { inboxId: args.inboxId },
			actorId: args.actorId ?? null
		}
	])
}

// Canonical implementation lives in api/changelog.ts (module-neutral); this
// re-export keeps the worker seam stable.
export { readWorkspaceCursor } from '../../api/changelog'
