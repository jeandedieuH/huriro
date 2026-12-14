/**
 * Meetings module SQL repository (ADR-0039).
 * Tenant queries run inside `withWorkspace`; public code & webhook inbox
 * lookups run explicitly inside `withSystem`.
 */
import type { MeetingDto, MeetingGuestRequestDto, MeetingParticipantDto } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { AddonStatus, AddonTier } from '@huriro/domain'
import { isWorkspaceLimitsExempt } from '../../api/entitlements'

export interface MeetingRow extends MeetingDto {
	readonly passcodeHash: string | null
}

export interface AddonEntitlementRow {
	readonly workspacePlan: 'free' | 'pro' | 'enterprise'
	readonly workspacePlanStatus: string
	readonly limitsExempt: boolean
	readonly addonTier: AddonTier
	readonly addonStatus: AddonStatus
	readonly monthlyIncludedMinutes: number
	readonly periodMinutesUsed: number
	readonly topupMinutesBalance: number
	readonly warned80PctAt: string | null
	readonly capped100PctAt: string | null
	readonly currentPeriodStart: string | null
}

export async function getAddonEntitlementRow(
	tx: Queryable,
	workspaceId: string
): Promise<AddonEntitlementRow> {
	const limitsExempt = await isWorkspaceLimitsExempt(tx, workspaceId)
	const [sub] = await tx<{ plan: 'free' | 'pro' | 'enterprise'; status: string }[]>`
		SELECT plan, status
		FROM billing_subscriptions
		WHERE workspace_id = ${workspaceId}
	`
	const [addon] = await tx<
		{
			addonTier: AddonTier
			addonStatus: AddonStatus
			monthlyIncludedMinutes: number
			periodMinutesUsed: number
			topupMinutesBalance: number
			warned80PctAt: string | null
			capped100PctAt: string | null
			currentPeriodStart: string | null
		}[]
	>`
		SELECT
			addon_tier AS "addonTier",
			status AS "addonStatus",
			monthly_included_minutes AS "monthlyIncludedMinutes",
			period_minutes_used AS "periodMinutesUsed",
			topup_minutes_balance AS "topupMinutesBalance",
			warned_80_pct_at::text AS "warned80PctAt",
			capped_100_pct_at::text AS "capped100PctAt",
			current_period_start::text AS "currentPeriodStart"
		FROM billing_addon_subscriptions
		WHERE workspace_id = ${workspaceId}
	`
	return {
		workspacePlan: sub?.plan ?? 'free',
		workspacePlanStatus: sub?.status ?? 'active',
		limitsExempt,
		addonTier: addon?.addonTier ?? 'none',
		addonStatus: addon?.addonStatus ?? 'inactive',
		monthlyIncludedMinutes: addon?.monthlyIncludedMinutes ?? 0,
		periodMinutesUsed: addon?.periodMinutesUsed ?? 0,
		topupMinutesBalance: addon?.topupMinutesBalance ?? 0,
		warned80PctAt: addon?.warned80PctAt ?? null,
		capped100PctAt: addon?.capped100PctAt ?? null,
		currentPeriodStart: addon?.currentPeriodStart ?? null
	}
}

export function mapMeetingRow(row: MeetingRow): MeetingDto {
	const { passcodeHash: _omit, ...rest } = row
	return rest
}

