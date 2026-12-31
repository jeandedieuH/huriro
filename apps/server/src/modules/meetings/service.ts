/**
 * Meetings & Huddles service (ADR-0039).
 *
 * Unifies channel/DM huddles, instant meetings, scheduled meetings, quota
 * enforcement, Stream JWT minting, host controls, and worker sweeps.
 */
import { randomBytes } from 'node:crypto'
import type {
	ChatHuddleJoinDto,
	ChatHuddleSessionDto,
	CreateMeetingBody,
	MeetingControlBody,
	MeetingDto,
	MeetingJoinTokenDto,
	MeetingQuotaDto,
	UpdateMeetingBody
} from '@huriro/contracts'
import { type Queryable, type Sql, withSystem, withWorkspace } from '@huriro/db'
import {
	type ActorContext,
	computeSafeMaxDurationSeconds,
	evaluateMeetingQuota,
	type MeetingTier,
	resolveMediaTierEntitlement
} from '@huriro/domain'
import { HttpError } from '../../api/error'
import { log } from '../../api/observability'
import type { EmailPipeline } from '../../email'
import { type MeetingsModuleConfig, resolveStreamCredentials } from './byok'
import { MEETINGS_EVENTS } from './events'
import { buildMeetingIcsInvite } from './ics'
import { authorizeMeetingsCreate, authorizeMeetingsHost, authorizeMeetingsJoin } from './policy'
import type { MeetingsMediaProvider } from './provider'
import {
	emitMeetingAuditAndOutbox,
	getAddonEntitlementRow,
	getMeetingRow,
	listMeetingParticipants,
	listMeetingsRows,
	mapMeetingRow
} from './repo'
import { grantMeetingCreatedBoardAccess } from './service-boards'
import { createGetStreamVideoProvider } from './stream-provider'
import { hashPasscode } from './waiting-room'

function generatePublicCode(): string {
	return randomBytes(6).toString('base64url').replaceAll('_', '').replaceAll('-', '').slice(0, 10)
}

async function assertChannelMembership(tx: Queryable, actor: ActorContext, channelId: string): Promise<void> {
	const [channel] = await tx<{ id: string; kind: string }[]>`
		SELECT id, kind
		FROM chat_channels
		WHERE workspace_id = ${actor.workspaceId} AND id = ${channelId} AND archived_at IS NULL
	`
	if (!channel) throw new HttpError(404, 'not_found', 'Channel not found')
	if (channel.kind !== 'public') {
		const [member] = await tx<{ principalId: string }[]>`
			SELECT principal_id AS "principalId"
			FROM chat_channel_members
			WHERE workspace_id = ${actor.workspaceId}
				AND channel_id = ${channelId}
				AND principal_type = 'user'
				AND principal_id = ${actor.userId}
		`
		if (!member && actor.roleRank < 80) {
			throw new HttpError(403, 'forbidden', 'You are not a member of this private channel')
		}
	}
}

async function checkQuotaForTier(
	tx: Queryable,
	actor: ActorContext,
	requestedTier: MeetingTier,
	cfg: MeetingsModuleConfig
) {
	const creds = await resolveStreamCredentials(tx, actor.workspaceId, cfg)
	const ent = await getAddonEntitlementRow(tx, actor.workspaceId)
	const evalResult = evaluateMeetingQuota({
		mode: cfg.mode,
		byokConfigured: Boolean(creds),
		limitsExempt: ent.limitsExempt,
		workspacePlan: ent.workspacePlan,
		workspacePlanStatus: ent.workspacePlanStatus,
		workspacePlanGracePeriodActive: ent.workspacePlanGracePeriodActive,
		addonTier: ent.addonTier,
		addonStatus: ent.addonStatus,
		monthlyIncludedMinutes: ent.monthlyIncludedMinutes,
		periodMinutesUsed: ent.periodMinutesUsed,
		periodAudioMinutesUsed: ent.periodAudioMinutesUsed,
		periodVideoMinutesUsed: ent.periodVideoMinutesUsed,
		topupMinutesBalance: ent.topupMinutesBalance,
		requestedTier
	})
	return { creds, ent, evalResult }
}

async function computeCloudCallLimits(
	tx: Queryable,
	workspaceId: string,
	meetingId: string,
	remainingMinutes: number,
	limitsExempt: boolean,
	cfg: MeetingsModuleConfig
): Promise<{
	readonly maxParticipants?: number | undefined
	readonly maxDurationSeconds?: number | undefined
}> {
	if (cfg.mode !== 'cloud' || limitsExempt) return {}
	const [row] = await tx<{ cnt: number }[]>`
		SELECT COUNT(*)::int AS cnt
		FROM meeting_participants
		WHERE workspace_id = ${workspaceId}
			AND meeting_id = ${meetingId}
			AND joined_at IS NOT NULL
			AND left_at IS NULL
	`
	const maxDurationSeconds = computeSafeMaxDurationSeconds(remainingMinutes, Math.max(1, row?.cnt ?? 1))
	return {
		maxParticipants: cfg.cloudMaxParticipants ?? 25,
		...(maxDurationSeconds !== null ? { maxDurationSeconds } : {})
	}
}

