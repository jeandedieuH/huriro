-- 0064_free_seats_and_included_calling.sql
-- Expand -> migrate -> contract for updated Cloud Free seat cap, included plan calling
-- minutes, and reduced standalone calling add-on prices (extends ADR-0046 / ADR-0039):
--   - Cloud Free:     3 non-guest seats (incl. owner), 0 included calling mins
--   - Cloud Pro ($15): 25 non-guest seats, 3,000 audio-only calling mins/mo included free
--   - Cloud Business ($50): unlimited seats, 10,000 audio + 2,500 video calling mins/mo included free
--   - Standalone add-ons:
--       - Additional Voice Huddles: $2/mo ($20/yr) per 2,500 participant-mins
--       - Meetings & Video:         $10/mo ($100/yr) per 3,000 participant-mins + screenshare & guests
--
-- Rollback note:
--   1. ALTER TABLE public.billing_subscriptions ALTER COLUMN seat_limit SET DEFAULT 5;
--   2. UPDATE public.billing_subscriptions SET seat_limit = 5
--      WHERE plan = 'free' AND manual_seat_limit_override IS NULL AND seat_limit = 3;
--   3. ALTER TABLE public.billing_addon_subscriptions
--      DROP COLUMN IF EXISTS period_audio_minutes_used,
--      DROP COLUMN IF EXISTS period_video_minutes_used,
--      DROP COLUMN IF EXISTS usage_period_start;
--   4. Re-apply admin_overview_kpis(), admin_list_workspaces(...), admin_get_workspace_detail(uuid),
--      admin_set_workspace_plan_override(...) from 0055_workspace_seat_tier_pricing.sql, and
--      admin_list_active_meetings(integer) from 0043_cloud_admin_backoffice.sql.

-- ---------- 1. Free-tier seat default (5 -> 3) ----------
ALTER TABLE public.billing_subscriptions
	ALTER COLUMN seat_limit SET DEFAULT 3;

UPDATE public.billing_subscriptions
SET seat_limit = 3
WHERE plan = 'free'
	AND manual_seat_limit_override IS NULL
	AND seat_limit = 5;

-- ---------- 2. Separate audio/video usage counters on billing_addon_subscriptions ----------
ALTER TABLE public.billing_addon_subscriptions
	ADD COLUMN IF NOT EXISTS period_audio_minutes_used integer NOT NULL DEFAULT 0
		CHECK (period_audio_minutes_used >= 0),
	ADD COLUMN IF NOT EXISTS period_video_minutes_used integer NOT NULL DEFAULT 0
		CHECK (period_video_minutes_used >= 0),
	ADD COLUMN IF NOT EXISTS usage_period_start timestamptz;

-- Backfill existing single-counter rows by addon tier so current period usage stays consistent.
UPDATE public.billing_addon_subscriptions
SET
	period_audio_minutes_used = CASE WHEN addon_tier = 'voice' THEN period_minutes_used ELSE 0 END,
	period_video_minutes_used = CASE WHEN addon_tier <> 'voice' THEN period_minutes_used ELSE 0 END,
	usage_period_start = COALESCE(usage_period_start, current_period_start, date_trunc('month', now()))
WHERE period_minutes_used > 0
	AND period_audio_minutes_used = 0
	AND period_video_minutes_used = 0;

