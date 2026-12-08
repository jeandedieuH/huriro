-- 0041_tasks_rename_issues_to_tasks.sql - domain realignment: "issue" -> "task"
--
-- The Tasks pillar calls its work items tasks everywhere (module name, routes,
-- DTOs, permission catalog). This migration aligns the physical schema and the
-- stored text values with that language; dictionaries and other modules were
-- already "tasks". GitHub's own numeric issue id is kept verbatim
-- (github_issue_number / github_issue_id) because it identifies a GitHub object.
--
-- Class: MUTATING (rename + data value rewrite). Expand->migrate->contract:
-- this is the "migrate" step for a coordinated single-release rename. All app
-- code in the same release already reads the new names; no old code path needs
-- the compatibility shims, so no transitional views are created.
--
-- Rollback note: rename tables/columns/constraints back (the dynamic blocks
-- below are deterministic: tasks->issues, task->issue), drop the re-added CHECK
-- constraints and restore the pre-0041 value lists, rename
-- validate_task_assignee() -> validate_issue_assignee(), and recreate
-- list_workspaces_with_snoozed_triage() against public.issues. Reverse the
-- UPDATE statements before re-adding the old CHECK constraint value lists.
-- Only safe if no rows use the new values yet.

BEGIN;

-- ---------- 1. Tables ----------
ALTER TABLE issues RENAME TO tasks;
ALTER TABLE issue_counters RENAME TO task_counters;
ALTER TABLE issue_labels RENAME TO task_labels;
ALTER TABLE issue_relations RENAME TO task_relations;
ALTER TABLE issue_comments RENAME TO task_comments;
ALTER TABLE issue_github_links RENAME TO task_github_links;

-- ---------- 2. Columns ----------
ALTER TABLE task_labels RENAME COLUMN issue_id TO task_id;
ALTER TABLE task_relations RENAME COLUMN source_issue_id TO source_task_id;
ALTER TABLE task_relations RENAME COLUMN target_issue_id TO target_task_id;
ALTER TABLE task_comments RENAME COLUMN issue_id TO task_id;
ALTER TABLE task_github_links RENAME COLUMN issue_id TO task_id;
ALTER TABLE agent_status_reports RENAME COLUMN issue_id TO task_id;
ALTER TABLE meetings RENAME COLUMN linked_issue_id TO linked_task_id;

ALTER TABLE cycle_daily_snapshots RENAME COLUMN total_issues TO total_tasks;
ALTER TABLE cycle_daily_snapshots RENAME COLUMN completed_issues TO completed_tasks;
ALTER TABLE cycle_daily_snapshots RENAME COLUMN started_issues TO started_tasks;
ALTER TABLE cycle_daily_snapshots RENAME COLUMN cancelled_issues TO cancelled_tasks;

ALTER TABLE project_updates RENAME COLUMN completed_issues TO completed_tasks;
ALTER TABLE project_updates RENAME COLUMN total_issues TO total_tasks;

-- ---------- 3. Text-value domains: drop gates before rewriting rows ----------
ALTER TABLE search_documents DROP CONSTRAINT IF EXISTS search_documents_entity_type_check;
ALTER TABLE entity_links DROP CONSTRAINT IF EXISTS entity_links_source_type_check;
ALTER TABLE entity_links DROP CONSTRAINT IF EXISTS entity_links_target_type_check;
ALTER TABLE chat_channel_bookmarks DROP CONSTRAINT IF EXISTS chat_channel_bookmarks_target_type_check;
ALTER TABLE import_mappings DROP CONSTRAINT IF EXISTS ck_import_mappings_remote_type;
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS ck_notifications_kind;
ALTER TABLE mail_conversation_events DROP CONSTRAINT IF EXISTS ck_mail_conversation_events_kind;

-- ---------- 4. Rewrite stored values ----------
UPDATE search_documents SET entity_type = 'task' WHERE entity_type = 'issue';
UPDATE chunk_embeddings SET entity_type = 'task' WHERE entity_type = 'issue';
UPDATE entity_links SET source_type = 'task' WHERE source_type = 'issue';
UPDATE entity_links SET target_type = 'task' WHERE target_type = 'issue';
UPDATE chat_channel_bookmarks SET target_type = 'task' WHERE target_type = 'issue';
UPDATE import_mappings SET remote_type = 'task' WHERE remote_type = 'issue';