function throwQuotaHttpError(reason: ReturnType<typeof evaluateMeetingQuota>['reason']): never {
	switch (reason) {
		case 'byok_unconfigured':
			throw new HttpError(
				503,
				'internal',
				'GetStream credentials are not configured for this self-hosted workspace'
			)
		case 'plan_upgrade_required':
			throw new HttpError(
				402,
				'forbidden',
				'Huddles & Meetings require an active Huriro Cloud Pro or Enterprise workspace plan'
			)
		case 'addon_required':
			throw new HttpError(
				402,
				'forbidden',
				'Upgrade to Pro/Business or activate the Voice Huddles or Meetings & Video add-on in Workspace Billing to use calling'
			)
		case 'video_addon_required':
			throw new HttpError(
				402,
				'forbidden',
				'Video calling, screen sharing, and external meetings require the Business plan or the Meetings & Video add-on'
			)
		case 'quota_exhausted':
			throw new HttpError(
				402,
				'rate_limited',
				'Monthly calling participant-minute quota exhausted; purchase a prepaid top-up pack in Workspace Billing'
			)
		default:
			throw new HttpError(403, 'forbidden', 'Calling is not enabled')
	}
}

export async function getMeetingsQuotaSummary(
	tx: Queryable,
	actor: ActorContext,
	cfg: MeetingsModuleConfig
): Promise<MeetingQuotaDto> {
	const { ent, evalResult: voiceEval } = await checkQuotaForTier(tx, actor, 'voice', cfg)
	const { evalResult: videoEval } = await checkQuotaForTier(tx, actor, 'video', cfg)
	const totalIncludedMinutes = voiceEval.audioIncludedMinutes + videoEval.videoIncludedMinutes
	const dedicatedAudioMonthlyRem = Math.max(0, voiceEval.audioIncludedMinutes - voiceEval.audioMinutesUsed)
	const videoMonthlyRem = Math.max(0, videoEval.videoRemainingMinutes - ent.topupMinutesBalance)
	const totalRemainingMinutes =
		voiceEval.allowed || videoEval.allowed
			? dedicatedAudioMonthlyRem + videoMonthlyRem + ent.topupMinutesBalance
			: 0
	return {
		mode: cfg.mode,
		byokConfigured: voiceEval.effectiveTierLimit === 'byok',
		addonTier: ent.addonTier,
		addonStatus: ent.addonStatus,
		monthlyIncludedMinutes: totalIncludedMinutes,
		periodMinutesUsed: ent.periodMinutesUsed,
		topupMinutesBalance: ent.topupMinutesBalance,
		remainingMinutes: totalRemainingMinutes,
		planIncludedAudioMinutes: voiceEval.planIncludedAudioMinutes,
		planIncludedVideoMinutes: voiceEval.planIncludedVideoMinutes,
		audioIncludedMinutes: voiceEval.audioIncludedMinutes,
		audioMinutesUsed: voiceEval.audioMinutesUsed,
		audioRemainingMinutes: voiceEval.audioRemainingMinutes,
		videoIncludedMinutes: videoEval.videoIncludedMinutes,
		videoMinutesUsed: videoEval.videoMinutesUsed,
		videoRemainingMinutes: videoEval.videoRemainingMinutes,
		limitsExempt: ent.limitsExempt,
		warn80Pct: voiceEval.warn80Pct || videoEval.warn80Pct,
		capped100Pct:
			!ent.limitsExempt &&
			(totalIncludedMinutes > 0 || ent.topupMinutesBalance > 0) &&
			!voiceEval.allowed &&
			!videoEval.allowed,
		canStartVoice: voiceEval.allowed,
		canStartVideo: videoEval.allowed,
		reason: videoEval.allowed || voiceEval.allowed ? 'ok' : voiceEval.reason
	}
}

export async function listMeetings(
	tx: Queryable,
	actor: ActorContext,
	filters: {
		readonly status?: 'scheduled' | 'active' | 'ended' | 'canceled' | undefined
		readonly kind?: 'huddle' | 'instant' | 'scheduled' | undefined
		readonly limit?: number | undefined
	}
): Promise<MeetingDto[]> {
	authorizeMeetingsJoin(actor)
	return listMeetingsRows(tx, actor.workspaceId, filters)
}

export async function getMeetingDetail(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string
): Promise<MeetingDto> {
	authorizeMeetingsJoin(actor)
	const row = await getMeetingRow(tx, actor.workspaceId, meetingId)
	if (!row) throw new HttpError(404, 'not_found', 'Meeting not found')
	if (row.channelId) {
		await assertChannelMembership(tx, actor, row.channelId)
	}
	const participants = await listMeetingParticipants(tx, actor.workspaceId, meetingId)
	return { ...mapMeetingRow(row), participants }
}

