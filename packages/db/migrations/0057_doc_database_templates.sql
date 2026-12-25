-- 0057_doc_database_templates.sql — workspace custom templates for structured doc databases.
--
-- Expand-phase only: adds a nullable-free boolean flag with default false and
-- a partial index matching `doc_pages.is_template`. Existing `doc_databases`
-- ENABLE + FORCE ROW LEVEL SECURITY policies remain unchanged.
--
-- Rollback note:
--   DROP INDEX IF EXISTS idx_doc_databases_templates;
--   ALTER TABLE doc_databases DROP COLUMN IF EXISTS is_template;

ALTER TABLE doc_databases
	ADD COLUMN IF NOT EXISTS is_template boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_doc_databases_templates
	ON doc_databases (workspace_id, title) WHERE is_template = true;
