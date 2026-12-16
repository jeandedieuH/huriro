-- 0051_cloud_ai_management.sql — Cloud AI model catalog, embedding registry,
-- runtime knobs, usage analytics & embedding backfill state (ADR-0043).
--
-- Design invariants:
--   * All reads/mutations from apps/admin go through narrow SECURITY DEFINER
--     admin_* functions guarded by admin_assert_role (ADR-0041).
--   * Strictly metadata-only: ai_runs prompt_trace / ai_cache content is never
--     selected by any admin_* function.
--   * Cloud runtime reads (gateway config, embedding pipeline) run as huriro_app
--     against instance-level tables granted SELECT only.
--
-- Rollback note:
--   DROP FUNCTION IF EXISTS
--     ai_embedding_model_has_index(text, integer),
--     admin_list_ai_models(),
--     admin_update_ai_chat_model(text, text, text, text, integer, boolean),
--     admin_create_ai_embedding_model(text, text, integer),
--     admin_update_ai_embedding_model(text, text, integer),
--     admin_delete_ai_embedding_model(text),
--     admin_activate_ai_embedding_model(text),
--     admin_get_ai_settings(),
--     admin_set_ai_setting(text, jsonb),
--     admin_ai_usage_summary(timestamptz, uuid, text, text, text, text, uuid),
--     admin_list_ai_runs(timestamptz, uuid, text, text, text, text, uuid, integer, integer),
--     admin_get_workspace_ai_usage(uuid);
--   DROP TABLE IF EXISTS ai_embedding_backfill_items, ai_embedding_switches,
--     ai_workspace_embedding_state, ai_cloud_chat_models;
--   DROP INDEX IF EXISTS uq_embedding_models_single_active;
--   ALTER TABLE embedding_models
--     DROP COLUMN IF EXISTS updated_by,
--     DROP COLUMN IF EXISTS updated_at;
--   (Restore the pre-0051 two-active embedding_models seed state if needed;
--    instance_settings rows ai_kill_switch / ai_default_model_tier /
--    ai_cost_multiplier / ai_embedding_monthly_char_cap may be deleted.)

-- ---------- 1. Cloud Chat Model Catalog (3 fixed tier slots) ----------
CREATE TABLE ai_cloud_chat_models (
	tier                             text PRIMARY KEY CHECK (tier IN ('fast', 'balanced', 'deep')),
	gateway_model_id                 text NOT NULL
		CHECK (char_length(gateway_model_id) BETWEEN 3 AND 200 AND gateway_model_id ~ '^[^[:space:]/]+/[^[:space:]]+$'),
	label                            text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
	description                      text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
	estimated_usd_micros_per_1k_chars integer NOT NULL CHECK (estimated_usd_micros_per_1k_chars > 0),
	is_active                        boolean NOT NULL DEFAULT true,
	updated_by                       uuid REFERENCES users(id) ON DELETE SET NULL,
	updated_at                       timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_ai_cloud_chat_models_updated_at
	BEFORE UPDATE ON ai_cloud_chat_models
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO ai_cloud_chat_models
	(tier, gateway_model_id, label, description, estimated_usd_micros_per_1k_chars, is_active)
VALUES
	('fast', 'google/gemini-2.5-flash', 'Fast',
		'Low-latency everyday summaries, triage, and quick edits.', 400, true),
	('balanced', 'anthropic/claude-sonnet-4.5', 'Balanced',
		'Best mix of reasoning quality and credit efficiency.', 2500, true),
	('deep', 'anthropic/claude-opus-4.5', 'Deep',
		'Complex multi-step synthesis, specs, and deep analysis.', 8000, true)
ON CONFLICT (tier) DO NOTHING;

REVOKE ALL ON ai_cloud_chat_models FROM PUBLIC;
GRANT SELECT ON ai_cloud_chat_models TO huriro_app;

-- ---------- 2. Embedding Registry: lifecycle columns + single active ----------
ALTER TABLE embedding_models
	ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
	ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS trg_embedding_models_updated_at ON embedding_models;
CREATE TRIGGER trg_embedding_models_updated_at
	BEFORE UPDATE ON embedding_models
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Normalize the seeded two-active state: Cloud default stays the OpenAI model.
UPDATE embedding_models
SET is_active = (id = 'openai/text-embedding-3-small');

CREATE UNIQUE INDEX IF NOT EXISTS uq_embedding_models_single_active
	ON embedding_models ((is_active)) WHERE is_active;

-- ---------- 3. Embedding Backfill State (instance-level plumbing) ----------
CREATE TABLE ai_embedding_switches (
	id            uuid PRIMARY KEY DEFAULT uuidv7(),
	from_model_id text NOT NULL,
	to_model_id   text NOT NULL REFERENCES embedding_models(id),
	status        text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'superseded', 'complete')),
	created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at    timestamptz NOT NULL DEFAULT now(),
	superseded_at timestamptz,
	completed_at  timestamptz
);

