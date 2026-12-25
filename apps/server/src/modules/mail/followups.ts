/** Mail follow-up & snooze wakeups (M11 §6.2): pg-boss sweeps due rows.
 * - `if_no_reply` follow-ups complete silently when the customer replied after
 *   the last outbound message (or last conversation update when no outbound yet);
 *   otherwise the conversation reopens and the assignee is notified.
 * - Snoozed conversations past `snoozed_until` reopen cleanly with a timeline
 *   event and realtime change-feed hint.
 */
import { type Sql, withSystem, withWorkspace } from '@huriro/db'
import type { RealtimePubSub } from '../../realtime/pubsub'
import { appendMailConversationHint } from './hints'

export async function runMailFollowupsOnce(sql: Sql, pubsub?: RealtimePubSub): Promise<number> {
	const due = await withSystem(
		sql,
		(tx) =>
			tx<
				{ workspaceId: string; id: string }[]
			>`SELECT workspace_id AS "workspaceId", id FROM list_mail_followups_due()`
	)
	let woken = 0
	for (const item of due) {
		const outcome = await withWorkspace(sql, { workspaceId: item.workspaceId }, async (tx) => {
			const [conv] = await tx<
				{
					id: string
					inboxId: string
					status: string
					assigneeId: string | null
					subject: string
					followUpAt: string
					updatedAt: string
					condition: 'if_no_reply' | 'always' | null
				}[]
			>`
				SELECT id, inbox_id AS "inboxId", status, assignee_id AS "assigneeId", subject,
					follow_up_at::text AS "followUpAt", updated_at::text AS "updatedAt",
					follow_up_condition AS condition
				FROM mail_conversations
				WHERE workspace_id = ${item.workspaceId} AND id = ${item.id}
					AND follow_up_at IS NOT NULL AND follow_up_completed_at IS NULL
					AND follow_up_at <= now()
				FOR UPDATE
			`
			if (!conv) return { woke: 0, cursor: null as number | null }
			const [latestInbound] = await tx<{ receivedAt: string }[]>`
				SELECT received_at::text AS "receivedAt"
				FROM mail_messages
				WHERE workspace_id = ${item.workspaceId}
					AND conversation_id = ${item.id}
					AND direction = 'inbound'
				ORDER BY received_at DESC LIMIT 1
			`
			const [latestOutbound] = await tx<{ receivedAt: string }[]>`
				SELECT received_at::text AS "receivedAt"
				FROM mail_messages
				WHERE workspace_id = ${item.workspaceId}
					AND conversation_id = ${item.id}
					AND direction = 'outbound'
				ORDER BY received_at DESC LIMIT 1
			`
			const baselineMs = latestOutbound
				? new Date(latestOutbound.receivedAt).getTime()
				: new Date(conv.updatedAt).getTime()
			const replied = Boolean(latestInbound && new Date(latestInbound.receivedAt).getTime() > baselineMs)
			if (conv.condition !== 'always' && replied) {
				await tx`
					UPDATE mail_conversations
					SET follow_up_completed_at = now(), version = version + 1
					WHERE workspace_id = ${item.workspaceId} AND id = ${item.id}
				`
				const cursor = await appendMailConversationHint(tx, item.workspaceId, {
					conversationId: item.id,
					inboxId: conv.inboxId
				})
				return { woke: 0, cursor }
			}
			await tx`
				UPDATE mail_conversations
				SET status = 'open', follow_up_completed_at = now(), version = version + 1
				WHERE workspace_id = ${item.workspaceId} AND id = ${item.id}
			`
			await tx`
				INSERT INTO mail_conversation_events (workspace_id, conversation_id, kind, actor_id, payload)
				VALUES (${item.workspaceId}, ${item.id}, 'follow_up_due', NULL, '{}'::jsonb)
			`
			if (conv.assigneeId) {
				const [notif] = await tx<{ id: string }[]>`
					INSERT INTO notifications (workspace_id, recipient_user_id, actor_type, actor_id, kind, entity_type, entity_id, title, body, metadata)
					VALUES (${item.workspaceId}, ${conv.assigneeId}, 'system', NULL, 'mail.follow_up_due',
						'mail_conversation', ${item.id}, 'Mail follow-up due', ${conv.subject},
						${tx.json({ conversationId: item.id, inboxId: conv.inboxId } as never)})
					RETURNING id
				`
				if (notif) {
					await tx`
						INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
						VALUES (${item.workspaceId}, 'notification', ${notif.id}, 'notifications.deliver.v1',
							${tx.json({ notificationIds: [notif.id] } as never)})
					`
				}
			}
			const cursor = await appendMailConversationHint(tx, item.workspaceId, {
				conversationId: item.id,
				inboxId: conv.inboxId
			})
			return { woke: 1, cursor }
		})
		if (outcome.cursor !== null && pubsub) {
			await pubsub.publishCursor(item.workspaceId, outcome.cursor).catch(() => {})
		}
		woken += outcome.woke
	}
	return woken
}

/** Reopen snoozed conversations whose `snoozed_until` deadline has elapsed. */
export async function runMailSnoozeWakeupOnce(sql: Sql, pubsub?: RealtimePubSub): Promise<number> {
	const due = await withSystem(
		sql,
		(tx) =>
			tx<
				{ workspaceId: string; id: string }[]
			>`SELECT workspace_id AS "workspaceId", id FROM list_mail_snoozed_due()`
	)
	let woken = 0
	for (const item of due) {
		const cursor = await withWorkspace(sql, { workspaceId: item.workspaceId }, async (tx) => {
			const [conv] = await tx<{ id: string; inboxId: string; status: string }[]>`
				SELECT id, inbox_id AS "inboxId", status
				FROM mail_conversations
				WHERE workspace_id = ${item.workspaceId} AND id = ${item.id}
					AND status = 'snoozed' AND snoozed_until IS NOT NULL AND snoozed_until <= now()
				FOR UPDATE
			`
			if (!conv) return null
			await tx`
				UPDATE mail_conversations
				SET status = 'open', snoozed_until = NULL, version = version + 1
				WHERE workspace_id = ${item.workspaceId} AND id = ${item.id}
			`
			await tx`
				INSERT INTO mail_conversation_events (workspace_id, conversation_id, kind, actor_id, payload)
				VALUES (${item.workspaceId}, ${item.id}, 'status_changed', NULL,
					${tx.json({ from: 'snoozed', to: 'open', reason: 'snooze_expired' } as never)})
			`
			return appendMailConversationHint(tx, item.workspaceId, {
				conversationId: item.id,
				inboxId: conv.inboxId
			})
		})
		if (cursor !== null) {
			woken++
			if (pubsub) {
				await pubsub.publishCursor(item.workspaceId, cursor).catch(() => {})
			}
		}
	}
	return woken
}