export async function createMeeting(
	tx: Queryable,
	actor: ActorContext,
	body: CreateMeetingBody,
	cfg: MeetingsModuleConfig,
	options?: {
		readonly provider?: MeetingsMediaProvider
		readonly email?: EmailPipeline
	}
): Promise<MeetingDto> {
	authorizeMeetingsCreate(actor)
	const kind = body.kind ?? (body.scheduledStartAt ? 'scheduled' : 'instant')
	const tier: MeetingTier = body.tier ?? 'video'
	const { creds, ent, evalResult } = await checkQuotaForTier(tx, actor, tier, cfg)
	if (!evalResult.allowed || !creds) {
		throwQuotaHttpError(evalResult.reason)
	}

	const allowExternalGuests = Boolean(body.allowExternalGuests)
	if (allowExternalGuests && tier !== 'video') {
		throw new HttpError(422, 'validation_failed', 'External guest links require a video meeting')
	}
	if (kind === 'scheduled' && !body.scheduledStartAt) {
		throw new HttpError(422, 'validation_failed', 'Scheduled meetings require scheduledStartAt')
	}

	if (body.channelId) {
		await assertChannelMembership(tx, actor, body.channelId)
		if (body.messageId) {
			const [msg] = await tx<{ id: string }[]>`
				SELECT id
				FROM chat_messages
				WHERE workspace_id = ${actor.workspaceId}
					AND channel_id = ${body.channelId}
					AND id = ${body.messageId}
					AND deleted_at IS NULL
				LIMIT 1
			`
			if (!msg) throw new HttpError(404, 'not_found', 'Attached thread message not found in channel')
		}
	} else if (body.messageId) {
		throw new HttpError(422, 'validation_failed', 'messageId requires channelId')
	}

	const provider =
		options?.provider ??
		createGetStreamVideoProvider({
			fetchImpl: cfg.fetchImpl,
			resolver: cfg.resolver
		})
	const meetingId = crypto.randomUUID()
	const callIds = provider.buildCallIdentifier(actor.workspaceId, meetingId, tier)
	const publicCode = allowExternalGuests ? generatePublicCode() : null
	const passcodeHash = body.passcode ? hashPasscode(body.passcode) : null
	const status = kind === 'scheduled' ? 'scheduled' : 'active'

	const [inserted] = await tx<{ id: string }[]>`
		INSERT INTO meetings (
			id, workspace_id, kind, tier, status, media_provider,
			external_call_type, external_call_cid, channel_id, message_id, linked_doc_id, linked_task_id,
			title, description, scheduled_start_at, scheduled_end_at, timezone,
			allow_external_guests, waiting_room_enabled, passcode_hash, public_code,
			host_user_id, started_at, created_by
		)
		VALUES (
			${meetingId}, ${actor.workspaceId}, ${kind}, ${tier}, ${status}, 'getstream',
			${callIds.callType}, ${callIds.callCid}, ${body.channelId ?? null}, ${body.messageId ?? null},
			${body.linkedDocId ?? null}, ${body.linkedTaskId ?? null},
			${body.title.trim()}, ${body.description?.trim() ?? ''},
			${body.scheduledStartAt ?? null}, ${body.scheduledEndAt ?? null},
			${body.timezone?.trim() || 'UTC'}, ${allowExternalGuests},
			${body.waitingRoomEnabled ?? true}, ${passcodeHash}, ${publicCode},
			${actor.userId}, ${status === 'active' ? new Date().toISOString() : null}, ${actor.userId}
		)
		RETURNING id
	`
	if (!inserted) throw new Error('Failed to insert meeting')

	if (publicCode) {
		await tx`
			INSERT INTO meeting_public_codes (code, workspace_id, meeting_id, status, requires_passcode, expires_at)
			VALUES (
				${publicCode}, ${actor.workspaceId}, ${meetingId}, ${status},
				${Boolean(passcodeHash)}, ${body.scheduledEndAt ?? null}
			)
		`
	}

	// Insert host and invited internal/external participants.
	await tx`
		INSERT INTO meeting_participants (
			workspace_id, meeting_id, principal_type, user_id, role, rsvp_status
		)
		VALUES (${actor.workspaceId}, ${meetingId}, 'user', ${actor.userId}, 'host', 'accepted')
		ON CONFLICT DO NOTHING
	`
	for (const uid of body.participantUserIds ?? []) {
		if (uid === actor.userId) continue
		await tx`
			INSERT INTO meeting_participants (
				workspace_id, meeting_id, principal_type, user_id, role, rsvp_status
			)
			VALUES (${actor.workspaceId}, ${meetingId}, 'user', ${uid}, 'participant', 'pending')
			ON CONFLICT DO NOTHING
		`
	}
	for (const ext of body.externalInvitees ?? []) {
		await tx`
			INSERT INTO meeting_participants (
				workspace_id, meeting_id, principal_type, guest_name, guest_email, role, rsvp_status
			)
			VALUES (
				${actor.workspaceId}, ${meetingId}, 'external_email',
				${ext.name?.trim() ?? null}, ${ext.email.trim().toLowerCase()}, 'participant', 'pending'
			)
			ON CONFLICT DO NOTHING
		`
	}

	if (status === 'active') {
		const limits = await computeCloudCallLimits(
			tx,
			actor.workspaceId,
			meetingId,
			evalResult.remainingMinutes,
			ent.limitsExempt,
			cfg
		)
		await provider.ensureCall({
			credentials: creds,
			workspaceId: actor.workspaceId,
			meetingId,
			tier,
			createdByUserId: actor.userId,
			...limits
		})
	}

	await emitMeetingAuditAndOutbox(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.userId,
		action: 'meetings.meeting.created',
		targetType: 'meeting',
		targetId: meetingId,
		eventType: status === 'active' ? MEETINGS_EVENTS.MeetingStarted : MEETINGS_EVENTS.MeetingCreated,
		payload: {
			workspaceId: actor.workspaceId,
			meetingId,
			kind,
			tier,
			hostUserId: actor.userId
		}
	})

	const created = await getMeetingDetail(tx, actor, meetingId)

	// Best-effort .ics email invites for scheduled meetings with external invitees.
	if (
		kind === 'scheduled' &&
		options?.email &&
		(body.externalInvitees?.length ?? 0) > 0 &&
		body.scheduledStartAt
	) {
		const endsAtIso =
			body.scheduledEndAt ?? new Date(Date.parse(body.scheduledStartAt) + 30 * 60_000).toISOString()
		const joinUrl = publicCode
			? `${(cfg.publicBaseUrl ?? 'http://localhost:3000').replace(/\/$/, '')}/meet/${publicCode}`
			: `${(cfg.publicBaseUrl ?? 'http://localhost:3000').replace(/\/$/, '')}/meetings`
		const ics = buildMeetingIcsInvite({
			meetingId,
			title: created.title,
			description: created.description,
			startsAtIso: body.scheduledStartAt,
			endsAtIso,
			joinUrl,
			organizerEmail: options.email.from,
			attendeeEmails: (body.externalInvitees ?? []).map((e) => e.email)
		})
		for (const ext of body.externalInvitees ?? []) {
			try {
				await options.email.sendRaw(
					{
						to: ext.email,
						subject: `Invitation: ${created.title}`,
						text: `You are invited to "${created.title}" on ${body.scheduledStartAt}.\n\nJoin: ${joinUrl}\n\n${ics}`,
						html: `<p>You are invited to <strong>${created.title}</strong> on ${body.scheduledStartAt}.</p><p><a href="${joinUrl}">Join meeting</a></p>`
					},
					'meeting-invite'
				)
			} catch (err) {
				log.warn({ err, meetingId }, 'Failed to send meeting .ics invite email')
			}
		}
	}

	return created
}

