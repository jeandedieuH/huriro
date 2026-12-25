/**
 * Tenancy write paths (§5.3): domain rows + outbox event + audit row + the
 * sync cursor allocated LAST — all inside one withWorkspace transaction.
 */

import { createHash, randomBytes } from 'node:crypto'
import type { SyncEntityType } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import {
	type AclLevel,
	type AclResourceType,
	type Action,
	type ActorContext,
	aclSatisfies,
	checkSeatLimit,
	type DeploymentMode,
	isAction,
	SYSTEM_ROLES
} from '@huriro/domain'
import { appendChange } from '../../api/changelog'
import { assertEntitlement, getWorkspaceEntitlements } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import { TENANCY_EVENTS } from './events'
import {
	type AclEntryRow,
	audit,
	countActiveOwners,
	countSeatOccupancy,
	deleteAclEntryById,
	deleteMembership,
	emitEvent,
	findMembershipByEmail,
	findPendingInvitation,
	getActorMembershipAndPermissions,
	getMemberTargetRoleAndStatus,
	getPendingInvitationRoleKeyForEmail,
	getRoleKeyById,
	getSetting,
	insertAclEntry,
	insertMembership,
	insertRole,
	insertRolePermission,
	insertWorkspace,
	listMembers,
	listPendingInvitations,
	listResourceAclEntries,
	listResourceAclLevelsForUser,
	listWorkspaceRoles,
	type MembershipSummaryRow,
	markInvitationAccepted,
	type PendingInvitationSummary,
	revokePendingInvitation,
	updateAclEntryPermission,
	updateMembershipStatus,
	upsertPendingInvitation
} from './repo'
// insertMembership is used by seedWorkspace; the accept path needs ON CONFLICT
// so it inlines its own INSERT below.

export interface CreatedWorkspace {
	id: string
	slug: string
	ownerRoleId: string
}

/**
 * Create a workspace with its system roles + owner membership.
 * Runs inside the caller's transaction; establishes the tenant context itself
 * (insert workspace row → set_config → tenant writes — see setup.ts header).
 */
export async function createWorkspace(
	tx: Queryable,
	args: { slug: string; name: string; ownerUserId: string }
): Promise<CreatedWorkspace> {
	// insertWorkspace pre-generates the id and sets app.workspace_id before
	// inserting — see its comment for why the context must precede the row.
	const ws = await insertWorkspace(tx, { slug: args.slug, name: args.name })
	return seedWorkspace(tx, ws, args.ownerUserId)
}

/**
 * Seed roles, membership, sync cursor, outbox + audit for an already-inserted
 * workspace row. `app.workspace_id` must already be set in this transaction
 * (callers that bootstrap set it; normal paths enter via withWorkspace).
 */
export async function seedWorkspace(
	tx: Queryable,
	ws: { id: string; slug: string },
	ownerUserId: string
): Promise<CreatedWorkspace> {
	// Seed the system role set — roles are per-workspace rows so admins can add
	// custom roles later without a shared-role coupling (§12.3).
	const roleIds: Record<string, string> = {}
	for (const role of SYSTEM_ROLES) {
		const roleId = await insertRole(tx, {
			workspaceId: ws.id,
			key: role.key,
			name: role.name,
			rank: role.rank
		})
		roleIds[role.key] = roleId
		for (const permission of role.permissions) {
			await insertRolePermission(tx, { workspaceId: ws.id, roleId, permission })
		}
	}

	// Every workspace owns a sync cursor row — allocated before first change (§8.5).
	await tx`INSERT INTO workspace_seq (workspace_id) VALUES (${ws.id})`

	const ownerRoleId = roleIds['owner']!
	await insertMembership(tx, { workspaceId: ws.id, userId: ownerUserId, roleId: ownerRoleId })

	await emitEvent(tx, {
		aggregate: 'workspace',
		aggregateId: ws.id,
		eventType: TENANCY_EVENTS.WorkspaceCreated,
		workspaceId: ws.id,
		payload: { workspaceId: ws.id, slug: ws.slug, ownerUserId }
	})
	await audit(tx, {
		workspaceId: ws.id,
		actorType: 'user',
		actorId: ownerUserId,
		action: 'workspace.create',
		targetType: 'workspace',
		targetId: ws.id,
		metadata: { slug: ws.slug }
	})

	return { id: ws.id, slug: ws.slug, ownerRoleId }
}

