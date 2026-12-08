-- 0040_whiteboard_imports.sql — W5 whiteboard importers (`excalidraw`, `miro`)
-- and remote_type (`board`, `item`) expansion.
--
-- Expand-phase only. Rollback note:
--   ALTER TABLE import_jobs DROP CONSTRAINT IF EXISTS ck_import_jobs_source;
--   ALTER TABLE import_jobs ADD CONSTRAINT ck_import_jobs_source
--     CHECK (source IN ('linear', 'github', 'notion', 'markdown', 'slack', 'jira'));
--   ALTER TABLE import_mappings DROP CONSTRAINT IF EXISTS ck_import_mappings_source;
--   ALTER TABLE import_mappings ADD CONSTRAINT ck_import_mappings_source
--     CHECK (source IN ('linear', 'github', 'notion', 'markdown', 'slack', 'jira'));
--   ALTER TABLE import_mappings DROP CONSTRAINT IF EXISTS ck_import_mappings_remote_type;
--   ALTER TABLE import_mappings ADD CONSTRAINT ck_import_mappings_remote_type
--     CHECK (remote_type IN ('project', 'issue', 'comment', 'label', 'cycle', 'status', 'doc_page', 'channel', 'message'));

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

ALTER TABLE import_jobs ADD CONSTRAINT ck_import_jobs_source
	CHECK (source IN ('linear', 'github', 'notion', 'markdown', 'slack', 'jira', 'excalidraw', 'miro'));

ALTER TABLE import_mappings ADD CONSTRAINT ck_import_mappings_source
	CHECK (source IN ('linear', 'github', 'notion', 'markdown', 'slack', 'jira', 'excalidraw', 'miro'));

ALTER TABLE import_mappings ADD CONSTRAINT ck_import_mappings_remote_type
	CHECK (
		remote_type IN (
			'project',
			'issue',
			'comment',
			'label',
			'cycle',
			'status',
			'doc_page',
			'channel',
			'message',
			'board',
			'item'
		)
	);

INSERT INTO feature_flags (key, description, enabled, rollout)
VALUES
	('whiteboards_ai', 'AI diagramming, sticky clustering, and summarization on whiteboards', false, 0),
	('whiteboards_meetings', 'Whiteboard sharing and live collaboration in meetings and huddles', false, 0),
	('whiteboards_import', 'Excalidraw and Miro whiteboard importers', false, 0)
ON CONFLICT (key) DO NOTHING;
