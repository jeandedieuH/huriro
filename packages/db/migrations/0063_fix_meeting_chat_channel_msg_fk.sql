-- 0063_fix_meeting_chat_channel_msg_fk.sql — fix composite SET NULL FK on meeting_chat_messages.
--
-- In 0062_meeting_chat_attachments.sql, fk_meeting_chat_messages_channel_msg was
-- declared with `ON DELETE SET NULL` without a column list. In PostgreSQL that
-- attempts to null *every* referencing column including the NOT NULL `workspace_id`,
-- causing deletes of mirrored `chat_messages` rows to fail with 23502 and failing
-- the db-hardening invariant test.
--
-- Re-declare the constraint with the Postgres 15+ column list so only the nullable
-- `channel_message_id` column is cleared when the referenced chat message is deleted.
--
-- Rollback note:
--   ALTER TABLE meeting_chat_messages
--     DROP CONSTRAINT IF EXISTS fk_meeting_chat_messages_channel_msg;
--   ALTER TABLE meeting_chat_messages
--     ADD CONSTRAINT fk_meeting_chat_messages_channel_msg
--     FOREIGN KEY (workspace_id, channel_message_id)
--     REFERENCES chat_messages (workspace_id, id)
--     ON DELETE SET NULL;
--   (Rolling back re-introduces the delete-failure bug on NOT NULL workspace_id.)

ALTER TABLE meeting_chat_messages
	DROP CONSTRAINT IF EXISTS fk_meeting_chat_messages_channel_msg;

ALTER TABLE meeting_chat_messages
	ADD CONSTRAINT fk_meeting_chat_messages_channel_msg
	FOREIGN KEY (workspace_id, channel_message_id)
	REFERENCES chat_messages (workspace_id, id)
	ON DELETE SET NULL (channel_message_id);