export async function updateMeeting(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string,
	body: UpdateMeetingBody
): Promise<MeetingDto> {
	const existing = await getMeetingRow(tx, actor.workspaceId, meetingId)
	if (!existing) throw new HttpError(404, 'not_found', 'Meeting not found')

	// Participants can always update their own RSVP without host permission.
	if (body.rsvpStatus) {
		await tx`
			INSERT INTO meeting_participants (
				workspace_id, meeting_id, principal_type, user_id, role, rsvp_status
			)
			VALUES (${actor.workspaceId}, ${meetingId}, 'user', ${actor.userId}, 'participant', ${body.rsvpStatus})
			ON CONFLICT (workspace_id, meeting_id, user_id) WHERE user_id IS NOT NULL
			DO UPDATE SET rsvp_status = EXCLUDED.rsvp_status
		`
	}

	const hasHostChanges =
		body.title !== undefined ||
		body.description !== undefined ||
		body.scheduledStartAt !== undefined ||
		body.scheduledEndAt !== undefined ||
		body.timezone !== undefined ||
		body.waitingRoomEnabled !== undefined ||
		body.isLocked !== undefined

	if (hasHostChanges) {
		authorizeMeetingsHost(actor)
		if (existing.hostUserId !== actor.userId && actor.roleRank < 80) {
			throw new HttpError(
				403,
				'forbidden',
				'Only the meeting host or a workspace admin can edit this meeting'
			)
		}
		if (body.version !== undefined && body.version !== existing.version) {
			throw new HttpError(409, 'stale_version', 'Meeting changed since it was loaded')
		}

		await tx`
			UPDATE meetings
			SET
				title = ${body.title !== undefined ? body.title.trim() : existing.title},
				description = ${body.description !== undefined ? body.description.trim() : existing.description},
				scheduled_start_at = ${body.scheduledStartAt !== undefined ? body.scheduledStartAt : existing.scheduledStartAt},
				scheduled_end_at = ${body.scheduledEndAt !== undefined ? body.scheduledEndAt : existing.scheduledEndAt},
				timezone = ${body.timezone !== undefined ? body.timezone.trim() : existing.timezone},
				waiting_room_enabled = ${body.waitingRoomEnabled ?? existing.waitingRoomEnabled},
				is_locked = ${body.isLocked ?? existing.isLocked},
				version = version + 1
			WHERE workspace_id = ${actor.workspaceId} AND id = ${meetingId}
		`
		await emitMeetingAuditAndOutbox(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.userId,
			action: 'meetings.meeting.updated',
			targetType: 'meeting',
			targetId: meetingId,
			eventType: MEETINGS_EVENTS.MeetingUpdated,
			payload: { workspaceId: actor.workspaceId, meetingId, userId: actor.userId }
		})
	}

	return getMeetingDetail(tx, actor, meetingId)
}