-- ---------- 3. Update admin_overview_kpis() (Voice $2/$20, Video $10/$100 MRR) ----------
CREATE OR REPLACE FUNCTION admin_overview_kpis()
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

	WITH ws_stats AS (
		SELECT
			count(*) FILTER (WHERE w.deleted_at IS NULL)::int AS total_workspaces,
			count(*) FILTER (WHERE w.deleted_at IS NULL AND w.plan = 'free')::int AS free_workspaces,
			count(*) FILTER (WHERE w.deleted_at IS NULL AND w.plan = 'pro')::int AS pro_workspaces,
			count(*) FILTER (WHERE w.deleted_at IS NULL AND w.plan = 'business')::int AS business_workspaces,
			count(*) FILTER (WHERE w.deleted_at IS NULL AND w.plan = 'enterprise')::int AS enterprise_workspaces,
			count(*) FILTER (WHERE w.deleted_at IS NULL AND w.suspended_at IS NOT NULL)::int AS suspended_workspaces,
			count(*) FILTER (WHERE w.deleted_at IS NOT NULL)::int AS deleted_workspaces,
			count(*) FILTER (WHERE w.deleted_at IS NULL AND w.created_at >= now() - interval '7 days')::int AS new_workspaces_7d,
			count(*) FILTER (
				WHERE w.deleted_at IS NULL
					AND w.limits_exempt = true
					AND (w.limits_exempt_expires_at IS NULL OR w.limits_exempt_expires_at > now())
			)::int AS limits_exempt_workspaces
		FROM public.workspaces w
	),
	sub_stats AS (
		SELECT
			count(*) FILTER (WHERE bs.status = 'past_due')::int AS past_due_workspaces,
			count(*) FILTER (WHERE bs.provider = 'manual' AND bs.plan <> 'free')::int AS manual_override_workspaces,
			COALESCE(SUM(
				CASE
					WHEN bs.status IN ('active', 'trialing') AND bs.provider <> 'manual' AND bs.plan = 'pro'
						THEN CASE WHEN bs.billing_interval = 'annual' THEN 1250 ELSE 1500 END
					WHEN bs.status IN ('active', 'trialing') AND bs.provider <> 'manual' AND bs.plan = 'business'
						THEN CASE WHEN bs.billing_interval = 'annual' THEN 4167 ELSE 5000 END
					WHEN bs.status IN ('active', 'trialing') AND bs.provider <> 'manual' AND bs.plan = 'enterprise'
						THEN COALESCE(NULLIF(bs.amount_charged, 0), 0)
					ELSE 0
				END
			), 0)::bigint AS base_mrr_cents
		FROM public.billing_subscriptions bs
		JOIN public.workspaces w ON w.id = bs.workspace_id
		WHERE w.deleted_at IS NULL
	),
	addon_stats AS (
		SELECT
			COALESCE(SUM(
				CASE
					WHEN ba.status = 'active' AND ba.provider <> 'manual' AND ba.addon_tier = 'voice'
						THEN CASE WHEN ba.billing_interval = 'annual' THEN 167 ELSE 200 END
					WHEN ba.status = 'active' AND ba.provider <> 'manual' AND ba.addon_tier = 'video'
						THEN CASE WHEN ba.billing_interval = 'annual' THEN 833 ELSE 1000 END
					ELSE 0
				END
			), 0)::bigint AS meetings_mrr_cents,
			COALESCE(SUM(ba.period_minutes_used), 0)::bigint AS period_meeting_minutes_used
		FROM public.billing_addon_subscriptions ba
	),
	ai_sub_stats AS (
		SELECT
			COALESCE(SUM(
				CASE
					WHEN bai.status = 'active' AND bai.provider <> 'manual' AND bai.tier = 'starter'
						THEN CASE WHEN bai.billing_interval = 'annual' THEN 833 ELSE 1000 END
					WHEN bai.status = 'active' AND bai.provider <> 'manual' AND bai.tier = 'pro'
						THEN CASE WHEN bai.billing_interval = 'annual' THEN 2083 ELSE 2500 END
					ELSE 0
				END
			), 0)::bigint AS ai_mrr_cents
		FROM public.billing_ai_subscriptions bai
	),
	user_stats AS (
		SELECT
			count(*) FILTER (WHERE u.deleted_at IS NULL)::int AS total_users,
			count(*) FILTER (WHERE u.deleted_at IS NULL AND u.created_at >= now() - interval '24 hours')::int AS signups_24h,
			count(*) FILTER (WHERE u.deleted_at IS NULL AND u.created_at >= now() - interval '7 days')::int AS signups_7d,
			count(*) FILTER (WHERE u.deleted_at IS NULL AND u.mfa_enabled = true)::int AS mfa_enabled_users,
			count(*) FILTER (WHERE u.deleted_at IS NULL AND u.banned_at IS NOT NULL)::int AS banned_users
		FROM public.users u
	),
	ai_30d AS (
		SELECT
			COALESCE(SUM(CASE WHEN l.entry_type = 'settle' THEN -l.credits_delta ELSE 0 END), 0)::bigint AS credits_consumed_30d,
			COALESCE(SUM(CASE WHEN l.entry_type = 'settle' THEN COALESCE(l.provider_cost_usd_micros, 0) ELSE 0 END), 0)::bigint AS provider_cost_micros_30d
		FROM public.ai_credit_ledger l
		WHERE l.created_at >= now() - interval '30 days'
	),
	ops_stats AS (
		SELECT
			(SELECT count(*)::int FROM public.outbox WHERE dead_lettered_at IS NOT NULL) AS dead_letter_count,
			(SELECT count(*)::int FROM public.billing_webhook_events WHERE last_error IS NOT NULL) AS failed_webhook_count,
			(SELECT count(*)::int FROM public.billing_payment_intents WHERE provider = 'flutterwave' AND status IN ('pending', 'processing', 'awaiting_action')) AS pending_momo_intents,
			(SELECT count(*)::int FROM public.meetings WHERE status = 'active') AS active_cloud_meetings,
			(SELECT COALESCE(SUM(f.byte_size), 0)::bigint FROM public.files f) AS total_storage_bytes
	),
	daily_series AS (
		SELECT
			d::date AS day,
			(SELECT count(*)::int FROM public.workspaces w WHERE w.created_at::date = d::date) AS new_workspaces,
			(SELECT count(*)::int FROM public.users u WHERE u.created_at::date = d::date) AS new_users,
			(SELECT COALESCE(SUM(CASE WHEN l.entry_type = 'settle' THEN -l.credits_delta ELSE 0 END), 0)::bigint FROM public.ai_credit_ledger l WHERE l.created_at::date = d::date) AS ai_credits,
			(SELECT COALESCE(SUM(CASE WHEN l.entry_type = 'settle' THEN COALESCE(l.provider_cost_usd_micros, 0) ELSE 0 END), 0)::bigint FROM public.ai_credit_ledger l WHERE l.created_at::date = d::date) AS ai_cost_micros
		FROM generate_series((now() - interval '13 days')::date, now()::date, interval '1 day') AS d
	)
	SELECT jsonb_build_object(
		'workspaces', (
			SELECT jsonb_build_object(
				'totalWorkspaces', ws_stats.total_workspaces,
				'freeWorkspaces', ws_stats.free_workspaces,
				'proWorkspaces', ws_stats.pro_workspaces,
				'businessWorkspaces', ws_stats.business_workspaces,
				'enterpriseWorkspaces', ws_stats.enterprise_workspaces,
				'suspendedWorkspaces', ws_stats.suspended_workspaces,
				'deletedWorkspaces', ws_stats.deleted_workspaces,
				'newWorkspaces7d', ws_stats.new_workspaces_7d,
				'limitsExemptWorkspaces', ws_stats.limits_exempt_workspaces
			)
			FROM ws_stats
		),
		'billing', jsonb_build_object(
			'baseMrrCents', (SELECT base_mrr_cents FROM sub_stats),
			'meetingsMrrCents', (SELECT meetings_mrr_cents FROM addon_stats),
			'aiMrrCents', (SELECT ai_mrr_cents FROM ai_sub_stats),
			'totalMrrCents', (SELECT base_mrr_cents FROM sub_stats) + (SELECT meetings_mrr_cents FROM addon_stats) + (SELECT ai_mrr_cents FROM ai_sub_stats),
			'pastDueWorkspaces', (SELECT past_due_workspaces FROM sub_stats),
			'manualOverrideWorkspaces', (SELECT manual_override_workspaces FROM sub_stats)
		),
		'users', (
			SELECT jsonb_build_object(
				'totalUsers', user_stats.total_users,
				'signups24h', user_stats.signups_24h,
				'signups7d', user_stats.signups_7d,
				'mfaEnabledUsers', user_stats.mfa_enabled_users,
				'bannedUsers', user_stats.banned_users
			)
			FROM user_stats
		),
		'ai30d', (
			SELECT jsonb_build_object(
				'creditsConsumed30d', ai_30d.credits_consumed_30d,
				'providerCostMicros30d', ai_30d.provider_cost_micros_30d
			)
			FROM ai_30d
		),
		'meetings', (
			SELECT jsonb_build_object(
				'activeCloudMeetings', ops_stats.active_cloud_meetings,
				'periodMinutesUsed', (SELECT period_meeting_minutes_used FROM addon_stats)
			)
			FROM ops_stats
		),
		'queues', (
			SELECT jsonb_build_object(
				'deadLetterCount', ops_stats.dead_letter_count,
				'failedWebhookCount', ops_stats.failed_webhook_count,
				'pendingMomoIntents', ops_stats.pending_momo_intents,
				'totalStorageBytes', ops_stats.total_storage_bytes
			)
			FROM ops_stats
		),
		'series14d', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'day', to_char(ds.day, 'YYYY-MM-DD'),
				'newWorkspaces', ds.new_workspaces,
				'newUsers', ds.new_users,
				'aiCredits', ds.ai_credits,
				'aiCostMicros', ds.ai_cost_micros
			) ORDER BY ds.day ASC)
			FROM daily_series ds
		), '[]'::jsonb)
	) INTO v_result;

	RETURN v_result;
