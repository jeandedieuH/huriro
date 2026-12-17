-- 0052_db_integrity_hardening.sql — fixes discovered in the database
-- production-readiness audit.
--
-- 1. Composite FKs declared ON DELETE SET NULL without a column list set
--    *every* referencing column to NULL, including the NOT NULL workspace_id —
--    so deleting a referenced parent (cycle, parent task, doc page, …) failed
--    with 23502 instead of detaching/nullifying the optional link. Re-declare
--    each FK with the Postgres 15+ column list so only the optional column is
--    cleared (same fix as 0026 did for tasks.milestone_id).
-- 2. Default privileges from 0004 grant SELECT/INSERT/UPDATE/DELETE on every
--    new public table to huriro_app. Several migrations wrote narrower explicit
--    grants (append-only ledgers, revoke-only tokens, admin-only catalogs) but
--    never REVOKEd the default privileges, leaving the app role with more
--    access than the migration intended. Revoke the excess privileges.
-- 3. Three tables with updated_at gained via later migrations never received
--    the set_updated_at trigger (§8.1: updated_at is trigger-maintained).
-- 4. Two tenant tables declare workspace_id NOT NULL without the §8.1
--    ON DELETE CASCADE FK to workspaces.
-- 5. Five SECURITY DEFINER functions from 0050 pinned search_path=public but
--    omitted pg_temp; without an explicit pg_temp entry PostgreSQL searches
--    the session temp schema first.
--
-- Rollback note:
--   - ALTER FUNCTION ... RESET search_path on the five functions listed below
--     (restores `public`, not the pre-0050 implicit state — rebuild from 0050
--     if a full revert is needed).
--   - DROP CONSTRAINT fk_idempotency_keys_workspace / fk_role_permissions_workspace.
--   - DROP TRIGGER trg_task_property_values_updated_at,
--     trg_ai_embedding_backfill_items_updated_at,
--     trg_ai_workspace_embedding_state_updated_at.
--   - Re-grant over-broad privileges only if intentionally reverting least
--     privilege: GRANT UPDATE, DELETE on the append-only tables, GRANT DELETE
--     on the revoke-only/webhook tables, GRANT INSERT, UPDATE, DELETE on
--     ai_cloud_chat_models and embedding_models to huriro_app.
--   - Section 1 re-adds the previous column-less SET NULL constraints; rolling
--     them back re-introduces the delete-failure bug.

-- ---------- 1. Composite SET NULL FKs must name the nullable column ----------
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_workspace_id_cycle_id_fkey;
ALTER TABLE tasks
	ADD CONSTRAINT tasks_workspace_id_cycle_id_fkey
	FOREIGN KEY (workspace_id, cycle_id)
	REFERENCES cycles (workspace_id, id) ON DELETE SET NULL (cycle_id);

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_workspace_id_parent_id_fkey;
ALTER TABLE tasks
	ADD CONSTRAINT tasks_workspace_id_parent_id_fkey
	FOREIGN KEY (workspace_id, parent_id)
	REFERENCES tasks (workspace_id, id) ON DELETE SET NULL (parent_id);

ALTER TABLE import_jobs DROP CONSTRAINT IF EXISTS import_jobs_workspace_id_target_project_id_fkey;
ALTER TABLE import_jobs
	ADD CONSTRAINT import_jobs_workspace_id_target_project_id_fkey
	FOREIGN KEY (workspace_id, target_project_id)
	REFERENCES projects (workspace_id, id) ON DELETE SET NULL (target_project_id);

ALTER TABLE notification_delivery_log DROP CONSTRAINT IF EXISTS notification_delivery_log_workspace_id_notification_id_fkey;
ALTER TABLE notification_delivery_log
	ADD CONSTRAINT notification_delivery_log_workspace_id_notification_id_fkey
	FOREIGN KEY (workspace_id, notification_id)
	REFERENCES notifications (workspace_id, id) ON DELETE SET NULL (notification_id);

ALTER TABLE agent_tool_calls DROP CONSTRAINT IF EXISTS agent_tool_calls_workspace_id_approval_id_fkey;
ALTER TABLE agent_tool_calls
	ADD CONSTRAINT agent_tool_calls_workspace_id_approval_id_fkey
	FOREIGN KEY (workspace_id, approval_id)
	REFERENCES agent_approvals (workspace_id, id) ON DELETE SET NULL (approval_id);

