-- 0035_whiteboards_expand.sql — W1 Core whiteboards expand migration (whiteboard-plan §4.3).
--
-- Rollback note:
--   DROP INDEX IF EXISTS idx_doc_pages_ws_page_kind;
--   ALTER TABLE doc_pages DROP COLUMN IF EXISTS page_kind;
--   ALTER TABLE doc_versions DROP COLUMN IF EXISTS preview_svg;
--   DELETE FROM feature_flags WHERE key IN ('whiteboards', 'whiteboards_meetings', 'whiteboards_ai', 'whiteboards_import');

ALTER TABLE doc_pages
	ADD COLUMN IF NOT EXISTS page_kind text NOT NULL DEFAULT 'doc'
	CHECK (page_kind IN ('doc', 'whiteboard'));

CREATE INDEX IF NOT EXISTS idx_doc_pages_ws_page_kind
	ON doc_pages (workspace_id, page_kind)
	WHERE archived_at IS NULL;

ALTER TABLE doc_versions
	ADD COLUMN IF NOT EXISTS preview_svg text NULL
	CHECK (preview_svg IS NULL OR octet_length(preview_svg) <= 262144);

INSERT INTO feature_flags (key, description, enabled, rollout)
VALUES
	('whiteboards', 'Master flag for collaborative whiteboards in Docs', false, 0),
	('whiteboards_meetings', 'Whiteboard sharing and live collaboration in meetings and huddles', false, 0),
	('whiteboards_ai', 'AI diagramming, sticky clustering, and summarization on whiteboards', false, 0),
	('whiteboards_import', 'Excalidraw and Miro whiteboard importers', false, 0)
ON CONFLICT (key) DO NOTHING;
