-- 0045_workspace_limits_exemption.sql — Super-admin workspace limit exemption (ADR-0041).
--
-- Design invariants:
--   * Stores exemption state directly on `workspaces` so it overlays real billing
--     subscriptions without clobbering Polar/Flutterwave plan or add-on rows.
--   * Active exemption evaluates lazily at runtime:
--       limits_exempt = true AND (limits_exempt_expires_at IS NULL OR limits_exempt_expires_at > now())
--   * `admin_set_workspace_limits_exemption` is strictly restricted to `super_admin`.
--
-- Rollback note:
--   DROP FUNCTION IF EXISTS
--     admin_set_workspace_limits_exemption(uuid, boolean, timestamptz, text),
--     admin_list_workspaces(text, text, text, boolean, boolean, integer, integer);
--   -- Re-apply 0043 definitions for admin_overview_kpis(), admin_list_workspaces(text, text, text, boolean, integer, integer),
--   -- and admin_get_workspace_detail(uuid), then:
--   ALTER TABLE workspaces
--     DROP COLUMN IF EXISTS limits_exempt,
--     DROP COLUMN IF EXISTS limits_exempt_at,
--     DROP COLUMN IF EXISTS limits_exempt_expires_at,
--     DROP COLUMN IF EXISTS limits_exempt_reason,
--     DROP COLUMN IF EXISTS limits_exempt_by;

-- ---------- 1. Expand: Workspace Limit Exemption Columns ----------
ALTER TABLE workspaces
	ADD COLUMN IF NOT EXISTS limits_exempt boolean NOT NULL DEFAULT false,
	ADD COLUMN IF NOT EXISTS limits_exempt_at timestamptz,
	ADD COLUMN IF NOT EXISTS limits_exempt_expires_at timestamptz,
	ADD COLUMN IF NOT EXISTS limits_exempt_reason text,
	ADD COLUMN IF NOT EXISTS limits_exempt_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_workspaces_limits_exempt
	ON workspaces (limits_exempt)
	WHERE limits_exempt = true;

-- ---------- 2. Overview KPIs (adds limitsExemptWorkspaces) ----------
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
						THEN CASE WHEN bs.billing_interval = 'annual' THEN 833 ELSE 1000 END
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
						THEN CASE WHEN ba.billing_interval = 'annual' THEN 417 ELSE 500 END
					WHEN ba.status = 'active' AND ba.provider <> 'manual' AND ba.addon_tier = 'video'
						THEN CASE WHEN ba.billing_interval = 'annual' THEN 1250 ELSE 1500 END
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
		'meetings', jsonb_build_object(
			'activeCloudMeetings', (SELECT active_cloud_meetings FROM ops_stats),
			'periodMinutesUsed', (SELECT period_meeting_minutes_used FROM addon_stats)
		),
		'queues', jsonb_build_object(
			'deadLetterCount', (SELECT dead_letter_count FROM ops_stats),
			'failedWebhookCount', (SELECT failed_webhook_count FROM ops_stats),
			'pendingMomoIntents', (SELECT pending_momo_intents FROM ops_stats),
			'totalStorageBytes', (SELECT total_storage_bytes FROM ops_stats)
		),
		'series14d', COALESCE((
			SELECT jsonb_agg(
				jsonb_build_object(
					'day', daily_series.day,
					'newWorkspaces', daily_series.new_workspaces,
					'newUsers', daily_series.new_users,
					'aiCredits', daily_series.ai_credits,
					'aiCostMicros', daily_series.ai_cost_micros
				)
				ORDER BY daily_series.day ASC
			)
			FROM daily_series
		), '[]'::jsonb)
	) INTO v_result;

	RETURN v_result;
END;
$$;

-- ---------- 3. Workspaces List & Detail ----------
DROP FUNCTION IF EXISTS admin_list_workspaces(text, text, text, boolean, integer, integer);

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
			(SELECT count(*)::int FROM public.memberships m WHERE m.workspace_id = w.id AND m.status = 'active') AS seat_count,
			COALESCE(bs.manual_seat_limit_override, bs.seat_limit, 5) AS seat_limit,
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