// ---------- workspace creation policy (instance-level gate) ----------
//
// `open` (default): any authenticated user may create a workspace — the right
// default for Cloud and homelab/agency self-hosts. `restricted`: only the
// instance admin (`instance_admin_user_id`) may create workspaces, so a team
// self-hosting for one organization can't grow shadow workspaces. Operators
// flip it with `huriro settings set workspace_creation restricted`.
export type WorkspaceCreationPolicy = 'open' | 'restricted'

export const WORKSPACE_CREATION_SETTING_KEY = 'workspace_creation'

export async function getWorkspaceCreationPolicy(tx: Queryable): Promise<WorkspaceCreationPolicy> {
	const raw = await getSetting(tx, WORKSPACE_CREATION_SETTING_KEY)
	return raw === 'restricted' ? 'restricted' : 'open'
}

export async function canCreateWorkspace(tx: Queryable, userId: string): Promise<boolean> {
	if ((await getWorkspaceCreationPolicy(tx)) === 'open') return true
	const adminId = await getSetting(tx, 'instance_admin_user_id')
	return typeof adminId === 'string' && adminId === userId
}

// ---------- invitations (§12.3: role-gated create, token-gated accept) ----------

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

export class InvitationError extends Error {
	readonly code: 'invalid' | 'email_mismatch' | 'already_member' | 'not_pending'
	constructor(code: InvitationError['code'], message: string) {
		super(message)
		this.name = 'InvitationError'
		this.code = code
	}
}

function hashToken(token: string): string {
	return createHash('sha256').update(token, 'utf8').digest('hex')
}

/**
 * Create an invite inside the caller's tenant transaction.
 * Returns the plaintext token ONCE — only the sha256 hash is persisted.
 *
 * Re-invite semantics (upsert on the partial `uq_invitations_pending` index):
 * a still-pending invite is renewed in place — fresh token, fresh 7-day expiry,
 * latest role — and reported as `resent`. This covers the expired-invite case
 * too: expiry never flips a row's status, but renewal makes that irrelevant.
 */
export async function createInvitation(
	tx: Queryable,
	args: {
		workspaceId: string
		email: string
		roleId: string
		invitedBy: string
		mode?: DeploymentMode | undefined
	}
): Promise<{ id: string; token: string; resent: boolean }> {
	const email = args.email.toLowerCase()
	if (await findMembershipByEmail(tx, args.workspaceId, email)) {
		throw new InvitationError('already_member', 'That person is already a member of this workspace')
	}
	if (args.mode === 'cloud') {
		const targetRoleKey = await getRoleKeyById(tx, args.workspaceId, args.roleId)
		if (targetRoleKey !== 'guest') {
			const existingPendingRoleKey = await getPendingInvitationRoleKeyForEmail(tx, args.workspaceId, email)
			// Only check seats for a brand-new invite or when promoting a pending guest invite to a billable role.
			if (existingPendingRoleKey === null || existingPendingRoleKey === 'guest') {
				const ent = await getWorkspaceEntitlements(tx, args.workspaceId, 'cloud')
				const occ = await countSeatOccupancy(tx, args.workspaceId)
				assertEntitlement(checkSeatLimit(ent, occ.activeSeats + occ.pendingInvites, 1))
			}
		}
	}
	const token = randomBytes(32).toString('base64url')
	const { id, inserted } = await upsertPendingInvitation(tx, {
		workspaceId: args.workspaceId,
		email,
		roleId: args.roleId,
		tokenHash: hashToken(token),
		invitedBy: args.invitedBy,
		expiresAt: new Date(Date.now() + INVITE_TTL_MS)
	})
	await emitEvent(tx, {
		aggregate: 'invitation',
		aggregateId: id,
		eventType: TENANCY_EVENTS.InvitationCreated,
		workspaceId: args.workspaceId,
		payload: { invitationId: id, email, roleId: args.roleId, resent: !inserted }
	})
	await audit(tx, {
		workspaceId: args.workspaceId,
		actorType: 'user',
		actorId: args.invitedBy,
		action: inserted ? 'invitation.create' : 'invitation.resend',
		targetType: 'invitation',
		targetId: id,
		metadata: { email }
	})
	return { id, token, resent: !inserted }
}

