-- 0050_phase4_advanced.sql - Tasks & Projects v2 Phase 4 (T4.1-T4.8).
--
-- Expand-phase migration only: additive tables/columns and relaxed enum checks.
-- Every tenant table gets ENABLE + FORCE RLS, a tenant-isolation policy and
-- composite (workspace_id, id) targets for scoped references.
--
-- Rollback note:
--   Stop Phase 4 writers, keep all expanded tables/columns for forward recovery.
--   Only after the supported-client window may a later contract release:
--     DROP FUNCTION IF EXISTS resolve_public_intake_form(text),
--       resolve_public_intake_receipt(text), resolve_public_roadmap(text);
--     DROP TABLE IF EXISTS saved_reports, roadmap_publications, release_tasks,
--       project_releases, intake_sla_pauses, intake_request_sla,
--       intake_form_submissions, intake_forms, intake_sla_policies,
--       capacity_allocations, task_worklog_history, task_worklogs,
--       task_assignees, task_recurrence_exceptions, task_recurrence_occurrences,
--       task_recurrences, task_templates, project_templates,
--       task_property_values, project_type_properties, project_properties,
--       project_task_types;
--     ALTER TABLE tasks DROP COLUMN IF EXISTS type_id;
--     ALTER TABLE automation_rules DROP COLUMN IF EXISTS max_retries,
--       DROP COLUMN IF EXISTS retry_delay_seconds;
--     ALTER TABLE automation_runs DROP COLUMN IF EXISTS attempt,
--       DROP COLUMN IF EXISTS max_attempts, DROP COLUMN IF EXISTS next_retry_at;
--     ALTER TABLE import_jobs DROP COLUMN IF EXISTS manifest;
--   Never drop the expanded data to undo an application rollout.

-- ---------- 0. Expand import + automation checks/columns ----------
DO $$
DECLARE
	c_name text;
BEGIN
	FOR c_name IN
		SELECT con.conname
		FROM pg_constraint con
		JOIN pg_class rel ON rel.oid = con.conrelid
		JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
		WHERE nsp.nspname = 'public'
			AND rel.relname = 'import_jobs'
			AND con.contype = 'c'
			AND pg_get_constraintdef(con.oid) LIKE '%source%'
	LOOP
		EXECUTE format('ALTER TABLE public.import_jobs DROP CONSTRAINT %I', c_name);
	END LOOP;
	FOR c_name IN
		SELECT con.conname
		FROM pg_constraint con
		JOIN pg_class rel ON rel.oid = con.conrelid
		JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
		WHERE nsp.nspname = 'public'
			AND rel.relname = 'import_mappings'
			AND con.contype = 'c'
			AND (
				pg_get_constraintdef(con.oid) LIKE '%source%'
				OR pg_get_constraintdef(con.oid) LIKE '%remote_type%'
			)
	LOOP
		EXECUTE format('ALTER TABLE public.import_mappings DROP CONSTRAINT %I', c_name);
	END LOOP;
END
$$;

ALTER TABLE import_jobs
	ADD CONSTRAINT ck_import_jobs_source_v2 CHECK (
		source IN ('linear', 'github', 'notion', 'markdown', 'slack', 'jira', 'excalidraw', 'miro', 'plane', 'asana')
	),
	ADD COLUMN manifest jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE import_mappings
	ADD CONSTRAINT ck_import_mappings_source_v2 CHECK (
		source IN ('linear', 'github', 'notion', 'markdown', 'slack', 'jira', 'excalidraw', 'miro', 'plane', 'asana')
	),
	ADD CONSTRAINT ck_import_mappings_remote_type_v2 CHECK (
		remote_type IN (
			'project', 'task', 'comment', 'label', 'cycle', 'status', 'doc_page',
			'channel', 'message', 'board', 'item', 'module', 'relation'
		)
	);

ALTER TABLE automation_rules
	ADD COLUMN max_retries int NOT NULL DEFAULT 0 CHECK (max_retries BETWEEN 0 AND 10),
	ADD COLUMN retry_delay_seconds int NOT NULL DEFAULT 30 CHECK (retry_delay_seconds BETWEEN 0 AND 86400);

ALTER TABLE automation_runs
	ADD COLUMN attempt int NOT NULL DEFAULT 1 CHECK (attempt >= 1),
	ADD COLUMN max_attempts int NOT NULL DEFAULT 1 CHECK (max_attempts >= 1),
	ADD COLUMN next_retry_at timestamptz;

