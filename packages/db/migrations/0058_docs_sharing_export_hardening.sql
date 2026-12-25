-- 0058_docs_sharing_export_hardening.sql — Partial unique active slug index for
-- doc_public_shares and exclude channel canvases from public doc discovery.
--
-- Rollback note:
--   1. DROP INDEX IF EXISTS uq_doc_public_shares_active_slug;
--   2. Deduplicate any colliding revoked rows if needed, then re-add:
--      ALTER TABLE doc_public_shares
--        ADD CONSTRAINT doc_public_shares_workspace_id_public_slug_key
--        UNIQUE (workspace_id, public_slug);
--   3. CREATE INDEX idx_doc_public_shares_active
--        ON doc_public_shares (workspace_id, public_slug) WHERE revoked_at IS NULL;
--   4. DROP FUNCTION IF EXISTS resolve_public_doc_share(citext, text); then
--      re-apply resolve_public_doc_share from 0026_m9_docs_authoring_wiki.sql and
--      list_public_workspace_shares from 0034_docs_hardening.sql.

ALTER TABLE doc_public_shares
	DROP CONSTRAINT IF EXISTS doc_public_shares_workspace_id_public_slug_key;

DROP INDEX IF EXISTS idx_doc_public_shares_active;

-- Only active (non-revoked) public shares hold their slug so unpublishing
-- immediately releases it for reuse by another page.
CREATE UNIQUE INDEX IF NOT EXISTS uq_doc_public_shares_active_slug
	ON doc_public_shares (workspace_id, public_slug)
	WHERE revoked_at IS NULL;

-- Drop first because PostgreSQL rejects CREATE OR REPLACE FUNCTION when the
-- RETURNS TABLE column list changes (added `share_version int`).
DROP FUNCTION IF EXISTS resolve_public_doc_share(citext, text);

CREATE OR REPLACE FUNCTION resolve_public_doc_share(
	p_workspace_slug citext,
	p_public_slug text
)
RETURNS TABLE (
	share_id uuid,
	workspace_id uuid,
	workspace_slug citext,
	workspace_name text,
	page_id uuid,
	public_slug text,
	include_children boolean,
	allow_search_indexing boolean,
	password_hash text,
	expires_at timestamptz,
	share_version int
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT
		s.id AS share_id,
		s.workspace_id,
		w.slug AS workspace_slug,
		w.name AS workspace_name,
		s.page_id,
		s.public_slug,
		s.include_children,
		s.allow_search_indexing,
		s.password_hash,
		s.expires_at,
		s.version AS share_version
	FROM doc_public_shares s
	JOIN workspaces w ON w.id = s.workspace_id
	JOIN doc_pages dp ON dp.workspace_id = s.workspace_id AND dp.id = s.page_id
	WHERE w.slug = p_workspace_slug
		AND w.deleted_at IS NULL
		AND s.public_slug = p_public_slug
		AND s.revoked_at IS NULL
		AND (s.expires_at IS NULL OR s.expires_at > now())
		AND dp.archived_at IS NULL
		AND dp.canvas_channel_id IS NULL
	LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION list_public_workspace_shares(p_workspace_slug citext)
RETURNS TABLE (
	workspace_id uuid,
	workspace_name text,
	public_slug text,
	title text,
	updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT
		s.workspace_id,
		w.name AS workspace_name,
		s.public_slug,
		dp.title,
		dp.updated_at
	FROM doc_public_shares s
	JOIN workspaces w ON w.id = s.workspace_id
	JOIN doc_pages dp ON dp.workspace_id = s.workspace_id AND dp.id = s.page_id
	WHERE w.slug = p_workspace_slug
		AND w.deleted_at IS NULL
		AND s.revoked_at IS NULL
		AND s.password_hash IS NULL
		AND s.allow_search_indexing = true
		AND (s.expires_at IS NULL OR s.expires_at > now())
		AND dp.archived_at IS NULL
		AND dp.canvas_channel_id IS NULL
	ORDER BY dp.title ASC;
$$;

REVOKE ALL ON FUNCTION resolve_public_doc_share(citext, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION list_public_workspace_shares(citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_public_doc_share(citext, text) TO huriro_app;
GRANT EXECUTE ON FUNCTION list_public_workspace_shares(citext) TO huriro_app;