END;
$$;

-- ---------- 4. Update admin_list_workspaces() (Free default 3 seats) ----------
CREATE OR REPLACE FUNCTION admin_list_workspaces(
	p_query text DEFAULT NULL,
	p_plan text DEFAULT NULL,
	p_status text DEFAULT NULL,
	p_suspended boolean DEFAULT NULL,
	p_limits_exempt boolean DEFAULT NULL,
	p_limit integer DEFAULT 50,
	p_offset integer DEFAULT 0
)
RETURNS TABLE (
	id uuid,
	slug text,
	name text,
	plan text,
	subscription_status text,
	provider text,
	seat_count integer,
	seat_limit integer,
	storage_bytes bigint,
	storage_limit_bytes bigint,
	suspended_at timestamptz,
	suspended_reason text,
	deleted_at timestamptz,
	manual_override_expires_at timestamptz,
	limits_exempt boolean,
	limits_exempt_expires_at timestamptz,
	created_at timestamptz,
	total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 50), 200));
	v_offset integer := GREATEST(0, COALESCE(p_offset, 0));
	v_q text := NULLIF(trim(COALESCE(p_query, '')), '');
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	WITH filtered AS (
		SELECT
			w.id,
			w.slug::text AS slug,
			w.name,
			w.plan,
			COALESCE(bs.status, 'active') AS subscription_status,
			COALESCE(bs.provider, 'polar') AS provider,
			(
				SELECT count(*)::int
				FROM public.memberships m
				JOIN public.roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
				WHERE m.workspace_id = w.id AND m.status = 'active' AND r.key <> 'guest'
			) AS seat_count,
			CASE
				WHEN bs.manual_seat_limit_override IS NOT NULL THEN bs.manual_seat_limit_override
				WHEN bs.workspace_id IS NOT NULL THEN bs.seat_limit
				WHEN w.plan IN ('business', 'enterprise') THEN NULL
				WHEN w.plan = 'pro' THEN 25
				ELSE 3
			END AS seat_limit,
			(SELECT COALESCE(SUM(f.byte_size), 0)::bigint FROM public.files f WHERE f.workspace_id = w.id) AS storage_bytes,
			COALESCE(bs.manual_storage_limit_bytes_override, bs.storage_limit_bytes, 1073741824) AS storage_limit_bytes,
			w.suspended_at,
			w.suspended_reason,
			w.deleted_at,
			bs.manual_override_expires_at,
			(w.limits_exempt = true AND (w.limits_exempt_expires_at IS NULL OR w.limits_exempt_expires_at > now())) AS limits_exempt,
			w.limits_exempt_expires_at,
			w.created_at
		FROM public.workspaces w
		LEFT JOIN public.billing_subscriptions bs ON bs.workspace_id = w.id
		WHERE (
				v_q IS NULL
				OR w.slug::text ILIKE '%' || v_q || '%'
				OR w.name ILIKE '%' || v_q || '%'
				OR w.id::text = v_q
			)
			AND (p_plan IS NULL OR p_plan = '' OR w.plan = p_plan)
			AND (p_status IS NULL OR p_status = '' OR COALESCE(bs.status, 'active') = p_status)
			AND (
				p_suspended IS NULL
				OR (p_suspended = true AND w.suspended_at IS NOT NULL)
				OR (p_suspended = false AND w.suspended_at IS NULL)
			)
			AND (
				p_limits_exempt IS NULL
				OR (
					p_limits_exempt = true
					AND w.limits_exempt = true
					AND (w.limits_exempt_expires_at IS NULL OR w.limits_exempt_expires_at > now())
				)
				OR (
					p_limits_exempt = false
					AND NOT (
						w.limits_exempt = true
						AND (w.limits_exempt_expires_at IS NULL OR w.limits_exempt_expires_at > now())
					)
				)
			)
	),
	counted AS (
		SELECT count(*)::bigint AS cnt FROM filtered
	)
	SELECT
		f.id, f.slug, f.name, f.plan, f.subscription_status, f.provider,
		f.seat_count, f.seat_limit, f.storage_bytes, f.storage_limit_bytes,
		f.suspended_at, f.suspended_reason, f.deleted_at, f.manual_override_expires_at,
		f.limits_exempt, f.limits_exempt_expires_at,
		f.created_at, c.cnt AS total_count
	FROM filtered f
	CROSS JOIN counted c
	ORDER BY f.created_at DESC
	LIMIT v_limit OFFSET v_offset;