UPDATE notifications SET kind = replace(kind, 'issue.', 'task.') WHERE kind LIKE 'issue.%';
UPDATE notifications
	SET kind = replace(kind, 'mail.linked_issue_', 'mail.linked_task_')
	WHERE kind LIKE 'mail.linked_issue_%';
UPDATE mail_conversation_events
	SET kind = replace(kind, 'linked_issue_', 'linked_task_')
	WHERE kind LIKE 'linked_issue_%';

UPDATE role_permissions
	SET permission = replace(permission, 'issue.', 'task.')
	WHERE permission LIKE 'issue.%';

UPDATE audit_log SET target_type = 'task' WHERE target_type = 'issue';
UPDATE audit_log SET action = replace(action, 'issue.', 'task.') WHERE action LIKE 'issue.%';
UPDATE change_log SET entity_type = 'task' WHERE entity_type = 'issue';
UPDATE notifications SET entity_type = 'task' WHERE entity_type = 'issue';
UPDATE agent_undo_log SET entity_type = 'task' WHERE entity_type = 'issue';

UPDATE outbox
	SET event_type = replace(event_type, 'tasks.issue', 'tasks.task')
	WHERE event_type LIKE 'tasks.issue%';
UPDATE outbox SET aggregate = 'task' WHERE aggregate = 'issue';

UPDATE automation_rules
	SET trigger_config = replace(trigger_config::text, 'tasks.issue', 'tasks.task')::jsonb
	WHERE trigger_config::text LIKE '%tasks.issue%';

UPDATE webhook_endpoints
	SET events = ARRAY(SELECT replace(e, 'tasks.issue', 'tasks.task') FROM unnest(events) e)
	WHERE EXISTS (SELECT 1 FROM unnest(events) e WHERE e LIKE 'tasks.issue%');

-- Action-string arrays (permission catalog values stored per principal/key).
UPDATE agent_principals
	SET scope_ceiling = ARRAY(SELECT replace(e, 'issue.', 'task.') FROM unnest(scope_ceiling) e)
	WHERE EXISTS (SELECT 1 FROM unnest(scope_ceiling) e WHERE e LIKE 'issue.%');
UPDATE agent_api_keys
	SET scopes = ARRAY(SELECT replace(e, 'issue.', 'task.') FROM unnest(scopes) e)
	WHERE EXISTS (SELECT 1 FROM unnest(scopes) e WHERE e LIKE 'issue.%');
UPDATE agent_approvals
	SET token_scopes = ARRAY(SELECT replace(e, 'issue.', 'task.') FROM unnest(token_scopes) e)
	WHERE EXISTS (SELECT 1 FROM unnest(token_scopes) e WHERE e LIKE 'issue.%');
UPDATE agent_tool_calls
	SET requested_scopes = ARRAY(SELECT replace(e, 'issue.', 'task.') FROM unnest(requested_scopes) e)
	WHERE EXISTS (SELECT 1 FROM unnest(requested_scopes) e WHERE e LIKE 'issue.%');
UPDATE agent_tool_calls
	SET effective_scopes = ARRAY(SELECT replace(e, 'issue.', 'task.') FROM unnest(effective_scopes) e)
	WHERE EXISTS (SELECT 1 FROM unnest(effective_scopes) e WHERE e LIKE 'issue.%');

-- ---------- 5. Re-add the widened text-value gates ----------
ALTER TABLE search_documents ADD CONSTRAINT search_documents_entity_type_check
	CHECK (entity_type IN ('task', 'project', 'comment', 'doc_page', 'message', 'mail_message'));

ALTER TABLE entity_links ADD CONSTRAINT entity_links_source_type_check
	CHECK (source_type IN (
		'task','doc_page','doc_database_row','chat_message','mail_conversation','contact_org','vcs_pr','meeting'
	));
ALTER TABLE entity_links ADD CONSTRAINT entity_links_target_type_check
	CHECK (target_type IN (
		'task','doc_page','doc_database_row','chat_message','mail_conversation','contact_org','vcs_pr','meeting'
	));

ALTER TABLE chat_channel_bookmarks ADD CONSTRAINT chat_channel_bookmarks_target_type_check
	CHECK (target_type IN ('task', 'saved_view', 'doc_page', 'mail_inbox', 'external_url'));

