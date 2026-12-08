-- 0038_channel_whiteboards.sql — W3 channel whiteboard linkage
--
-- Adds a separate whiteboard page link on chat_channels. The existing
-- doc_pages.canvas_channel_id reverse link remains the ACL delegation mechanism
-- for every channel-owned canvas/board, so channel membership — not Docs
-- teamspace ACLs — is the authority for private channel boards.
--
-- Expand-phase only.
-- Rollback note: drop fk_chat_channels_whiteboard_page and
-- idx_chat_channels_whiteboard_page, then remove chat_channels.whiteboard_page_id.

ALTER TABLE chat_channels ADD COLUMN IF NOT EXISTS whiteboard_page_id uuid;

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'fk_chat_channels_whiteboard_page'
	) THEN
		ALTER TABLE chat_channels
			ADD CONSTRAINT fk_chat_channels_whiteboard_page
			FOREIGN KEY (workspace_id, whiteboard_page_id)
			REFERENCES doc_pages (workspace_id, id) ON DELETE SET NULL (whiteboard_page_id);
	END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_channels_whiteboard_page
	ON chat_channels (workspace_id, whiteboard_page_id)
	WHERE whiteboard_page_id IS NOT NULL;
