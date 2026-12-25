/**
 * Tenancy persistence. Every function takes the transaction handle from
 * withWorkspace/withSystem — never a raw pool — so queries can't escape tenant
 * scoping (§12.4).
 */
import { type Queryable, uuid7 } from '@huriro/db'
import type { AclResourceType } from '@huriro/domain'

export interface WorkspaceRow {
	id: string
	slug: string
	name: string
}

export async function insertWorkspace(
	tx: Queryable,
	args: { slug: string; name: string }
): Promise<WorkspaceRow> {
	// Bootstrap ordering: the tenant context must exist BEFORE the insert.
	// `INSERT ... RETURNING` re-reads the row under the SELECT policy, and
	// workspaces_member_visibility only admits `id = app.workspace_id` (or a
	// workspace the user already belongs to — impossible for a brand-new one).
	// Pre-generating the uuidv7 lets us set the context first, so the row
	// passes both the INSERT WITH CHECK and the RETURNING re-read.
	const id = uuid7()
	await tx`SELECT set_config('app.workspace_id', ${id}, true)`
	const [row] = await tx<WorkspaceRow[]>`
		INSERT INTO workspaces (id, slug, name) VALUES (${id}, ${args.slug}, ${args.name})
		RETURNING id, slug, name
	`
	return row!
}

export async function insertRole(
	tx: Queryable,
	args: { workspaceId: string; key: string; name: string; rank: number }
): Promise<string> {
	const [row] = await tx<{ id: string }[]>`
		INSERT INTO roles (workspace_id, key, name, is_system, rank)
		VALUES (${args.workspaceId}, ${args.key}, ${args.name}, true, ${args.rank})
		RETURNING id
	`
	return row!.id
}

export async function insertRolePermission(
	tx: Queryable,
	args: { workspaceId: string; roleId: string; permission: string }
) {
	await tx`
		INSERT INTO role_permissions (workspace_id, role_id, permission)
		VALUES (${args.workspaceId}, ${args.roleId}, ${args.permission})
	`
}

export async function insertMembership(
	tx: Queryable,
	args: { workspaceId: string; userId: string; roleId: string }
): Promise<void> {
	// memberships' PK is (workspace_id, user_id) — no surrogate id to return.
	await tx`
		INSERT INTO memberships (workspace_id, user_id, role_id)
		VALUES (${args.workspaceId}, ${args.userId}, ${args.roleId})
	`
}

export async function insertUser(
	tx: Queryable,
	args: { email: string; displayName: string }
): Promise<string> {
	const [row] = await tx<{ id: string }[]>`
		INSERT INTO users (email, display_name)
		VALUES (${args.email}, ${args.displayName})
		RETURNING id
	`
	return row!.id
}

