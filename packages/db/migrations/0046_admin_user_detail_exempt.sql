-- 0046_admin_user_detail_exempt.sql — Expose workspaceLimitsExempt on admin_get_user_detail memberships.
--
-- Rollback note:
--   Re-apply 0043_cloud_admin_backoffice.sql definition for admin_get_user_detail(uuid).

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
				'workspaceLimitsExempt', (w.limits_exempt = true AND (w.limits_exempt_expires_at IS NULL OR w.limits_exempt_expires_at > now())),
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

REVOKE ALL ON FUNCTION admin_get_user_detail(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_get_user_detail(uuid) TO huriro_app;