export async function joinMeeting(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string,
	cfg: MeetingsModuleConfig,
	provider: MeetingsMediaProvider = createGetStreamVideoProvider({
		fetchImpl: cfg.fetchImpl,
		resolver: cfg.resolver
	})
): Promise<MeetingJoinTokenDto> {
	authorizeMeetingsJoin(actor)
	const meeting = await getMeetingRow(tx, actor.workspaceId, meetingId)
	if (!meeting || meeting.status === 'ended' || meeting.status === 'canceled') {
		throw new HttpError(404, 'not_found', 'Active or scheduled meeting not found')
	}
	if (meeting.isLocked && meeting.hostUserId !== actor.userId && actor.roleRank < 80) {
		throw new HttpError(403, 'forbidden', 'Meeting is locked by the host')
	}
	if (meeting.channelId) {
		await assertChannelMembership(tx, actor, meeting.channelId)
	}

	const { creds, ent, evalResult } = await checkQuotaForTier(tx, actor, meeting.tier, cfg)
	if (!evalResult.allowed || !creds) {
		throwQuotaHttpError(evalResult.reason)
	}

	if (meeting.status === 'scheduled') {
		await tx`
			UPDATE meetings
			SET status = 'active', started_at = COALESCE(started_at, now()), version = version + 1
			WHERE workspace_id = ${actor.workspaceId} AND id = ${meetingId}
		`
		await tx`
			UPDATE meeting_public_codes
			SET status = 'active'
			WHERE workspace_id = ${actor.workspaceId} AND meeting_id = ${meetingId}
		`
	}

	await tx`
		INSERT INTO meeting_participants (
			workspace_id, meeting_id, principal_type, user_id, role, rsvp_status, joined_at, left_at
		)
		VALUES (
			${actor.workspaceId}, ${meeting.id}, 'user', ${actor.userId},
			${meeting.hostUserId === actor.userId ? 'host' : 'participant'}, 'accepted', now(), NULL
		)
		ON CONFLICT (workspace_id, meeting_id, user_id) WHERE user_id IS NOT NULL
		DO UPDATE SET joined_at = now(), left_at = NULL
	`

	const callIds = provider.buildCallIdentifier(actor.workspaceId, meeting.id, meeting.tier)
	const limits = await computeCloudCallLimits(
		tx,
		actor.workspaceId,
		meeting.id,
		evalResult.remainingMinutes,
		ent.limitsExempt,
		cfg
	)
	await provider.ensureCall({
		credentials: creds,
		workspaceId: actor.workspaceId,
		meetingId: meeting.id,
		tier: meeting.tier,
		createdByUserId: meeting.hostUserId ?? actor.userId,
		...limits
	})

	await grantMeetingCreatedBoardAccess(tx, actor, meeting.id)

	const [userRow] = await tx<{ displayName: string | null }[]>`
		SELECT display_name AS "displayName" FROM users WHERE id = ${actor.userId}
	`
	const expiresIn = 900
	const role = meeting.hostUserId === actor.userId ? 'host' : 'participant'
	const token = provider.mintToken({
		credentials: creds,
		userId: actor.userId,
		callCid: callIds.callCid,
		role,
		ttlSeconds: expiresIn
	})

	return {
		meetingId: meeting.id,
		provider: 'getstream',
		apiKey: creds.apiKey,
		callType: callIds.callType,
		callId: callIds.callId,
		callCid: callIds.callCid,
		token,
		userId: actor.userId,
		userName: userRow?.displayName ?? 'Workspace Member',
		expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
		expiresIn,
		tier: meeting.tier,
		capabilities: resolveMediaTierEntitlement(meeting.tier)
	}
}

export async function leaveMeeting(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string
): Promise<{ readonly left: boolean; readonly autoEnded: boolean }> {
	authorizeMeetingsJoin(actor)
	await tx`
		UPDATE meeting_participants
		SET left_at = now()
		WHERE workspace_id = ${actor.workspaceId}
			AND meeting_id = ${meetingId}
			AND user_id = ${actor.userId}
			AND left_at IS NULL
	`
	const [remaining] = await tx<{ cnt: number }[]>`
		SELECT count(*)::int AS cnt
		FROM meeting_participants
		WHERE workspace_id = ${actor.workspaceId}
			AND meeting_id = ${meetingId}
			AND joined_at IS NOT NULL
			AND left_at IS NULL
	`
	const meeting = await getMeetingRow(tx, actor.workspaceId, meetingId)
	if (meeting && meeting.kind === 'huddle' && meeting.status === 'active' && (remaining?.cnt ?? 0) === 0) {
		await finalizeMeetingEnd(tx, actor.workspaceId, meeting.id, actor.userId, meeting.messageId)
		return { left: true, autoEnded: true }
	}
	return { left: true, autoEnded: false }
}

async function finalizeMeetingEnd(
	tx: Queryable,
	workspaceId: string,
	meetingId: string,
	endedByUserId: string | null,
	messageId: string | null
): Promise<void> {
	await tx`
		UPDATE meetings
		SET status = 'ended', ended_at = now(), version = version + 1
		WHERE workspace_id = ${workspaceId} AND id = ${meetingId} AND status IN ('active', 'scheduled')
	`
	await tx`
		UPDATE meeting_public_codes
		SET status = 'ended'
		WHERE workspace_id = ${workspaceId} AND meeting_id = ${meetingId}
	`
	await tx`
		UPDATE meeting_participants
		SET left_at = COALESCE(left_at, now())
		WHERE workspace_id = ${workspaceId} AND meeting_id = ${meetingId} AND joined_at IS NOT NULL AND left_at IS NULL
	`
	await tx`
		UPDATE collab_tickets ct
		SET expires_at = now()
		FROM meeting_guest_requests gr
		WHERE ct.workspace_id = ${workspaceId}
			AND ct.meeting_guest_request_id = gr.id
			AND gr.workspace_id = ${workspaceId}
			AND gr.meeting_id = ${meetingId}
			AND ct.expires_at > now()
	`
	if (messageId) {
		await tx`
			UPDATE chat_messages
			SET metadata = ${tx.json({ huddleId: meetingId, status: 'ended' } as never)}
			WHERE workspace_id = ${workspaceId} AND id = ${messageId}
		`
	}
	await emitMeetingAuditAndOutbox(tx, {
		workspaceId,
		actorType: endedByUserId ? 'user' : 'system',
		actorId: endedByUserId,
		action: 'meetings.meeting.ended',
		targetType: 'meeting',
		targetId: meetingId,
		eventType: MEETINGS_EVENTS.MeetingEnded,
		payload: { workspaceId, meetingId }
	})
}