export async function findUserByEmail(tx: Queryable, email: string): Promise<{ id: string } | undefined> {
	const [row] = await tx<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`
	return row
}

// ---------- invitations ----------

export interface InvitationRow {
	id: string
	workspaceId: string
	email: string
	roleId: string
	status: string
	expiresAt: Date
}

/**
 * Insert-or-resend upsert keyed on the partial unique index
 * `uq_invitations_pending` (workspace_id, email WHERE status = 'pending').
 * A live pending invite — even an expired one — is renewed in place: the token
 * rotates (old links die), the expiry extends, role/inviter track the latest
 * intent. Accepted/revoked/expired rows don't match the index predicate, so
 * re-invites after those insert a fresh row — exactly the schema's contract.
 * `inserted` discriminates via the xmax system column (0 ⟺ freshly inserted).
 */
export async function upsertPendingInvitation(
	tx: Queryable,
	args: {
		workspaceId: string
		email: string
		roleId: string
		tokenHash: string
		invitedBy: string
		expiresAt: Date
	}
): Promise<{ id: string; inserted: boolean }> {
	const [row] = await tx<{ id: string; inserted: boolean }[]>`
		INSERT INTO invitations (workspace_id, email, role_id, token_hash, invited_by, expires_at)
		VALUES (${args.workspaceId}, ${args.email}, ${args.roleId}, ${args.tokenHash}, ${args.invitedBy}, ${args.expiresAt})
		ON CONFLICT (workspace_id, email) WHERE status = 'pending' DO UPDATE SET
			token_hash = EXCLUDED.token_hash,
			role_id = EXCLUDED.role_id,
			invited_by = EXCLUDED.invited_by,
			expires_at = EXCLUDED.expires_at
		RETURNING id, (xmax = 0) AS inserted
	`
	return row!
}

/** Active membership lookup by email — re-inviting a seated member is a no-op the caller must reject. */
export async function findMembershipByEmail(
	tx: Queryable,
	workspaceId: string,
	email: string
): Promise<{ userId: string } | undefined> {
	const [row] = await tx<{ userId: string }[]>`
		SELECT m.user_id AS "userId"
		FROM memberships m
		JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
		WHERE m.workspace_id = ${workspaceId} AND u.email = ${email}
	`
	return row
}

/** Pending, unexpired invite by token hash — the accept path's only lookup. */
export async function findPendingInvitation(
	tx: Queryable,
	tokenHash: string
): Promise<InvitationRow | undefined> {
	const [row] = await tx<InvitationRow[]>`
		SELECT id, workspace_id AS "workspaceId", email, role_id AS "roleId",
			status, expires_at AS "expiresAt"
		FROM invitations
		WHERE token_hash = ${tokenHash} AND status = 'pending' AND expires_at > now()
		FOR UPDATE
	`
	return row
}

export async function markInvitationAccepted(tx: Queryable, id: string) {
	await tx`
		UPDATE invitations SET status = 'accepted', accepted_at = now()
		WHERE id = ${id} AND status = 'pending'
	`
}

export async function countSeatOccupancy(
	tx: Queryable,
	workspaceId: string
): Promise<{ readonly activeSeats: number; readonly pendingInvites: number }> {
	// Guests are excluded from billable seat occupancy on all plans (ADR-0046).
	const [m] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n
		FROM memberships m
		JOIN roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
		WHERE m.workspace_id = ${workspaceId} AND m.status = 'active' AND r.key <> 'guest'
	`
	const [inv] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n
		FROM invitations i
		JOIN roles r ON r.workspace_id = i.workspace_id AND r.id = i.role_id
		WHERE i.workspace_id = ${workspaceId}
			AND i.status = 'pending'
			AND i.expires_at > now()
			AND r.key <> 'guest'
	`
	return { activeSeats: m?.n ?? 0, pendingInvites: inv?.n ?? 0 }
}

export async function getRoleKeyById(
	tx: Queryable,
	workspaceId: string,
	roleId: string
): Promise<string | null> {
	const [row] = await tx<{ key: string }[]>`
		SELECT key FROM roles WHERE workspace_id = ${workspaceId} AND id = ${roleId} LIMIT 1
	`
	return row?.key ?? null
}

export async function getPendingInvitationRoleKeyForEmail(
	tx: Queryable,
	workspaceId: string,
	email: string
): Promise<string | null> {
	const [row] = await tx<{ key: string }[]>`
		SELECT r.key
		FROM invitations i
		JOIN roles r ON r.workspace_id = i.workspace_id AND r.id = i.role_id
		WHERE i.workspace_id = ${workspaceId}
			AND lower(i.email) = ${email.toLowerCase()}
			AND i.status = 'pending'
			AND i.expires_at > now()
		LIMIT 1
	`
	return row?.key ?? null
}

export async function hasPendingInvitationForEmail(
	tx: Queryable,
	workspaceId: string,
	email: string
): Promise<boolean> {
	const [row] = await tx<{ id: string }[]>`
		SELECT id FROM invitations
		WHERE workspace_id = ${workspaceId} AND lower(email) = ${email.toLowerCase()} AND status = 'pending' AND expires_at > now()
		LIMIT 1
	`
	return Boolean(row)
}

export interface PendingInvitationSummary {
	readonly id: string
	readonly email: string
	readonly roleKey: string
	readonly roleName: string
	readonly expiresAt: string
	readonly createdAt: string
}

export async function listPendingInvitations(
	tx: Queryable,
	workspaceId: string
): Promise<PendingInvitationSummary[]> {
	return tx<PendingInvitationSummary[]>`
		SELECT
			i.id,
			i.email::text AS email,
			r.key AS "roleKey",
			r.name AS "roleName",
			i.expires_at::text AS "expiresAt",
			i.created_at::text AS "createdAt"
		FROM invitations i
		JOIN roles r ON r.workspace_id = i.workspace_id AND r.id = i.role_id
		WHERE i.workspace_id = ${workspaceId} AND i.status = 'pending'
		ORDER BY i.created_at DESC
	`
}

export async function revokePendingInvitation(
	tx: Queryable,
	workspaceId: string,
	invitationId: string
): Promise<{ id: string; email: string } | null> {
	const [row] = await tx<{ id: string; email: string }[]>`
		UPDATE invitations
		SET status = 'revoked'
		WHERE workspace_id = ${workspaceId} AND id = ${invitationId} AND status = 'pending'
		RETURNING id, email::text AS email
	`
	return row ?? null
}

export async function getMemberTargetRoleAndStatus(
	tx: Queryable,
	workspaceId: string,
	userId: string
): Promise<{
	readonly userId: string
	readonly roleKey: string
	readonly status: 'active' | 'suspended'
} | null> {
	const [row] = await tx<{ userId: string; roleKey: string; status: 'active' | 'suspended' }[]>`
		SELECT m.user_id AS "userId", r.key AS "roleKey", m.status
		FROM memberships m
		JOIN roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
		WHERE m.workspace_id = ${workspaceId} AND m.user_id = ${userId}
	`
	return row ?? null
}

export async function countActiveOwners(tx: Queryable, workspaceId: string): Promise<number> {
	const [row] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n
		FROM memberships m
		JOIN roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
		WHERE m.workspace_id = ${workspaceId} AND m.status = 'active' AND r.key = 'owner'
	`
	return row?.n ?? 0
}