/**
 * Accept an invite. Context bootstrap is the interesting part: the invitee
 * can't read invitations under tenant RLS until they have a workspace context,
 * and they can't get a context until they read the invite. The policy's
 * email-scoped escape (`email = app.user_email`) breaks the cycle — set
 * user/email context first, read the pending invite under the email clause,
 * then pin the workspace context in the same tx for the membership write.
 */
export async function acceptInvitation(
	tx: Queryable,
	args: { token: string; userId: string; userEmail: string; mode?: DeploymentMode | undefined }
): Promise<{ workspaceId: string; membershipCreated: boolean }> {
	await tx`
		SELECT
			set_config('app.user_id', ${args.userId}, true),
			set_config('app.user_email', ${args.userEmail}, true)
	`
	const invite = await findPendingInvitation(tx, hashToken(args.token))
	if (!invite) throw new InvitationError('invalid', 'Invitation is invalid, expired, or already used')
	if (invite.email.toLowerCase() !== args.userEmail.toLowerCase()) {
		// Token valid for another email — reveal nothing beyond "invalid".
		throw new InvitationError('email_mismatch', 'This invitation was issued to a different email')
	}

	await tx`SELECT set_config('app.workspace_id', ${invite.workspaceId}, true)`
	if (args.mode === 'cloud') {
		const inviteRoleKey = await getRoleKeyById(tx, invite.workspaceId, invite.roleId)
		if (inviteRoleKey !== 'guest') {
			const alreadyMember = await getMemberTargetRoleAndStatus(tx, invite.workspaceId, args.userId)
			if (alreadyMember?.status !== 'active' || alreadyMember.roleKey === 'guest') {
				const ent = await getWorkspaceEntitlements(tx, invite.workspaceId, 'cloud')
				const occ = await countSeatOccupancy(tx, invite.workspaceId)
				assertEntitlement(checkSeatLimit(ent, occ.activeSeats, 1))
			}
		}
	}
	// Idempotent under re-acceptance: a user already seated by another path
	// doesn't fail — the invite still burns.
	const inserted = await tx`
		INSERT INTO memberships (workspace_id, user_id, role_id)
		VALUES (${invite.workspaceId}, ${args.userId}, ${invite.roleId})
		ON CONFLICT (workspace_id, user_id) DO NOTHING
		RETURNING user_id
	`
	await markInvitationAccepted(tx, invite.id)

	await emitEvent(tx, {
		aggregate: 'invitation',
		aggregateId: invite.id,
		eventType: TENANCY_EVENTS.InvitationAccepted,
		workspaceId: invite.workspaceId,
		payload: { invitationId: invite.id, userId: args.userId, membershipCreated: inserted.length > 0 }
	})
	await audit(tx, {
		workspaceId: invite.workspaceId,
		actorType: 'user',
		actorId: args.userId,
		action: 'invitation.accept',
		targetType: 'invitation',
		targetId: invite.id,
		metadata: { membershipCreated: inserted.length > 0 }
	})

	return { workspaceId: invite.workspaceId, membershipCreated: inserted.length > 0 }
}

// ---------- Actor, ACL & member resolution ----------

