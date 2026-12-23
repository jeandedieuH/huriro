-- 0054_mail_snooze_wakeup.sql — Shared inbox snooze wakeup index + SECURITY DEFINER helper.
--
-- Expand-phase only. Adds a partial index for due snoozed mail conversations and
-- a narrow cross-tenant discovery helper so the worker can reopen snoozed mail
-- conversations once `snoozed_until <= now()` without weakening FORCE RLS.
--
-- Rollback note: drop `list_mail_snoozed_due()` and
-- `idx_mail_conversations_snoozed_due`. No table columns or data are modified.

CREATE INDEX IF NOT EXISTS idx_mail_conversations_snoozed_due
	ON mail_conversations (snoozed_until)
	WHERE status = 'snoozed' AND snoozed_until IS NOT NULL;

CREATE OR REPLACE FUNCTION list_mail_snoozed_due()
RETURNS TABLE (workspace_id uuid, id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT workspace_id, id
	FROM mail_conversations
	WHERE status = 'snoozed'
		AND snoozed_until IS NOT NULL
		AND snoozed_until <= now()
	ORDER BY snoozed_until ASC
	LIMIT 500;
$$;

REVOKE ALL ON FUNCTION list_mail_snoozed_due() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_mail_snoozed_due() TO huriro_app;