export async function updateMembershipStatus(
	tx: Queryable,
	workspaceId: string,
	userId: string,
	status: 'active' | 'suspended'
): Promise<void> {
	await tx`
		UPDATE memberships
		SET status = ${status}
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
	`
}

export async function deleteMembership(tx: Queryable, workspaceId: string, userId: string): Promise<boolean> {
	const rows = await tx<{ userId: string }[]>`
		DELETE FROM memberships
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
		RETURNING user_id AS "userId"
	`
	return rows.length > 0
}

export async function getRoleIdByKey(tx: Queryable, workspaceId: string, key: string) {
	const [row] = await tx<{ id: string }[]>`
		SELECT id FROM roles WHERE workspace_id = ${workspaceId} AND key = ${key}
	`
	return row!.id
}

export async function getMembershipRoleKey(tx: Queryable, workspaceId: string, userId: string) {
	const [row] = await tx<{ key: string }[]>`
		SELECT r.key FROM memberships m JOIN roles r ON r.id = m.role_id
		WHERE m.workspace_id = ${workspaceId} AND m.user_id = ${userId} AND m.status = 'active'
	`
	return row?.key
}

export async function listUserWorkspaces(tx: Queryable, userId: string) {
	return tx<{ id: string; slug: string; name: string; roleKey: string }[]>`
		SELECT w.id, w.slug, w.name, r.key AS "roleKey"
		FROM memberships m
		JOIN workspaces w ON w.id = m.workspace_id
		JOIN roles r ON r.id = m.role_id
		WHERE m.user_id = ${userId} AND m.status = 'active' AND w.deleted_at IS NULL
		ORDER BY w.name
	`
}

/** Append to the transactional outbox — same tx as the domain write (§4.3). */
export async function emitEvent(
	tx: Queryable,
	args: {
		aggregate: string
		aggregateId?: string
		eventType: string
		workspaceId?: string
		payload: Record<string, unknown>
	}
) {
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${args.workspaceId ?? null}, ${args.aggregate}, ${args.aggregateId ?? null},
			${args.eventType}, ${tx.json(args.payload)}
		)
	`
}

/** Append-only audit row (§12.8). Never update or delete these. */
export async function audit(
	tx: Queryable,
	args: {
		workspaceId?: string
		actorType: 'user' | 'api_key' | 'agent' | 'system'
		actorId?: string
		action: string
		targetType?: string
		targetId?: string
		metadata?: Record<string, unknown>
	}
) {
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (
			${args.workspaceId ?? null}, ${args.actorType}, ${args.actorId ?? null}, ${args.action},
			${args.targetType ?? null}, ${args.targetId ?? null}, ${tx.json(args.metadata ?? {})}
		)
	`
}

export async function getSetting(tx: Queryable, key: string): Promise<unknown> {
	const [row] = await tx<{ value: unknown }[]>`SELECT value FROM instance_settings WHERE key = ${key}`
	return row?.value
}