CREATE INDEX idx_automation_runs_retry_due
	ON automation_runs (workspace_id, next_retry_at)
	WHERE status = 'failed' AND next_retry_at IS NOT NULL;

-- ---------- 1. T4.1 Project task types + typed properties ----------
CREATE TABLE project_task_types (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	icon text,
	color text NOT NULL DEFAULT 'neutral',
	is_default boolean NOT NULL DEFAULT false,
	position text NOT NULL,
	archived_at timestamptz,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, id),
	UNIQUE (workspace_id, project_id, name),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX uq_project_task_types_default
	ON project_task_types (workspace_id, project_id) WHERE is_default;
CREATE INDEX idx_project_task_types_project
	ON project_task_types (workspace_id, project_id, archived_at, position, id);

CREATE TRIGGER trg_project_task_types_updated_at
	BEFORE UPDATE ON project_task_types
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE project_properties (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	type text NOT NULL CHECK (type IN (
		'text', 'number', 'date', 'checkbox', 'single_select', 'multi_select',
		'person', 'url', 'currency'
	)),
	options jsonb NOT NULL DEFAULT '[]'::jsonb,
	required boolean NOT NULL DEFAULT false,
	position text NOT NULL,
	archived_at timestamptz,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, id),
	UNIQUE (workspace_id, project_id, name),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_properties_project
	ON project_properties (workspace_id, project_id, archived_at, position, id);

CREATE TRIGGER trg_project_properties_updated_at
	BEFORE UPDATE ON project_properties
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE project_type_properties (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	type_id uuid NOT NULL,
	property_id uuid NOT NULL,
	required boolean NOT NULL DEFAULT false,
	position text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, type_id, property_id),
	FOREIGN KEY (workspace_id, project_id, type_id)
		REFERENCES project_task_types (workspace_id, project_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, project_id, property_id)
		REFERENCES project_properties (workspace_id, project_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_type_properties_property
	ON project_type_properties (workspace_id, project_id, property_id);

CREATE TABLE task_property_values (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	task_id uuid NOT NULL,
	property_id uuid NOT NULL,
	value jsonb NOT NULL,
	updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
	updated_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, task_id, property_id),
	FOREIGN KEY (workspace_id, project_id, task_id)
		REFERENCES tasks (workspace_id, project_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, project_id, property_id)
		REFERENCES project_properties (workspace_id, project_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_property_values_property
	ON task_property_values (workspace_id, project_id, property_id);

ALTER TABLE tasks ADD COLUMN type_id uuid;
ALTER TABLE tasks
	ADD CONSTRAINT fk_tasks_type
	FOREIGN KEY (workspace_id, project_id, type_id)
	REFERENCES project_task_types (workspace_id, project_id, id)
	ON DELETE SET NULL (type_id);

-- Seed the default "Task" type for existing projects and attach existing tasks.
INSERT INTO project_task_types (
	workspace_id, project_id, name, description, is_default, position, created_by
)
SELECT p.workspace_id, p.id, 'Task', '', true, 'a', p.created_by
FROM projects p
WHERE NOT EXISTS (
	SELECT 1 FROM project_task_types t
	WHERE t.workspace_id = p.workspace_id AND t.project_id = p.id AND t.is_default
);

UPDATE tasks i
SET type_id = t.id
FROM project_task_types t
WHERE t.workspace_id = i.workspace_id
	AND t.project_id = i.project_id
	AND t.is_default
	AND i.type_id IS NULL;

CREATE INDEX idx_tasks_type ON tasks (workspace_id, project_id, type_id);

-- ---------- 2. T4.2 Templates and recurrence ----------
CREATE TABLE project_templates (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	definition jsonb NOT NULL DEFAULT '{}'::jsonb,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, name)
);
CREATE TRIGGER trg_project_templates_updated_at
	BEFORE UPDATE ON project_templates
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE task_templates (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	definition jsonb NOT NULL DEFAULT '{}'::jsonb,
	archived_at timestamptz,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, id),
	UNIQUE (workspace_id, project_id, name),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_templates_project
	ON task_templates (workspace_id, project_id, archived_at, id);
CREATE TRIGGER trg_task_templates_updated_at
	BEFORE UPDATE ON task_templates
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE task_recurrences (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	name text NOT NULL,
	template_id uuid,
	definition jsonb NOT NULL DEFAULT '{}'::jsonb,
	rule jsonb NOT NULL DEFAULT '{}'::jsonb,
	timezone text NOT NULL DEFAULT 'UTC',
	anchor_date date NOT NULL,
	starts_at timestamptz NOT NULL,
	ends_at timestamptz,
	enabled boolean NOT NULL DEFAULT true,
	catch_up text NOT NULL DEFAULT 'latest' CHECK (catch_up IN ('latest', 'skip')),
	next_occurrence_at timestamptz,
	last_generated_at timestamptz,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, id),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, template_id)
		REFERENCES task_templates (workspace_id, id) ON DELETE SET NULL (template_id)
);
CREATE INDEX idx_task_recurrences_due
	ON task_recurrences (next_occurrence_at)
	WHERE enabled;
