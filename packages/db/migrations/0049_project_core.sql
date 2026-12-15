-- 0049_project_core.sql — Core project management (Tasks & Projects v2, T3.1–T3.5).
--
-- Expand-phase migration only: all new tables/columns are additive and old
-- readers ignore them. Same-project module edges are enforced with composite
-- foreign keys (workspace_id, project_id, task_id/module_id) so a module can
-- never include another project's task. Every tenant table gets ENABLE + FORCE
-- RLS and a tenant-isolation policy.
--
-- Rollback note:
--   Stop module/activity/collaboration writers, keep all expanded tables and
--   columns for forward recovery. Only after the supported-client window may a
--   later contract release:
--     DROP TABLE IF EXISTS task_comment_reactions, task_page_links, task_links,
--       task_file_links, task_subscribers, task_activity, task_modules,
--       project_module_members, project_modules, cycle_membership_history;
--     ALTER TABLE task_comments DROP COLUMN IF EXISTS parent_comment_id;
--     ALTER TABLE projects DROP COLUMN IF EXISTS intake_config;
--   Dropping the expanded tables discards memberships/history; never do that to
--   undo an application rollout.

-- ---------- 0. Same-project composite targets required by module edges ----------
ALTER TABLE tasks
	ADD CONSTRAINT uq_tasks_ws_proj_id UNIQUE (workspace_id, project_id, id);

ALTER TABLE task_comments
	ADD CONSTRAINT uq_task_comments_ws_task_id UNIQUE (workspace_id, task_id, id);

-- ---------- 1. Project intake configuration (T3.4) ----------
ALTER TABLE projects
	ADD COLUMN intake_config jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ---------- 2. Modules + members (T3.1) ----------
CREATE TABLE project_modules (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	status text NOT NULL DEFAULT 'backlog'
		CHECK (status IN ('backlog', 'planned', 'in_progress', 'paused', 'completed', 'cancelled')),
	lead_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
	start_date date,
	end_date date,
	archived_at timestamptz,
	links jsonb NOT NULL DEFAULT '[]'::jsonb,
	position text NOT NULL,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, id),
	CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_modules_project
	ON project_modules (workspace_id, project_id, archived_at, position COLLATE "C", id);

