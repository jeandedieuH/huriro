-- 0039_whiteboard_live_sessions.sql — W4 meeting/facilitation whiteboards:
-- SQL-enforced vote secrecy, meeting entity edges, and meeting-guest read-only
-- collab tickets.
--
-- Expand-phase only. Rollback note:
--   DROP FUNCTION IF EXISTS whiteboard_vote_summary(uuid, uuid);
--   DROP FUNCTION IF EXISTS whiteboard_can_doc(uuid, uuid, uuid, text);
--   DROP FUNCTION IF EXISTS whiteboard_vote_results(uuid, uuid);
--   DROP TABLE IF EXISTS whiteboard_votes;
--   DROP TABLE IF EXISTS whiteboard_vote_sessions;
--   ALTER TABLE collab_tickets DROP COLUMN IF EXISTS meeting_guest_request_id;
--   ALTER TABLE collab_tickets ALTER COLUMN user_id SET NOT NULL;
--   restore the pre-W4 entity_links source/target CHECK constraint lists.

-- ---------- 1. Admit meetings to the unified entity graph ----------
ALTER TABLE entity_links DROP CONSTRAINT IF EXISTS entity_links_source_type_check;
ALTER TABLE entity_links
	ADD CONSTRAINT entity_links_source_type_check CHECK (source_type IN (
		'issue','doc_page','doc_database_row','chat_message','mail_conversation','contact_org','vcs_pr','meeting'
	));

ALTER TABLE entity_links DROP CONSTRAINT IF EXISTS entity_links_target_type_check;
ALTER TABLE entity_links
	ADD CONSTRAINT entity_links_target_type_check CHECK (target_type IN (
		'issue','doc_page','doc_database_row','chat_message','mail_conversation','contact_org','vcs_pr','meeting'
	));

-- ---------- 2. Meeting-guest read-only collab tickets ----------
ALTER TABLE collab_tickets
	ALTER COLUMN user_id DROP NOT NULL,
	ADD COLUMN IF NOT EXISTS meeting_guest_request_id uuid;

ALTER TABLE collab_tickets DROP CONSTRAINT IF EXISTS fk_collab_tickets_guest_request;
ALTER TABLE collab_tickets
	ADD CONSTRAINT fk_collab_tickets_guest_request
	FOREIGN KEY (workspace_id, meeting_guest_request_id)
	REFERENCES meeting_guest_requests (workspace_id, id)
	ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_collab_tickets_guest_request
	ON collab_tickets (workspace_id, meeting_guest_request_id)
	WHERE meeting_guest_request_id IS NOT NULL;

ALTER TABLE collab_tickets DROP CONSTRAINT IF EXISTS ck_collab_tickets_actor;
ALTER TABLE collab_tickets
	ADD CONSTRAINT ck_collab_tickets_actor CHECK (
		(user_id IS NOT NULL AND meeting_guest_request_id IS NULL)
		OR (user_id IS NULL AND meeting_guest_request_id IS NOT NULL)
	);

ALTER TABLE collab_tickets DROP CONSTRAINT IF EXISTS ck_collab_tickets_guest_read_only;
ALTER TABLE collab_tickets
	ADD CONSTRAINT ck_collab_tickets_guest_read_only CHECK (
		meeting_guest_request_id IS NULL OR permission = 'read'
	);

-- ---------- 3. Vote sessions ----------
CREATE TABLE whiteboard_vote_sessions (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	page_id uuid NOT NULL,
	title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
	votes_per_user int NOT NULL DEFAULT 3 CHECK (votes_per_user BETWEEN 1 AND 100),
	anonymous boolean NOT NULL DEFAULT true,
	status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'revealed', 'closed')),
	frame_element_id text CHECK (frame_element_id IS NULL OR char_length(frame_element_id) <= 128),
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	revealed_at timestamptz,
	closed_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	FOREIGN KEY (workspace_id, page_id) REFERENCES doc_pages (workspace_id, id) ON DELETE CASCADE,
	CHECK (revealed_at IS NULL OR status IN ('revealed', 'closed')),
	CHECK (closed_at IS NULL OR status = 'closed')
);

CREATE INDEX idx_whiteboard_vote_sessions_page
	ON whiteboard_vote_sessions (workspace_id, page_id, created_at DESC);
CREATE INDEX idx_whiteboard_vote_sessions_open
	ON whiteboard_vote_sessions (workspace_id, page_id)
	WHERE status = 'open';

