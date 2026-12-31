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
	readonly workspacePlan: 'free' | 'pro' | 'business' | 'enterprise'
	readonly workspacePlanStatus: string
	readonly workspacePlanGracePeriodActive: boolean
	readonly limitsExempt: boolean
	readonly addonTier: AddonTier
	readonly addonStatus: AddonStatus
	readonly monthlyIncludedMinutes: number
	readonly periodMinutesUsed: number
	readonly periodAudioMinutesUsed: number
	readonly periodVideoMinutesUsed: number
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
	const [sub] = await tx<
		{
			plan: 'free' | 'pro' | 'business' | 'enterprise'
			status: string
			provider: string
			gracePeriodEndsAt: string | null
			manualOverrideExpiresAt: string | null
		}[]
	>`
		SELECT
			plan,
			status,
			provider,
			grace_period_ends_at::text AS "gracePeriodEndsAt",
			manual_override_expires_at::text AS "manualOverrideExpiresAt"
		FROM billing_subscriptions
		WHERE workspace_id = ${workspaceId}
	`
	const [addon] = await tx<
		{
			addonTier: AddonTier
			addonStatus: AddonStatus
			monthlyIncludedMinutes: number
			periodMinutesUsed: number
			periodAudioMinutesUsed: number
			periodVideoMinutesUsed: number
			topupMinutesBalance: number
			warned80PctAt: string | null
			capped100PctAt: string | null
			usagePeriodStart: string | null
			currentPeriodStart: string | null
		}[]
	>`
		SELECT
			addon_tier AS "addonTier",
			status AS "addonStatus",
			monthly_included_minutes AS "monthlyIncludedMinutes",
			period_minutes_used AS "periodMinutesUsed",
			period_audio_minutes_used AS "periodAudioMinutesUsed",
			period_video_minutes_used AS "periodVideoMinutesUsed",
			topup_minutes_balance AS "topupMinutesBalance",
			warned_80_pct_at::text AS "warned80PctAt",
			capped_100_pct_at::text AS "capped100PctAt",
			usage_period_start::text AS "usagePeriodStart",
			current_period_start::text AS "currentPeriodStart"
		FROM billing_addon_subscriptions
		WHERE workspace_id = ${workspaceId}
	`

	const nowMs = Date.now()
	const manualExpiresMs = sub?.manualOverrideExpiresAt ? Date.parse(sub.manualOverrideExpiresAt) : Number.NaN
	const manualExpired =
		sub?.provider === 'manual' && Number.isFinite(manualExpiresMs) && manualExpiresMs <= nowMs
	const graceEndsMs = sub?.gracePeriodEndsAt ? Date.parse(sub.gracePeriodEndsAt) : Number.NaN
	const workspacePlanGracePeriodActive = !manualExpired && Number.isFinite(graceEndsMs) && graceEndsMs > nowMs

	const currentMonthPrefix = new Date(nowMs).toISOString().slice(0, 7)
	const addonStatus = addon?.addonStatus ?? 'inactive'
	const stalePlanOnlyMonth =
		addonStatus !== 'active' &&
		addon?.usagePeriodStart != null &&
		addon.usagePeriodStart.slice(0, 7) !== currentMonthPrefix

	return {
		workspacePlan: manualExpired ? 'free' : (sub?.plan ?? 'free'),
		workspacePlanStatus: manualExpired ? 'canceled' : (sub?.status ?? 'active'),
		workspacePlanGracePeriodActive,
		limitsExempt,
		addonTier: addon?.addonTier ?? 'none',
		addonStatus,
		monthlyIncludedMinutes: addon?.monthlyIncludedMinutes ?? 0,
		periodMinutesUsed: stalePlanOnlyMonth ? 0 : (addon?.periodMinutesUsed ?? 0),
		periodAudioMinutesUsed: stalePlanOnlyMonth ? 0 : (addon?.periodAudioMinutesUsed ?? 0),
		periodVideoMinutesUsed: stalePlanOnlyMonth ? 0 : (addon?.periodVideoMinutesUsed ?? 0),
		topupMinutesBalance: addon?.topupMinutesBalance ?? 0,
		warned80PctAt: stalePlanOnlyMonth ? null : (addon?.warned80PctAt ?? null),
		capped100PctAt: stalePlanOnlyMonth ? null : (addon?.capped100PctAt ?? null),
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
