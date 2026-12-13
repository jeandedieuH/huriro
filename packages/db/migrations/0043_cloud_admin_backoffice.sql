-- 0043_cloud_admin_backoffice.sql — Cloud-only internal admin backoffice (apps/admin, ADR-0041).
--
-- Design invariants:
--   * platform_admins & platform_admin_step_ups are system tables revoked from huriro_app.
--   * All cross-tenant admin reads/mutations run through narrow SECURITY DEFINER functions
--     that verify app.platform_admin_id against platform_admins and expose strictly metadata.
--   * Zero customer content tables (doc_pages, doc_state, tasks, chat_messages,
--     mail_messages, files.storage_key/filename) are ever read or returned.
--
-- Rollback note:
--   DROP FUNCTION IF EXISTS
--     is_user_banned(uuid),
--     admin_assert_role(text[]),
--     admin_get_self_posture(uuid, text),
--     admin_record_step_up(text, integer),
--     admin_overview_kpis(),
--     admin_list_workspaces(text, text, text, boolean, integer, integer),
--     admin_get_workspace_detail(uuid),
--     admin_set_workspace_suspension(uuid, boolean, text, boolean),
--     admin_set_workspace_deleted(uuid, boolean, text),
--     admin_set_workspace_plan_override(uuid, text, timestamptz, integer, bigint, text),
--     admin_extend_grace_period(uuid, timestamptz, text),
--     admin_grant_ai_credits(uuid, bigint, text),
--     admin_grant_meeting_minutes(uuid, integer, text),
--     admin_list_users(text, boolean, boolean, integer, integer),
--     admin_get_user_detail(uuid),
--     admin_revoke_user_sessions(uuid),
--     admin_reset_user_mfa(uuid),
--     admin_set_user_ban(uuid, boolean, text),
--     admin_list_payment_intents(text, text, uuid, integer, integer),
--     admin_get_payment_intent_audit(uuid),
--     admin_list_polar_webhooks(boolean, integer, integer),
--     admin_get_polar_webhook(text),
--     admin_list_active_cloud_meetings(integer),
--     admin_force_end_meeting(uuid, uuid),
--     admin_list_ai_ledger(uuid, text, integer, integer),
--     admin_list_feature_flags(),
--     admin_upsert_feature_flag(text, text, boolean, integer),
--     admin_delete_feature_flag(text),
--     admin_set_flag_override(text, text, uuid, boolean),
--     admin_delete_flag_override(text, text, uuid),
--     admin_list_instance_settings(),
--     admin_upsert_instance_setting(text, jsonb),
--     admin_list_dead_letters(integer, integer),
--     admin_get_dead_letter(uuid),
--     admin_replay_dead_letters(uuid[]),
--     admin_list_stuck_jobs(integer),
--     admin_query_audit_log(uuid, uuid, text, timestamptz, timestamptz, integer, integer),
--     admin_write_audit_log(uuid, text, text, uuid, jsonb),
--     admin_list_platform_admins(),
--     admin_upsert_platform_admin(text, text, text),
--     admin_revoke_platform_admin(uuid, text);
--   ALTER TABLE billing_subscriptions
--     DROP COLUMN IF EXISTS manual_override_expires_at,
--     DROP COLUMN IF EXISTS manual_seat_limit_override,
--     DROP COLUMN IF EXISTS manual_storage_limit_bytes_override,
--     DROP COLUMN IF EXISTS manual_override_reason,
--     DROP COLUMN IF EXISTS manual_override_by;
--   ALTER TABLE users
--     DROP COLUMN IF EXISTS banned_at,
--     DROP COLUMN IF EXISTS ban_reason,
--     DROP COLUMN IF EXISTS banned_by;
--   ALTER TABLE workspaces
--     DROP COLUMN IF EXISTS suspended_at,
--     DROP COLUMN IF EXISTS suspended_reason,
--     DROP COLUMN IF EXISTS suspended_by,
--     DROP COLUMN IF EXISTS allow_export_when_suspended;
--   DROP TABLE IF EXISTS platform_admin_step_ups, platform_admins;