CREATE TRIGGER trg_whiteboard_vote_sessions_updated_at
	BEFORE UPDATE ON whiteboard_vote_sessions
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE whiteboard_votes (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	session_id uuid NOT NULL,
	element_id text NOT NULL CHECK (char_length(element_id) BETWEEN 1 AND 128),
	voter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	ordinal int NOT NULL DEFAULT 1 CHECK (ordinal > 0),
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, session_id, voter_id, element_id, ordinal),
	FOREIGN KEY (workspace_id, session_id)
		REFERENCES whiteboard_vote_sessions (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_whiteboard_votes_session
	ON whiteboard_votes (workspace_id, session_id, created_at);
CREATE INDEX idx_whiteboard_votes_voter
	ON whiteboard_votes (workspace_id, session_id, voter_id);


-- W4 vote policies need a document-capability helper rather than the bare ACL
-- mirror: workspace-visible docs are implicitly accessible through role
-- permissions, while private/teamspace documents still rely on ACL/container access.
CREATE OR REPLACE FUNCTION whiteboard_can_doc(
	p_workspace_id uuid,
	p_page_id uuid,
	p_user_id uuid,
	p_action text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	WITH target AS (
		SELECT dp.visibility, dp.teamspace_id, ts.visibility AS teamspace_visibility
		FROM doc_pages dp
		LEFT JOIN teamspaces ts
			ON ts.workspace_id = dp.workspace_id
			AND ts.id = dp.teamspace_id
		WHERE dp.workspace_id = p_workspace_id
			AND dp.id = p_page_id
			AND dp.archived_at IS NULL
	), member_ok AS (
		SELECT EXISTS (
			SELECT 1
			FROM memberships m
			JOIN role_permissions rp
				ON rp.workspace_id = m.workspace_id
				AND rp.role_id = m.role_id
				AND rp.permission = p_action
			WHERE m.workspace_id = p_workspace_id
				AND m.user_id = p_user_id
				AND m.status = 'active'
		) AS allowed
	), container_member AS (
		SELECT tm.role
		FROM teamspace_members tm
		JOIN target t ON t.teamspace_id = tm.teamspace_id
		WHERE tm.workspace_id = p_workspace_id
			AND tm.user_id = p_user_id
		LIMIT 1
	), container_acl AS (
		SELECT CASE
			WHEN p_action = 'doc.read' THEN can_read(p_workspace_id, 'teamspace', (SELECT teamspace_id FROM target), p_user_id, 'read')
			WHEN p_action = 'doc.comment' THEN can_read(p_workspace_id, 'teamspace', (SELECT teamspace_id FROM target), p_user_id, 'comment')
			WHEN p_action = 'doc.write' THEN can_read(p_workspace_id, 'teamspace', (SELECT teamspace_id FROM target), p_user_id, 'write')
			ELSE false
		END AS allowed
	), access AS (
		SELECT
			(SELECT allowed FROM member_ok) AS member_allowed,
			(SELECT role FROM container_member) AS container_role,
			(SELECT allowed FROM container_acl) AS container_acl_allowed,
			can_read(
				p_workspace_id,
				'doc_page',
				p_page_id,
				p_user_id,
				CASE
					WHEN p_action = 'doc.read' THEN 'read'
					WHEN p_action = 'doc.comment' THEN 'comment'
					ELSE 'write'
				END
			) AS page_acl_allowed
	)
	SELECT p_workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
		AND EXISTS (SELECT 1 FROM target)
		AND (
			(SELECT page_acl_allowed FROM access)
			OR (
				(SELECT member_allowed FROM access)
				AND (SELECT visibility FROM target) = 'workspace'
				AND (
					(SELECT teamspace_id FROM target) IS NULL
					OR (
						(SELECT teamspace_visibility FROM target) = 'open'
						AND p_action = 'doc.read'
					)
					OR (SELECT container_acl_allowed FROM access)
					OR (
						(SELECT container_role FROM access) IN ('owner', 'member')
						AND p_action IN ('doc.comment', 'doc.write')
					)
					OR (
						(SELECT container_role FROM access) IN ('owner', 'member', 'viewer')
						AND p_action = 'doc.read'
					)
				)
			)
		)
$$;

REVOKE ALL ON FUNCTION whiteboard_can_doc(uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION whiteboard_can_doc(uuid, uuid, uuid, text) TO huriro_app;

-- ---------- 4. RLS: sessions follow doc ACLs; individual votes stay voter-only ----------
ALTER TABLE whiteboard_vote_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE whiteboard_vote_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY whiteboard_vote_sessions_access ON whiteboard_vote_sessions
	USING (
		workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
		AND whiteboard_can_doc(
			workspace_id,
			page_id,
			NULLIF(current_setting('app.user_id', true), '')::uuid,
			'doc.read'
		)
	)
	WITH CHECK (
		workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
		AND whiteboard_can_doc(
			workspace_id,
			page_id,
			NULLIF(current_setting('app.user_id', true), '')::uuid,
			'doc.write'
		)
	);

ALTER TABLE whiteboard_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE whiteboard_votes FORCE ROW LEVEL SECURITY;
CREATE POLICY whiteboard_votes_select_own ON whiteboard_votes
	FOR SELECT USING (
		workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
		AND voter_id = NULLIF(current_setting('app.user_id', true), '')::uuid
	);
CREATE POLICY whiteboard_votes_insert_own ON whiteboard_votes
	FOR INSERT WITH CHECK (
		workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
		AND voter_id = NULLIF(current_setting('app.user_id', true), '')::uuid
		AND EXISTS (
			SELECT 1
			FROM whiteboard_vote_sessions s
			WHERE s.workspace_id = whiteboard_votes.workspace_id
				AND s.id = whiteboard_votes.session_id
				AND s.status = 'open'
				AND whiteboard_can_doc(
					s.workspace_id,
					s.page_id,
					NULLIF(current_setting('app.user_id', true), '')::uuid,
					'doc.comment'
				)
		)
	);
CREATE POLICY whiteboard_votes_delete_own ON whiteboard_votes
	FOR DELETE USING (
		workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
		AND voter_id = NULLIF(current_setting('app.user_id', true), '')::uuid
	);

-- ---------- 5. Aggregate reveal function (the only cross-voter read path) ----------
CREATE OR REPLACE FUNCTION whiteboard_vote_results(
	p_workspace_id uuid,
	p_session_id uuid
)
RETURNS TABLE (
	element_id text,
	vote_count integer,
	voter_ids uuid[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	WITH allowed_session AS (
		SELECT s.id, s.page_id, s.anonymous
		FROM whiteboard_vote_sessions s
		WHERE s.workspace_id = p_workspace_id
			AND s.id = p_session_id
			AND p_workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
			AND s.revealed_at IS NOT NULL
			AND whiteboard_can_doc(
				p_workspace_id,
				s.page_id,
				NULLIF(current_setting('app.user_id', true), '')::uuid,
				'doc.read'
			)
	)
	SELECT
		v.element_id,
		count(*)::integer AS vote_count,
		CASE
			WHEN bool_or(s.anonymous) THEN NULL::uuid[]
			ELSE array_agg(v.voter_id ORDER BY v.created_at, v.id)
		END AS voter_ids
	FROM whiteboard_votes v
	JOIN allowed_session s ON s.id = v.session_id
	WHERE v.workspace_id = p_workspace_id
	GROUP BY v.element_id
$$;


CREATE OR REPLACE FUNCTION whiteboard_vote_summary(
	p_workspace_id uuid,
	p_session_id uuid
)
RETURNS TABLE (
	total_votes integer,
	voter_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT
		count(v.id)::integer AS total_votes,
		count(DISTINCT v.voter_id)::integer AS voter_count
	FROM whiteboard_votes v
	JOIN whiteboard_vote_sessions s
		ON s.workspace_id = v.workspace_id
		AND s.id = v.session_id
	WHERE v.workspace_id = p_workspace_id
		AND v.session_id = p_session_id
		AND p_workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
		AND s.revealed_at IS NOT NULL
		AND whiteboard_can_doc(
			p_workspace_id,
			s.page_id,
			NULLIF(current_setting('app.user_id', true), '')::uuid,
			'doc.read'
		)
$$;

REVOKE ALL ON FUNCTION whiteboard_vote_results(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION whiteboard_vote_summary(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION whiteboard_vote_results(uuid, uuid) TO huriro_app;
GRANT EXECUTE ON FUNCTION whiteboard_vote_summary(uuid, uuid) TO huriro_app;

-- ---------- 6. Grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON whiteboard_vote_sessions TO huriro_app;
GRANT SELECT, INSERT, DELETE ON whiteboard_votes TO huriro_app;
REVOKE UPDATE ON whiteboard_votes FROM huriro_app;
GRANT SELECT ON whiteboard_vote_sessions, whiteboard_votes TO huriro_maint;
