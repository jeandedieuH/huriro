/**
 * Shared channel & channel-canvas authorization helper (§12.3).
 *
 * Lives under `apps/server/src/api` so `docs`, `realtime`, and `chat` can all
 * enforce identical dynamic channel/DM membership + ACL policy on
 * `doc_pages.canvas_channel_id` pages without violating module boundaries.
 */
import type { Queryable } from '@huriro/db'
import { type AclLevel, type ActorContext, aclSatisfies, can } from '@huriro/domain'
import { HttpError } from './error'

export type DocPageAuthAction =
	| 'doc.read'
	| 'doc.comment'
	| 'doc.write'
	| 'doc.share'
	| 'doc.verify'
	| 'doc.publish'

type ChannelAuthAction = 'channel.read' | 'channel.post' | 'channel.manage'

export interface ChannelAccessRow {
	readonly id: string
	readonly kind: 'public' | 'private' | 'dm'
	readonly archivedAt: Date | null
	readonly isMember: boolean
	readonly memberRole: string | null
}

export interface ResolvedChannelCanvasAccess {
	readonly channel: ChannelAccessRow
	readonly effectiveAcl: AclLevel | null
	readonly canRead: boolean
	readonly canWrite: boolean
	readonly canShare: false
	readonly canVerify: boolean
	readonly canPublish: false
}

function maxAcl(a: AclLevel | null, b: AclLevel | null): AclLevel | null {
	if (!a) return b
	if (!b) return a
	return aclSatisfies(a, b) ? a : b
}

function evaluateChannelAction(
	actor: ActorContext,
	channel: ChannelAccessRow,
	effectiveAcl: AclLevel | null,
	channelAction: ChannelAuthAction
) {
	if (channel.kind === 'dm') {
		// DMs are strictly participant-only with zero workspace-admin bypass.
		if (actor.membership === 'none' || actor.roleKey === null || actor.membership === 'suspended') {
			return {
				effect: 'deny',
				reason: actor.membership === 'suspended' ? 'suspended' : 'not_member'
			} as const
		}
		if (!channel.isMember) {
			return { effect: 'deny', reason: 'no_acl' } as const
		}
		return can(actor, channelAction, {
			type: 'channel',
			id: channel.id,
			visibility: 'private',
			acl: channelAction === 'channel.manage' ? 'manage' : 'write'
		})
	}

	const visibility =
		channel.kind === 'private' || (channelAction === 'channel.manage' && effectiveAcl === 'manage')
			? 'private'
			: 'workspace'

	return can(actor, channelAction, {
		type: 'channel',
		id: channel.id,
		visibility,
		acl: effectiveAcl
	})
}

function throwDeniedChannelAccess(
	channel: ChannelAccessRow,
	channelAction: ChannelAuthAction,
	reason: 'not_member' | 'suspended' | 'agent_scope' | 'no_acl' | 'insufficient_role'
): never {
	if (reason === 'not_member' || reason === 'suspended') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership is required')
	}
	if (reason === 'agent_scope') {
		throw new HttpError(403, 'agent_scope_exceeded', 'Action exceeds agent scope ceiling')
	}
	if (reason === 'no_acl') {
		throw new HttpError(
			403,
			'resource_private',
			channel.kind === 'dm'
				? 'Direct message access is restricted to participants'
				: 'Private channel canvas access denied'
		)
	}
	throw new HttpError(403, 'insufficient_role', `Missing permission for ${channelAction}`)
}

/**
 * Load channel membership + resource ACL state for a given actor without
 * importing `chat` or `tenancy` internals.
 */