export async function resolveActor(
	tx: Queryable,
	args: { readonly workspaceId: string; readonly userId: string; readonly requestId?: string | undefined }
): Promise<ActorContext> {
	const row = await getActorMembershipAndPermissions(tx, args.workspaceId, args.userId)
	if (!row) {
		return {
			principalId: args.userId,
			userId: args.userId,
			workspaceId: args.workspaceId,
			kind: 'user',
			membership: 'none',
			roleKey: null,
			roleRank: 0,
			permissions: new Set<Action>(),
			requestId: args.requestId
		}
	}

	const permissions = new Set<Action>()
	for (const perm of row.permissions) {
		if (isAction(perm)) permissions.add(perm)
	}

	return {
		principalId: args.userId,
		userId: args.userId,
		workspaceId: args.workspaceId,
		kind: 'user',
		membership: row.status,
		roleKey: row.roleKey,
		roleRank: row.roleRank,
		permissions,
		requestId: args.requestId
	}
}

export async function resolveResourceAcl(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly resourceType: AclResourceType
		readonly resourceId: string
		readonly userId: string
	}
): Promise<AclLevel | null> {
	const levels = await listResourceAclLevelsForUser(tx, args)
	if (levels.length === 0) return null
	let best: AclLevel = 'read'
	for (const level of levels) {
		if (aclSatisfies(level, best)) best = level
	}
	return best
}

export async function listWorkspaceMembers(
	tx: Queryable,
	workspaceId: string
): Promise<MembershipSummaryRow[]> {
	return listMembers(tx, workspaceId)
}

export async function listWorkspaceInvitations(
	tx: Queryable,
	actor: ActorContext
): Promise<PendingInvitationSummary[]> {
	if (!['owner', 'admin'].includes(actor.roleKey ?? '')) {
		throw new HttpError(403, 'insufficient_role', 'Only owner/admin can view invitations')
	}
	return listPendingInvitations(tx, actor.workspaceId)
}

export async function revokeWorkspaceInvitation(
	tx: Queryable,
	actor: ActorContext,
	invitationId: string
): Promise<{ readonly revoked: true; readonly id: string }> {
	if (!['owner', 'admin'].includes(actor.roleKey ?? '')) {
		throw new HttpError(403, 'insufficient_role', 'Only owner/admin can revoke invitations')
	}
	const revoked = await revokePendingInvitation(tx, actor.workspaceId, invitationId)
	if (!revoked) throw new HttpError(404, 'not_found', 'Pending invitation not found')
	await emitEvent(tx, {
		aggregate: 'invitation',
		aggregateId: revoked.id,
		eventType: TENANCY_EVENTS.InvitationRevoked,
		workspaceId: actor.workspaceId,
		payload: { invitationId: revoked.id, email: revoked.email }
	})
	await audit(tx, {
		workspaceId: actor.workspaceId,
		actorType: 'user',
		actorId: actor.userId,
		action: 'invitation.revoke',
		targetType: 'invitation',
		targetId: revoked.id,
		metadata: { email: revoked.email }
	})
	return { revoked: true, id: revoked.id }
}

export async function setWorkspaceMemberStatus(
	tx: Queryable,
	actor: ActorContext,
	targetUserId: string,
	status: 'active' | 'suspended',
	mode: DeploymentMode = 'selfhost'
): Promise<{ readonly userId: string; readonly status: 'active' | 'suspended' }> {
	if (!['owner', 'admin'].includes(actor.roleKey ?? '')) {
		throw new HttpError(403, 'insufficient_role', 'Only owner/admin can manage member status')
	}
	if (targetUserId === actor.userId && status === 'suspended') {
		throw new HttpError(409, 'conflict', 'You cannot suspend your own workspace membership')
	}
	const target = await getMemberTargetRoleAndStatus(tx, actor.workspaceId, targetUserId)
	if (!target) throw new HttpError(404, 'not_found', 'Member not found')
	if (target.roleKey === 'owner' && actor.roleKey !== 'owner') {
		throw new HttpError(403, 'insufficient_role', 'Only an owner can manage another owner')
	}
	if (target.roleKey === 'owner' && status === 'suspended') {
		const owners = await countActiveOwners(tx, actor.workspaceId)
		if (owners <= 1) {
			throw new HttpError(409, 'conflict', 'Cannot suspend the last active workspace owner')
		}
	}
	if (status === 'active' && target.status !== 'active' && target.roleKey !== 'guest' && mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		const occ = await countSeatOccupancy(tx, actor.workspaceId)
		assertEntitlement(checkSeatLimit(ent, occ.activeSeats, 1))
	}
	await updateMembershipStatus(tx, actor.workspaceId, targetUserId, status)
	await emitEvent(tx, {
		aggregate: 'membership',
		aggregateId: targetUserId,
		eventType: status === 'suspended' ? TENANCY_EVENTS.MemberSuspended : TENANCY_EVENTS.MemberReactivated,
		workspaceId: actor.workspaceId,
		payload: { userId: targetUserId, status }
	})
	await audit(tx, {
		workspaceId: actor.workspaceId,
		actorType: 'user',
		actorId: actor.userId,
		action: status === 'suspended' ? 'member.suspend' : 'member.reactivate',
		targetType: 'user',
		targetId: targetUserId,
		metadata: { status }
	})
	return { userId: targetUserId, status }
}