ALTER TABLE mail_accounts DROP CONSTRAINT IF EXISTS mail_accounts_workspace_id_default_inbox_id_fkey;
ALTER TABLE mail_accounts
	ADD CONSTRAINT mail_accounts_workspace_id_default_inbox_id_fkey
	FOREIGN KEY (workspace_id, default_inbox_id)
	REFERENCES mail_inboxes (workspace_id, id) ON DELETE SET NULL (default_inbox_id);

ALTER TABLE mail_conversations DROP CONSTRAINT IF EXISTS mail_conversations_workspace_id_merged_into_id_fkey;
ALTER TABLE mail_conversations
	ADD CONSTRAINT mail_conversations_workspace_id_merged_into_id_fkey
	FOREIGN KEY (workspace_id, merged_into_id)
	REFERENCES mail_conversations (workspace_id, id) ON DELETE SET NULL (merged_into_id);

ALTER TABLE mail_drafts DROP CONSTRAINT IF EXISTS mail_drafts_workspace_id_in_reply_to_id_fkey;
ALTER TABLE mail_drafts
	ADD CONSTRAINT mail_drafts_workspace_id_in_reply_to_id_fkey
	FOREIGN KEY (workspace_id, in_reply_to_id)
	REFERENCES mail_messages (workspace_id, id) ON DELETE SET NULL (in_reply_to_id);

ALTER TABLE mail_drafts DROP CONSTRAINT IF EXISTS mail_drafts_workspace_id_sent_message_id_fkey;
ALTER TABLE mail_drafts
	ADD CONSTRAINT mail_drafts_workspace_id_sent_message_id_fkey
	FOREIGN KEY (workspace_id, sent_message_id)
	REFERENCES mail_messages (workspace_id, id) ON DELETE SET NULL (sent_message_id);

ALTER TABLE doc_databases DROP CONSTRAINT IF EXISTS doc_databases_workspace_id_teamspace_id_fkey;
ALTER TABLE doc_databases
	ADD CONSTRAINT doc_databases_workspace_id_teamspace_id_fkey
	FOREIGN KEY (workspace_id, teamspace_id)
	REFERENCES teamspaces (workspace_id, id) ON DELETE SET NULL (teamspace_id);

ALTER TABLE doc_database_rows DROP CONSTRAINT IF EXISTS doc_database_rows_workspace_id_page_id_fkey;
ALTER TABLE doc_database_rows
	ADD CONSTRAINT doc_database_rows_workspace_id_page_id_fkey
	FOREIGN KEY (workspace_id, page_id)
	REFERENCES doc_pages (workspace_id, id) ON DELETE SET NULL (page_id);

ALTER TABLE chat_scheduled_messages DROP CONSTRAINT IF EXISTS chat_scheduled_messages_workspace_id_sent_message_id_fkey;
ALTER TABLE chat_scheduled_messages
	ADD CONSTRAINT chat_scheduled_messages_workspace_id_sent_message_id_fkey
	FOREIGN KEY (workspace_id, sent_message_id)
	REFERENCES chat_messages (workspace_id, id) ON DELETE SET NULL (sent_message_id);

ALTER TABLE chat_huddle_sessions DROP CONSTRAINT IF EXISTS chat_huddle_sessions_workspace_id_message_id_fkey;
ALTER TABLE chat_huddle_sessions
	ADD CONSTRAINT chat_huddle_sessions_workspace_id_message_id_fkey
	FOREIGN KEY (workspace_id, message_id)
	REFERENCES chat_messages (workspace_id, id) ON DELETE SET NULL (message_id);

ALTER TABLE meetings DROP CONSTRAINT IF EXISTS meetings_workspace_id_linked_doc_id_fkey;
ALTER TABLE meetings
	ADD CONSTRAINT meetings_workspace_id_linked_doc_id_fkey
	FOREIGN KEY (workspace_id, linked_doc_id)
	REFERENCES doc_pages (workspace_id, id) ON DELETE SET NULL (linked_doc_id);

ALTER TABLE meetings DROP CONSTRAINT IF EXISTS meetings_workspace_id_linked_task_id_fkey;
ALTER TABLE meetings
	ADD CONSTRAINT meetings_workspace_id_linked_task_id_fkey
	FOREIGN KEY (workspace_id, linked_task_id)
	REFERENCES tasks (workspace_id, id) ON DELETE SET NULL (linked_task_id);

