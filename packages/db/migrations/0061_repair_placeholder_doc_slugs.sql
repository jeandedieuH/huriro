-- 0061_repair_placeholder_doc_slugs.sql — Backfill human-readable slugs for
-- active document pages that were renamed from an auto-generated placeholder
-- (e.g. `untitled-514ece`, `untitled-board-d3de8e`, `doc-<ts>`) before rename
-- began regenerating placeholder slugs.
--
-- Idempotent data repair only: no schema changes, no new tables (inherits
-- existing `doc_pages` and `change_log` ENABLE+FORCE RLS).
-- Skips archived pages, channel canvases, and titles that still slugify to
-- empty/`untitled`. Emits `change_log` upsert rows so already-synced clients
-- receive repaired slugs on incremental pull.
--
-- Rollback note: old auto-generated placeholder slugs are not retained, so
-- reverting is not automatic; leaving the repaired unique slugs intact is safe
-- (published URLs use `doc_public_shares.public_slug`, which is unchanged).

DO $$
DECLARE
	r record;
	base_slug text;
	candidate text;
	i int;
	next_cursor bigint;
	dto_payload jsonb;
BEGIN
	FOR r IN
		SELECT id, workspace_id, created_by
		FROM doc_pages
		WHERE archived_at IS NULL
			AND canvas_channel_id IS NULL
			AND slug ~ '^(untitled(-(board|page|subpage))?(-([0-9a-f]{6,8}|[0-9]+))?|(doc|board|sub)-([0-9a-f]{6,8}|[0-9]{10,}))$'
		ORDER BY workspace_id, created_at, id
	LOOP
		SELECT btrim(left(btrim(regexp_replace(lower(title), '[^a-z0-9]+', '-', 'g'), '-'), 100), '-')
		INTO base_slug
		FROM doc_pages
		WHERE workspace_id = r.workspace_id AND id = r.id;

		IF base_slug IS NULL OR base_slug = '' OR base_slug = 'untitled' THEN
			CONTINUE;
		END IF;

		candidate := base_slug;
		IF EXISTS (
			SELECT 1 FROM doc_pages
			WHERE workspace_id = r.workspace_id AND slug = candidate AND id <> r.id
		) THEN
			candidate := NULL;
			FOR i IN 2..20 LOOP
				candidate := btrim(left(base_slug, 96), '-') || '-' || i::text;
				EXIT WHEN NOT EXISTS (
					SELECT 1 FROM doc_pages
					WHERE workspace_id = r.workspace_id AND slug = candidate AND id <> r.id
				);
				candidate := NULL;
			END LOOP;
			IF candidate IS NULL THEN
				candidate := btrim(left(base_slug, 90), '-') || '-' || left(r.id::text, 8);
			END IF;
		END IF;

		UPDATE doc_pages
		SET slug = candidate,
			version = version + 1
		WHERE workspace_id = r.workspace_id AND id = r.id AND slug <> candidate;

		IF NOT FOUND THEN
			CONTINUE;
		END IF;

		-- Ensure workspace_seq exists and emit an upsert row so connected sync
		-- clients pick up the repaired slug without requiring a full resync.
		INSERT INTO workspace_seq (workspace_id, last_cursor)
		VALUES (r.workspace_id, 0)
		ON CONFLICT (workspace_id) DO NOTHING;

		UPDATE workspace_seq
		SET last_cursor = last_cursor + 1
		WHERE workspace_id = r.workspace_id
		RETURNING last_cursor INTO next_cursor;

		SELECT jsonb_build_object(
			'id', dp.id,
			'workspaceId', dp.workspace_id,
			'parentId', dp.parent_id,
			'teamspaceId', dp.teamspace_id,
			'path', dp.path,
			'depth', dp.depth,
			'slug', dp.slug,
			'title', dp.title,
			'icon', dp.icon,
			'coverFileId', dp.cover_file_id,
			'coverGradient', dp.cover_gradient,
			'coverPositionY', dp.cover_position_y,
			'fontStyle', dp.font_style,
			'fullWidth', dp.full_width,
			'smallText', dp.small_text,
			'isLocked', dp.is_locked,
			'lockedBy', dp.locked_by,
			'lockedAt', dp.locked_at::text,
			'verificationStatus', dv.status,
			'verificationExpiresAt', dv.expires_at::text,
			'visibility', dp.visibility,
			'pageKind', dp.page_kind,
			'isTemplate', dp.is_template,
			'canvasChannelId', dp.canvas_channel_id,
			'isFavorite', EXISTS (
				SELECT 1 FROM doc_favorites df
				WHERE df.workspace_id = dp.workspace_id
					AND df.page_id = dp.id
					AND df.user_id = r.created_by
			),
			'position', dp.position,
			'createdBy', dp.created_by,
			'archivedAt', dp.archived_at::text,
			'createdAt', dp.created_at::text,
			'updatedAt', dp.updated_at::text,
			'version', dp.version,
			'byteSize', COALESCE(ds.byte_size, 0)
		)
		INTO dto_payload
		FROM doc_pages dp
		LEFT JOIN doc_state ds ON ds.workspace_id = dp.workspace_id AND ds.page_id = dp.id
		LEFT JOIN doc_verifications dv ON dv.workspace_id = dp.workspace_id AND dv.page_id = dp.id
		WHERE dp.workspace_id = r.workspace_id AND dp.id = r.id;

		INSERT INTO change_log (workspace_id, cursor, entity_type, entity_id, action, scope, payload, actor_id)
		SELECT
			r.workspace_id,
			next_cursor,
			'doc_page',
			r.id,
			'upsert',
			ARRAY['doc_page:' || r.id::text, 'visibility:' || (dto_payload ->> 'visibility')],
			dto_payload,
			r.created_by;
	END LOOP;
END $$;