export async function getMeetingRow(
	tx: Queryable,
	workspaceId: string,
	meetingId: string
): Promise<MeetingRow | null> {
	const [row] = await tx<MeetingRow[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			kind,
			tier,
			status,
			media_provider AS "mediaProvider",
			external_call_type AS "externalCallType",
			external_call_cid AS "externalCallCid",
			channel_id AS "channelId",
			message_id AS "messageId",
			linked_doc_id AS "linkedDocId",
			linked_task_id AS "linkedTaskId",
			title,
			description,
			scheduled_start_at::text AS "scheduledStartAt",
			scheduled_end_at::text AS "scheduledEndAt",
			timezone,
			allow_external_guests AS "allowExternalGuests",
			waiting_room_enabled AS "waitingRoomEnabled",
			(passcode_hash IS NOT NULL) AS "hasPasscode",
			passcode_hash AS "passcodeHash",
			public_code AS "publicCode",
			is_locked AS "isLocked",
			host_user_id AS "hostUserId",
			started_at::text AS "startedAt",
			ended_at::text AS "endedAt",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt",
			version
		FROM meetings
		WHERE workspace_id = ${workspaceId} AND id = ${meetingId}
	`
	return row ?? null
}

export async function listMeetingParticipants(
	tx: Queryable,
	workspaceId: string,
	meetingId: string
): Promise<MeetingParticipantDto[]> {
	return tx<MeetingParticipantDto[]>`
		SELECT
			id,
			principal_type AS "principalType",
			user_id AS "userId",
			guest_name AS "guestName",
			guest_email AS "guestEmail",
			role,
			rsvp_status AS "rsvpStatus",
			joined_at::text AS "joinedAt",
			left_at::text AS "leftAt"
		FROM meeting_participants
		WHERE workspace_id = ${workspaceId} AND meeting_id = ${meetingId}
		ORDER BY created_at ASC
	`
}

export async function listMeetingsRows(
	tx: Queryable,
	workspaceId: string,
	filters: {
		readonly status?: 'scheduled' | 'active' | 'ended' | 'canceled' | undefined
		readonly kind?: 'huddle' | 'instant' | 'scheduled' | undefined
		readonly limit?: number | undefined
	}
): Promise<MeetingDto[]> {
	const limit = filters.limit ?? 50
	const rows = await tx<MeetingRow[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			kind,
			tier,
			status,
			media_provider AS "mediaProvider",
			external_call_type AS "externalCallType",
			external_call_cid AS "externalCallCid",
			channel_id AS "channelId",
			message_id AS "messageId",
			linked_doc_id AS "linkedDocId",
			linked_task_id AS "linkedTaskId",
			title,
			description,
			scheduled_start_at::text AS "scheduledStartAt",
			scheduled_end_at::text AS "scheduledEndAt",
			timezone,
			allow_external_guests AS "allowExternalGuests",
			waiting_room_enabled AS "waitingRoomEnabled",
			(passcode_hash IS NOT NULL) AS "hasPasscode",
			passcode_hash AS "passcodeHash",
			public_code AS "publicCode",
			is_locked AS "isLocked",
			host_user_id AS "hostUserId",
			started_at::text AS "startedAt",
			ended_at::text AS "endedAt",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt",
			version
		FROM meetings
		WHERE workspace_id = ${workspaceId}
			${filters.status ? tx`AND status = ${filters.status}` : tx``}
			${filters.kind ? tx`AND kind = ${filters.kind}` : tx``}
		ORDER BY COALESCE(scheduled_start_at, started_at, created_at) DESC
		LIMIT ${limit}
	`
	return rows.map(mapMeetingRow)
}

export async function listGuestRequestsForMeeting(
	tx: Queryable,
	workspaceId: string,
	meetingId: string
): Promise<MeetingGuestRequestDto[]> {
	return tx<MeetingGuestRequestDto[]>`
		SELECT
			id,
			meeting_id AS "meetingId",
			display_name AS "displayName",
			status,
			created_at::text AS "createdAt"
		FROM meeting_guest_requests
		WHERE workspace_id = ${workspaceId} AND meeting_id = ${meetingId}
			AND status = 'waiting'
			AND expires_at > now()
		ORDER BY created_at ASC
	`
}

export async function emitMeetingAuditAndOutbox(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly actorType: 'user' | 'agent' | 'system'
		readonly actorId?: string | null | undefined
		readonly action: string
		readonly targetType: string
		readonly targetId: string
		readonly eventType: string
		readonly payload: Record<string, unknown>
	}
): Promise<void> {
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (
			${args.workspaceId}, ${args.actorType}, ${args.actorId ?? null},
			${args.action}, ${args.targetType}, ${args.targetId}, ${tx.json(args.payload as never)}
		)
	`
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${args.workspaceId}, ${args.targetType}, ${args.targetId},
			${args.eventType}, ${tx.json(args.payload as never)}
		)
	`
}
