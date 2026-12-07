-- 0036_whiteboard_comments.sql — W2 Pro tooling board comment anchor expand migration (whiteboard-plan §4.3).
--
-- Rollback note:
--   DROP INDEX IF EXISTS idx_doc_comments_board_element;
--   ALTER TABLE doc_comments DROP CONSTRAINT IF EXISTS chk_doc_comments_board_anchor;
--   ALTER TABLE doc_comments DROP COLUMN IF EXISTS board_y;
--   ALTER TABLE doc_comments DROP COLUMN IF EXISTS board_x;
--   ALTER TABLE doc_comments DROP COLUMN IF EXISTS board_element_id;
--   ALTER TABLE doc_comments DROP COLUMN IF EXISTS anchor_kind;

ALTER TABLE doc_comments
	ADD COLUMN IF NOT EXISTS anchor_kind text NOT NULL DEFAULT 'text'
	CHECK (anchor_kind IN ('text', 'board'));

ALTER TABLE doc_comments
	ADD COLUMN IF NOT EXISTS board_element_id text NULL;

ALTER TABLE doc_comments
	ADD COLUMN IF NOT EXISTS board_x double precision NULL;

ALTER TABLE doc_comments
	ADD COLUMN IF NOT EXISTS board_y double precision NULL;

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conname = 'chk_doc_comments_board_anchor'
	) THEN
		ALTER TABLE doc_comments
			ADD CONSTRAINT chk_doc_comments_board_anchor CHECK (
				(anchor_kind = 'text' AND board_element_id IS NULL AND board_x IS NULL AND board_y IS NULL)
				OR (anchor_kind = 'board' AND board_x IS NOT NULL AND board_y IS NOT NULL)
			);
	END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_doc_comments_board_element
	ON doc_comments (workspace_id, page_id, board_element_id)
	WHERE anchor_kind = 'board' AND deleted_at IS NULL;