export async function endOrCancelMeeting(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string,
	cfg: MeetingsModuleConfig,
	mode: 'end' | 'cancel' = 'end',
	provider: MeetingsMediaProvider = createGetStreamVideoProvider({
		fetchImpl: cfg.fetchImpl,
		resolver: cfg.resolver
	})
): Promise<{
	readonly id: string
	readonly status: 'ended' | 'canceled'
	readonly channelId: string | null
}> {
	authorizeMeetingsHost(actor)
	const meeting = await getMeetingRow(tx, actor.workspaceId, meetingId)
	if (!meeting) throw new HttpError(404, 'not_found', 'Meeting not found')
	if (meeting.hostUserId !== actor.userId && actor.roleRank < 80) {
		throw new HttpError(403, 'forbidden', 'Only the meeting host or a workspace admin can end this meeting')
	}

	const nextStatus = mode === 'cancel' ? 'canceled' : 'ended'
	if (mode === 'cancel') {
		await tx`
			UPDATE meetings
			SET status = 'canceled', ended_at = now(), version = version + 1
			WHERE workspace_id = ${actor.workspaceId} AND id = ${meetingId} AND status = 'scheduled'
		`
		await tx`
			UPDATE meeting_public_codes
			SET status = 'canceled'
			WHERE workspace_id = ${actor.workspaceId} AND meeting_id = ${meetingId}
		`
		await emitMeetingAuditAndOutbox(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.userId,
			action: 'meetings.meeting.canceled',
			targetType: 'meeting',
			targetId: meetingId,
			eventType: MEETINGS_EVENTS.MeetingCanceled,
			payload: { workspaceId: actor.workspaceId, meetingId, hostUserId: actor.userId }
		})
	} else {
		await finalizeMeetingEnd(tx, actor.workspaceId, meetingId, actor.userId, meeting.messageId)
		const creds = await resolveStreamCredentials(tx, actor.workspaceId, cfg)
		if (creds) {
			const callIds = provider.buildCallIdentifier(actor.workspaceId, meeting.id, meeting.tier)
			await provider.endCall({ credentials: creds, callType: callIds.callType, callId: callIds.callId })
		}
	}

	return { id: meetingId, status: nextStatus, channelId: meeting.channelId }
}

export async function applyMeetingControl(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string,
	body: MeetingControlBody,
	cfg: MeetingsModuleConfig,
	provider: MeetingsMediaProvider = createGetStreamVideoProvider({
		fetchImpl: cfg.fetchImpl,
		resolver: cfg.resolver
	})
): Promise<{ readonly applied: boolean }> {
	authorizeMeetingsHost(actor)
	const meeting = await getMeetingRow(tx, actor.workspaceId, meetingId)
	if (!meeting) throw new HttpError(404, 'not_found', 'Meeting not found')
	if (meeting.hostUserId !== actor.userId && actor.roleRank < 80) {
		throw new HttpError(403, 'forbidden', 'Only the meeting host or an admin can run host controls')
	}

	if (body.action === 'lock' || body.action === 'unlock') {
		await tx`
			UPDATE meetings
			SET is_locked = ${body.action === 'lock'}, version = version + 1
			WHERE workspace_id = ${actor.workspaceId} AND id = ${meetingId}
		`
		return { applied: true }
	}

	const creds = await resolveStreamCredentials(tx, actor.workspaceId, cfg)
	if (!creds) {
		throw new HttpError(503, 'internal', 'The calling service could not complete this action. Please retry.')
	}
	const controlCallIds = provider.buildCallIdentifier(actor.workspaceId, meeting.id, meeting.tier)
	await provider.applyControl({
		credentials: creds,
		callType: controlCallIds.callType,
		callId: controlCallIds.callId,
		action: body.action,
		targetUserId: body.targetUserId
	})
	return { applied: true }
}

// ---------- Channel Huddle Bridge (replaces LiveKit stub in chat module) ----------

export async function getActiveChannelHuddleInMeetings(
	tx: Queryable,
	actor: ActorContext,
	channelId: string
): Promise<ChatHuddleSessionDto | null> {
	await assertChannelMembership(tx, actor, channelId)
	const [row] = await tx<ChatHuddleSessionDto[]>`
		SELECT
			id,
			channel_id AS "channelId",
			message_id AS "messageId",
			external_call_cid AS "roomName",
			tier,
			status,
			host_user_id AS "hostUserId",
			started_at::text AS "startedAt"
		FROM meetings
		WHERE workspace_id = ${actor.workspaceId}
			AND channel_id = ${channelId}
			AND kind = 'huddle'
			AND status = 'active'
		ORDER BY started_at DESC
		LIMIT 1
	`
	return row ?? null
}

