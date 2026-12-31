-- 0062_meeting_chat_attachments.sql — Meeting chat file attachments & workspace channel/thread sync.
--
-- Expand-only migration:
--  - Adds nullable `sender_user_id` and `channel_message_id` columns on `meeting_chat_messages`
--    so in-meeting messages sent by workspace members record their author and mirrored
--    workspace channel/DM/thread message id.
--  - Adds tenant table `meeting_chat_message_attachments` (ENABLE+FORCE RLS, tenant_isolation)
--    referencing `meeting_chat_messages(workspace_id, id)` and `files(workspace_id, id)`.
--
-- Rollback note:
--   DROP TABLE IF EXISTS meeting_chat_message_attachments;
--   ALTER TABLE meeting_chat_messages
--     DROP CONSTRAINT IF EXISTS fk_meeting_chat_messages_channel_msg,
--     DROP COLUMN IF EXISTS channel_message_id,
--     DROP COLUMN IF EXISTS sender_user_id;

ALTER TABLE meeting_chat_messages
	ADD COLUMN IF NOT EXISTS sender_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
	ADD COLUMN IF NOT EXISTS channel_message_id uuid;

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conname = 'fk_meeting_chat_messages_channel_msg'
	) THEN
		ALTER TABLE meeting_chat_messages
			ADD CONSTRAINT fk_meeting_chat_messages_channel_msg
			FOREIGN KEY (workspace_id, channel_message_id)
			REFERENCES chat_messages (workspace_id, id)
			ON DELETE SET NULL;
	END IF;
END $$;

CREATE TABLE IF NOT EXISTS meeting_chat_message_attachments (
	workspace_id            uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	meeting_chat_message_id uuid NOT NULL,
	file_id                 uuid NOT NULL,
	position                integer NOT NULL DEFAULT 0,
	created_at              timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, meeting_chat_message_id, file_id),
	FOREIGN KEY (workspace_id, meeting_chat_message_id)
		REFERENCES meeting_chat_messages (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, file_id)
		REFERENCES files (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_meeting_chat_msg_attachments_msg
	ON meeting_chat_message_attachments (workspace_id, meeting_chat_message_id, position ASC);

ALTER TABLE meeting_chat_message_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_chat_message_attachments FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS meeting_chat_message_attachments_tenant_isolation
	ON meeting_chat_message_attachments;
CREATE POLICY meeting_chat_message_attachments_tenant_isolation
	ON meeting_chat_message_attachments
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON meeting_chat_message_attachments TO huriro_app;
GRANT SELECT ON meeting_chat_message_attachments TO huriro_maint;