CREATE TRIGGER trg_project_modules_updated_at
	BEFORE UPDATE ON project_modules
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE project_module_members (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	module_id uuid NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, module_id, user_id),
	FOREIGN KEY (workspace_id, module_id)
		REFERENCES project_modules (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_module_members_user
	ON project_module_members (workspace_id, user_id, module_id);

CREATE TABLE task_modules (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	task_id uuid NOT NULL,
	module_id uuid NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, task_id, module_id),
	FOREIGN KEY (workspace_id, project_id, task_id)
		REFERENCES tasks (workspace_id, project_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, project_id, module_id)
		REFERENCES project_modules (workspace_id, project_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_modules_module
	ON task_modules (workspace_id, module_id, task_id);
CREATE INDEX idx_task_modules_project_module
	ON task_modules (workspace_id, project_id, module_id);

-- ---------- 3. Task activity stream (T3.3) ----------
CREATE TABLE task_activity (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	task_id uuid NOT NULL,
	actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent', 'system')),
	actor_id uuid,
	source text NOT NULL DEFAULT 'manual'
		CHECK (source IN ('manual', 'bulk', 'worker', 'automation', 'import', 'agent', 'api')),
	kind text NOT NULL,
	entity_type text,
	entity_id uuid,
	changes jsonb NOT NULL DEFAULT '{}'::jsonb,
	created_at timestamptz NOT NULL DEFAULT now(),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, task_id)
		REFERENCES tasks (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_activity_task
	ON task_activity (workspace_id, task_id, created_at DESC, id DESC);
CREATE INDEX idx_task_activity_project_time
	ON task_activity (workspace_id, project_id, created_at DESC, id DESC);

-- ---------- 4. Subscriptions + attachments + links + pages (T3.3) ----------
CREATE TABLE task_subscribers (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	task_id uuid NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	muted boolean NOT NULL DEFAULT false,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, task_id, user_id),
	FOREIGN KEY (workspace_id, task_id)
		REFERENCES tasks (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_subscribers_user
	ON task_subscribers (workspace_id, user_id, task_id);

CREATE TABLE task_file_links (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	task_id uuid NOT NULL,
	file_id uuid NOT NULL,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, task_id, file_id),
	FOREIGN KEY (workspace_id, task_id)
		REFERENCES tasks (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, file_id)
		REFERENCES files (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_file_links_task
	ON task_file_links (workspace_id, task_id, created_at, id);

CREATE TABLE task_links (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	task_id uuid NOT NULL,
	url text NOT NULL,
	title text NOT NULL DEFAULT '',
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	FOREIGN KEY (workspace_id, task_id)
		REFERENCES tasks (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_links_task
	ON task_links (workspace_id, task_id, created_at, id);

CREATE TABLE task_page_links (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	task_id uuid NOT NULL,
	page_id uuid NOT NULL,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, task_id, page_id),
	FOREIGN KEY (workspace_id, task_id)
		REFERENCES tasks (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, page_id)
		REFERENCES doc_pages (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_page_links_task
	ON task_page_links (workspace_id, task_id, created_at, id);

-- ---------- 5. Comment replies + reactions (T3.3) ----------
ALTER TABLE task_comments
	ADD COLUMN parent_comment_id uuid,
	ADD CONSTRAINT fk_task_comments_parent
		FOREIGN KEY (workspace_id, task_id, parent_comment_id)
		REFERENCES task_comments (workspace_id, task_id, id) ON DELETE CASCADE;
CREATE INDEX idx_task_comments_parent
	ON task_comments (workspace_id, task_id, parent_comment_id, created_at, id);

CREATE TABLE task_comment_reactions (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	comment_id uuid NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	emoji text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, comment_id, user_id, emoji),
	FOREIGN KEY (workspace_id, comment_id)
		REFERENCES task_comments (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_comment_reactions_comment
	ON task_comment_reactions (workspace_id, comment_id, created_at);

-- ---------- 6. Immutable cycle membership history (T3.5 / T2.6 follow-up) ----------
CREATE TABLE cycle_membership_history (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	cycle_id uuid NOT NULL,
	task_id uuid NOT NULL,
	action text NOT NULL CHECK (action IN ('added', 'removed')),
	source text NOT NULL DEFAULT 'manual',
	actor_id uuid,
	created_at timestamptz NOT NULL DEFAULT now(),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, cycle_id)
		REFERENCES cycles (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, task_id)
		REFERENCES tasks (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_cycle_membership_history_cycle
	ON cycle_membership_history (workspace_id, cycle_id, created_at DESC, id DESC);
CREATE INDEX idx_cycle_membership_history_project
	ON cycle_membership_history (workspace_id, project_id, created_at DESC, id DESC);

-- ---------- 7. RLS (ENABLE + FORCE + tenant isolation) ----------
ALTER TABLE project_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_modules FORCE ROW LEVEL SECURITY;
CREATE POLICY project_modules_tenant_isolation ON project_modules
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE project_module_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_module_members FORCE ROW LEVEL SECURITY;
CREATE POLICY project_module_members_tenant_isolation ON project_module_members
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE task_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_modules FORCE ROW LEVEL SECURITY;
CREATE POLICY task_modules_tenant_isolation ON task_modules
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE task_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_activity FORCE ROW LEVEL SECURITY;
CREATE POLICY task_activity_tenant_isolation ON task_activity
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE task_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_subscribers FORCE ROW LEVEL SECURITY;
CREATE POLICY task_subscribers_tenant_isolation ON task_subscribers
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE task_file_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_file_links FORCE ROW LEVEL SECURITY;
CREATE POLICY task_file_links_tenant_isolation ON task_file_links
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE task_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_links FORCE ROW LEVEL SECURITY;
CREATE POLICY task_links_tenant_isolation ON task_links
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE task_page_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_page_links FORCE ROW LEVEL SECURITY;
CREATE POLICY task_page_links_tenant_isolation ON task_page_links
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE task_comment_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_comment_reactions FORCE ROW LEVEL SECURITY;
CREATE POLICY task_comment_reactions_tenant_isolation ON task_comment_reactions
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

ALTER TABLE cycle_membership_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE cycle_membership_history FORCE ROW LEVEL SECURITY;
CREATE POLICY cycle_membership_history_tenant_isolation ON cycle_membership_history
	USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
	WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

-- ---------- 8. Grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON
	project_modules,
	project_module_members,
	task_modules,
	task_activity,
	task_subscribers,
	task_file_links,
	task_links,
	task_page_links,
	task_comment_reactions,
	cycle_membership_history
TO huriro_app;
