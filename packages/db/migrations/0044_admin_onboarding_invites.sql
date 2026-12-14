-- 0044_admin_onboarding_invites.sql — Cloud admin first-run bootstrap & staff invite links.
--
-- Design invariants:
--   * platform_admin_invites is a system table revoked from huriro_app (ADR-0041).
--   * All reads/mutations run through narrow SECURITY DEFINER functions; token hashes
--     are never returned to callers.
--   * Zero customer content tables are accessed.
--
-- Rollback note:
--   DROP FUNCTION IF EXISTS
--     admin_bootstrap_status(),
--     admin_verify_bootstrap_token(text),
--     admin_complete_bootstrap(uuid, text, text),
--     admin_create_invite(text, text, text, timestamptz, text),
--     admin_list_invites(),
--     admin_revoke_invite(uuid),
--     admin_peek_invite(text),
--     admin_accept_invite(text, uuid, text);
--   DROP TABLE IF EXISTS platform_admin_invites;

-- ---------- 1. Staff Invitations Table ----------
CREATE TABLE platform_admin_invites (
	id          uuid PRIMARY KEY DEFAULT uuidv7(),
	email       citext NOT NULL,
	role        text NOT NULL CHECK (role IN ('super_admin', 'billing_ops', 'support', 'auditor')),
	token_hash  text NOT NULL UNIQUE,
	invited_by  uuid REFERENCES users(id) ON DELETE SET NULL,
	reason      text NOT NULL DEFAULT '',
	expires_at  timestamptz NOT NULL,
	accepted_at timestamptz,
	accepted_by uuid REFERENCES users(id) ON DELETE SET NULL,
	revoked_at  timestamptz,
	revoked_by  uuid REFERENCES users(id) ON DELETE SET NULL,
	created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_platform_admin_invites_email
	ON platform_admin_invites (email)
	WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE INDEX idx_platform_admin_invites_expires
	ON platform_admin_invites (expires_at);

-- Never directly readable or writable by huriro_app; accessed only via SECURITY DEFINER functions & huriro_maint.
REVOKE ALL ON platform_admin_invites FROM PUBLIC;
REVOKE ALL ON platform_admin_invites FROM huriro_app;
GRANT SELECT ON platform_admin_invites TO huriro_maint;

-- ---------- 2. First-Admin Bootstrap Helpers ----------
CREATE OR REPLACE FUNCTION admin_bootstrap_status()
RETURNS TABLE (
	needs_bootstrap boolean,
	active_admin_count integer,
	has_bootstrap_token boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	WITH counts AS (
		SELECT count(*)::int AS active_admin_count
		FROM public.platform_admins pa
		JOIN public.users u ON u.id = pa.user_id
		WHERE pa.revoked_at IS NULL
			AND u.deleted_at IS NULL
			AND u.banned_at IS NULL
	),
	tok AS (
		SELECT value #>> '{}' AS val
		FROM public.huriro_bootstrap
		WHERE key = 'admin_bootstrap_token_hash'
		LIMIT 1
	)
	SELECT
		(c.active_admin_count = 0) AS needs_bootstrap,
		c.active_admin_count,
		EXISTS (
			SELECT 1 FROM tok t
			WHERE t.val IS NOT NULL
				AND length(t.val) > 0
				AND t.val <> 'consumed'
		) AS has_bootstrap_token
	FROM counts c;
$$;

CREATE OR REPLACE FUNCTION admin_verify_bootstrap_token(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_active_count integer;
	v_stored text;
BEGIN
	SELECT count(*)::int INTO v_active_count
	FROM public.platform_admins pa
	JOIN public.users u ON u.id = pa.user_id
	WHERE pa.revoked_at IS NULL
		AND u.deleted_at IS NULL
		AND u.banned_at IS NULL;

	IF v_active_count > 0 THEN
		RETURN jsonb_build_object('status', 'already_bootstrapped');
	END IF;

	SELECT value #>> '{}' INTO v_stored
	FROM public.huriro_bootstrap
	WHERE key = 'admin_bootstrap_token_hash'
	LIMIT 1;

	IF v_stored IS NULL OR v_stored = '' OR v_stored = 'consumed' THEN
		RETURN jsonb_build_object('status', 'invalid');
	END IF;

	IF lower(v_stored) = lower(trim(COALESCE(p_token_hash, ''))) THEN
		RETURN jsonb_build_object('status', 'valid');
	END IF;

	RETURN jsonb_build_object('status', 'invalid');
END;
$$;

CREATE OR REPLACE FUNCTION admin_complete_bootstrap(
	p_user_id uuid,
	p_token_hash text,
	p_email text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_active_count integer;
	v_stored text;
	v_user_id uuid := p_user_id;
BEGIN
	PERFORM pg_advisory_xact_lock(72819402);

	SELECT count(*)::int INTO v_active_count
	FROM public.platform_admins pa
	JOIN public.users u ON u.id = pa.user_id
	WHERE pa.revoked_at IS NULL
		AND u.deleted_at IS NULL
		AND u.banned_at IS NULL;

	IF v_active_count > 0 THEN
		RAISE EXCEPTION 'admin_already_bootstrapped' USING ERRCODE = 'P0001';
	END IF;

	SELECT value #>> '{}' INTO v_stored
	FROM public.huriro_bootstrap
	WHERE key = 'admin_bootstrap_token_hash'
	LIMIT 1;

	IF v_stored IS NULL OR v_stored = '' OR v_stored = 'consumed' OR lower(v_stored) <> lower(trim(COALESCE(p_token_hash, ''))) THEN
		RAISE EXCEPTION 'invalid_bootstrap_token' USING ERRCODE = '28000';
	END IF;

	IF v_user_id IS NULL AND p_email IS NOT NULL THEN
		SELECT u.id INTO v_user_id
		FROM public.users u
		WHERE u.email = lower(trim(p_email))::citext
			AND u.deleted_at IS NULL
		LIMIT 1;
	END IF;

	IF v_user_id IS NULL THEN
		RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'P0002';
	END IF;

	UPDATE public.users
	SET email_verified = true
	WHERE id = v_user_id;

	INSERT INTO public.platform_admins (user_id, role, granted_by, granted_reason, revoked_at, revoked_by)
	VALUES (v_user_id, 'super_admin', v_user_id, 'bootstrapped via apps/admin first-admin setup', NULL, NULL)
	ON CONFLICT (user_id) DO UPDATE
	SET role = 'super_admin',
		granted_by = v_user_id,
		granted_reason = EXCLUDED.granted_reason,
		revoked_at = NULL,
		revoked_by = NULL,
		updated_at = now();

	INSERT INTO public.instance_settings (key, value)
	VALUES ('instance_admin_user_id', to_jsonb(v_user_id::text))
	ON CONFLICT (key) DO NOTHING;

	UPDATE public.huriro_bootstrap
	SET value = '"consumed"'::jsonb
	WHERE key = 'admin_bootstrap_token_hash';

	INSERT INTO public.audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
	VALUES (
		NULL,
		'user',
		v_user_id,
		'admin.bootstrap.completed',
		'user',
		v_user_id,
		jsonb_build_object('role', 'super_admin')
	);

	RETURN v_user_id;
END;
$$;

-- ---------- 3. Staff Invite Functions ----------
CREATE OR REPLACE FUNCTION admin_create_invite(
	p_email text,
	p_role text,
	p_token_hash text,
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
	v_email citext;
	v_row public.platform_admin_invites%ROWTYPE;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);
	IF p_role NOT IN ('super_admin', 'billing_ops', 'support', 'auditor') THEN
		RAISE EXCEPTION 'invalid admin role %', p_role USING ERRCODE = '22023';
	END IF;
	v_email := lower(trim(p_email))::citext;

	UPDATE public.platform_admin_invites
	SET revoked_at = now(),
		revoked_by = v_admin_id
	WHERE email = v_email
		AND accepted_at IS NULL
		AND revoked_at IS NULL;

	INSERT INTO public.platform_admin_invites (email, role, token_hash, invited_by, reason, expires_at)
	VALUES (v_email, p_role, p_token_hash, v_admin_id, COALESCE(p_reason, ''), p_expires_at)
	RETURNING * INTO v_row;

	RETURN jsonb_build_object(
		'id', v_row.id,
		'email', v_row.email::text,
		'role', v_row.role,
		'expiresAt', v_row.expires_at,
		'createdAt', v_row.created_at
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_invites()
RETURNS TABLE (
	id uuid,
	email text,
	role text,
	invited_by uuid,
	invited_by_email text,
	reason text,
	expires_at timestamptz,
	accepted_at timestamptz,
	revoked_at timestamptz,
	created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
	PERFORM public.admin_assert_role(ARRAY['super_admin', 'auditor']);

	RETURN QUERY
	SELECT
		i.id,
		i.email::text AS email,
		i.role,
		i.invited_by,
		u.email::text AS invited_by_email,
		i.reason,
		i.expires_at,
		i.accepted_at,
		i.revoked_at,
		i.created_at
	FROM public.platform_admin_invites i
	LEFT JOIN public.users u ON u.id = i.invited_by
	ORDER BY i.created_at DESC
	LIMIT 100;
END;
$$;

CREATE OR REPLACE FUNCTION admin_revoke_invite(p_invite_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_admin_id uuid;
	v_row public.platform_admin_invites%ROWTYPE;
BEGIN
	v_admin_id := public.admin_assert_role(ARRAY['super_admin']);

	UPDATE public.platform_admin_invites
	SET revoked_at = now(),
		revoked_by = v_admin_id
	WHERE id = p_invite_id
		AND accepted_at IS NULL
		AND revoked_at IS NULL
	RETURNING * INTO v_row;

	IF v_row.id IS NULL THEN
		RETURN NULL;
	END IF;

	RETURN jsonb_build_object(
		'id', v_row.id,
		'email', v_row.email::text,
		'role', v_row.role
	);
END;
$$;

CREATE OR REPLACE FUNCTION admin_peek_invite(p_token_hash text)
RETURNS TABLE (
	id uuid,
	email text,
	role text,
	expires_at timestamptz,
	user_exists boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
	SELECT
		i.id,
		i.email::text AS email,
		i.role,
		i.expires_at,
		EXISTS (
			SELECT 1
			FROM public.users u
			WHERE u.email = i.email
				AND u.deleted_at IS NULL
		) AS user_exists
	FROM public.platform_admin_invites i
	WHERE i.token_hash = p_token_hash
		AND i.accepted_at IS NULL
		AND i.revoked_at IS NULL
		AND i.expires_at > now()
	LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION admin_accept_invite(
	p_token_hash text,
	p_user_id uuid,
	p_user_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
	v_invite public.platform_admin_invites%ROWTYPE;
	v_user_id uuid := p_user_id;
BEGIN
	SELECT * INTO v_invite
	FROM public.platform_admin_invites
	WHERE token_hash = p_token_hash
	FOR UPDATE;

	IF v_invite.id IS NULL
		OR v_invite.accepted_at IS NOT NULL
		OR v_invite.revoked_at IS NOT NULL
		OR v_invite.expires_at <= now()
		OR lower(trim(p_user_email))::citext <> v_invite.email THEN
		RETURN NULL;
	END IF;

	IF v_user_id IS NULL THEN
		SELECT u.id INTO v_user_id
		FROM public.users u
		WHERE u.email = v_invite.email
			AND u.deleted_at IS NULL
		LIMIT 1;
	END IF;

	IF v_user_id IS NULL THEN
		RETURN NULL;
	END IF;

	UPDATE public.platform_admin_invites
	SET accepted_at = now(),
		accepted_by = v_user_id
	WHERE id = v_invite.id;

	UPDATE public.users
	SET email_verified = true
	WHERE id = v_user_id;

	INSERT INTO public.platform_admins (user_id, role, granted_by, granted_reason, revoked_at, revoked_by)
	VALUES (
		v_user_id,
		v_invite.role,
		v_invite.invited_by,
		COALESCE(NULLIF(v_invite.reason, ''), 'Accepted platform admin invite'),
		NULL,
		NULL
	)
	ON CONFLICT (user_id) DO UPDATE
	SET role = EXCLUDED.role,
		granted_by = EXCLUDED.granted_by,
		granted_reason = EXCLUDED.granted_reason,
		revoked_at = NULL,
		revoked_by = NULL,
		updated_at = now();

	INSERT INTO public.audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
	VALUES (
		NULL,
		'user',
		v_user_id,
		'admin.invite.accepted',
		'user',
		v_user_id,
		jsonb_build_object(
			'inviteId', v_invite.id,
			'role', v_invite.role,
			'invitedBy', v_invite.invited_by
		)
	);

	RETURN jsonb_build_object(
		'userId', v_user_id,
		'email', v_invite.email::text,
		'role', v_invite.role
	);
END;
$$;

-- ---------- 4. Function Execution Grants ----------
REVOKE ALL ON FUNCTION
	admin_bootstrap_status(),
	admin_verify_bootstrap_token(text),
	admin_complete_bootstrap(uuid, text, text),
	admin_create_invite(text, text, text, timestamptz, text),
	admin_list_invites(),
	admin_revoke_invite(uuid),
	admin_peek_invite(text),
	admin_accept_invite(text, uuid, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
	admin_bootstrap_status(),
	admin_verify_bootstrap_token(text),
	admin_complete_bootstrap(uuid, text, text),
	admin_create_invite(text, text, text, timestamptz, text),
	admin_list_invites(),
	admin_revoke_invite(uuid),
	admin_peek_invite(text),
	admin_accept_invite(text, uuid, text)
TO huriro_app;
