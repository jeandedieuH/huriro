-- 0059_notifications_production_hardening.sql — widen notification kinds & add hot-path partial indexes.
--
-- Expand-phase only:
--   * Adds `mail.linked_task_reopened` (already emitted by mail/service.ts),
--     `meeting.reminder_due`, and `meeting.waiting_room_knock` to `ck_notifications_kind`
--     so DB constraints stay aligned with `@huriro/contracts` and Drizzle schema.
--   * Adds partial indexes for active Web Push subscriptions and unread inbox queries.
--
-- Rollback note:
--   DROP INDEX IF EXISTS idx_notifications_recipient_unread;
--   DROP INDEX IF EXISTS idx_web_push_subscriptions_active;
--   ALTER TABLE notifications DROP CONSTRAINT IF EXISTS ck_notifications_kind;
--   Recreate the 0041 `ck_notifications_kind` CHECK constraint (only safe if no rows
--   with `mail.linked_task_reopened`, `meeting.reminder_due`, or
--   `meeting.waiting_room_knock` exist).

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS ck_notifications_kind;
ALTER TABLE notifications ADD CONSTRAINT ck_notifications_kind
	CHECK (
		kind IN (
			'task.assigned',
			'task.mentioned',
			'task.commented',
			'task.status_changed',
			'project.access_granted',
			'doc.mentioned',
			'doc.commented',
			'doc.comment_resolved',
			'doc.access_granted',
			'doc.verification_expiring',
			'doc.suggestion_created',
			'chat.mentioned',
			'chat.dm',
			'chat.reply',
			'chat.message',
			'chat.reminder_due',
			'chat.keyword_match',
			'channel.access_granted',
			'approval.requested',
			'mail.assigned',
			'mail.mentioned',
			'mail.reply_needed',
			'mail.review_requested',
			'mail.review_completed',
			'mail.follow_up_due',
			'mail.sla_breached',
			'mail.linked_task_reopened',
			'meeting.reminder_due',
			'meeting.waiting_room_knock'
		)
	);

CREATE INDEX IF NOT EXISTS idx_web_push_subscriptions_active
	ON web_push_subscriptions (workspace_id, user_id)
	WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
	ON notifications (workspace_id, recipient_user_id, created_at DESC)
	WHERE read_at IS NULL AND archived_at IS NULL;