CREATE INDEX idx_ai_embedding_switches_created ON ai_embedding_switches (created_at DESC);

CREATE TABLE ai_embedding_backfill_items (
	switch_id      uuid NOT NULL REFERENCES ai_embedding_switches(id) ON DELETE CASCADE,
	workspace_id   uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	from_model_id  text NOT NULL,
	to_model_id    text NOT NULL,
	status         text NOT NULL DEFAULT 'pending'
		CHECK (status IN ('pending', 'in_progress', 'complete', 'failed', 'cancelled')),
	attempts       integer NOT NULL DEFAULT 0,
	last_error     text,
	next_attempt_at timestamptz NOT NULL DEFAULT now(),
	created_at     timestamptz NOT NULL DEFAULT now(),
	updated_at     timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (switch_id, workspace_id)
);

CREATE INDEX idx_ai_embedding_backfill_due
	ON ai_embedding_backfill_items (next_attempt_at)
	WHERE status = 'pending';

-- Per-workspace pending search-model override. Row present => semantic search
-- keeps reading that model until the workspace's backfill cuts over (row deleted).
CREATE TABLE ai_workspace_embedding_state (
	workspace_id    uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
	search_model_id text NOT NULL REFERENCES embedding_models(id),
	updated_at      timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON ai_embedding_switches, ai_embedding_backfill_items, ai_workspace_embedding_state FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON
	ai_embedding_switches,
	ai_embedding_backfill_items,
	ai_workspace_embedding_state
TO huriro_app;

-- ---------- 4. Admin Helpers ----------
CREATE OR REPLACE FUNCTION ai_embedding_model_has_index(p_model_id text, p_dimensions integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT EXISTS (
		SELECT 1
		FROM pg_indexes
		WHERE schemaname = 'public'
			AND tablename = 'chunk_embeddings'
			AND indexdef ILIKE '%USING hnsw%'
			AND indexdef LIKE '%halfvec(' || p_dimensions::text || ')%'
			AND indexdef LIKE '%model_id = ''' || replace(p_model_id, '''', '''''') || '''%'
	);
$$;

CREATE OR REPLACE FUNCTION admin_list_ai_models()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_result jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	SELECT jsonb_build_object(
		'chatModels', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'tier', m.tier,
				'gatewayModelId', m.gateway_model_id,
				'label', m.label,
				'description', m.description,
				'estimatedUsdMicrosPer1kChars', m.estimated_usd_micros_per_1k_chars,
				'active', m.is_active,
				'updatedBy', m.updated_by,
				'updatedAt', m.updated_at
			) ORDER BY CASE m.tier WHEN 'fast' THEN 1 WHEN 'balanced' THEN 2 ELSE 3 END)
			FROM public.ai_cloud_chat_models m
		), '[]'::jsonb),
		'embeddingModels', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'id', em.id,
				'provider', em.provider,
				'dimensions', em.dimensions,
				'isActive', em.is_active,
				'chunkCount', (SELECT count(*)::bigint FROM public.chunk_embeddings ce WHERE ce.model_id = em.id),
				'hasHnswIndex', public.ai_embedding_model_has_index(em.id, em.dimensions),
				'updatedBy', em.updated_by,
				'updatedAt', em.updated_at
			) ORDER BY em.is_active DESC, em.id ASC)
			FROM public.embedding_models em
		), '[]'::jsonb),
		'activeEmbeddingModelId', (
			SELECT em.id FROM public.embedding_models em WHERE em.is_active LIMIT 1
		),
		'embeddingSwitch', (
			SELECT jsonb_build_object(
				'id', s.id,
				'fromModelId', s.from_model_id,
				'toModelId', s.to_model_id,
				'status', s.status,
				'createdAt', s.created_at,
				'supersededAt', s.superseded_at,
				'completedAt', s.completed_at,
				'counts', (
					SELECT jsonb_build_object(
						'pending', count(*) FILTER (WHERE i.status = 'pending')::int,
						'inProgress', count(*) FILTER (WHERE i.status = 'in_progress')::int,
						'complete', count(*) FILTER (WHERE i.status = 'complete')::int,
						'failed', count(*) FILTER (WHERE i.status = 'failed')::int,
						'cancelled', count(*) FILTER (WHERE i.status = 'cancelled')::int,
						'total', count(*)::int
					)
					FROM public.ai_embedding_backfill_items i
					WHERE i.switch_id = s.id
				),
				'failedWorkspaces', COALESCE((
					SELECT jsonb_agg(jsonb_build_object(
						'workspaceId', f.workspace_id,
						'workspaceSlug', f.slug,
						'status', f.status,
						'attempts', f.attempts,
						'lastError', f.last_error,
						'updatedAt', f.updated_at
					) ORDER BY f.updated_at DESC)
					FROM (
						SELECT i.workspace_id, w.slug::text AS slug, i.status, i.attempts, i.last_error, i.updated_at
						FROM public.ai_embedding_backfill_items i
						LEFT JOIN public.workspaces w ON w.id = i.workspace_id
						WHERE i.switch_id = s.id AND i.status = 'failed'
						ORDER BY i.updated_at DESC
						LIMIT 20
					) f
				), '[]'::jsonb)
			)
			FROM public.ai_embedding_switches s
			ORDER BY s.created_at DESC
			LIMIT 1
		)
	) INTO v_result;

	RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION admin_update_ai_chat_model(
	p_tier text,
	p_gateway_model_id text,
	p_label text,
	p_description text,
	p_estimated_usd_micros_per_1k_chars integer,
	p_active boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_before public.ai_cloud_chat_models%ROWTYPE;
	v_after public.ai_cloud_chat_models%ROWTYPE;
	v_other_active integer;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);

	SELECT * INTO v_before
	FROM public.ai_cloud_chat_models m
	WHERE m.tier = p_tier
	FOR UPDATE;
	IF NOT FOUND THEN
		RETURN jsonb_build_object('ok', false, 'code', 'tier_not_found');
	END IF;

	IF p_gateway_model_id IS NULL
		OR char_length(p_gateway_model_id) NOT BETWEEN 3 AND 200
		OR p_gateway_model_id !~ '^[^[:space:]/]+/[^[:space:]]+$'
		OR p_label IS NULL OR char_length(p_label) NOT BETWEEN 1 AND 80
		OR p_description IS NULL OR char_length(p_description) > 400
		OR p_estimated_usd_micros_per_1k_chars IS NULL
		OR p_estimated_usd_micros_per_1k_chars < 1
		OR p_active IS NULL THEN
		RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
	END IF;

	IF NOT p_active AND v_before.is_active THEN
		SELECT count(*)::int INTO v_other_active
		FROM public.ai_cloud_chat_models m
		WHERE m.is_active AND m.tier <> p_tier;
		IF v_other_active = 0 THEN
			RETURN jsonb_build_object('ok', false, 'code', 'last_active_tier');
		END IF;
	END IF;

	UPDATE public.ai_cloud_chat_models
	SET
		gateway_model_id = p_gateway_model_id,
		label = p_label,
		description = p_description,
		estimated_usd_micros_per_1k_chars = p_estimated_usd_micros_per_1k_chars,
		is_active = p_active,
		updated_by = v_admin_id,
		updated_at = now()
	WHERE tier = p_tier
	RETURNING * INTO v_after;

	RETURN jsonb_build_object(
		'ok', true,
		'before', jsonb_build_object(
			'tier', v_before.tier,
			'gatewayModelId', v_before.gateway_model_id,
			'label', v_before.label,
			'description', v_before.description,
			'estimatedUsdMicrosPer1kChars', v_before.estimated_usd_micros_per_1k_chars,
			'active', v_before.is_active
		),
		'after', jsonb_build_object(
			'tier', v_after.tier,
			'gatewayModelId', v_after.gateway_model_id,
			'label', v_after.label,
			'description', v_after.description,
			'estimatedUsdMicrosPer1kChars', v_after.estimated_usd_micros_per_1k_chars,
			'active', v_after.is_active
		)
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_create_ai_embedding_model(
	p_id text,
	p_provider text,
	p_dimensions integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_row public.embedding_models%ROWTYPE;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);

	IF p_id IS NULL OR char_length(p_id) NOT BETWEEN 3 AND 200
		OR p_id ~ '[[:space:]]'
		OR p_provider IS NULL OR char_length(p_provider) NOT BETWEEN 1 AND 80
		OR p_dimensions IS NULL OR p_dimensions < 1 OR p_dimensions > 16384 THEN
		RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
	END IF;

	IF EXISTS (SELECT 1 FROM public.embedding_models em WHERE em.id = p_id) THEN
		RETURN jsonb_build_object('ok', false, 'code', 'already_exists');
	END IF;

	INSERT INTO public.embedding_models (id, provider, dimensions, is_active, updated_by)
	VALUES (p_id, p_provider, p_dimensions, false, v_admin_id)
	RETURNING * INTO v_row;

	RETURN jsonb_build_object(
		'ok', true,
		'model', jsonb_build_object(
			'id', v_row.id,
			'provider', v_row.provider,
			'dimensions', v_row.dimensions,
			'isActive', v_row.is_active
		)
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_update_ai_embedding_model(
	p_id text,
	p_provider text,
	p_dimensions integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_before public.embedding_models%ROWTYPE;
	v_after public.embedding_models%ROWTYPE;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);

	SELECT * INTO v_before
	FROM public.embedding_models em
	WHERE em.id = p_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RETURN jsonb_build_object('ok', false, 'code', 'not_found');
	END IF;

	IF p_provider IS NULL OR char_length(p_provider) NOT BETWEEN 1 AND 80
		OR p_dimensions IS NULL OR p_dimensions < 1 OR p_dimensions > 16384 THEN
		RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
	END IF;

	IF v_before.is_active AND p_dimensions <> v_before.dimensions THEN
		RETURN jsonb_build_object('ok', false, 'code', 'active_dimensions_locked');
	END IF;

	UPDATE public.embedding_models
	SET provider = p_provider, dimensions = p_dimensions, updated_by = v_admin_id, updated_at = now()
	WHERE id = p_id
	RETURNING * INTO v_after;

	RETURN jsonb_build_object(
		'ok', true,
		'before', jsonb_build_object(
			'id', v_before.id, 'provider', v_before.provider, 'dimensions', v_before.dimensions
		),
		'after', jsonb_build_object(
			'id', v_after.id, 'provider', v_after.provider, 'dimensions', v_after.dimensions
		)
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_delete_ai_embedding_model(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_row public.embedding_models%ROWTYPE;
	v_refs bigint;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin']);

	SELECT * INTO v_row
	FROM public.embedding_models em
	WHERE em.id = p_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RETURN jsonb_build_object('ok', false, 'code', 'not_found');
	END IF;

	IF v_row.is_active THEN
		RETURN jsonb_build_object('ok', false, 'code', 'active_model');
	END IF;

	SELECT count(*)::bigint INTO v_refs
	FROM public.chunk_embeddings ce
	WHERE ce.model_id = p_id;
	IF v_refs > 0 THEN
		RETURN jsonb_build_object('ok', false, 'code', 'references_exist', 'references', v_refs);
	END IF;

	DELETE FROM public.embedding_models WHERE id = p_id;
	RETURN jsonb_build_object('ok', true, 'deleted', true);
END;
$$;

CREATE OR REPLACE FUNCTION admin_activate_ai_embedding_model(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_target public.embedding_models%ROWTYPE;
	v_old_id text;
	v_switch_id uuid;
	v_queued integer := 0;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);

	-- Serialize activations: lock every registry row in deterministic order.
	PERFORM 1 FROM public.embedding_models em ORDER BY em.id FOR UPDATE;

	SELECT * INTO v_target
	FROM public.embedding_models em
	WHERE em.id = p_id;
	IF NOT FOUND THEN
		RETURN jsonb_build_object('ok', false, 'code', 'not_found');
	END IF;

	IF v_target.is_active THEN
		RETURN jsonb_build_object('ok', true, 'noChange', true, 'switchId', NULL, 'queued', 0);
	END IF;

	IF NOT public.ai_embedding_model_has_index(v_target.id, v_target.dimensions) THEN
		RETURN jsonb_build_object('ok', false, 'code', 'embedding_index_missing');
	END IF;

	SELECT em.id INTO v_old_id
	FROM public.embedding_models em
	WHERE em.is_active
	LIMIT 1;

	-- Latest activation wins: supersede running switches and cancel their
	-- unfinished items. Completed items keep their cutover result.
	WITH prev AS (
		UPDATE public.ai_embedding_switches
		SET status = 'superseded', superseded_at = now()
		WHERE status = 'running'
		RETURNING id
	)
	UPDATE public.ai_embedding_backfill_items i
	SET status = 'cancelled', updated_at = now()
	FROM prev
	WHERE i.switch_id = prev.id AND i.status IN ('pending', 'in_progress');

	UPDATE public.embedding_models SET is_active = false WHERE is_active;
	UPDATE public.embedding_models
	SET is_active = true, updated_by = v_admin_id, updated_at = now()
	WHERE id = p_id;

	INSERT INTO public.ai_embedding_switches (from_model_id, to_model_id, status, created_by)
	VALUES (COALESCE(v_old_id, p_id), p_id, 'running', v_admin_id)
	RETURNING id INTO v_switch_id;

	-- Every workspace with existing chunks gets a pending-state override pinned
	-- to its current search model (existing override, else the previous active
	-- model), unless it is already on the target model (e.g. a switch-back).
	INSERT INTO public.ai_workspace_embedding_state (workspace_id, search_model_id)
	SELECT DISTINCT ce.workspace_id, COALESCE(st.search_model_id, v_old_id)
	FROM public.chunk_embeddings ce
	LEFT JOIN public.ai_workspace_embedding_state st ON st.workspace_id = ce.workspace_id
	WHERE COALESCE(st.search_model_id, v_old_id) IS NOT NULL
	ON CONFLICT (workspace_id) DO NOTHING;

	DELETE FROM public.ai_workspace_embedding_state WHERE search_model_id = p_id;

	INSERT INTO public.ai_embedding_backfill_items (switch_id, workspace_id, from_model_id, to_model_id)
	SELECT v_switch_id, st.workspace_id, st.search_model_id, p_id
	FROM public.ai_workspace_embedding_state st
	WHERE st.search_model_id <> p_id
	ON CONFLICT (switch_id, workspace_id) DO NOTHING;
	GET DIAGNOSTICS v_queued = ROW_COUNT;

	IF v_queued = 0 THEN
		UPDATE public.ai_embedding_switches
		SET status = 'complete', completed_at = now()
		WHERE id = v_switch_id;
	END IF;

	RETURN jsonb_build_object(
		'ok', true,
		'noChange', false,
		'switchId', v_switch_id,
		'queued', v_queued,
		'fromModelId', v_old_id,
		'toModelId', p_id
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_get_ai_settings()
RETURNS TABLE (key text, value jsonb, updated_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);
	RETURN QUERY
	SELECT s.key, s.value, s.updated_at
	FROM public.instance_settings s
	WHERE s.key IN (
		'ai_kill_switch',
		'ai_default_model_tier',
		'ai_cost_multiplier',
		'ai_embedding_monthly_char_cap'
	)
	ORDER BY s.key;
END;
$$;

CREATE OR REPLACE FUNCTION admin_set_ai_setting(p_key text, p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_before jsonb;
	v_after jsonb;
	v_num numeric;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin']);

	IF p_key NOT IN (
		'ai_kill_switch',
		'ai_default_model_tier',
		'ai_cost_multiplier',
		'ai_embedding_monthly_char_cap'
	) THEN
		RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
	END IF;

	IF p_value IS NOT NULL AND jsonb_typeof(p_value) <> 'null' THEN
		IF p_key = 'ai_kill_switch' AND jsonb_typeof(p_value) <> 'boolean' THEN
			RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
		ELSIF p_key = 'ai_default_model_tier'
			AND (jsonb_typeof(p_value) <> 'string'
				OR (p_value #>> '{}') NOT IN ('fast', 'balanced', 'deep')) THEN
			RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
		ELSIF p_key = 'ai_cost_multiplier' THEN
			IF jsonb_typeof(p_value) <> 'number' THEN
				RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
			END IF;
			v_num := (p_value #>> '{}')::numeric;
			IF v_num < 0.1 OR v_num > 100 THEN
				RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
			END IF;
		ELSIF p_key = 'ai_embedding_monthly_char_cap' THEN
			IF jsonb_typeof(p_value) <> 'number' THEN
				RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
			END IF;
			v_num := (p_value #>> '{}')::numeric;
			IF v_num < 0 OR v_num > 10000000000 OR v_num <> floor(v_num) THEN
				RETURN jsonb_build_object('ok', false, 'code', 'validation_failed');
			END IF;
		END IF;
	END IF;

	SELECT s.value INTO v_before FROM public.instance_settings s WHERE s.key = p_key;

	IF p_value IS NULL OR jsonb_typeof(p_value) = 'null' THEN
		DELETE FROM public.instance_settings WHERE key = p_key;
	ELSE
		INSERT INTO public.instance_settings (key, value)
		VALUES (p_key, p_value)
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
	END IF;

	SELECT s.value INTO v_after FROM public.instance_settings s WHERE s.key = p_key;
	RETURN jsonb_build_object('ok', true, 'before', v_before, 'after', v_after);
END;
$$;

CREATE OR REPLACE FUNCTION admin_ai_usage_summary(
	p_since timestamptz DEFAULT NULL,
	p_workspace_id uuid DEFAULT NULL,
	p_model text DEFAULT NULL,
	p_model_tier text DEFAULT NULL,
	p_outcome text DEFAULT NULL,
	p_run_type text DEFAULT NULL,
	p_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_since timestamptz := COALESCE(p_since, now() - interval '7 days');
	v_bucket text := CASE
		WHEN COALESCE(p_since, now() - interval '7 days') >= now() - interval '2 days' THEN 'hour'
		ELSE 'day'
	END;
	v_result jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	WITH filtered AS (
		-- Explicitly metadata-only: prompt_trace / cache_key / prompt_hash are never read.
		SELECT
			r.workspace_id,
			r.model,
			r.model_tier,
			r.outcome,
			r.run_type,
			r.user_id,
			r.tokens_in,
			r.tokens_out,
			r.credits_charged,
			r.provider_cost_usd_micros,
			r.created_at
		FROM public.ai_runs r
		WHERE r.created_at >= v_since
			AND (p_workspace_id IS NULL OR r.workspace_id = p_workspace_id)
			AND (p_model IS NULL OR r.model = p_model)
			AND (p_model_tier IS NULL OR r.model_tier = p_model_tier)
			AND (p_outcome IS NULL OR r.outcome = p_outcome)
			AND (p_run_type IS NULL OR r.run_type = p_run_type)
			AND (p_user_id IS NULL OR r.user_id = p_user_id)
	),
	totals AS (
		SELECT
			count(*)::int AS runs,
			COALESCE(sum(r.tokens_in), 0)::float8 AS tokens_in,
			COALESCE(sum(r.tokens_out), 0)::float8 AS tokens_out,
			COALESCE(sum(r.credits_charged), 0)::float8 AS credits_charged,
			COALESCE(sum(r.provider_cost_usd_micros), 0)::float8 AS provider_cost_micros,
			count(*) FILTER (WHERE r.outcome = 'error')::int AS errors,
			count(*) FILTER (WHERE r.outcome = 'cached')::int AS cached
		FROM filtered r
	),
	series_points AS (
		SELECT generate_series(
			date_trunc(v_bucket, v_since),
			date_trunc(v_bucket, now()),
			CASE WHEN v_bucket = 'hour' THEN interval '1 hour' ELSE interval '1 day' END
		) AS b
	),
	series_agg AS (
		SELECT
			date_trunc(v_bucket, r.created_at) AS b,
			count(*)::int AS runs,
			COALESCE(sum(r.tokens_in), 0)::float8 AS tokens_in,
			COALESCE(sum(r.tokens_out), 0)::float8 AS tokens_out,
			COALESCE(sum(r.credits_charged), 0)::float8 AS credits_charged,
			COALESCE(sum(r.provider_cost_usd_micros), 0)::float8 AS provider_cost_micros
		FROM filtered r
		GROUP BY 1
	),
	by_model AS (
		SELECT
			r.model,
			r.model_tier,
			count(*)::int AS runs,
			COALESCE(sum(r.tokens_in), 0)::float8 AS tokens_in,
			COALESCE(sum(r.tokens_out), 0)::float8 AS tokens_out,
			COALESCE(sum(r.credits_charged), 0)::float8 AS credits_charged,
			COALESCE(sum(r.provider_cost_usd_micros), 0)::float8 AS provider_cost_micros,
			count(*) FILTER (WHERE r.outcome = 'error')::int AS errors
		FROM filtered r
		GROUP BY r.model, r.model_tier
		ORDER BY runs DESC
		LIMIT 20
	),
	top_ws AS (
		SELECT
			r.workspace_id,
			w.slug::text AS slug,
			w.name::text AS name,
			count(*)::int AS runs,
			COALESCE(sum(r.tokens_in), 0)::float8 AS tokens_in,
			COALESCE(sum(r.tokens_out), 0)::float8 AS tokens_out,
			COALESCE(sum(r.credits_charged), 0)::float8 AS credits_charged,
			COALESCE(sum(r.provider_cost_usd_micros), 0)::float8 AS provider_cost_micros
		FROM filtered r
		JOIN public.workspaces w ON w.id = r.workspace_id
		GROUP BY r.workspace_id, w.slug, w.name
		ORDER BY credits_charged DESC, runs DESC
		LIMIT 10
	)
	SELECT jsonb_build_object(
		'range', jsonb_build_object('since', v_since::text, 'until', now()::text, 'bucket', v_bucket),
		'totals', (
			SELECT jsonb_build_object(
				'runs', t.runs,
				'tokensIn', t.tokens_in,
				'tokensOut', t.tokens_out,
				'creditsCharged', t.credits_charged,
				'providerCostMicros', t.provider_cost_micros,
				'errors', t.errors,
				'cached', t.cached,
				'cacheHitRate', CASE WHEN t.runs > 0 THEN round((t.cached::numeric / t.runs), 4)::float8 ELSE 0 END,
				'errorRate', CASE WHEN t.runs > 0 THEN round((t.errors::numeric / t.runs), 4)::float8 ELSE 0 END
			)
			FROM totals t
		),
		'series', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'bucket', to_char(sp.b, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
				'runs', COALESCE(sa.runs, 0),
				'tokensIn', COALESCE(sa.tokens_in, 0),
				'tokensOut', COALESCE(sa.tokens_out, 0),
				'creditsCharged', COALESCE(sa.credits_charged, 0),
				'providerCostMicros', COALESCE(sa.provider_cost_micros, 0)
			) ORDER BY sp.b)
			FROM series_points sp
			LEFT JOIN series_agg sa ON sa.b = sp.b
		), '[]'::jsonb),
		'byModel', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'model', COALESCE(m.model, 'unknown'),
				'modelTier', m.model_tier,
				'runs', m.runs,
				'tokensIn', m.tokens_in,
				'tokensOut', m.tokens_out,
				'creditsCharged', m.credits_charged,
				'providerCostMicros', m.provider_cost_micros,
				'errors', m.errors
			) ORDER BY m.runs DESC)
			FROM by_model m
		), '[]'::jsonb),
		'topWorkspaces', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'workspaceId', t.workspace_id,
				'workspaceSlug', t.slug,
				'workspaceName', t.name,
				'runs', t.runs,
				'tokensIn', t.tokens_in,
				'tokensOut', t.tokens_out,
				'creditsCharged', t.credits_charged,
				'providerCostMicros', t.provider_cost_micros
			) ORDER BY t.credits_charged DESC, t.runs DESC)
			FROM top_ws t
		), '[]'::jsonb)
	) INTO v_result;

	RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_ai_runs(
	p_since timestamptz DEFAULT NULL,
	p_workspace_id uuid DEFAULT NULL,
	p_model text DEFAULT NULL,
	p_model_tier text DEFAULT NULL,
	p_outcome text DEFAULT NULL,
	p_run_type text DEFAULT NULL,
	p_user_id uuid DEFAULT NULL,
	p_limit integer DEFAULT 50,
	p_offset integer DEFAULT 0
)
RETURNS TABLE (
	id uuid,
	workspace_id uuid,
	workspace_slug text,
	workspace_name text,
	run_type text,
	model text,
	model_tier text,
	user_id uuid,
	tokens_in integer,
	tokens_out integer,
	latency_ms integer,
	outcome text,
	error_code text,
	credits_charged bigint,
	provider_cost_usd_micros bigint,
	created_at timestamptz,
	total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_since timestamptz := COALESCE(p_since, now() - interval '7 days');
	v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 50), 200));
	v_offset integer := GREATEST(0, COALESCE(p_offset, 0));
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	WITH filtered AS (
		-- Explicitly metadata-only: prompt_trace / cache_key / prompt_hash are never read.
		SELECT
			r.id,
			r.workspace_id,
			r.run_type,
			r.model,
			r.model_tier,
			r.user_id,
			r.tokens_in,
			r.tokens_out,
			r.latency_ms,
			r.outcome,
			r.error_code,
			r.credits_charged,
			r.provider_cost_usd_micros,
			r.created_at
		FROM public.ai_runs r
		WHERE r.created_at >= v_since
			AND (p_workspace_id IS NULL OR r.workspace_id = p_workspace_id)
			AND (p_model IS NULL OR r.model = p_model)
			AND (p_model_tier IS NULL OR r.model_tier = p_model_tier)
			AND (p_outcome IS NULL OR r.outcome = p_outcome)
			AND (p_run_type IS NULL OR r.run_type = p_run_type)
			AND (p_user_id IS NULL OR r.user_id = p_user_id)
	),
	counted AS (SELECT count(*)::bigint AS cnt FROM filtered)
	SELECT
		f.id,
		f.workspace_id,
		w.slug::text AS workspace_slug,
		w.name::text AS workspace_name,
		f.run_type,
		f.model,
		f.model_tier,
		f.user_id,
		f.tokens_in,
		f.tokens_out,
		f.latency_ms,
		f.outcome,
		f.error_code,
		f.credits_charged,
		f.provider_cost_usd_micros,
		f.created_at,
		c.cnt AS total_count
	FROM filtered f
	JOIN public.workspaces w ON w.id = f.workspace_id
	CROSS JOIN counted c
	ORDER BY f.created_at DESC
	LIMIT v_limit OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION admin_get_workspace_ai_usage(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_result jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	SELECT jsonb_build_object(
		'runs30d', count(*) FILTER (WHERE r.created_at >= now() - interval '30 days')::int,
		'tokensIn30d', COALESCE(sum(r.tokens_in) FILTER (WHERE r.created_at >= now() - interval '30 days'), 0)::float8,
		'tokensOut30d', COALESCE(sum(r.tokens_out) FILTER (WHERE r.created_at >= now() - interval '30 days'), 0)::float8,
		'creditsCharged30d', COALESCE(sum(r.credits_charged) FILTER (WHERE r.created_at >= now() - interval '30 days'), 0)::float8,
		'providerCostUsdMicros30d', COALESCE(sum(r.provider_cost_usd_micros) FILTER (WHERE r.created_at >= now() - interval '30 days'), 0)::float8,
		'lastRunAt', max(r.created_at)::text
	) INTO v_result
	FROM public.ai_runs r
	WHERE r.workspace_id = p_workspace_id;

	RETURN v_result;
END;
$$;

-- ---------- 5. Function Execution Grants ----------
REVOKE ALL ON FUNCTION
	ai_embedding_model_has_index(text, integer),
	admin_list_ai_models(),
	admin_update_ai_chat_model(text, text, text, text, integer, boolean),
	admin_create_ai_embedding_model(text, text, integer),
	admin_update_ai_embedding_model(text, text, integer),
	admin_delete_ai_embedding_model(text),
	admin_activate_ai_embedding_model(text),
	admin_get_ai_settings(),
	admin_set_ai_setting(text, jsonb),
	admin_ai_usage_summary(timestamptz, uuid, text, text, text, text, uuid),
	admin_list_ai_runs(timestamptz, uuid, text, text, text, text, uuid, integer, integer),
	admin_get_workspace_ai_usage(uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
	admin_list_ai_models(),
	admin_update_ai_chat_model(text, text, text, text, integer, boolean),
	admin_create_ai_embedding_model(text, text, integer),
	admin_update_ai_embedding_model(text, text, integer),
	admin_delete_ai_embedding_model(text),
	admin_activate_ai_embedding_model(text),
	admin_get_ai_settings(),
	admin_set_ai_setting(text, jsonb),
	admin_ai_usage_summary(timestamptz, uuid, text, text, text, text, uuid),
	admin_list_ai_runs(timestamptz, uuid, text, text, text, text, uuid, integer, integer),
	admin_get_workspace_ai_usage(uuid)
TO huriro_app;
