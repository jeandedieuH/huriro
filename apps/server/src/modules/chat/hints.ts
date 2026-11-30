/**
 * Change-feed hint writers for chat metadata (ADR-0037). Chat MESSAGES never
 * touch the workspace change_log (they ride the per-channel rev/seq feed,
 * §15.1–§15.2) — these rows are exclusively low-volume METADATA invalidation
 * hints: channel create/rename/archive, membership, pins, bookmarks.
 *
 * Scope rules the sync filter relies on:
 * - every row carries `chat_channel:<channelId>` — delivered only to members
 *   who pass `canUserAccessChannel` (fail closed otherwise);
 * - membership changes ALSO carry `user:<affectedUserId>` so the affected
 *   user (who may no longer be a member) still receives the hint — critical
 *   for "you were added/removed" sidebar updates. Never use the `channel:`
 *   prefix here: it collides with the tier-2 subscription kind and would
 *   ship raw rows to open-channel subscribers.
 *
 * Like every change-log write, these MUST be the last write in the tx
 * (cursor allocation serializes on `workspace_seq`).
 */

import type { ChatChannelHintPayload } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { appendChanges } from '../../api/changelog'

export async function appendChatChannelHint(
	tx: Queryable,
	workspaceId: string,
	args: {
		readonly channelId: string
		readonly kind: ChatChannelHintPayload['kind']
		/** User whose membership changed — adds the `user:` scope. */
		readonly affectedUserId?: string | null
		readonly actorId?: string | null
	}
): Promise<number> {
	const scope = [`chat_channel:${args.channelId}`]
	if (args.affectedUserId) scope.push(`user:${args.affectedUserId}`)
	const payload: ChatChannelHintPayload = { channelId: args.channelId, kind: args.kind }
	return appendChanges(tx, workspaceId, [
		{
			entityType: 'chat_channel',
			entityId: args.channelId,
			action: 'upsert',
			scope,
			payload,
			actorId: args.actorId ?? null
		}
	])
}