END;
$$;

-- ---------- 5. Update admin_set_workspace_plan_override() (Free default 3 seats) ----------
CREATE OR REPLACE FUNCTION admin_set_workspace_plan_override(
	p_workspace_id uuid,
	p_plan text,
	p_expires_at timestamptz,
	p_seat_limit_override integer,
	p_storage_limit_bytes_override bigint,
	p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_before jsonb;
	v_after jsonb;
	v_default_seats integer;
	v_default_storage bigint;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin', 'billing_ops']);
	IF p_plan NOT IN ('free', 'pro', 'business', 'enterprise') THEN
		RAISE EXCEPTION 'invalid plan %', p_plan USING ERRCODE = '22023';
	END IF;

	v_default_seats := CASE p_plan
		WHEN 'enterprise' THEN NULL
		WHEN 'business' THEN NULL
		WHEN 'pro' THEN 25
		ELSE 3
	END;
	v_default_storage := CASE p_plan
		WHEN 'enterprise' THEN 10995116277760
		WHEN 'business' THEN 536870912000
		WHEN 'pro' THEN 107374182400
		ELSE 1073741824
	END;

	SELECT jsonb_build_object(
		'plan', w.plan,
		'provider', bs.provider,
		'status', bs.status,
		'manualOverrideExpiresAt', bs.manual_override_expires_at,
		'manualSeatLimitOverride', bs.manual_seat_limit_override,
		'manualStorageLimitBytesOverride', bs.manual_storage_limit_bytes_override
	) INTO v_before
	FROM public.workspaces w
	LEFT JOIN public.billing_subscriptions bs ON bs.workspace_id = w.id
	WHERE w.id = p_workspace_id;

	IF v_before IS NULL THEN
		RETURN NULL;
	END IF;

	INSERT INTO public.billing_subscriptions (
		workspace_id, plan, status, provider, currency, seat_limit, storage_limit_bytes,
		manual_override_expires_at, manual_seat_limit_override, manual_storage_limit_bytes_override,
		manual_override_reason, manual_override_by
	)
	VALUES (
		p_workspace_id, p_plan, 'active', 'manual', 'USD',
		COALESCE(p_seat_limit_override, v_default_seats),
		COALESCE(p_storage_limit_bytes_override, v_default_storage),
		p_expires_at, p_seat_limit_override, p_storage_limit_bytes_override,
		p_reason, v_admin_id
	)
	ON CONFLICT (workspace_id) DO UPDATE
	SET
		plan = EXCLUDED.plan,
		status = 'active',
		provider = 'manual',
		seat_limit = COALESCE(p_seat_limit_override, v_default_seats),
		storage_limit_bytes = COALESCE(p_storage_limit_bytes_override, v_default_storage),
		manual_override_expires_at = p_expires_at,
		manual_seat_limit_override = p_seat_limit_override,
		manual_storage_limit_bytes_override = p_storage_limit_bytes_override,
		manual_override_reason = p_reason,
		manual_override_by = v_admin_id,
		grace_period_ends_at = NULL,
		version = billing_subscriptions.version + 1;

	UPDATE public.workspaces SET plan = p_plan WHERE id = p_workspace_id;

	SELECT jsonb_build_object(
		'plan', bs.plan,
		'provider', bs.provider,
		'status', bs.status,
		'manualOverrideExpiresAt', bs.manual_override_expires_at,
		'manualSeatLimitOverride', bs.manual_seat_limit_override,
		'manualStorageLimitBytesOverride', bs.manual_storage_limit_bytes_override
	) INTO v_after
	FROM public.billing_subscriptions bs
	WHERE bs.workspace_id = p_workspace_id;

	RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

-- ---------- 6. Update admin_list_active_meetings() (include plan audio/video allowances) ----------
CREATE OR REPLACE FUNCTION admin_list_active_meetings(p_limit integer DEFAULT 50)
RETURNS TABLE (
	id uuid,
	workspace_id uuid,
	workspace_slug text,
	kind text,
	tier text,
	external_call_cid text,
	started_at timestamptz,
	active_participants integer,
	remaining_minutes integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 50), 200));
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	SELECT
		m.id,
		m.workspace_id,
		w.slug::text AS workspace_slug,
		m.kind,
		m.tier,
		m.external_call_cid,
		m.started_at,
		(
			SELECT count(*)::int
			FROM public.meeting_participants mp
			WHERE mp.meeting_id = m.id AND mp.joined_at IS NOT NULL AND mp.left_at IS NULL
		) AS active_participants,
		CASE
			WHEN m.tier = 'video' THEN
				GREATEST(
					0,
					(
						CASE
							WHEN bs.plan IN ('business', 'enterprise')
								AND (bs.status IN ('active', 'trialing') OR (bs.status = 'past_due' AND bs.grace_period_ends_at > now()))
							THEN 2500
							ELSE 0
						END
						+ CASE
							WHEN ba.status = 'active' AND ba.addon_tier = 'video'
							THEN COALESCE(ba.monthly_included_minutes, 0)
							ELSE 0
						END
					) - COALESCE(ba.period_video_minutes_used, 0)
				) + COALESCE(ba.topup_minutes_balance, 0)
			ELSE
				GREATEST(
					0,
					(
						CASE
							WHEN bs.plan IN ('business', 'enterprise')
								AND (bs.status IN ('active', 'trialing') OR (bs.status = 'past_due' AND bs.grace_period_ends_at > now()))
							THEN 10000
							WHEN bs.plan = 'pro'
								AND (bs.status IN ('active', 'trialing') OR (bs.status = 'past_due' AND bs.grace_period_ends_at > now()))
							THEN 3000
							ELSE 0
						END
						+ CASE
							WHEN ba.status = 'active' AND ba.addon_tier = 'voice'
							THEN COALESCE(ba.monthly_included_minutes, 0)
							ELSE 0
						END
					) - COALESCE(ba.period_audio_minutes_used, 0)
				) + COALESCE(ba.topup_minutes_balance, 0)
		END::int AS remaining_minutes
	FROM public.meetings m
	JOIN public.workspaces w ON w.id = m.workspace_id
	LEFT JOIN public.billing_subscriptions bs ON bs.workspace_id = m.workspace_id
	LEFT JOIN public.billing_addon_subscriptions ba ON ba.workspace_id = m.workspace_id
	WHERE m.status = 'active'
	ORDER BY m.started_at ASC NULLS LAST
	LIMIT v_limit;
END;
$$;

-- ---------- 7. Execute Grants ----------
REVOKE ALL ON FUNCTION
	admin_overview_kpis(),
	admin_list_workspaces(text, text, text, boolean, boolean, integer, integer),
	admin_set_workspace_plan_override(uuid, text, timestamptz, integer, bigint, text),
	admin_list_active_meetings(integer)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
	admin_overview_kpis(),
	admin_list_workspaces(text, text, text, boolean, boolean, integer, integer),
	admin_set_workspace_plan_override(uuid, text, timestamptz, integer, bigint, text),
	admin_list_active_meetings(integer)
TO huriro_app;
