-- 0048_project_first_beta.sql — Project-first beta (Tasks & Projects v2, T2.1–T2.7).
--
-- Expand-phase migration only. Everything is additive or relaxes a constraint
-- in a way older readers tolerate (cycles dates become nullable; clients that
-- require both dates ignore drafts by the new `is_draft` column).
--
-- Rollback note:
--   Keep the added columns/tables in place for forward recovery. To contract
--   after the supported client window has passed:
--     DROP TABLE IF EXISTS project_page_links, project_label_links,
--       saved_view_favorites, project_favorites;
--     ALTER TABLE cycles DROP COLUMN IF EXISTS is_draft;
--       (restore NOT NULL on starts_at/ends_at only after deleting drafts)
--     ALTER TABLE projects DROP COLUMN IF EXISTS features_version,
--       DROP COLUMN IF EXISTS features, DROP COLUMN IF EXISTS labels_restricted,
--       DROP COLUMN IF EXISTS estimate_preset, DROP COLUMN IF EXISTS goal,
--       DROP COLUMN IF EXISTS timezone, DROP COLUMN IF EXISTS cover,
--       DROP COLUMN IF EXISTS icon, DROP COLUMN IF EXISTS lead_user_id;

-- ---------- 1. Project metadata + versioned feature preferences ----------
ALTER TABLE projects
	ADD COLUMN lead_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
	ADD COLUMN icon text,
	ADD COLUMN cover text,
	ADD COLUMN timezone text,
	ADD COLUMN goal text NOT NULL DEFAULT '',
	ADD COLUMN estimate_preset text NOT NULL DEFAULT 'numeric'
		CHECK (estimate_preset IN ('none', 'numeric', 'points')),
	ADD COLUMN labels_restricted boolean NOT NULL DEFAULT false,
	ADD COLUMN features jsonb NOT NULL DEFAULT '{}'::jsonb,
	ADD COLUMN features_version int NOT NULL DEFAULT 1;

-- Backfill existing projects from current flags and existing planning data:
-- core surfaces on; cycles/intake mirror current switches; milestones/updates
-- stay reachable when rows already exist; modules remain opt-in (not shipped).
UPDATE projects p
SET features = jsonb_build_object(
	'overview', true,
	'tasks', true,
	'views', true,
	'pages', true,
	'cycles', p.cycle_enabled,
	'modules', false,
	'milestones', EXISTS (
		SELECT 1 FROM project_milestones m
		WHERE m.workspace_id = p.workspace_id AND m.project_id = p.id
	),
	'intake', p.triage_enabled,
	'updates', EXISTS (
		SELECT 1 FROM project_updates u
		WHERE u.workspace_id = p.workspace_id AND u.project_id = p.id
	)
);

-- ---------- 2. Undated draft cycles (T2.6) ----------
ALTER TABLE cycles ALTER COLUMN starts_at DROP NOT NULL;
ALTER TABLE cycles ALTER COLUMN ends_at DROP NOT NULL;
ALTER TABLE cycles ADD COLUMN is_draft boolean NOT NULL DEFAULT false;

-- ---------- 3. Per-user favorites + project label availability + project pages ----------
CREATE TABLE project_favorites (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, project_id, user_id),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_favorites_user
	ON project_favorites (workspace_id, user_id, created_at DESC);

CREATE TABLE saved_view_favorites (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	view_id uuid NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, view_id, user_id),
	FOREIGN KEY (workspace_id, view_id)
		REFERENCES saved_views (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_saved_view_favorites_user
	ON saved_view_favorites (workspace_id, user_id, created_at DESC);

CREATE TABLE project_label_links (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	label_id uuid NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, project_id, label_id),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, label_id)
		REFERENCES labels (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_label_links_project
	ON project_label_links (workspace_id, project_id, label_id);

CREATE TABLE project_page_links (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	page_id uuid NOT NULL,
	pinned boolean NOT NULL DEFAULT false,
	position text COLLATE "C" NOT NULL,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, project_id, page_id),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, page_id)
		REFERENCES doc_pages (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_page_links_project
	ON project_page_links (workspace_id, project_id, position COLLATE "C", id);

-- ---------- 4. RLS (ENABLE + FORCE + tenant isolation policy) ----------
ALTER TABLE project_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_favorites FORCE ROW LEVEL SECURITY;
CREATE POLICY project_favorites_tenant_isolation ON project_favorites
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE saved_view_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_view_favorites FORCE ROW LEVEL SECURITY;
CREATE POLICY saved_view_favorites_tenant_isolation ON saved_view_favorites
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE project_label_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_label_links FORCE ROW LEVEL SECURITY;
CREATE POLICY project_label_links_tenant_isolation ON project_label_links
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE project_page_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_page_links FORCE ROW LEVEL SECURITY;
CREATE POLICY project_page_links_tenant_isolation ON project_page_links
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

-- ---------- 5. Grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON
	project_favorites,
	saved_view_favorites,
	project_label_links,
	project_page_links
TO huriro_app;