CREATE INDEX idx_task_recurrences_project
	ON task_recurrences (workspace_id, project_id, id);
CREATE TRIGGER trg_task_recurrences_updated_at
	BEFORE UPDATE ON task_recurrences
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE task_recurrence_occurrences (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	recurrence_id uuid NOT NULL,
	occurrence_at timestamptz NOT NULL,
	status text NOT NULL CHECK (status IN ('generated', 'skipped')),
	task_id uuid,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, recurrence_id, occurrence_at),
	FOREIGN KEY (workspace_id, project_id, recurrence_id)
		REFERENCES task_recurrences (workspace_id, project_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, task_id)
		REFERENCES tasks (workspace_id, id) ON DELETE SET NULL
);
CREATE INDEX idx_task_recurrence_occurrences_recurrence
	ON task_recurrence_occurrences (workspace_id, recurrence_id, occurrence_at DESC);

CREATE TABLE task_recurrence_exceptions (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	recurrence_id uuid NOT NULL,
	occurrence_at timestamptz NOT NULL,
	action text NOT NULL CHECK (action IN ('skip', 'reschedule')),
	reschedule_to timestamptz,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, recurrence_id, occurrence_at),
	FOREIGN KEY (workspace_id, project_id, recurrence_id)
		REFERENCES task_recurrences (workspace_id, project_id, id) ON DELETE CASCADE
);

-- ---------- 3. T4.3 Multiple assignees ----------
CREATE TABLE task_assignees (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	task_id uuid NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, task_id, user_id),
	FOREIGN KEY (workspace_id, project_id, task_id)
		REFERENCES tasks (workspace_id, project_id, id) ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE INDEX idx_task_assignees_user
	ON task_assignees (workspace_id, user_id, task_id);

-- ---------- 4. T4.4 Worklogs + capacity ----------
CREATE TABLE task_worklogs (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	task_id uuid NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	started_at timestamptz NOT NULL,
	ended_at timestamptz,
	duration_seconds int CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
	note text NOT NULL DEFAULT '',
	timezone text NOT NULL DEFAULT 'UTC',
	source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'timer')),
	deleted_at timestamptz,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	CHECK (ended_at IS NULL OR ended_at > started_at),
	FOREIGN KEY (workspace_id, project_id, task_id)
		REFERENCES tasks (workspace_id, project_id, id) ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE UNIQUE INDEX uq_task_worklogs_active_user
	ON task_worklogs (workspace_id, user_id) WHERE ended_at IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_task_worklogs_task
	ON task_worklogs (workspace_id, task_id, started_at DESC, id DESC);
CREATE INDEX idx_task_worklogs_user_range
	ON task_worklogs (workspace_id, user_id, started_at, ended_at);