export async function putSetting(tx: Queryable, key: string, value: unknown) {
	await tx`
		INSERT INTO instance_settings (key, value) VALUES (${key}, ${tx.json(value as never)})
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
	`
}

// ---------- Actor & ACL resolution (§12.3, §12.5) ----------

export interface MembershipSummaryRow {
	readonly userId: string
	readonly email: string
	readonly displayName: string
	readonly avatarUrl: string | null
	readonly roleId: string
	readonly roleKey: string
	readonly roleRank: number
	readonly status: 'active' | 'suspended'
}

export async function getActorMembershipAndPermissions(
	tx: Queryable,
	workspaceId: string,
	userId: string
): Promise<{
	roleId: string
	roleKey: string
	roleRank: number
	status: 'active' | 'suspended'
	permissions: string[]
} | null> {
	const [row] = await tx<
		{
			roleId: string
			roleKey: string
			roleRank: number
			status: 'active' | 'suspended'
		}[]
	>`
		SELECT m.role_id AS "roleId", r.key AS "roleKey", r.rank AS "roleRank", m.status
		FROM memberships m
		JOIN roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
		WHERE m.workspace_id = ${workspaceId} AND m.user_id = ${userId}
	`
	if (!row) return null

	const perms = await tx<{ permission: string }[]>`
		SELECT permission FROM role_permissions
		WHERE workspace_id = ${workspaceId} AND role_id = ${row.roleId}
	`
	return {
		...row,
		permissions: perms.map((p) => p.permission)
	}
}

export async function listResourceAclLevelsForUser(
	tx: Queryable,
	args: {
		workspaceId: string
		resourceType: AclResourceType
		resourceId: string
		userId: string
	}
): Promise<('read' | 'comment' | 'write' | 'manage')[]> {
	const rows = await tx<{ permission: 'read' | 'comment' | 'write' | 'manage' }[]>`
		SELECT a.permission
		FROM acl_entries a
		WHERE a.workspace_id = ${args.workspaceId}
			AND a.resource_type = ${args.resourceType}
			AND a.resource_id = ${args.resourceId}
			AND (
				(a.principal_type = 'user' AND a.principal_id = ${args.userId})
				OR a.principal_type = 'workspace'
				OR (
					a.principal_type = 'role'
					AND a.principal_id = (
						SELECT m.role_id FROM memberships m
						WHERE m.workspace_id = ${args.workspaceId}
							AND m.user_id = ${args.userId}
							AND m.status = 'active'
					)
				)
			)
	`
	return rows.map((r) => r.permission)
}

export interface AclEntryRow {
	readonly id: string
	readonly workspaceId: string
	readonly resourceType: AclResourceType
	readonly resourceId: string
	readonly principalType: 'user' | 'role' | 'workspace'
	readonly principalId: string | null
	readonly permission: 'read' | 'comment' | 'write' | 'manage'
	readonly grantedBy: string | null
	readonly createdAt: string
}