export async function startChannelHuddleInMeetings(
	tx: Queryable,
	actor: ActorContext,
	args: {
		readonly channelId: string
		readonly tier?: MeetingTier | undefined
		readonly messageId: string
		readonly cfg: MeetingsModuleConfig
	},
	provider: MeetingsMediaProvider = createGetStreamVideoProvider({
		fetchImpl: args.cfg.fetchImpl,
		resolver: args.cfg.resolver
	})
): Promise<ChatHuddleSessionDto> {
	authorizeMeetingsCreate(actor)
	await assertChannelMembership(tx, actor, args.channelId)
	const existing = await getActiveChannelHuddleInMeetings(tx, actor, args.channelId)
	if (existing) return existing

	const tier: MeetingTier = args.tier ?? 'voice'
	const { creds, ent, evalResult } = await checkQuotaForTier(tx, actor, tier, args.cfg)
	if (!evalResult.allowed || !creds) {
		throwQuotaHttpError(evalResult.reason)
	}

	const huddleId = crypto.randomUUID()
	const callIds = provider.buildCallIdentifier(actor.workspaceId, huddleId, tier)

	await tx`
		INSERT INTO meetings (
			id, workspace_id, kind, tier, status, media_provider,
			external_call_type, external_call_cid, channel_id, message_id,
			title, allow_external_guests, waiting_room_enabled, host_user_id, started_at, created_by
		)
		VALUES (
			${huddleId}, ${actor.workspaceId}, 'huddle', ${tier}, 'active', 'getstream',
			${callIds.callType}, ${callIds.callCid}, ${args.channelId}, ${args.messageId},
			'Channel huddle', false, false, ${actor.userId}, now(), ${actor.userId}
		)
	`

	await tx`
		INSERT INTO meeting_participants (
			workspace_id, meeting_id, principal_type, user_id, role, rsvp_status, joined_at
		)
		VALUES (${actor.workspaceId}, ${huddleId}, 'user', ${actor.userId}, 'host', 'accepted', now())
		ON CONFLICT DO NOTHING
	`

	const limits = await computeCloudCallLimits(
		tx,
		actor.workspaceId,
		huddleId,
		evalResult.remainingMinutes,
		ent.limitsExempt,
		args.cfg
	)
	await provider.ensureCall({
		credentials: creds,
		workspaceId: actor.workspaceId,
		meetingId: huddleId,
		tier,
		createdByUserId: actor.userId,
		...limits
	})

	await tx`
		UPDATE chat_messages
		SET message_kind = 'huddle_session',
			metadata = ${tx.json({ huddleId, roomName: callIds.callCid, tier, status: 'active' } as never)}
		WHERE workspace_id = ${actor.workspaceId} AND id = ${args.messageId}
	`

	await emitMeetingAuditAndOutbox(tx, {
		workspaceId: actor.workspaceId,
		actorType: 'user',
		actorId: actor.userId,
		action: 'chat.huddle.start',
		targetType: 'chat_huddle_session',
		targetId: huddleId,
		eventType: MEETINGS_EVENTS.MeetingStarted,
		payload: { workspaceId: actor.workspaceId, channelId: args.channelId, meetingId: huddleId, tier }
	})

	return {
		id: huddleId,
		channelId: args.channelId,
		messageId: args.messageId,
		roomName: callIds.callCid,
		tier,
		status: 'active',
		hostUserId: actor.userId,
		startedAt: new Date().toISOString()
	}
}

export async function joinChannelHuddleInMeetings(
	tx: Queryable,
	actor: ActorContext,
	huddleId: string,
	cfg: MeetingsModuleConfig
): Promise<ChatHuddleJoinDto> {
	const joined = await joinMeeting(tx, actor, huddleId, cfg)
	return {
		huddleId: joined.meetingId,
		roomName: joined.callCid,
		provider: 'getstream',
		apiKey: joined.apiKey,
		callType: joined.callType,
		callId: joined.callId,
		callCid: joined.callCid,
		token: joined.token,
		userId: joined.userId,
		userName: joined.userName,
		tier: joined.tier,
		capabilities: joined.capabilities,
		expiresIn: joined.expiresIn
	}
}

// ---------- Worker Sweeps ----------

