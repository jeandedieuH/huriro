-- 0031_channel_canvas.sql — Channel Canvas linkage & ACL delegation
--
-- Links doc_pages back to owning chat_channels via canvas_channel_id so
-- channel canvases are excluded from the Docs sidebar/sync tree, enforce
-- channel/DM membership dynamically, and never collide on UUIDv7 slug prefixes.
--
-- Expand-phase only.
--
-- Rollback note: drop idx_doc_pages_active_canvas_channel,
-- idx_chat_channels_canvas_page, idx_doc_pages_canvas_channel,
-- constraint fk_doc_pages_canvas_channel, and column doc_pages.canvas_channel_id.

ALTER TABLE doc_pages ADD COLUMN IF NOT EXISTS canvas_channel_id uuid;

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'fk_doc_pages_canvas_channel'
	) THEN
		ALTER TABLE doc_pages
			ADD CONSTRAINT fk_doc_pages_canvas_channel
			FOREIGN KEY (workspace_id, canvas_channel_id)
			REFERENCES chat_channels (workspace_id, id) ON DELETE SET NULL (canvas_channel_id);
	END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_doc_pages_canvas_channel
	ON doc_pages (workspace_id, canvas_channel_id)
	WHERE canvas_channel_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_channels_canvas_page
	ON chat_channels (workspace_id, canvas_page_id)
	WHERE canvas_page_id IS NOT NULL;

-- Backfill any pre-existing channel canvases and tighten private/DM visibility.
UPDATE doc_pages dp
SET canvas_channel_id = cc.id,
	visibility = CASE WHEN cc.kind = 'public' THEN 'workspace' ELSE 'private' END
FROM chat_channels cc
WHERE cc.workspace_id = dp.workspace_id
	AND cc.canvas_page_id = dp.id
	AND dp.canvas_channel_id IS NULL;

-- Guarantee at most one active (non-archived) canvas page per channel even under
-- concurrent creation attempts; historical archived canvases keep their rows.
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_pages_active_canvas_channel
	ON doc_pages (workspace_id, canvas_channel_id)
	WHERE canvas_channel_id IS NOT NULL AND archived_at IS NULL;