ALTER TABLE import_mappings ADD CONSTRAINT ck_import_mappings_remote_type
	CHECK (
		remote_type IN (
			'project',
			'task',
			'comment',
			'label',
			'cycle',
			'status',
			'doc_page',
			'channel',
			'message',
			'board',
			'item'
		)
	);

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
			'mail.sla_breached'
		)
	);

ALTER TABLE mail_conversation_events ADD CONSTRAINT ck_mail_conversation_events_kind
	CHECK (
		kind IN (
			'assigned',
			'unassigned',
			'status_changed',
			'merged',
			'linked',
			'unlinked',
			'snoozed',
			'note_added',
			'converted',
			'split',
			'forwarded',
			'tag_added',
			'tag_removed',
			'review_requested',
			'review_approved',
			'review_changes_requested',
			'follow_up_due',
			'sla_breached',
			'draft_created',
			'outbound_started',
			'forwarded_from',
			'split_out',
			'split_from',
			'follow_up_set',
			'macro_status',
			'bulk_triaged',
			'linked_task_completed',
			'linked_task_reopened'
		)
	);

-- ---------- 6. Functions ----------
ALTER FUNCTION validate_issue_assignee() RENAME TO validate_task_assignee;

CREATE OR REPLACE FUNCTION list_workspaces_with_snoozed_triage(due_by timestamptz)
RETURNS TABLE (workspace_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT DISTINCT t.workspace_id
	FROM public.tasks t
	WHERE t.triage_status = 'snoozed'
		AND t.triage_snoozed_until IS NOT NULL
		AND t.triage_snoozed_until <= due_by;
$$;
REVOKE ALL ON FUNCTION list_workspaces_with_snoozed_triage(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_workspaces_with_snoozed_triage(timestamptz) TO huriro_app;

-- ---------- 7. Rename residual constraints/indexes/triggers/policies ----------
DO $$
DECLARE
	r record;
BEGIN
	FOR r IN
		SELECT c.conname, c.conrelid::regclass::text AS tbl
		FROM pg_constraint c
		JOIN pg_class t ON t.oid = c.conrelid
		JOIN pg_namespace n ON n.oid = t.relnamespace
		WHERE n.nspname = 'public' AND c.conname ~* 'issue'
	LOOP
		EXECUTE format(
			'ALTER TABLE %s RENAME CONSTRAINT %I TO %I',
			r.tbl,
			r.conname,
			regexp_replace(regexp_replace(r.conname, 'issues', 'tasks', 'g'), 'issue', 'task', 'g')
		);
	END LOOP;
END
$$;

DO $$
DECLARE
	r record;
BEGIN
	FOR r IN
		SELECT c.relname
		FROM pg_class c
		JOIN pg_index i ON i.indexrelid = c.oid
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'public'
			AND c.relkind = 'i'
			AND c.relname ~* 'issue'
			AND NOT EXISTS (SELECT 1 FROM pg_constraint pc WHERE pc.conindid = c.oid)
	LOOP
		EXECUTE format(
			'ALTER INDEX %I RENAME TO %I',
			r.relname,
			regexp_replace(regexp_replace(r.relname, 'issues', 'tasks', 'g'), 'issue', 'task', 'g')
		);
	END LOOP;
END
$$;

DO $$
DECLARE
	r record;
BEGIN
	FOR r IN
		SELECT tg.tgname, c.relname AS tbl
		FROM pg_trigger tg
		JOIN pg_class c ON c.oid = tg.tgrelid
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'public' AND NOT tg.tgisinternal AND tg.tgname ~* 'issue'
	LOOP
		EXECUTE format(
			'ALTER TRIGGER %I ON %I RENAME TO %I',
			r.tgname,
			r.tbl,
			regexp_replace(regexp_replace(r.tgname, 'issues', 'tasks', 'g'), 'issue', 'task', 'g')
		);
	END LOOP;
END
$$;

DO $$
DECLARE
	r record;
BEGIN
	FOR r IN
		SELECT p.polname, c.relname AS tbl
		FROM pg_policy p
		JOIN pg_class c ON c.oid = p.polrelid
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'public' AND p.polname ~* 'issue'
	LOOP
		EXECUTE format(
			'ALTER POLICY %I ON %I RENAME TO %I',
			r.polname,
			r.tbl,
			regexp_replace(regexp_replace(r.polname, 'issues', 'tasks', 'g'), 'issue', 'task', 'g')
		);
	END LOOP;
END
$$;

COMMIT;