export async function resolveChannelAccessForActor(
	tx: Queryable,
	actor: ActorContext,
	channelId: string
): Promise<{
	readonly channel: ChannelAccessRow
	readonly effectiveAcl: AclLevel | null
} | null> {
	const rows = await tx<ChannelAccessRow[]>`
		SELECT
			c.id,
			c.kind,
			c.archived_at AS "archivedAt",
			(cm.principal_id IS NOT NULL) AS "isMember",
			cm.role AS "memberRole"
		FROM chat_channels c
		LEFT JOIN chat_channel_members cm
			ON cm.workspace_id = c.workspace_id
			AND cm.channel_id = c.id
			AND cm.principal_type = ${actor.kind}
			AND cm.principal_id = ${actor.principalId}
		WHERE c.workspace_id = ${actor.workspaceId}
			AND c.id = ${channelId}
		LIMIT 1
	`
	const channel = rows[0]
	if (!channel) return null

	if (channel.kind === 'dm') {
		return {
			channel,
			effectiveAcl: channel.isMember ? 'write' : null
		}
	}

	const aclRows = await tx<{ permission: AclLevel }[]>`
		SELECT a.permission
		FROM acl_entries a
		WHERE a.workspace_id = ${actor.workspaceId}
			AND a.resource_type = 'channel'
			AND a.resource_id = ${channelId}
			AND (
				(a.principal_type = 'user' AND a.principal_id = ${actor.userId})
				OR a.principal_type = 'workspace'
				OR (
					a.principal_type = 'role'
					AND a.principal_id = (
						SELECT m.role_id
						FROM memberships m
						WHERE m.workspace_id = ${actor.workspaceId}
							AND m.user_id = ${actor.userId}
							AND m.status = 'active'
					)
				)
			)
	`

	let resourceAcl: AclLevel | null = null
	for (const row of aclRows) {
		resourceAcl = maxAcl(resourceAcl, row.permission)
	}

	const memberAcl: AclLevel | null =
		channel.memberRole === 'admin' ? 'manage' : channel.isMember ? 'write' : null

	return {
		channel,
		effectiveAcl: maxAcl(memberAcl, resourceAcl)
	}
}

/**
 * Determine whether `actor` can create or write in a channel (non-archived
 * and holding `channel.post`), without throwing or logging admin bypasses.
 */
export async function canPostToChannel(
	tx: Queryable,
	actor: ActorContext,
	channelId: string
): Promise<boolean> {
	const resolved = await resolveChannelAccessForActor(tx, actor, channelId)
	if (!resolved || resolved.channel.archivedAt !== null) return false
	const decision = evaluateChannelAction(actor, resolved.channel, resolved.effectiveAcl, 'channel.post')
	return decision.effect === 'allow'
}

/**
 * Enforce channel-inherited authorization for a channel canvas (`doc_pages` with
 * `canvas_channel_id`). Never allows standalone doc share/publish, enforces
 * strict DM isolation (no admin bypass), audits admin bypass on private
 * channels, and rejects mutations on archived channels with 409.
 */
export async function authorizeChannelCanvasAction(
	tx: Queryable,
	actor: ActorContext,
	channelId: string,
	action: DocPageAuthAction,
	opts?: { readonly isLocked?: boolean }
): Promise<ResolvedChannelCanvasAccess> {
	const resolved = await resolveChannelAccessForActor(tx, actor, channelId)
	if (!resolved) {
		throw new HttpError(404, 'not_found', 'Document page not found')
	}

	const { channel, effectiveAcl } = resolved

	if (action === 'doc.share' || action === 'doc.publish') {
		// Check baseline channel read first so non-members do not learn canvas existence.
		const readCheck = evaluateChannelAction(actor, channel, effectiveAcl, 'channel.read')
		if (readCheck.effect !== 'allow') {
			throwDeniedChannelAccess(channel, 'channel.read', readCheck.reason)
		}
		throw new HttpError(
			403,
			'insufficient_role',
			'Channel canvases inherit channel permissions and cannot be shared or published independently'
		)
	}

	const channelAction: ChannelAuthAction =
		action === 'doc.read' ? 'channel.read' : action === 'doc.verify' ? 'channel.manage' : 'channel.post'

	const decision = evaluateChannelAction(actor, channel, effectiveAcl, channelAction)
	if (decision.effect !== 'allow') {
		throwDeniedChannelAccess(channel, channelAction, decision.reason)
	}

	if (decision.auditedBypass) {
		await tx`
			INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
			VALUES (
				${actor.workspaceId},
				${actor.kind},
				${actor.principalId},
				${'acl.admin_bypass.channel_canvas'},
				${'channel'},
				${channel.id},
				${tx.json({ channelAction, docAction: action })}
			)
		`
	}

	const isArchivedChannel = channel.archivedAt !== null
	if (isArchivedChannel && action !== 'doc.read') {
		throw new HttpError(409, 'conflict', 'Archived channels are read-only')
	}

	const readDecision = evaluateChannelAction(actor, channel, effectiveAcl, 'channel.read')
	const postDecision = evaluateChannelAction(actor, channel, effectiveAcl, 'channel.post')
	const manageDecision = evaluateChannelAction(actor, channel, effectiveAcl, 'channel.manage')

	return {
		channel,
		effectiveAcl,
		canRead: readDecision.effect === 'allow',
		canWrite: postDecision.effect === 'allow' && !isArchivedChannel && !(opts?.isLocked ?? false),
		canShare: false,
		canVerify: manageDecision.effect === 'allow' && !isArchivedChannel,
		canPublish: false
	}
}
