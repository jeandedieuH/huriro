-- 0055_workspace_seat_tier_pricing.sql
-- Expand -> migrate -> contract for workspace seat-tiered pricing (ADR-0046):
--   - Free:       $0,    5 non-guest seats,   1 GiB storage
--   - Pro:        $15/mo ($150/yr), 25 non-guest seats, 100 GiB storage
--   - Business:   $50/mo ($500/yr), unlimited seats (NULL), 500 GiB storage
--   - Enterprise: Custom, unlimited seats (NULL), 10 TiB storage
--   - Guests (`roles.key = 'guest'`) are excluded from seat counts on ALL plans.
--
-- Rollback note:
--   1. UPDATE public.billing_subscriptions SET seat_limit = 100 WHERE plan = 'pro' AND seat_limit = 25;
--   2. UPDATE public.billing_subscriptions SET seat_limit = 10000 WHERE plan IN ('business', 'enterprise') AND seat_limit IS NULL;
--   3. UPDATE public.billing_subscriptions SET plan = 'enterprise' WHERE plan = 'business';
--   4. UPDATE public.workspaces SET plan = 'enterprise' WHERE plan = 'business';
--   5. ALTER TABLE public.billing_subscriptions ALTER COLUMN seat_limit SET NOT NULL;
--   6. Drop the new CHECK constraint and re-add CHECK (plan IN ('free', 'pro', 'enterprise')).
--   7. Re-apply admin_overview_kpis(), admin_list_workspaces(...), admin_get_workspace_detail(uuid),
--      and admin_set_workspace_plan_override(...) from 0045_workspace_limits_exemption.sql and 0043_cloud_admin_backoffice.sql.

-- ---------- 1. Relax plan CHECK and make seat_limit nullable ----------
DO $$
DECLARE
	v_constraint_name text;
BEGIN
	FOR v_constraint_name IN
		SELECT c.conname
		FROM pg_constraint c
		JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
		WHERE c.conrelid = 'public.billing_subscriptions'::regclass
			AND c.contype = 'c'
			AND a.attname = 'plan'
	LOOP
		EXECUTE format('ALTER TABLE public.billing_subscriptions DROP CONSTRAINT %I', v_constraint_name);
	END LOOP;
END;
$$;

ALTER TABLE public.billing_subscriptions
	ADD CONSTRAINT billing_subscriptions_plan_check
	CHECK (plan IN ('free', 'pro', 'business', 'enterprise'));

ALTER TABLE public.billing_subscriptions
	ALTER COLUMN seat_limit DROP NOT NULL;

-- ---------- 2. Update existing rows (clean pre-launch cutover) ----------
UPDATE public.billing_subscriptions
SET seat_limit = 25
WHERE plan = 'pro'
	AND manual_seat_limit_override IS NULL
	AND seat_limit = 100;

UPDATE public.billing_subscriptions
SET seat_limit = NULL
WHERE plan IN ('business', 'enterprise')
	AND manual_seat_limit_override IS NULL;

-- ---------- 3. Update admin_overview_kpis() ----------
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

-- ---------- 4. Update admin_list_workspaces() (exclude guests, preserve NULL seat_limit) ----------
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
				ELSE 5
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

-- ---------- 5. Update admin_get_workspace_detail() (exclude guests) ----------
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
		'seatCount', (
			SELECT count(*)::int
			FROM public.memberships m
			JOIN public.roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
			WHERE m.workspace_id = w.id AND m.status = 'active' AND r.key <> 'guest'
		),
		'pendingInvitesCount', (
			SELECT count(*)::int
			FROM public.invitations i
			JOIN public.roles r ON r.workspace_id = i.workspace_id AND r.id = i.role_id
			WHERE i.workspace_id = w.id AND i.status = 'pending' AND i.expires_at > now() AND r.key <> 'guest'
		),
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

-- ---------- 6. Update admin_set_workspace_plan_override() ----------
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
		ELSE 5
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

-- ---------- 7. Execute Grants ----------
REVOKE ALL ON FUNCTION
	admin_overview_kpis(),
	admin_list_workspaces(text, text, text, boolean, boolean, integer, integer),
	admin_get_workspace_detail(uuid),
	admin_set_workspace_plan_override(uuid, text, timestamptz, integer, bigint, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
	admin_overview_kpis(),
	admin_list_workspaces(text, text, text, boolean, boolean, integer, integer),
	admin_get_workspace_detail(uuid),
	admin_set_workspace_plan_override(uuid, text, timestamptz, integer, bigint, text)
TO huriro_app;