-- ---------- 1. Platform Admins & Step-Up State ----------
CREATE TABLE platform_admins (
	user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
	role           text NOT NULL CHECK (role IN ('super_admin', 'billing_ops', 'support', 'auditor')),
	granted_by     uuid REFERENCES users(id) ON DELETE SET NULL,
	granted_reason text NOT NULL DEFAULT '',
	created_at     timestamptz NOT NULL DEFAULT now(),
	updated_at     timestamptz NOT NULL DEFAULT now(),
	revoked_at     timestamptz,
	revoked_by     uuid REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_platform_admins_active ON platform_admins (role) WHERE revoked_at IS NULL;

CREATE TRIGGER trg_platform_admins_updated_at
	BEFORE UPDATE ON platform_admins
	FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE platform_admin_step_ups (
	user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	session_id  text NOT NULL,
	verified_at timestamptz NOT NULL DEFAULT now(),
	expires_at  timestamptz NOT NULL,
	PRIMARY KEY (user_id, session_id)
);

CREATE INDEX idx_platform_admin_step_ups_expires ON platform_admin_step_ups (expires_at);

-- Never directly readable or writable by huriro_app; accessed only via SECURITY DEFINER functions & huriro_maint.
REVOKE ALL ON platform_admins, platform_admin_step_ups FROM PUBLIC;
REVOKE ALL ON platform_admins, platform_admin_step_ups FROM huriro_app;
GRANT SELECT ON platform_admins, platform_admin_step_ups TO huriro_maint;

-- ---------- 2. Expand: Suspension, User Bans & Manual Billing Overrides ----------
ALTER TABLE workspaces
	ADD COLUMN IF NOT EXISTS suspended_at timestamptz,
	ADD COLUMN IF NOT EXISTS suspended_reason text,
	ADD COLUMN IF NOT EXISTS suspended_by uuid REFERENCES users(id) ON DELETE SET NULL,
	ADD COLUMN IF NOT EXISTS allow_export_when_suspended boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_workspaces_suspended_at ON workspaces (suspended_at) WHERE suspended_at IS NOT NULL;

ALTER TABLE users
	ADD COLUMN IF NOT EXISTS banned_at timestamptz,
	ADD COLUMN IF NOT EXISTS ban_reason text,
	ADD COLUMN IF NOT EXISTS banned_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_banned_at ON users (banned_at) WHERE banned_at IS NOT NULL;

ALTER TABLE billing_subscriptions
	ADD COLUMN IF NOT EXISTS manual_override_expires_at timestamptz,
	ADD COLUMN IF NOT EXISTS manual_seat_limit_override integer,
	ADD COLUMN IF NOT EXISTS manual_storage_limit_bytes_override bigint,
	ADD COLUMN IF NOT EXISTS manual_override_reason text,
	ADD COLUMN IF NOT EXISTS manual_override_by uuid REFERENCES users(id) ON DELETE SET NULL;

-- ---------- 3. Runtime Non-Admin Auth Helper ----------
CREATE OR REPLACE FUNCTION is_user_banned(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT EXISTS (
		SELECT 1
		FROM public.users u
		WHERE u.id = p_user_id
			AND (u.banned_at IS NOT NULL OR u.deleted_at IS NOT NULL)
	);
$$;

-- ---------- 4. Admin Auth Guard & Step-Up Helpers ----------
CREATE OR REPLACE FUNCTION admin_assert_role(p_allowed_roles text[])
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_role text;
BEGIN
	v_admin_id := NULLIF(current_setting('app.platform_admin_id', true), '')::uuid;
	IF v_admin_id IS NULL THEN
		RAISE EXCEPTION 'platform admin context not set' USING ERRCODE = '42501';
	END IF;

	SELECT pa.role INTO v_role
	FROM public.platform_admins pa
	JOIN public.users u ON u.id = pa.user_id
	WHERE pa.user_id = v_admin_id
		AND pa.revoked_at IS NULL
		AND u.deleted_at IS NULL
		AND u.banned_at IS NULL;

	IF v_role IS NULL OR NOT (v_role = ANY(p_allowed_roles)) THEN
		RAISE EXCEPTION 'platform admin role not authorized' USING ERRCODE = '42501';
	END IF;

	RETURN v_admin_id;
END;
$$;

CREATE OR REPLACE FUNCTION admin_get_self_posture(p_user_id uuid, p_session_id text)
RETURNS TABLE (
	user_id uuid,
	email text,
	display_name text,
	is_admin boolean,
	role text,
	mfa_enabled boolean,
	passkey_count integer,
	banned_at timestamptz,
	step_up_expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
	SELECT
		u.id AS user_id,
		u.email::text AS email,
		u.display_name AS display_name,
		(pa.user_id IS NOT NULL AND pa.revoked_at IS NULL) AS is_admin,
		pa.role AS role,
		u.mfa_enabled AS mfa_enabled,
		(SELECT count(*)::int FROM auth.passkey pk WHERE pk.user_id = u.id) AS passkey_count,
		u.banned_at AS banned_at,
		su.expires_at AS step_up_expires_at
	FROM public.users u
	LEFT JOIN public.platform_admins pa ON pa.user_id = u.id
	LEFT JOIN public.platform_admin_step_ups su
		ON su.user_id = u.id
		AND su.session_id = p_session_id
		AND su.expires_at > now()
	WHERE u.id = p_user_id
		AND u.deleted_at IS NULL
	LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION admin_record_step_up(p_session_id text, p_ttl_seconds integer DEFAULT 900)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_expires timestamptz;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);
	v_expires := now() + make_interval(secs => GREATEST(60, LEAST(COALESCE(p_ttl_seconds, 900), 3600)));
	INSERT INTO public.platform_admin_step_ups (user_id, session_id, verified_at, expires_at)
	VALUES (v_admin_id, p_session_id, now(), v_expires)
	ON CONFLICT (user_id, session_id) DO UPDATE
	SET verified_at = now(), expires_at = EXCLUDED.expires_at;
	DELETE FROM public.platform_admin_step_ups WHERE expires_at <= now();
	RETURN v_expires;
END;
$$;

-- ---------- 5. Overview & SaaS KPIs ----------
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
			count(*) FILTER (WHERE w.deleted_at IS NULL AND w.created_at >= now() - interval '7 days')::int AS new_workspaces_7d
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
		'workspaces', (SELECT to_jsonb(ws_stats) FROM ws_stats),
		'billing', jsonb_build_object(
			'baseMrrCents', (SELECT base_mrr_cents FROM sub_stats),
			'meetingsMrrCents', (SELECT meetings_mrr_cents FROM addon_stats),
			'aiMrrCents', (SELECT ai_mrr_cents FROM ai_sub_stats),
			'totalMrrCents', (SELECT base_mrr_cents FROM sub_stats) + (SELECT meetings_mrr_cents FROM addon_stats) + (SELECT ai_mrr_cents FROM ai_sub_stats),
			'pastDueWorkspaces', (SELECT past_due_workspaces FROM sub_stats),
			'manualOverrideWorkspaces', (SELECT manual_override_workspaces FROM sub_stats)
		),
		'users', (SELECT to_jsonb(user_stats) FROM user_stats),
		'ai30d', (SELECT to_jsonb(ai_30d) FROM ai_30d),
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
		'series14d', COALESCE((SELECT jsonb_agg(to_jsonb(daily_series) ORDER BY day ASC) FROM daily_series), '[]'::jsonb)
	) INTO v_result;

	RETURN v_result;
END;
$$;

-- ---------- 6. Workspaces Metadata & Actions ----------
CREATE OR REPLACE FUNCTION admin_list_workspaces(
	p_query text DEFAULT NULL,
	p_plan text DEFAULT NULL,
	p_status text DEFAULT NULL,
	p_suspended boolean DEFAULT NULL,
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
	),
	counted AS (
		SELECT count(*)::bigint AS cnt FROM filtered
	)
	SELECT
		f.id, f.slug, f.name, f.plan, f.subscription_status, f.provider,
		f.seat_count, f.seat_limit, f.storage_bytes, f.storage_limit_bytes,
		f.suspended_at, f.suspended_reason, f.deleted_at, f.manual_override_expires_at,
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

CREATE OR REPLACE FUNCTION admin_set_workspace_suspension(
	p_workspace_id uuid,
	p_suspended boolean,
	p_reason text,
	p_allow_export boolean DEFAULT false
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
	v_admin_id := public.admin_assert_role(ARRAY['super_admin', 'support']);

	SELECT jsonb_build_object('suspendedAt', w.suspended_at, 'suspendedReason', w.suspended_reason, 'allowExportWhenSuspended', w.allow_export_when_suspended)
	INTO v_before
	FROM public.workspaces w WHERE w.id = p_workspace_id;

	IF v_before IS NULL THEN
		RETURN NULL;
	END IF;

	IF p_suspended THEN
		UPDATE public.workspaces
		SET
			suspended_at = COALESCE(suspended_at, now()),
			suspended_reason = p_reason,
			suspended_by = v_admin_id,
			allow_export_when_suspended = COALESCE(p_allow_export, false)
		WHERE id = p_workspace_id;
	ELSE
		UPDATE public.workspaces
		SET
			suspended_at = NULL,
			suspended_reason = NULL,
			suspended_by = NULL,
			allow_export_when_suspended = false
		WHERE id = p_workspace_id;
	END IF;

	SELECT jsonb_build_object('suspendedAt', w.suspended_at, 'suspendedReason', w.suspended_reason, 'allowExportWhenSuspended', w.allow_export_when_suspended)
	INTO v_after
	FROM public.workspaces w WHERE w.id = p_workspace_id;

	RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

CREATE OR REPLACE FUNCTION admin_set_workspace_deleted(
	p_workspace_id uuid,
	p_deleted boolean,
	p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_before jsonb;
	v_after jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin']);

	SELECT jsonb_build_object('deletedAt', w.deleted_at) INTO v_before
	FROM public.workspaces w WHERE w.id = p_workspace_id;
	IF v_before IS NULL THEN
		RETURN NULL;
	END IF;

	UPDATE public.workspaces
	SET deleted_at = CASE WHEN p_deleted THEN COALESCE(deleted_at, now()) ELSE NULL END
	WHERE id = p_workspace_id;

	SELECT jsonb_build_object('deletedAt', w.deleted_at) INTO v_after
	FROM public.workspaces w WHERE w.id = p_workspace_id;

	RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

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
	IF p_plan NOT IN ('free', 'pro', 'enterprise') THEN
		RAISE EXCEPTION 'invalid plan %', p_plan USING ERRCODE = '22023';
	END IF;

	v_default_seats := CASE p_plan WHEN 'enterprise' THEN 10000 WHEN 'pro' THEN 100 ELSE 5 END;
	v_default_storage := CASE p_plan WHEN 'enterprise' THEN 10995116277760 WHEN 'pro' THEN 107374182400 ELSE 1073741824 END;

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

CREATE OR REPLACE FUNCTION admin_extend_grace_period(
	p_workspace_id uuid,
	p_grace_ends_at timestamptz,
	p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_before jsonb;
	v_after jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support']);

	SELECT jsonb_build_object('status', bs.status, 'gracePeriodEndsAt', bs.grace_period_ends_at)
	INTO v_before
	FROM public.billing_subscriptions bs WHERE bs.workspace_id = p_workspace_id;

	IF v_before IS NULL THEN
		RETURN NULL;
	END IF;

	UPDATE public.billing_subscriptions
	SET
		status = CASE WHEN status = 'canceled' THEN 'past_due' ELSE status END,
		grace_period_ends_at = p_grace_ends_at,
		version = version + 1
	WHERE workspace_id = p_workspace_id;

	SELECT jsonb_build_object('status', bs.status, 'gracePeriodEndsAt', bs.grace_period_ends_at)
	INTO v_after
	FROM public.billing_subscriptions bs WHERE bs.workspace_id = p_workspace_id;

	RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

CREATE OR REPLACE FUNCTION admin_grant_ai_credits(
	p_workspace_id uuid,
	p_credits_delta bigint,
	p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_before_bal bigint;
	v_after_bal bigint;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin', 'billing_ops']);
	IF p_credits_delta = 0 THEN
		RAISE EXCEPTION 'credits delta must be non-zero' USING ERRCODE = '22023';
	END IF;

	IF NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id) THEN
		RETURN NULL;
	END IF;

	INSERT INTO public.billing_ai_subscriptions (workspace_id, tier, status, provider, currency)
	VALUES (p_workspace_id, 'none', 'inactive', 'manual', 'USD')
	ON CONFLICT (workspace_id) DO NOTHING;

	SELECT topup_credits_balance INTO v_before_bal
	FROM public.billing_ai_subscriptions WHERE workspace_id = p_workspace_id FOR UPDATE;

	v_after_bal := GREATEST(0, v_before_bal + p_credits_delta);

	UPDATE public.billing_ai_subscriptions
	SET topup_credits_balance = v_after_bal, version = version + 1
	WHERE workspace_id = p_workspace_id;

	INSERT INTO public.ai_credit_ledger (
		workspace_id, user_id, entry_type, credits_delta, metadata
	)
	VALUES (
		p_workspace_id, v_admin_id, 'adjustment', (v_after_bal - v_before_bal),
		jsonb_build_object('reason', p_reason, 'adminUserId', v_admin_id)
	);

	RETURN jsonb_build_object(
		'before', jsonb_build_object('topupCreditsBalance', v_before_bal),
		'after', jsonb_build_object('topupCreditsBalance', v_after_bal)
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_grant_meeting_minutes(
	p_workspace_id uuid,
	p_minutes_delta integer,
	p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_before_bal integer;
	v_after_bal integer;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops']);
	IF p_minutes_delta = 0 THEN
		RAISE EXCEPTION 'minutes delta must be non-zero' USING ERRCODE = '22023';
	END IF;

	IF NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id) THEN
		RETURN NULL;
	END IF;

	INSERT INTO public.billing_addon_subscriptions (workspace_id, addon_tier, status, provider, currency)
	VALUES (p_workspace_id, 'none', 'inactive', 'manual', 'USD')
	ON CONFLICT (workspace_id) DO NOTHING;

	SELECT topup_minutes_balance INTO v_before_bal
	FROM public.billing_addon_subscriptions WHERE workspace_id = p_workspace_id FOR UPDATE;

	v_after_bal := GREATEST(0, v_before_bal + p_minutes_delta);

	UPDATE public.billing_addon_subscriptions
	SET topup_minutes_balance = v_after_bal, version = version + 1
	WHERE workspace_id = p_workspace_id;

	RETURN jsonb_build_object(
		'before', jsonb_build_object('topupMinutesBalance', v_before_bal),
		'after', jsonb_build_object('topupMinutesBalance', v_after_bal)
	);
END;
$$;

-- ---------- 7. Users & Identity Metadata & Actions ----------
CREATE OR REPLACE FUNCTION admin_list_users(
	p_query text DEFAULT NULL,
	p_banned boolean DEFAULT NULL,
	p_mfa_only boolean DEFAULT NULL,
	p_limit integer DEFAULT 50,
	p_offset integer DEFAULT 0
)
RETURNS TABLE (
	id uuid,
	email text,
	display_name text,
	email_verified boolean,
	mfa_enabled boolean,
	passkey_count integer,
	active_session_count integer,
	workspace_count integer,
	banned_at timestamptz,
	ban_reason text,
	deleted_at timestamptz,
	created_at timestamptz,
	total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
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
			u.id,
			u.email::text AS email,
			u.display_name,
			u.email_verified,
			u.mfa_enabled,
			(SELECT count(*)::int FROM auth.passkey pk WHERE pk.user_id = u.id) AS passkey_count,
			(SELECT count(*)::int FROM auth.session s WHERE s.user_id = u.id AND s.expires_at > now()) AS active_session_count,
			(SELECT count(*)::int FROM public.memberships m WHERE m.user_id = u.id AND m.status = 'active') AS workspace_count,
			u.banned_at,
			u.ban_reason,
			u.deleted_at,
			u.created_at
		FROM public.users u
		WHERE (
				v_q IS NULL
				OR u.email::text ILIKE '%' || v_q || '%'
				OR u.display_name ILIKE '%' || v_q || '%'
				OR u.id::text = v_q
			)
			AND (
				p_banned IS NULL
				OR (p_banned = true AND u.banned_at IS NOT NULL)
				OR (p_banned = false AND u.banned_at IS NULL)
			)
			AND (
				p_mfa_only IS NULL
				OR (p_mfa_only = true AND (u.mfa_enabled = true OR EXISTS (SELECT 1 FROM auth.passkey pk WHERE pk.user_id = u.id)))
				OR (p_mfa_only = false AND u.mfa_enabled = false AND NOT EXISTS (SELECT 1 FROM auth.passkey pk WHERE pk.user_id = u.id))
			)
	),
	counted AS (
		SELECT count(*)::bigint AS cnt FROM filtered
	)
	SELECT
		f.id, f.email, f.display_name, f.email_verified, f.mfa_enabled,
		f.passkey_count, f.active_session_count, f.workspace_count,
		f.banned_at, f.ban_reason, f.deleted_at, f.created_at, c.cnt AS total_count
	FROM filtered f
	CROSS JOIN counted c
	ORDER BY f.created_at DESC
	LIMIT v_limit OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION admin_get_user_detail(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
	v_user jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	SELECT jsonb_build_object(
		'id', u.id,
		'email', u.email::text,
		'displayName', u.display_name,
		'emailVerified', u.email_verified,
		'mfaEnabled', u.mfa_enabled,
		'passkeyCount', (SELECT count(*)::int FROM auth.passkey pk WHERE pk.user_id = u.id),
		'activeSessionCount', (SELECT count(*)::int FROM auth.session s WHERE s.user_id = u.id AND s.expires_at > now()),
		'bannedAt', u.banned_at,
		'banReason', u.ban_reason,
		'bannedBy', u.banned_by,
		'deletedAt', u.deleted_at,
		'createdAt', u.created_at,
		'platformAdminRole', (SELECT pa.role FROM public.platform_admins pa WHERE pa.user_id = u.id AND pa.revoked_at IS NULL),
		'memberships', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'workspaceId', w.id,
				'workspaceSlug', w.slug::text,
				'workspaceName', w.name,
				'workspacePlan', w.plan,
				'roleKey', r.key,
				'status', m.status,
				'joinedAt', m.joined_at
			) ORDER BY m.joined_at DESC)
			FROM public.memberships m
			JOIN public.workspaces w ON w.id = m.workspace_id
			JOIN public.roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
			WHERE m.user_id = u.id
		), '[]'::jsonb)
	) INTO v_user
	FROM public.users u
	WHERE u.id = p_user_id;

	RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION admin_revoke_user_sessions(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
	v_sessions_deleted integer;
	v_tokens_revoked integer;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'support']);
	IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id) THEN
		RETURN NULL;
	END IF;

	DELETE FROM auth.session WHERE user_id = p_user_id;
	GET DIAGNOSTICS v_sessions_deleted = ROW_COUNT;

	UPDATE auth.oauth_access_token SET revoked = now() WHERE user_id = p_user_id AND revoked IS NULL;
	GET DIAGNOSTICS v_tokens_revoked = ROW_COUNT;

	UPDATE auth.oauth_refresh_token SET revoked = now() WHERE user_id = p_user_id AND revoked IS NULL;
	DELETE FROM public.platform_admin_step_ups WHERE user_id = p_user_id;

	RETURN jsonb_build_object('sessionsRevoked', v_sessions_deleted, 'oauthTokensRevoked', v_tokens_revoked);