export async function runIdleMeetingsSweepOnce(
	sql: Sql,
	cfg: MeetingsModuleConfig,
	idleMinutes = 15
): Promise<number> {
	const cutoff = new Date(Date.now() - idleMinutes * 60_000).toISOString()
	const due = await withSystem(
		sql,
		(tx) =>
			tx<{ workspaceId: string; meetingId: string }[]>`
				SELECT workspace_id AS "workspaceId", meeting_id AS "meetingId"
				FROM list_idle_meetings_due(${cutoff}::timestamptz)
			`
	)
	const provider = createGetStreamVideoProvider({ fetchImpl: cfg.fetchImpl, resolver: cfg.resolver })
	let closed = 0
	for (const item of due) {
		await withWorkspace(sql, { workspaceId: item.workspaceId }, async (tx) => {
			const meeting = await getMeetingRow(tx, item.workspaceId, item.meetingId)
			if (meeting?.status !== 'active') return
			const creds = await resolveStreamCredentials(tx, item.workspaceId, cfg)
			if (creds) {
				const callIds = provider.buildCallIdentifier(item.workspaceId, meeting.id, meeting.tier)
				const count = await provider.queryActiveParticipantCount({
					credentials: creds,
					callType: callIds.callType,
					callId: callIds.callId
				})
				if (count !== null && count > 0) return
			}
			await finalizeMeetingEnd(tx, item.workspaceId, meeting.id, null, meeting.messageId)
			closed++
		})
	}

	if (cfg.mode === 'cloud') {
		const graceCutoff = new Date(Date.now() - 2 * 60_000).toISOString()
		const activePastGrace = await withSystem(
			sql,
			(tx) =>
				tx<{ workspaceId: string; meetingId: string }[]>`
					SELECT workspace_id AS "workspaceId", meeting_id AS "meetingId"
					FROM list_active_cloud_meetings_past_grace(${graceCutoff}::timestamptz)
				`
		)
		for (const item of activePastGrace) {
			await withWorkspace(sql, { workspaceId: item.workspaceId }, async (tx) => {
				const meeting = await getMeetingRow(tx, item.workspaceId, item.meetingId)
				if (meeting?.status !== 'active') return
				const ent = await getAddonEntitlementRow(tx, item.workspaceId)
				if (ent.limitsExempt) return
				const evalResult = evaluateMeetingQuota({
					mode: 'cloud',
					byokConfigured: false,
					limitsExempt: ent.limitsExempt,
					workspacePlan: ent.workspacePlan,
					workspacePlanStatus: ent.workspacePlanStatus,
					workspacePlanGracePeriodActive: ent.workspacePlanGracePeriodActive,
					addonTier: ent.addonTier,
					addonStatus: ent.addonStatus,
					monthlyIncludedMinutes: ent.monthlyIncludedMinutes,
					periodMinutesUsed: ent.periodMinutesUsed,
					periodAudioMinutesUsed: ent.periodAudioMinutesUsed,
					periodVideoMinutesUsed: ent.periodVideoMinutesUsed,
					topupMinutesBalance: ent.topupMinutesBalance,
					requestedTier: meeting.tier
				})
				if (evalResult.allowed && evalResult.remainingMinutes > 0) return
				await finalizeMeetingEnd(tx, item.workspaceId, meeting.id, null, meeting.messageId)
				const creds = await resolveStreamCredentials(tx, item.workspaceId, cfg)
				if (creds) {
					const callIds = provider.buildCallIdentifier(item.workspaceId, meeting.id, meeting.tier)
					await provider.endCall({ credentials: creds, callType: callIds.callType, callId: callIds.callId })
				}
				closed++
			})
		}
	}

	return closed
}

export async function runMeetingRemindersOnce(sql: Sql, lookaheadMinutes = 10): Promise<number> {
	const windowEnd = new Date(Date.now() + lookaheadMinutes * 60_000).toISOString()
	const due = await withSystem(
		sql,
		(tx) =>
			tx<{ workspaceId: string; meetingId: string }[]>`
				SELECT workspace_id AS "workspaceId", meeting_id AS "meetingId"
				FROM list_scheduled_meetings_for_reminder(${windowEnd}::timestamptz)
			`
	)
	let reminded = 0
	for (const item of due) {
		await withWorkspace(sql, { workspaceId: item.workspaceId }, async (tx) => {
			const meeting = await getMeetingRow(tx, item.workspaceId, item.meetingId)
			if (meeting?.status !== 'scheduled') return
			const [already] = await tx<{ id: string }[]>`
				SELECT id
				FROM outbox
				WHERE workspace_id = ${item.workspaceId}
					AND aggregate_id = ${meeting.id}
					AND event_type = 'meetings.reminder.due.v1'
				LIMIT 1
			`
			if (already) return
			await tx`
				INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
				VALUES (
					${item.workspaceId}, 'meeting', ${meeting.id}, 'meetings.reminder.due.v1',
					${tx.json({
						workspaceId: item.workspaceId,
						meetingId: meeting.id,
						title: meeting.title,
						scheduledStartAt: meeting.scheduledStartAt
					} as never)}
				)
			`
			reminded++
		})
	}
	return reminded
}

/** Terminate an active Cloud GetStream call without reading tenant DB state (for admin ops). */
export async function terminateCloudStreamCall(
	cfg: MeetingsModuleConfig,
	workspaceId: string,
	meetingId: string,
	tier: 'voice' | 'video'
): Promise<boolean> {
	if (!cfg.streamApiKey || !cfg.streamApiSecret) return false
	const provider = createGetStreamVideoProvider({ fetchImpl: cfg.fetchImpl, resolver: cfg.resolver })
	const callIds = provider.buildCallIdentifier(workspaceId, meetingId, tier)
	await provider.endCall({
		credentials: { provider: 'getstream', apiKey: cfg.streamApiKey, apiSecret: cfg.streamApiSecret },
		callType: callIds.callType,
		callId: callIds.callId
	})
	return true
}
