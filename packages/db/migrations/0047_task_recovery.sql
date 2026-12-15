-- 0047_task_recovery.sql — Task trash recovery metadata + key aliases (Tasks & Projects v2, §3.5/§3.6).
--
-- Design invariants:
--   * `recovery_links` snapshots the graph edges touching a task at soft-delete
--     time so restore can rebuild them after `entity_links` rows were removed.
--     The snapshot is write-only metadata — never exposed through the API.
--   * `previous_identifiers` carries immutable task keys (ENG-12 style) from
--     before a cross-project move, so old links keep resolving. Project keys
--     themselves stay immutable — only the task's project changes.
--
-- Rollback note:
--   Disable restore/alias readers and writers at the application layer; keep
--   the metadata columns in place for forward recovery. To fully contract:
--     DROP INDEX IF EXISTS tasks_trash_page;
--     DROP INDEX IF EXISTS tasks_previous_identifiers;
--     ALTER TABLE tasks DROP COLUMN IF EXISTS recovery_links, DROP COLUMN IF EXISTS previous_identifiers;

ALTER TABLE tasks ADD COLUMN recovery_links jsonb;
ALTER TABLE tasks ADD COLUMN previous_identifiers text[] NOT NULL DEFAULT '{}';

CREATE INDEX tasks_trash_page ON tasks (workspace_id, deleted_at DESC, id DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX tasks_previous_identifiers ON tasks USING gin(previous_identifiers) WHERE deleted_at IS NULL;