END;
$$;

CREATE OR REPLACE FUNCTION admin_reset_user_mfa(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
	v_before_mfa boolean;
	v_deleted integer;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'support']);
	SELECT mfa_enabled INTO v_before_mfa FROM public.users WHERE id = p_user_id;
	IF v_before_mfa IS NULL THEN
		RETURN NULL;
	END IF;

	DELETE FROM auth.two_factor WHERE user_id = p_user_id;
	GET DIAGNOSTICS v_deleted = ROW_COUNT;
	UPDATE public.users SET mfa_enabled = false WHERE id = p_user_id;

	RETURN jsonb_build_object(
		'before', jsonb_build_object('mfaEnabled', v_before_mfa),
		'after', jsonb_build_object('mfaEnabled', false, 'twoFactorRowsRemoved', v_deleted)
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_set_user_ban(
	p_user_id uuid,
	p_banned boolean,
	p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_before jsonb;
	v_after jsonb;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin', 'support']);
	IF p_user_id = v_admin_id AND p_banned THEN
		RAISE EXCEPTION 'cannot ban self' USING ERRCODE = '42501';
	END IF;

	SELECT jsonb_build_object('bannedAt', u.banned_at, 'banReason', u.ban_reason) INTO v_before
	FROM public.users u WHERE u.id = p_user_id;
	IF v_before IS NULL THEN
		RETURN NULL;
	END IF;

	IF p_banned THEN
		UPDATE public.users
		SET banned_at = COALESCE(banned_at, now()), ban_reason = p_reason, banned_by = v_admin_id
		WHERE id = p_user_id;
		DELETE FROM auth.session WHERE user_id = p_user_id;
		UPDATE auth.oauth_access_token SET revoked = now() WHERE user_id = p_user_id AND revoked IS NULL;
		UPDATE auth.oauth_refresh_token SET revoked = now() WHERE user_id = p_user_id AND revoked IS NULL;
		DELETE FROM public.platform_admin_step_ups WHERE user_id = p_user_id;
	ELSE
		UPDATE public.users
		SET banned_at = NULL, ban_reason = NULL, banned_by = NULL
		WHERE id = p_user_id;
	END IF;

	SELECT jsonb_build_object('bannedAt', u.banned_at, 'banReason', u.ban_reason) INTO v_after
	FROM public.users u WHERE u.id = p_user_id;

	RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

-- ---------- 8. Billing Intents, Polar Webhooks, AI Ledger & Active Meetings ----------
CREATE OR REPLACE FUNCTION admin_list_payment_intents(
	p_status text DEFAULT NULL,
	p_provider text DEFAULT NULL,
	p_workspace_id uuid DEFAULT NULL,
	p_limit integer DEFAULT 50,
	p_offset integer DEFAULT 0
)
RETURNS TABLE (
	id uuid,
	workspace_id uuid,
	workspace_slug text,
	provider text,
	tx_ref text,
	provider_tx_id text,
	item text,
	country_code text,
	network text,
	payment_method text,
	usd_cents integer,
	expected_amount numeric,
	expected_currency text,
	status text,
	verify_attempts integer,
	failure_reason text,
	settled_at timestamptz,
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
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	WITH filtered AS (
		SELECT
			bpi.id, bpi.workspace_id, w.slug::text AS workspace_slug,
			bpi.provider, bpi.tx_ref, bpi.provider_tx_id, bpi.item,
			bpi.country_code, bpi.network, bpi.payment_method,
			bpi.usd_cents, bpi.expected_amount, bpi.expected_currency,
			bpi.status, bpi.verify_attempts, bpi.failure_reason,
			bpi.settled_at, bpi.created_at
		FROM public.billing_payment_intents bpi
		JOIN public.workspaces w ON w.id = bpi.workspace_id
		WHERE (p_status IS NULL OR p_status = '' OR bpi.status = p_status)
			AND (p_provider IS NULL OR p_provider = '' OR bpi.provider = p_provider)
			AND (p_workspace_id IS NULL OR bpi.workspace_id = p_workspace_id)
	),
	counted AS (SELECT count(*)::bigint AS cnt FROM filtered)
	SELECT
		f.id, f.workspace_id, f.workspace_slug, f.provider, f.tx_ref, f.provider_tx_id, f.item,
		f.country_code, f.network, f.payment_method, f.usd_cents, f.expected_amount, f.expected_currency,
		f.status, f.verify_attempts, f.failure_reason, f.settled_at, f.created_at, c.cnt AS total_count
	FROM filtered f
	CROSS JOIN counted c
	ORDER BY f.created_at DESC
	LIMIT v_limit OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION admin_get_payment_intent_audit(p_intent_id uuid)
RETURNS TABLE (
	id uuid,
	intent_id uuid,
	workspace_id uuid,
	tx_ref text,
	event_kind text,
	provider_status text,
	redacted_payload jsonb,
	created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	SELECT
		bpa.id, bpa.intent_id, bpa.workspace_id, bpi.tx_ref,
		bpa.event_kind, bpa.provider_status, bpa.redacted_payload, bpa.created_at
	FROM public.billing_payment_audit bpa
	JOIN public.billing_payment_intents bpi ON bpi.id = bpa.intent_id
	WHERE bpa.intent_id = p_intent_id
	ORDER BY bpa.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_polar_webhooks(
	p_failed_only boolean DEFAULT false,
	p_limit integer DEFAULT 50,
	p_offset integer DEFAULT 0
)
RETURNS TABLE (
	provider_event_id text,
	provider text,
	event_type text,
	workspace_id uuid,
	received_at timestamptz,
	processed_at timestamptz,
	last_error text,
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
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	WITH filtered AS (
		SELECT bwe.provider_event_id, bwe.provider, bwe.event_type, bwe.workspace_id,
			bwe.received_at, bwe.processed_at, bwe.last_error
		FROM public.billing_webhook_events bwe
		WHERE (NOT COALESCE(p_failed_only, false) OR bwe.last_error IS NOT NULL)
	),
	counted AS (SELECT count(*)::bigint AS cnt FROM filtered)
	SELECT f.provider_event_id, f.provider, f.event_type, f.workspace_id,
		f.received_at, f.processed_at, f.last_error, c.cnt AS total_count
	FROM filtered f
	CROSS JOIN counted c
	ORDER BY f.received_at DESC
	LIMIT v_limit OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION admin_get_polar_webhook(p_event_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_row jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops']);
	SELECT to_jsonb(bwe) INTO v_row
	FROM public.billing_webhook_events bwe
	WHERE bwe.provider_event_id = p_event_id;
	RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_active_cloud_meetings(p_limit integer DEFAULT 50)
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
		(SELECT count(*)::int FROM public.meeting_participants mp WHERE mp.meeting_id = m.id AND mp.joined_at IS NOT NULL AND mp.left_at IS NULL) AS active_participants,
		COALESCE(
			GREATEST(0, (ba.monthly_included_minutes - ba.period_minutes_used)) + ba.topup_minutes_balance,
			0
		)::int AS remaining_minutes
	FROM public.meetings m
	JOIN public.workspaces w ON w.id = m.workspace_id
	LEFT JOIN public.billing_addon_subscriptions ba ON ba.workspace_id = m.workspace_id
	WHERE m.status = 'active'
	ORDER BY m.started_at ASC NULLS LAST
	LIMIT v_limit;
END;
$$;

CREATE OR REPLACE FUNCTION admin_force_end_meeting(p_workspace_id uuid, p_meeting_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_tier text;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'support']);
	UPDATE public.meetings
	SET status = 'ended', ended_at = COALESCE(ended_at, now()), version = version + 1
	WHERE workspace_id = p_workspace_id AND id = p_meeting_id AND status = 'active'
	RETURNING tier INTO v_tier;
	RETURN v_tier;
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_ai_ledger(
	p_workspace_id uuid DEFAULT NULL,
	p_entry_type text DEFAULT NULL,
	p_limit integer DEFAULT 50,
	p_offset integer DEFAULT 0
)
RETURNS TABLE (
	id uuid,
	workspace_id uuid,
	workspace_slug text,
	user_id uuid,
	entry_type text,
	credits_delta bigint,
	provider_cost_usd_micros bigint,
	model text,
	tokens_in integer,
	tokens_out integer,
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
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	WITH filtered AS (
		SELECT
			l.id, l.workspace_id, w.slug::text AS workspace_slug,
			l.user_id, l.entry_type, l.credits_delta,
			l.provider_cost_usd_micros, l.model, l.tokens_in, l.tokens_out, l.created_at
		FROM public.ai_credit_ledger l
		JOIN public.workspaces w ON w.id = l.workspace_id
		WHERE (p_workspace_id IS NULL OR l.workspace_id = p_workspace_id)
			AND (p_entry_type IS NULL OR p_entry_type = '' OR l.entry_type = p_entry_type)
	),
	counted AS (SELECT count(*)::bigint AS cnt FROM filtered)
	SELECT
		f.id, f.workspace_id, f.workspace_slug, f.user_id, f.entry_type,
		f.credits_delta, f.provider_cost_usd_micros, f.model,
		f.tokens_in, f.tokens_out, f.created_at, c.cnt AS total_count
	FROM filtered f
	CROSS JOIN counted c
	ORDER BY f.created_at DESC
	LIMIT v_limit OFFSET v_offset;
END;
$$;

-- ---------- 9. Feature Flags & Instance Settings ----------
CREATE OR REPLACE FUNCTION admin_list_feature_flags()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_res jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);
	SELECT COALESCE(jsonb_agg(
		jsonb_build_object(
			'key', ff.key,
			'description', ff.description,
			'enabled', ff.enabled,
			'rollout', ff.rollout,
			'createdAt', ff.created_at,
			'updatedAt', ff.updated_at,
			'overrides', COALESCE((
				SELECT jsonb_agg(jsonb_build_object(
					'flagKey', ffo.flag_key,
					'scopeType', ffo.scope_type,
					'scopeId', ffo.scope_id,
					'enabled', ffo.enabled,
					'createdAt', ffo.created_at
				) ORDER BY ffo.created_at DESC)
				FROM public.feature_flag_overrides ffo WHERE ffo.flag_key = ff.key
			), '[]'::jsonb)
		) ORDER BY ff.key ASC
	), '[]'::jsonb) INTO v_res
	FROM public.feature_flags ff;
	RETURN v_res;
END;
$$;

CREATE OR REPLACE FUNCTION admin_upsert_feature_flag(
	p_key text,
	p_description text,
	p_enabled boolean,
	p_rollout integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_before jsonb;
	v_after jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin']);
	SELECT to_jsonb(ff) INTO v_before FROM public.feature_flags ff WHERE ff.key = p_key;

	INSERT INTO public.feature_flags (key, description, enabled, rollout)
	VALUES (p_key, COALESCE(p_description, ''), p_enabled, GREATEST(0, LEAST(COALESCE(p_rollout, 0), 100)))
	ON CONFLICT (key) DO UPDATE
	SET description = COALESCE(p_description, feature_flags.description),
		enabled = EXCLUDED.enabled,
		rollout = EXCLUDED.rollout,
		updated_at = now();

	SELECT to_jsonb(ff) INTO v_after FROM public.feature_flags ff WHERE ff.key = p_key;
	RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

CREATE OR REPLACE FUNCTION admin_set_flag_override(
	p_flag_key text,
	p_scope_type text,
	p_scope_id uuid,
	p_enabled boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin']);
	INSERT INTO public.feature_flag_overrides (flag_key, scope_type, scope_id, enabled)
	VALUES (p_flag_key, p_scope_type, p_scope_id, p_enabled)
	ON CONFLICT (flag_key, scope_type, scope_id) DO UPDATE SET enabled = EXCLUDED.enabled;
	RETURN jsonb_build_object('flagKey', p_flag_key, 'scopeType', p_scope_type, 'scopeId', p_scope_id, 'enabled', p_enabled);
END;
$$;

CREATE OR REPLACE FUNCTION admin_delete_flag_override(
	p_flag_key text,
	p_scope_type text,
	p_scope_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_deleted integer;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin']);
	DELETE FROM public.feature_flag_overrides
	WHERE flag_key = p_flag_key AND scope_type = p_scope_type AND scope_id = p_scope_id;
	GET DIAGNOSTICS v_deleted = ROW_COUNT;
	RETURN v_deleted > 0;
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_instance_settings()
RETURNS TABLE (key text, value jsonb, updated_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);
	RETURN QUERY SELECT s.key, s.value, s.updated_at FROM public.instance_settings s ORDER BY s.key ASC;
END;
$$;

CREATE OR REPLACE FUNCTION admin_upsert_instance_setting(p_key text, p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_before jsonb;
	v_after jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin']);
	IF p_key NOT IN ('workspace_creation', 'maintenance_read_only', 'global_announcement_banner') THEN
		RAISE EXCEPTION 'unsupported admin setting key %', p_key USING ERRCODE = '22023';
	END IF;

	SELECT s.value INTO v_before FROM public.instance_settings s WHERE s.key = p_key;

	INSERT INTO public.instance_settings (key, value)
	VALUES (p_key, p_value)
	ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

	SELECT s.value INTO v_after FROM public.instance_settings s WHERE s.key = p_key;
	RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

-- ---------- 10. Operations: Dead Letters & Stuck Jobs ----------
CREATE OR REPLACE FUNCTION admin_list_dead_letters(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS TABLE (
	id uuid,
	workspace_id uuid,
	aggregate text,
	aggregate_id uuid,
	event_type text,
	attempts integer,
	last_error text,
	created_at timestamptz,
	dead_lettered_at timestamptz,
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
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	WITH filtered AS (
		SELECT o.id, o.workspace_id, o.aggregate, o.aggregate_id, o.event_type,
			o.attempts, o.last_error, o.created_at, o.dead_lettered_at
		FROM public.outbox o
		WHERE o.dead_lettered_at IS NOT NULL
	),
	counted AS (SELECT count(*)::bigint AS cnt FROM filtered)
	SELECT f.id, f.workspace_id, f.aggregate, f.aggregate_id, f.event_type,
		f.attempts, f.last_error, f.created_at, f.dead_lettered_at, c.cnt AS total_count
	FROM filtered f
	CROSS JOIN counted c
	ORDER BY f.dead_lettered_at DESC
	LIMIT v_limit OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION admin_get_dead_letter(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_row jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);
	SELECT jsonb_build_object(
		'id', o.id,
		'workspaceId', o.workspace_id,
		'aggregate', o.aggregate,
		'aggregateId', o.aggregate_id,
		'eventType', o.event_type,
		'payload', o.payload,
		'attempts', o.attempts,
		'lastError', o.last_error,
		'createdAt', o.created_at,
		'deadLetteredAt', o.dead_lettered_at
	) INTO v_row
	FROM public.outbox o
	WHERE o.id = p_id AND o.dead_lettered_at IS NOT NULL;
	RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION admin_replay_dead_letters(p_ids uuid[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_count integer;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin']);
	IF p_ids IS NOT NULL THEN
		UPDATE public.outbox
		SET dead_lettered_at = NULL, attempts = 0, last_error = NULL, next_attempt_at = NULL
		WHERE dead_lettered_at IS NOT NULL AND id = ANY(p_ids);
	ELSE
		UPDATE public.outbox
		SET dead_lettered_at = NULL, attempts = 0, last_error = NULL, next_attempt_at = NULL
		WHERE dead_lettered_at IS NOT NULL;
	END IF;
	GET DIAGNOSTICS v_count = ROW_COUNT;
	RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_stuck_jobs(p_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 50), 200));
	v_exports jsonb;
	v_imports jsonb;
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	SELECT COALESCE(jsonb_agg(row_to_json(e)), '[]'::jsonb) INTO v_exports
	FROM (
		SELECT we.id, we.workspace_id AS "workspaceId", w.slug::text AS "workspaceSlug",
			we.scope_type AS "scopeType", we.format, we.status, we.byte_size AS "byteSize",
			we.error_detail AS "errorDetail", we.created_at AS "createdAt", we.updated_at AS "updatedAt"
		FROM public.workspace_exports we
		JOIN public.workspaces w ON w.id = we.workspace_id
		WHERE we.status IN ('pending', 'processing', 'failed')
		ORDER BY we.updated_at DESC
		LIMIT v_limit
	) e;

	SELECT COALESCE(jsonb_agg(row_to_json(i)), '[]'::jsonb) INTO v_imports
	FROM (
		SELECT ij.id, ij.workspace_id AS "workspaceId", w.slug::text AS "workspaceSlug",
			ij.source, ij.status, ij.created_at AS "createdAt", ij.updated_at AS "updatedAt"
		FROM public.import_jobs ij
		JOIN public.workspaces w ON w.id = ij.workspace_id
		WHERE ij.status IN ('pending', 'running', 'failed')
		ORDER BY ij.updated_at DESC
		LIMIT v_limit
	) i;

	RETURN jsonb_build_object('exports', v_exports, 'imports', v_imports);
END;
$$;

-- ---------- 11. Audit Log Explorer & Writer ----------
CREATE OR REPLACE FUNCTION admin_query_audit_log(
	p_workspace_id uuid DEFAULT NULL,
	p_actor_id uuid DEFAULT NULL,
	p_action text DEFAULT NULL,
	p_from timestamptz DEFAULT NULL,
	p_to timestamptz DEFAULT NULL,
	p_limit integer DEFAULT 50,
	p_offset integer DEFAULT 0
)
RETURNS TABLE (
	id uuid,
	workspace_id uuid,
	actor_type text,
	actor_id uuid,
	actor_email text,
	action text,
	target_type text,
	target_id uuid,
	ip_hash text,
	metadata jsonb,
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
	v_action text := NULLIF(trim(COALESCE(p_action, '')), '');
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);

	RETURN QUERY
	WITH filtered AS (
		SELECT
			al.id, al.workspace_id, al.actor_type, al.actor_id,
			u.email::text AS actor_email,
			al.action, al.target_type, al.target_id, al.ip_hash, al.metadata, al.created_at
		FROM public.audit_log al
		LEFT JOIN public.users u ON u.id = al.actor_id
		WHERE (p_workspace_id IS NULL OR al.workspace_id = p_workspace_id)
			AND (p_actor_id IS NULL OR al.actor_id = p_actor_id)
			AND (v_action IS NULL OR al.action ILIKE '%' || v_action || '%')
			AND (p_from IS NULL OR al.created_at >= p_from)
			AND (p_to IS NULL OR al.created_at <= p_to)
	),
	counted AS (SELECT count(*)::bigint AS cnt FROM filtered)
	SELECT
		f.id, f.workspace_id, f.actor_type, f.actor_id, f.actor_email,
		f.action, f.target_type, f.target_id, f.ip_hash, f.metadata, f.created_at,
		c.cnt AS total_count
	FROM filtered f
	CROSS JOIN counted c
	ORDER BY f.created_at DESC
	LIMIT v_limit OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION admin_write_audit_log(
	p_workspace_id uuid,
	p_action text,
	p_target_type text,
	p_target_id uuid,
	p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_id uuid;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin', 'billing_ops', 'support', 'auditor']);
	INSERT INTO public.audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
	VALUES (p_workspace_id, 'user', v_admin_id, p_action, p_target_type, p_target_id, COALESCE(p_metadata, '{}'::jsonb))
	RETURNING id INTO v_id;
	RETURN v_id;
END;
$$;

-- ---------- 12. Platform Admin Team Management ----------
CREATE OR REPLACE FUNCTION admin_list_platform_admins()
RETURNS TABLE (
	user_id uuid,
	email text,
	display_name text,
	role text,
	mfa_enabled boolean,
	passkey_count integer,
	granted_by uuid,
	granted_reason text,
	created_at timestamptz,
	updated_at timestamptz,
	revoked_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'auditor']);

	RETURN QUERY
	SELECT
		pa.user_id,
		u.email::text AS email,
		u.display_name,
		pa.role,
		u.mfa_enabled,
		(SELECT count(*)::int FROM auth.passkey pk WHERE pk.user_id = u.id) AS passkey_count,
		pa.granted_by,
		pa.granted_reason,
		pa.created_at,
		pa.updated_at,
		pa.revoked_at
	FROM public.platform_admins pa
	JOIN public.users u ON u.id = pa.user_id
	ORDER BY pa.revoked_at NULLS FIRST, pa.created_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION admin_upsert_platform_admin(
	p_email text,
	p_role text,
	p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_target_id uuid;
	v_prev_role text;
	v_super_count integer;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);
	IF p_role NOT IN ('super_admin', 'billing_ops', 'support', 'auditor') THEN
		RAISE EXCEPTION 'invalid admin role %', p_role USING ERRCODE = '22023';
	END IF;

	SELECT u.id INTO v_target_id
	FROM public.users u
	WHERE u.email = lower(trim(p_email))::citext AND u.deleted_at IS NULL
	LIMIT 1;

	IF v_target_id IS NULL THEN
		RETURN NULL;
	END IF;

	SELECT pa.role INTO v_prev_role
	FROM public.platform_admins pa
	WHERE pa.user_id = v_target_id AND pa.revoked_at IS NULL;

	IF v_prev_role = 'super_admin' AND p_role <> 'super_admin' THEN
		SELECT count(*)::int INTO v_super_count
		FROM public.platform_admins pa WHERE pa.role = 'super_admin' AND pa.revoked_at IS NULL;
		IF v_super_count <= 1 THEN
			RAISE EXCEPTION 'cannot downgrade last active super_admin' USING ERRCODE = 'P0001';
		END IF;
	END IF;

	INSERT INTO public.platform_admins (user_id, role, granted_by, granted_reason, revoked_at, revoked_by)
	VALUES (v_target_id, p_role, v_admin_id, p_reason, NULL, NULL)
	ON CONFLICT (user_id) DO UPDATE
	SET role = EXCLUDED.role,
		granted_by = v_admin_id,
		granted_reason = p_reason,
		revoked_at = NULL,
		revoked_by = NULL,
		updated_at = now();

	RETURN jsonb_build_object(
		'userId', v_target_id,
		'beforeRole', v_prev_role,
		'afterRole', p_role
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_revoke_platform_admin(p_user_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_prev_role text;
	v_super_count integer;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);
	SELECT pa.role INTO v_prev_role
	FROM public.platform_admins pa
	WHERE pa.user_id = p_user_id AND pa.revoked_at IS NULL;

	IF v_prev_role IS NULL THEN
		RETURN NULL;
	END IF;

	IF v_prev_role = 'super_admin' THEN
		SELECT count(*)::int INTO v_super_count
		FROM public.platform_admins pa WHERE pa.role = 'super_admin' AND pa.revoked_at IS NULL;
		IF v_super_count <= 1 THEN
			RAISE EXCEPTION 'cannot revoke last active super_admin' USING ERRCODE = 'P0001';
		END IF;
	END IF;

	UPDATE public.platform_admins
	SET revoked_at = now(), revoked_by = v_admin_id, updated_at = now()
	WHERE user_id = p_user_id;

	DELETE FROM public.platform_admin_step_ups WHERE user_id = p_user_id;

	RETURN jsonb_build_object('userId', p_user_id, 'revokedRole', v_prev_role);
END;
$$;

-- ---------- 13. Function Execution Grants ----------
REVOKE ALL ON FUNCTION
	is_user_banned(uuid),
	admin_assert_role(text[]),
	admin_get_self_posture(uuid, text),
	admin_record_step_up(text, integer),
	admin_overview_kpis(),
	admin_list_workspaces(text, text, text, boolean, integer, integer),
	admin_get_workspace_detail(uuid),
	admin_set_workspace_suspension(uuid, boolean, text, boolean),
	admin_set_workspace_deleted(uuid, boolean, text),
	admin_set_workspace_plan_override(uuid, text, timestamptz, integer, bigint, text),
	admin_extend_grace_period(uuid, timestamptz, text),
	admin_grant_ai_credits(uuid, bigint, text),
	admin_grant_meeting_minutes(uuid, integer, text),
	admin_list_users(text, boolean, boolean, integer, integer),
	admin_get_user_detail(uuid),
	admin_revoke_user_sessions(uuid),
	admin_reset_user_mfa(uuid),
	admin_set_user_ban(uuid, boolean, text),
	admin_list_payment_intents(text, text, uuid, integer, integer),
	admin_get_payment_intent_audit(uuid),
	admin_list_polar_webhooks(boolean, integer, integer),
	admin_get_polar_webhook(text),
	admin_list_active_cloud_meetings(integer),
	admin_force_end_meeting(uuid, uuid),
	admin_list_ai_ledger(uuid, text, integer, integer),
	admin_list_feature_flags(),
	admin_upsert_feature_flag(text, text, boolean, integer),
	admin_set_flag_override(text, text, uuid, boolean),
	admin_delete_flag_override(text, text, uuid),
	admin_list_instance_settings(),
	admin_upsert_instance_setting(text, jsonb),
	admin_list_dead_letters(integer, integer),
	admin_get_dead_letter(uuid),
	admin_replay_dead_letters(uuid[]),
	admin_list_stuck_jobs(integer),
	admin_query_audit_log(uuid, uuid, text, timestamptz, timestamptz, integer, integer),
	admin_write_audit_log(uuid, text, text, uuid, jsonb),
	admin_list_platform_admins(),
	admin_upsert_platform_admin(text, text, text),
	admin_revoke_platform_admin(uuid, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
	is_user_banned(uuid),
	admin_assert_role(text[]),
	admin_get_self_posture(uuid, text),
	admin_record_step_up(text, integer),
	admin_overview_kpis(),
	admin_list_workspaces(text, text, text, boolean, integer, integer),
	admin_get_workspace_detail(uuid),
	admin_set_workspace_suspension(uuid, boolean, text, boolean),
	admin_set_workspace_deleted(uuid, boolean, text),
	admin_set_workspace_plan_override(uuid, text, timestamptz, integer, bigint, text),
	admin_extend_grace_period(uuid, timestamptz, text),
	admin_grant_ai_credits(uuid, bigint, text),
	admin_grant_meeting_minutes(uuid, integer, text),
	admin_list_users(text, boolean, boolean, integer, integer),
	admin_get_user_detail(uuid),
	admin_revoke_user_sessions(uuid),
	admin_reset_user_mfa(uuid),
	admin_set_user_ban(uuid, boolean, text),
	admin_list_payment_intents(text, text, uuid, integer, integer),
	admin_get_payment_intent_audit(uuid),
	admin_list_polar_webhooks(boolean, integer, integer),
	admin_get_polar_webhook(text),
	admin_list_active_cloud_meetings(integer),
	admin_force_end_meeting(uuid, uuid),
	admin_list_ai_ledger(uuid, text, integer, integer),
	admin_list_feature_flags(),
	admin_upsert_feature_flag(text, text, boolean, integer),
	admin_set_flag_override(text, text, uuid, boolean),
	admin_delete_flag_override(text, text, uuid),
	admin_list_instance_settings(),
	admin_upsert_instance_setting(text, jsonb),
	admin_list_dead_letters(integer, integer),
	admin_get_dead_letter(uuid),
	admin_replay_dead_letters(uuid[]),
	admin_list_stuck_jobs(integer),
	admin_query_audit_log(uuid, uuid, text, timestamptz, timestamptz, integer, integer),
	admin_write_audit_log(uuid, text, text, uuid, jsonb),
	admin_list_platform_admins(),
	admin_upsert_platform_admin(text, text, text),
	admin_revoke_platform_admin(uuid, text)
TO huriro_app;