CREATE OR REPLACE FUNCTION admin_get_workspace_detail(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_ws jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	SELECT jsonb_build_object(
		'id', w.id,
		'slug', w.slug::text,
		'name', w.name,
		'plan', w.plan,
		'createdAt', w.created_at,
		'deletedAt', w.deleted_at,
		'suspendedAt', w.suspended_at,
		'suspendedReason', w.suspended_reason,
		'suspendedBy', w.suspended_by,
		'allowExportWhenSuspended', w.allow_export_when_suspended,
		'limitsExempt', (w.limits_exempt = true AND (w.limits_exempt_expires_at IS NULL OR w.limits_exempt_expires_at > now())),
		'limitsExemptAt', w.limits_exempt_at,
		'limitsExemptExpiresAt', w.limits_exempt_expires_at,
		'limitsExemptReason', w.limits_exempt_reason,
		'limitsExemptBy', w.limits_exempt_by,
		'seatCount', (SELECT count(*)::int FROM public.memberships m WHERE m.workspace_id = w.id AND m.status = 'active'),
		'pendingInvitesCount', (SELECT count(*)::int FROM public.invitations i WHERE i.workspace_id = w.id AND i.status = 'pending' AND i.expires_at > now()),
		'storageBytes', (SELECT COALESCE(SUM(f.byte_size), 0)::bigint FROM public.files f WHERE f.workspace_id = w.id),
		'activeRetentionHoldsCount', (SELECT count(*)::int FROM public.retention_holds rh WHERE rh.workspace_id = w.id AND rh.active = true),
		'subscription', (
			SELECT jsonb_build_object(
				'plan', bs.plan,
				'status', bs.status,
				'provider', bs.provider,
				'billingInterval', bs.billing_interval,
				'billingEmail', bs.billing_email,
				'currency', bs.currency,
				'amountCharged', bs.amount_charged,
				'seatLimit', bs.seat_limit,
				'storageLimitBytes', bs.storage_limit_bytes,
				'currentPeriodStart', bs.current_period_start,
				'currentPeriodEnd', bs.current_period_end,
				'gracePeriodEndsAt', bs.grace_period_ends_at,
				'cancelAtPeriodEnd', bs.cancel_at_period_end,
				'manualOverrideExpiresAt', bs.manual_override_expires_at,
				'manualSeatLimitOverride', bs.manual_seat_limit_override,
				'manualStorageLimitBytesOverride', bs.manual_storage_limit_bytes_override,
				'manualOverrideReason', bs.manual_override_reason
			)
			FROM public.billing_subscriptions bs WHERE bs.workspace_id = w.id
		),
		'meetingsAddon', (
			SELECT jsonb_build_object(
				'addonTier', ba.addon_tier,
				'status', ba.status,
				'provider', ba.provider,
				'monthlyIncludedMinutes', ba.monthly_included_minutes,
				'periodMinutesUsed', ba.period_minutes_used,
				'topupMinutesBalance', ba.topup_minutes_balance,
				'currentPeriodEnd', ba.current_period_end,
				'gracePeriodEndsAt', ba.grace_period_ends_at
			)
			FROM public.billing_addon_subscriptions ba WHERE ba.workspace_id = w.id
		),
		'aiAddon', (
			SELECT jsonb_build_object(
				'tier', bai.tier,
				'status', bai.status,
				'provider', bai.provider,
				'monthlyIncludedCredits', bai.monthly_included_credits,
				'periodCreditsUsed', bai.period_credits_used,
				'reservedCredits', bai.reserved_credits,
				'topupCreditsBalance', bai.topup_credits_balance,
				'defaultModelTier', bai.default_model_tier,
				'currentPeriodEnd', bai.current_period_end
			)
			FROM public.billing_ai_subscriptions bai WHERE bai.workspace_id = w.id
		),
		'owners', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'userId', u.id,
				'email', u.email::text,
				'displayName', u.display_name,
				'roleKey', r.key,
				'mfaEnabled', u.mfa_enabled,
				'bannedAt', u.banned_at
			) ORDER BY m.joined_at ASC)
			FROM public.memberships m
			JOIN public.roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
			JOIN public.users u ON u.id = m.user_id
			WHERE m.workspace_id = w.id AND m.status = 'active' AND r.key IN ('owner', 'admin')
		), '[]'::jsonb)
	) INTO v_ws
	FROM public.workspaces w
	WHERE w.id = p_workspace_id;

	RETURN v_ws;
END;
$$;

-- ---------- 4. Super-Admin Limit Exemption Mutation ----------
CREATE OR REPLACE FUNCTION admin_set_workspace_limits_exemption(
	p_workspace_id uuid,
	p_exempt boolean,
	p_expires_at timestamptz,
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
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);

	SELECT jsonb_build_object(
		'limitsExempt', (w.limits_exempt = true AND (w.limits_exempt_expires_at IS NULL OR w.limits_exempt_expires_at > now())),
		'limitsExemptAt', w.limits_exempt_at,
		'limitsExemptExpiresAt', w.limits_exempt_expires_at,
		'limitsExemptReason', w.limits_exempt_reason,
		'limitsExemptBy', w.limits_exempt_by
	)
	INTO v_before
	FROM public.workspaces w
	WHERE w.id = p_workspace_id;

	IF v_before IS NULL THEN
		RETURN NULL;
	END IF;

	IF p_exempt THEN
		UPDATE public.workspaces
		SET
			limits_exempt = true,
			limits_exempt_at = COALESCE(limits_exempt_at, now()),
			limits_exempt_expires_at = p_expires_at,
			limits_exempt_reason = p_reason,
			limits_exempt_by = v_admin_id
		WHERE id = p_workspace_id;
	ELSE
		UPDATE public.workspaces
		SET
			limits_exempt = false,
			limits_exempt_at = NULL,
			limits_exempt_expires_at = NULL,
			limits_exempt_reason = NULL,
			limits_exempt_by = NULL
		WHERE id = p_workspace_id;
	END IF;

	SELECT jsonb_build_object(
		'limitsExempt', (w.limits_exempt = true AND (w.limits_exempt_expires_at IS NULL OR w.limits_exempt_expires_at > now())),
		'limitsExemptAt', w.limits_exempt_at,
		'limitsExemptExpiresAt', w.limits_exempt_expires_at,
		'limitsExemptReason', w.limits_exempt_reason,
		'limitsExemptBy', w.limits_exempt_by
	)
	INTO v_after
	FROM public.workspaces w
	WHERE w.id = p_workspace_id;

	RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

-- ---------- 5. Execute Grants ----------
REVOKE ALL ON FUNCTION
	admin_overview_kpis(),
	admin_list_workspaces(text, text, text, boolean, boolean, integer, integer),
	admin_get_workspace_detail(uuid),
	admin_set_workspace_limits_exemption(uuid, boolean, timestamptz, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
	admin_overview_kpis(),
	admin_list_workspaces(text, text, text, boolean, boolean, integer, integer),
	admin_get_workspace_detail(uuid),
	admin_set_workspace_limits_exemption(uuid, boolean, timestamptz, text)
TO huriro_app;