export async function removeWorkspaceMember(
	tx: Queryable,
	actor: ActorContext,
	targetUserId: string
): Promise<{ readonly removed: true; readonly userId: string }> {
	if (!['owner', 'admin'].includes(actor.roleKey ?? '')) {
		throw new HttpError(403, 'insufficient_role', 'Only owner/admin can remove members')
	}
	if (targetUserId === actor.userId) {
		throw new HttpError(409, 'conflict', 'You cannot remove your own membership')
	}
	const target = await getMemberTargetRoleAndStatus(tx, actor.workspaceId, targetUserId)
	if (!target) throw new HttpError(404, 'not_found', 'Member not found')
	if (target.roleKey === 'owner' && actor.roleKey !== 'owner') {
		throw new HttpError(403, 'insufficient_role', 'Only an owner can remove another owner')
	}
	if (target.roleKey === 'owner' && target.status === 'active') {
		const owners = await countActiveOwners(tx, actor.workspaceId)
		if (owners <= 1) {
			throw new HttpError(409, 'conflict', 'Cannot remove the last active workspace owner')
		}
	}
	await deleteMembership(tx, actor.workspaceId, targetUserId)
	await emitEvent(tx, {
		aggregate: 'membership',
		aggregateId: targetUserId,
		eventType: TENANCY_EVENTS.MemberRemoved,
		workspaceId: actor.workspaceId,
		payload: { userId: targetUserId }
	})
	await audit(tx, {
		workspaceId: actor.workspaceId,
		actorType: 'user',
		actorId: actor.userId,
		action: 'member.remove',
		targetType: 'user',
		targetId: targetUserId
	})
	return { removed: true, userId: targetUserId }
}

export async function listAclEntriesForResource(
	tx: Queryable,
	workspaceId: string,
	resourceType: AclResourceType,
	resourceId: string
): Promise<AclEntryRow[]> {
	return listResourceAclEntries(tx, workspaceId, resourceType, resourceId)
}

const ACL_RESOURCE_TO_SYNC_ENTITY = {
	project: 'project',
	doc_page: 'doc_page',
	teamspace: 'teamspace',
	doc_database: 'doc_database',
	mail_inbox: 'mail_inbox',
	channel: 'project',
	mail_account: 'project'
} as const satisfies Record<AclResourceType, SyncEntityType>

