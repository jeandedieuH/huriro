-- 0065_channel_canvas_kind_uniqueness.sql — Allow both an active Canvas (doc)
-- and an active Board (whiteboard) per chat channel/DM while keeping both strictly
-- scoped to chat via doc_pages.canvas_channel_id.
--
-- Expand-phase only.
-- Rollback note: drop idx_doc_pages_active_canvas_channel_kind and restore
-- idx_doc_pages_active_canvas_channel ON doc_pages (workspace_id, canvas_channel_id)
-- WHERE canvas_channel_id IS NOT NULL AND archived_at IS NULL.

-- Defensively backfill canvas_channel_id & private visibility on any channel-linked
-- whiteboard rows created prior to this migration.
UPDATE doc_pages dp
SET canvas_channel_id = cc.id,
	visibility = CASE WHEN cc.kind = 'public' THEN 'workspace' ELSE 'private' END
FROM chat_channels cc
WHERE cc.workspace_id = dp.workspace_id
	AND cc.whiteboard_page_id = dp.id
	AND dp.canvas_channel_id IS NULL;

-- Replace the channel-only active uniqueness index (0031) with a per-kind
-- uniqueness index so each channel/DM can hold at most one active doc canvas
-- AND at most one active whiteboard simultaneously.
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_pages_active_canvas_channel_kind
	ON doc_pages (workspace_id, canvas_channel_id, page_kind)
	WHERE canvas_channel_id IS NOT NULL AND archived_at IS NULL;

DROP INDEX IF EXISTS idx_doc_pages_active_canvas_channel;