export async function insertAclEntry(
	tx: Queryable,
	args: {
		workspaceId: string
		resourceType: AclResourceType
		resourceId: string
		principalType: 'user' | 'role' | 'workspace'
		principalId: string | null
		permission: 'read' | 'comment' | 'write' | 'manage'
		grantedBy: string
	}
): Promise<AclEntryRow> {
	const [existing] = await tx<AclEntryRow[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			resource_type AS "resourceType",
			resource_id AS "resourceId",
			principal_type AS "principalType",
			principal_id AS "principalId",
			permission,
			granted_by AS "grantedBy",
			created_at::text AS "createdAt"
		FROM acl_entries
		WHERE workspace_id = ${args.workspaceId}
			AND resource_type = ${args.resourceType}
			AND resource_id = ${args.resourceId}
			AND principal_type = ${args.principalType}
			AND COALESCE(principal_id, '00000000-0000-7000-8000-000000000000'::uuid) =
				COALESCE(${args.principalId}::uuid, '00000000-0000-7000-8000-000000000000'::uuid)
		ORDER BY created_at ASC
		LIMIT 1
	`
	if (existing) {
		if (existing.permission === args.permission) return existing
		const updated = await updateAclEntryPermission(tx, {
			workspaceId: args.workspaceId,
			aclId: existing.id,
			permission: args.permission,
			grantedBy: args.grantedBy
		})
		// Collapse any legacy duplicate rows for the same principal to keep one grant per principal.
		await tx`
			DELETE FROM acl_entries
			WHERE workspace_id = ${args.workspaceId}
				AND resource_type = ${args.resourceType}
				AND resource_id = ${args.resourceId}
				AND principal_type = ${args.principalType}
				AND COALESCE(principal_id, '00000000-0000-7000-8000-000000000000'::uuid) =
					COALESCE(${args.principalId}::uuid, '00000000-0000-7000-8000-000000000000'::uuid)
				AND id <> ${existing.id}
		`
		return updated ?? existing
	}

	const [row] = await tx<AclEntryRow[]>`
		INSERT INTO acl_entries (
			workspace_id, resource_type, resource_id, principal_type, principal_id, permission, granted_by
		)
		VALUES (
			${args.workspaceId}, ${args.resourceType}, ${args.resourceId},
			${args.principalType}, ${args.principalId}, ${args.permission}, ${args.grantedBy}
		)
		RETURNING
			id,
			workspace_id AS "workspaceId",
			resource_type AS "resourceType",
			resource_id AS "resourceId",
			principal_type AS "principalType",
			principal_id AS "principalId",
			permission,
			granted_by AS "grantedBy",
			created_at::text AS "createdAt"
	`
	if (!row) throw new Error('Failed to insert acl_entries row')
	return row
}

export async function updateAclEntryPermission(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly aclId: string
		readonly permission: 'read' | 'comment' | 'write' | 'manage'
		readonly grantedBy: string
	}
): Promise<AclEntryRow | null> {
	const [row] = await tx<AclEntryRow[]>`
		UPDATE acl_entries
		SET permission = ${args.permission},
			granted_by = ${args.grantedBy}
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.aclId}
		RETURNING
			id,
			workspace_id AS "workspaceId",
			resource_type AS "resourceType",
			resource_id AS "resourceId",
			principal_type AS "principalType",
			principal_id AS "principalId",
			permission,
			granted_by AS "grantedBy",
			created_at::text AS "createdAt"
	`
	return row ?? null
}

export async function listWorkspaceRoles(
	tx: Queryable,
	workspaceId: string
): Promise<
	Array<{ readonly id: string; readonly key: string; readonly name: string; readonly rank: number }>
> {
	return tx`
		SELECT id, key, name, rank
		FROM roles
		WHERE workspace_id = ${workspaceId}
		ORDER BY rank DESC, name ASC
	`
}

export async function listResourceAclEntries(
	tx: Queryable,
	workspaceId: string,
	resourceType: string,
	resourceId: string
): Promise<AclEntryRow[]> {
	return tx<AclEntryRow[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			resource_type AS "resourceType",
			resource_id AS "resourceId",
			principal_type AS "principalType",
			principal_id AS "principalId",
			permission,
			granted_by AS "grantedBy",
			created_at::text AS "createdAt"
		FROM acl_entries
		WHERE workspace_id = ${workspaceId}
			AND resource_type = ${resourceType}
			AND resource_id = ${resourceId}
		ORDER BY created_at ASC
	`
}

export async function deleteAclEntryById(
	tx: Queryable,
	workspaceId: string,
	aclId: string
): Promise<AclEntryRow | null> {
	const [row] = await tx<AclEntryRow[]>`
		DELETE FROM acl_entries
		WHERE workspace_id = ${workspaceId} AND id = ${aclId}
		RETURNING
			id,
			workspace_id AS "workspaceId",
			resource_type AS "resourceType",
			resource_id AS "resourceId",
			principal_type AS "principalType",
			principal_id AS "principalId",
			permission,
			granted_by AS "grantedBy",
			created_at::text AS "createdAt"
	`
	return row ?? null
}

export async function listMembers(tx: Queryable, workspaceId: string): Promise<MembershipSummaryRow[]> {
	return tx<MembershipSummaryRow[]>`
		SELECT
			m.user_id AS "userId",
			u.email::text AS email,
			u.display_name AS "displayName",
			u.avatar_url AS "avatarUrl",
			m.role_id AS "roleId",
			r.key AS "roleKey",
			r.rank AS "roleRank",
			m.status
		FROM memberships m
		JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
		JOIN roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
		WHERE m.workspace_id = ${workspaceId}
		ORDER BY u.display_name ASC, u.email ASC
	`
}