ALTER TABLE meetings DROP CONSTRAINT IF EXISTS meetings_workspace_id_message_id_fkey;
ALTER TABLE meetings
	ADD CONSTRAINT meetings_workspace_id_message_id_fkey
	FOREIGN KEY (workspace_id, message_id)
	REFERENCES chat_messages (workspace_id, id) ON DELETE SET NULL (message_id);

ALTER TABLE meeting_chat_messages DROP CONSTRAINT IF EXISTS meeting_chat_messages_workspace_id_sender_participant_id_fkey;
ALTER TABLE meeting_chat_messages
	ADD CONSTRAINT meeting_chat_messages_workspace_id_sender_participant_id_fkey
	FOREIGN KEY (workspace_id, sender_participant_id)
	REFERENCES meeting_participants (workspace_id, id) ON DELETE SET NULL (sender_participant_id);

ALTER TABLE task_recurrence_occurrences DROP CONSTRAINT IF EXISTS task_recurrence_occurrences_workspace_id_task_id_fkey;
ALTER TABLE task_recurrence_occurrences
	ADD CONSTRAINT task_recurrence_occurrences_workspace_id_task_id_fkey
	FOREIGN KEY (workspace_id, task_id)
	REFERENCES tasks (workspace_id, id) ON DELETE SET NULL (task_id);

-- ---------- 2. Least-privilege grants (undo 0004 default over-grants) ----------
-- Append-only ledgers/logs: app traffic is SELECT + INSERT only.
REVOKE UPDATE, DELETE ON
	ai_runs,
	meeting_usage_ledger,
	billing_payment_audit,
	ai_credit_ledger,
	notification_delivery_log
FROM huriro_app;

-- Revoke-only / lifecycle-tracked rows: no DELETE for app traffic.
REVOKE DELETE ON
	agent_undo_log,
	github_webhook_events,
	billing_webhook_events,
	stream_webhook_events,
	scim_tokens
FROM huriro_app;

-- Instance-level catalogs: runtime reads only; mutations go through the
-- SECURITY DEFINER admin_* functions (ADR-0043).
REVOKE INSERT, UPDATE, DELETE ON
	ai_cloud_chat_models,
	embedding_models
FROM huriro_app;

-- ---------- 3. updated_at triggers for later-added tables ----------
DROP TRIGGER IF EXISTS trg_task_property_values_updated_at ON task_property_values;
CREATE TRIGGER trg_task_property_values_updated_at
	BEFORE UPDATE ON task_property_values
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_ai_embedding_backfill_items_updated_at ON ai_embedding_backfill_items;
CREATE TRIGGER trg_ai_embedding_backfill_items_updated_at
	BEFORE UPDATE ON ai_embedding_backfill_items
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_ai_workspace_embedding_state_updated_at ON ai_workspace_embedding_state;
CREATE TRIGGER trg_ai_workspace_embedding_state_updated_at
	BEFORE UPDATE ON ai_workspace_embedding_state
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 4. Tenant tables missing the cascading workspace FK (§8.1) ----------
DELETE FROM idempotency_keys ik
WHERE NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.id = ik.workspace_id);

ALTER TABLE idempotency_keys DROP CONSTRAINT IF EXISTS fk_idempotency_keys_workspace;
ALTER TABLE idempotency_keys
	ADD CONSTRAINT fk_idempotency_keys_workspace
	FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE;

ALTER TABLE role_permissions DROP CONSTRAINT IF EXISTS fk_role_permissions_workspace;
ALTER TABLE role_permissions
	ADD CONSTRAINT fk_role_permissions_workspace
	FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE;

-- ---------- 5. Pin pg_temp last on SECURITY DEFINER resolvers ----------
ALTER FUNCTION resolve_public_intake_form(text) SET search_path = public, pg_temp;
ALTER FUNCTION resolve_public_intake_receipt(text) SET search_path = public, pg_temp;
ALTER FUNCTION resolve_public_roadmap(text) SET search_path = public, pg_temp;
ALTER FUNCTION list_due_task_recurrences(timestamp with time zone, integer) SET search_path = public, pg_temp;
ALTER FUNCTION list_retryable_automation_runs(integer, uuid) SET search_path = public, pg_temp;
