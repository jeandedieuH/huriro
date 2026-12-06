-- 0034_docs_hardening.sql — Docs production-readiness hardening.
--
-- Rollback note: to roll back, re-apply the list_public_workspace_shares
-- function body from 0026_m9_docs_authoring_wiki.sql (without the
-- `s.allow_search_indexing = true` predicate) using CREATE OR REPLACE FUNCTION
-- and re-apply the same REVOKE/GRANT statements.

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
	ORDER BY dp.title ASC;
$$;

REVOKE ALL ON FUNCTION list_public_workspace_shares(citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_public_workspace_shares(citext) TO huriro_app;