CREATE TRIGGER trg_task_worklogs_updated_at
	BEFORE UPDATE ON task_worklogs
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE task_worklog_history (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	task_id uuid NOT NULL,
	worklog_id uuid NOT NULL,
	action text NOT NULL CHECK (action IN ('created', 'updated', 'deleted', 'started', 'stopped')),
	actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
	before jsonb,
	after jsonb,
	created_at timestamptz NOT NULL DEFAULT now(),
	FOREIGN KEY (workspace_id, worklog_id)
		REFERENCES task_worklogs (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_task_worklog_history_worklog
	ON task_worklog_history (workspace_id, worklog_id, created_at DESC, id DESC);

CREATE TABLE capacity_allocations (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	start_date date NOT NULL,
	end_date date NOT NULL,
	allocation_percent numeric(5, 2) NOT NULL CHECK (allocation_percent >= 0 AND allocation_percent <= 100),
	note text NOT NULL DEFAULT '',
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	CHECK (end_date >= start_date),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_capacity_allocations_project_user
	ON capacity_allocations (workspace_id, project_id, user_id, start_date, end_date);
CREATE TRIGGER trg_capacity_allocations_updated_at
	BEFORE UPDATE ON capacity_allocations
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 5. T4.5 External intake + SLAs ----------
CREATE TABLE intake_sla_policies (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid,
	name text NOT NULL,
	business_hours jsonb NOT NULL DEFAULT '{}'::jsonb,
	first_response_minutes int NOT NULL CHECK (first_response_minutes > 0),
	resolution_minutes int NOT NULL CHECK (resolution_minutes > 0),
	pause_on_snooze boolean NOT NULL DEFAULT true,
	escalation_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
	enabled boolean NOT NULL DEFAULT true,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE TRIGGER trg_intake_sla_policies_updated_at
	BEFORE UPDATE ON intake_sla_policies
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE intake_forms (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	fields jsonb NOT NULL DEFAULT '[]'::jsonb,
	token text NOT NULL UNIQUE,
	enabled boolean NOT NULL DEFAULT true,
	expires_at timestamptz,
	revoked_at timestamptz,
	submission_limit int CHECK (submission_limit IS NULL OR submission_limit > 0),
	submissions_count int NOT NULL DEFAULT 0,
	default_status_id uuid,
	default_assignee_id uuid REFERENCES users(id) ON DELETE SET NULL,
	default_label_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
	reviewer_user_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
	sla_policy_id uuid,
	mailbox_inbox_id uuid,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, id),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, sla_policy_id)
		REFERENCES intake_sla_policies (workspace_id, id) ON DELETE SET NULL (sla_policy_id),
	FOREIGN KEY (workspace_id, mailbox_inbox_id)
		REFERENCES mail_inboxes (workspace_id, id) ON DELETE SET NULL (mailbox_inbox_id)
);
CREATE INDEX idx_intake_forms_project
	ON intake_forms (workspace_id, project_id, id);
CREATE TRIGGER trg_intake_forms_updated_at
	BEFORE UPDATE ON intake_forms
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE intake_form_submissions (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	form_id uuid NOT NULL,
	task_id uuid NOT NULL,
	submission_key text,
	receipt_token text NOT NULL UNIQUE,
	fields jsonb NOT NULL DEFAULT '{}'::jsonb,
	submitter_email text,
	submitter_name text,
	customer_request_key text,
	source_detail text,
	submitted_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (workspace_id, id),
	FOREIGN KEY (workspace_id, project_id, form_id)
		REFERENCES intake_forms (workspace_id, project_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, task_id)
		REFERENCES tasks (workspace_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX uq_intake_form_submissions_key
	ON intake_form_submissions (workspace_id, form_id, submission_key)
	WHERE submission_key IS NOT NULL;
CREATE INDEX idx_intake_form_submissions_form
	ON intake_form_submissions (workspace_id, form_id, submitted_at DESC, id DESC);

CREATE TABLE intake_request_sla (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	task_id uuid NOT NULL,
	policy_id uuid,
	submitted_at timestamptz NOT NULL DEFAULT now(),
	first_response_at timestamptz,
	resolved_at timestamptz,
	escalated_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, task_id),
	FOREIGN KEY (workspace_id, project_id, task_id)
		REFERENCES tasks (workspace_id, project_id, id) ON UPDATE CASCADE ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, policy_id)
		REFERENCES intake_sla_policies (workspace_id, id) ON DELETE SET NULL (policy_id)
);
CREATE INDEX idx_intake_request_sla_project
	ON intake_request_sla (workspace_id, project_id, submitted_at DESC);
CREATE TRIGGER trg_intake_request_sla_updated_at
	BEFORE UPDATE ON intake_request_sla
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE intake_sla_pauses (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	task_id uuid NOT NULL,
	started_at timestamptz NOT NULL DEFAULT now(),
	ended_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	FOREIGN KEY (workspace_id, project_id, task_id)
		REFERENCES tasks (workspace_id, project_id, id) ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE INDEX idx_intake_sla_pauses_task
	ON intake_sla_pauses (workspace_id, task_id, started_at DESC);

-- ---------- 6. T4.6 Releases + public roadmap publishing ----------
CREATE TABLE project_releases (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	status text NOT NULL DEFAULT 'planned'
		CHECK (status IN ('planned', 'in_progress', 'frozen', 'released', 'cancelled')),
	owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
	start_date date,
	release_date date,
	frozen_at timestamptz,
	released_at timestamptz,
	changelog text NOT NULL DEFAULT '',
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, id),
	UNIQUE (workspace_id, project_id, name),
	CHECK (start_date IS NULL OR release_date IS NULL OR release_date >= start_date),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_releases_project
	ON project_releases (workspace_id, project_id, release_date NULLS LAST, id);
CREATE TRIGGER trg_project_releases_updated_at
	BEFORE UPDATE ON project_releases
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE release_tasks (
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	release_id uuid NOT NULL,
	task_id uuid NOT NULL,
	added_by uuid REFERENCES users(id) ON DELETE SET NULL,
	added_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (workspace_id, release_id, task_id),
	FOREIGN KEY (workspace_id, project_id, release_id)
		REFERENCES project_releases (workspace_id, project_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, project_id, task_id)
		REFERENCES tasks (workspace_id, project_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_release_tasks_task
	ON release_tasks (workspace_id, task_id, release_id);

CREATE TABLE roadmap_publications (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid NOT NULL,
	name text NOT NULL,
	target_type text NOT NULL CHECK (target_type IN ('releases', 'view')),
	release_id uuid,
	view_id uuid,
	token text NOT NULL UNIQUE,
	status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'revoked')),
	field_allowlist jsonb NOT NULL DEFAULT '[]'::jsonb,
	snapshot jsonb,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	published_at timestamptz,
	revoked_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, id),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, release_id)
		REFERENCES project_releases (workspace_id, id) ON DELETE CASCADE,
	FOREIGN KEY (workspace_id, view_id)
		REFERENCES saved_views (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_roadmap_publications_project
	ON roadmap_publications (workspace_id, project_id, id);
CREATE TRIGGER trg_roadmap_publications_updated_at
	BEFORE UPDATE ON roadmap_publications
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 7. T4.7 Saved reports ----------
CREATE TABLE saved_reports (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	project_id uuid,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	definition jsonb NOT NULL DEFAULT '{}'::jsonb,
	created_by uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	version int NOT NULL DEFAULT 1,
	UNIQUE (workspace_id, id),
	UNIQUE (workspace_id, project_id, name),
	FOREIGN KEY (workspace_id, project_id)
		REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_saved_reports_workspace
	ON saved_reports (workspace_id, project_id, id);
CREATE TRIGGER trg_saved_reports_updated_at
	BEFORE UPDATE ON saved_reports
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- 8. RLS (ENABLE + FORCE + tenant isolation) ----------
DO $$
DECLARE
	tbl text;
BEGIN
	FOREACH tbl IN ARRAY ARRAY[
		'project_task_types', 'project_properties', 'project_type_properties',
		'task_property_values', 'project_templates', 'task_templates',
		'task_recurrences', 'task_recurrence_occurrences',
		'task_recurrence_exceptions', 'task_assignees', 'task_worklogs',
		'task_worklog_history', 'capacity_allocations', 'intake_sla_policies',
		'intake_forms', 'intake_form_submissions', 'intake_request_sla',
		'intake_sla_pauses', 'project_releases', 'release_tasks',
		'roadmap_publications', 'saved_reports'
	]
	LOOP
		EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
		EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
		EXECUTE format(
			'CREATE POLICY %I ON public.%I USING (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid)',
			tbl || '_tenant_isolation',
			tbl
		);
	END LOOP;
END
$$;

-- ---------- 9. Grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON
	project_task_types,
	project_properties,
	project_type_properties,
	task_property_values,
	project_templates,
	task_templates,
	task_recurrences,
	task_recurrence_occurrences,
	task_recurrence_exceptions,
	task_assignees,
	task_worklogs,
	task_worklog_history,
	capacity_allocations,
	intake_sla_policies,
	intake_forms,
	intake_form_submissions,
	intake_request_sla,
	intake_sla_pauses,
	project_releases,
	release_tasks,
	roadmap_publications,
	saved_reports
TO huriro_app;

-- ---------- 10. Public token resolvers (SECURITY DEFINER, narrow projection) ----------
CREATE FUNCTION resolve_public_intake_form(p_token text)
RETURNS TABLE (
	form_id uuid,
	workspace_id uuid,
	project_id uuid,
	project_name text,
	name text,
	description text,
	fields jsonb,
	enabled boolean,
	expires_at timestamptz,
	revoked_at timestamptz,
	submission_limit int,
	submissions_count int,
	default_status_id uuid,
	default_assignee_id uuid,
	default_label_ids jsonb,
	reviewer_user_ids jsonb,
	sla_policy_id uuid,
	mailbox_inbox_id uuid,
	created_by uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
	SELECT
		f.id,
		f.workspace_id,
		f.project_id,
		p.name,
		f.name,
		f.description,
		f.fields,
		f.enabled,
		f.expires_at,
		f.revoked_at,
		f.submission_limit,
		f.submissions_count,
		f.default_status_id,
		f.default_assignee_id,
		f.default_label_ids,
		f.reviewer_user_ids,
		f.sla_policy_id,
		f.mailbox_inbox_id,
		f.created_by
	FROM intake_forms f
	JOIN projects p ON p.workspace_id = f.workspace_id AND p.id = f.project_id
	WHERE f.token = p_token
$$;
REVOKE ALL ON FUNCTION resolve_public_intake_form(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_public_intake_form(text) TO huriro_app;

CREATE FUNCTION resolve_public_intake_receipt(p_token text)
RETURNS TABLE (
	submission_id uuid,
	workspace_id uuid,
	project_id uuid,
	project_name text,
	submitted_at timestamptz,
	triage_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
	SELECT
		s.id,
		s.workspace_id,
		s.project_id,
		p.name,
		s.submitted_at,
		i.triage_status
	FROM intake_form_submissions s
	JOIN projects p ON p.workspace_id = s.workspace_id AND p.id = s.project_id
	JOIN tasks i ON i.workspace_id = s.workspace_id AND i.id = s.task_id
	WHERE s.receipt_token = p_token
$$;
REVOKE ALL ON FUNCTION resolve_public_intake_receipt(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_public_intake_receipt(text) TO huriro_app;

CREATE FUNCTION resolve_public_roadmap(p_token text)
RETURNS TABLE (
	publication_id uuid,
	workspace_id uuid,
	project_id uuid,
	status text,
	revoked_at timestamptz,
	snapshot jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
	SELECT
		r.id,
		r.workspace_id,
		r.project_id,
		r.status,
		r.revoked_at,
		r.snapshot
	FROM roadmap_publications r
	WHERE r.token = p_token
$$;
REVOKE ALL ON FUNCTION resolve_public_roadmap(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_public_roadmap(text) TO huriro_app;

CREATE FUNCTION list_due_task_recurrences(p_now timestamptz, p_limit int)
RETURNS TABLE (workspace_id uuid, recurrence_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
	SELECT r.workspace_id, r.id
	FROM task_recurrences r
	WHERE r.enabled
		AND r.next_occurrence_at IS NOT NULL
		AND r.next_occurrence_at <= p_now
	ORDER BY r.next_occurrence_at ASC, r.id ASC
	LIMIT GREATEST(1, LEAST(p_limit, 500))
$$;
REVOKE ALL ON FUNCTION list_due_task_recurrences(timestamptz, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_due_task_recurrences(timestamptz, int) TO huriro_app;

CREATE FUNCTION list_retryable_automation_runs(p_limit int, p_workspace uuid DEFAULT NULL)
RETURNS TABLE (workspace_id uuid, run_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
	SELECT r.workspace_id, r.id
	FROM automation_runs r
	WHERE r.status = 'failed'
		AND r.dry_run = false
		AND r.next_retry_at IS NOT NULL
		AND r.next_retry_at <= now()
		AND r.attempt < r.max_attempts
		AND (p_workspace IS NULL OR r.workspace_id = p_workspace)
	ORDER BY r.next_retry_at ASC, r.id ASC
	LIMIT GREATEST(1, LEAST(p_limit, 100))
$$;
REVOKE ALL ON FUNCTION list_retryable_automation_runs(int, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_retryable_automation_runs(int, uuid) TO huriro_app;