export async function assertNotLastPrivateManager(
	tx: Queryable,
	workspaceId: string,
	resourceType: AclResourceType,
	resourceId: string,
	excludeAclId: string
): Promise<void> {
	if (resourceType !== 'project' && resourceType !== 'doc_page') return
	const [resource] =
		resourceType === 'project'
			? await tx<{ visibility: string }[]>`
				SELECT visibility FROM projects
				WHERE workspace_id = ${workspaceId} AND id = ${resourceId}
			`
			: await tx<{ visibility: string }[]>`
				SELECT visibility FROM doc_pages
				WHERE workspace_id = ${workspaceId} AND id = ${resourceId}
			`
	if (resource?.visibility !== 'private') return
	const [others] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n
		FROM acl_entries a
		WHERE a.workspace_id = ${workspaceId}
			AND a.resource_type = ${resourceType}
			AND a.resource_id = ${resourceId}
			AND a.permission = 'manage'
			AND a.id <> ${excludeAclId}
			AND (
				a.principal_type = 'workspace'
				OR (
					a.principal_type = 'user' AND EXISTS (
						SELECT 1 FROM memberships m
						WHERE m.workspace_id = ${workspaceId}
							AND m.user_id = a.principal_id AND m.status = 'active'
					)
				)
				OR (
					a.principal_type = 'role' AND EXISTS (
						SELECT 1 FROM memberships m
						JOIN roles r ON r.id = m.role_id
						WHERE m.workspace_id = ${workspaceId}
							AND m.status = 'active' AND r.id = a.principal_id
					)
				)
			)
	`
	if ((others?.n ?? 0) === 0) {
		const label = resourceType === 'project' ? 'project' : 'document'
		throw new HttpError(
			409,
			'conflict',
			`A private ${label} must keep at least one manager. Grant another manager before removing this one.`
		)
	}
}

export async function updateAcl(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly aclId: string
		readonly permission: AclLevel
		readonly updatedBy: string
	}
): Promise<{ readonly entry: AclEntryRow; readonly cursor: number }> {
	const [current] = await tx<AclEntryRow[]>`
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
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.aclId}
	`
	if (!current) {
		throw new HttpError(404, 'not_found', 'ACL entry not found')
	}
	if (current.permission === 'manage' && args.permission !== 'manage') {
		await assertNotLastPrivateManager(
			tx,
			args.workspaceId,
			current.resourceType,
			current.resourceId,
			current.id
		)
	}
	const entry = await updateAclEntryPermission(tx, {
		workspaceId: args.workspaceId,
		aclId: args.aclId,
		permission: args.permission,
		grantedBy: args.updatedBy
	})
	if (!entry) {
		throw new HttpError(404, 'not_found', 'ACL entry not found')
	}

	await emitEvent(tx, {
		aggregate: 'acl',
		aggregateId: entry.id,
		eventType: TENANCY_EVENTS.AclGranted,
		workspaceId: args.workspaceId,
		payload: {
			aclId: entry.id,
			resourceType: entry.resourceType,
			resourceId: entry.resourceId,
			principalType: entry.principalType,
			principalId: entry.principalId,
			permission: entry.permission,
			grantedBy: args.updatedBy
		}
	})

	await audit(tx, {
		workspaceId: args.workspaceId,
		actorType: 'user',
		actorId: args.updatedBy,
		action: 'acl.update',
		targetType: entry.resourceType,
		targetId: entry.resourceId,
		metadata: {
			aclId: entry.id,
			previousPermission: current.permission,
			permission: entry.permission
		}
	})

	const syncEntityType = ACL_RESOURCE_TO_SYNC_ENTITY[entry.resourceType]
	const cursor = await appendChange(tx, args.workspaceId, {
		entityType: syncEntityType,
		entityId: entry.resourceId,
		action: 'grant',
		scope: [`${entry.resourceType}:${entry.resourceId}`],
		payload: {
			resourceType: entry.resourceType,
			resourceId: entry.resourceId,
			principalType: entry.principalType,
			principalId: entry.principalId,
			permission: entry.permission
		},
		actorId: args.updatedBy
	})

	return { entry, cursor }
}

export { listWorkspaceRoles }

export async function grantAcl(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly resourceType: AclResourceType
		readonly resourceId: string
		readonly principalType: 'user' | 'role' | 'workspace'
		readonly principalId: string | null
		readonly permission: AclLevel
		readonly grantedBy: string
	}
): Promise<{ readonly entry: AclEntryRow; readonly cursor: number }> {
	if (args.principalType === 'workspace' && args.principalId !== null) {
		throw new HttpError(422, 'validation_failed', 'principalId must be null for workspace ACL')
	}
	if (args.principalType !== 'workspace' && !args.principalId) {
		throw new HttpError(422, 'validation_failed', 'principalId is required for user/role ACL')
	}

	// Prevent silently downgrading the last manager on a private project or doc via upsert.
	if (args.permission !== 'manage') {
		const [existingManage] = await tx<{ id: string }[]>`
			SELECT id FROM acl_entries
			WHERE workspace_id = ${args.workspaceId}
				AND resource_type = ${args.resourceType}
				AND resource_id = ${args.resourceId}
				AND principal_type = ${args.principalType}
				AND COALESCE(principal_id, '00000000-0000-7000-8000-000000000000'::uuid) =
					COALESCE(${args.principalId}::uuid, '00000000-0000-7000-8000-000000000000'::uuid)
				AND permission = 'manage'
			LIMIT 1
		`
		if (existingManage) {
			await assertNotLastPrivateManager(
				tx,
				args.workspaceId,
				args.resourceType,
				args.resourceId,
				existingManage.id
			)
		}
	}

	const entry = await insertAclEntry(tx, args)

	await emitEvent(tx, {
		aggregate: 'acl',
		aggregateId: entry.id,
		eventType: TENANCY_EVENTS.AclGranted,
		workspaceId: args.workspaceId,
		payload: {
			aclId: entry.id,
			resourceType: args.resourceType,
			resourceId: args.resourceId,
			principalType: args.principalType,
			principalId: args.principalId,
			permission: args.permission,
			grantedBy: args.grantedBy
		}
	})

	await audit(tx, {
		workspaceId: args.workspaceId,
		actorType: 'user',
		actorId: args.grantedBy,
		action: 'acl.grant',
		targetType: args.resourceType,
		targetId: args.resourceId,
		metadata: {
			principalType: args.principalType,
			principalId: args.principalId,
			permission: args.permission
		}
	})

	// Map resourceType to SyncEntityType for change_log grant event (§9.3).
	const syncEntityType = ACL_RESOURCE_TO_SYNC_ENTITY[args.resourceType]
	const scope = [`${args.resourceType}:${args.resourceId}`]
	const cursor = await appendChange(tx, args.workspaceId, {
		entityType: syncEntityType,
		entityId: args.resourceId,
		action: 'grant',
		scope,
		payload: {
			resourceType: args.resourceType,
			resourceId: args.resourceId,
			principalType: args.principalType,
			principalId: args.principalId,
			permission: args.permission
		},
		actorId: args.grantedBy
	})

	return { entry, cursor }
}

export async function revokeAcl(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly aclId: string
		readonly revokedBy: string
	}
): Promise<{ readonly entry: AclEntryRow; readonly cursor: number }> {
	const entry = await deleteAclEntryById(tx, args.workspaceId, args.aclId)
	if (!entry) {
		throw new HttpError(404, 'not_found', 'ACL entry not found')
	}

	await emitEvent(tx, {
		aggregate: 'acl',
		aggregateId: entry.id,
		eventType: TENANCY_EVENTS.AclRevoked,
		workspaceId: args.workspaceId,
		payload: {
			aclId: entry.id,
			resourceType: entry.resourceType,
			resourceId: entry.resourceId,
			principalType: entry.principalType,
			principalId: entry.principalId,
			revokedBy: args.revokedBy
		}
	})

	await audit(tx, {
		workspaceId: args.workspaceId,
		actorType: 'user',
		actorId: args.revokedBy,
		action: 'acl.revoke',
		targetType: entry.resourceType,
		targetId: entry.resourceId,
		metadata: {
			principalType: entry.principalType,
			principalId: entry.principalId,
			permission: entry.permission
		}
	})

	const syncEntityType = ACL_RESOURCE_TO_SYNC_ENTITY[entry.resourceType]
	const cursor = await appendChange(tx, args.workspaceId, {
		entityType: syncEntityType,
		entityId: entry.resourceId,
		action: 'revoke',
		scope: [`${entry.resourceType}:${entry.resourceId}`],
		payload: {
			resourceType: entry.resourceType,
			resourceId: entry.resourceId,
			principalType: entry.principalType,
			principalId: entry.principalId
		},
		actorId: args.revokedBy
	})

	return { entry, cursor }
}
