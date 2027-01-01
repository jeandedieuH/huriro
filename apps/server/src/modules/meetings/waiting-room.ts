/**
 * Huriro-gated external guest waiting room & isolated in-meeting chat (ADR-0039).
 *
 * Security invariants:
 * - Unauthenticated guests NEVER receive a Huriro workspace session cookie.
 * - While waiting, guests receive NO GetStream token and burn ZERO Stream minutes.
 * - Only after a host admits the knock request does Huriro mint a short-lived,
 *   single-call Stream guest JWT scoped via `call_cids`.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type {
	ChatAttachmentDto,
	GuestKnockBody,
	GuestKnockResponseDto,
	GuestStatusResponseDto,
	MeetingChatMessageDto,
	MeetingGuestRequestDto,
	MeetingJoinTokenDto,
	PublicMeetingPreviewDto
} from '@huriro/contracts'
import { type Queryable, type Sql, withSystem, withWorkspace } from '@huriro/db'
import {
	type ActorContext,
	canTransitionGuestRequest,
	computeSafeMaxDurationSeconds,
	evaluateMeetingQuota,
	type GuestRequestStatus
} from '@huriro/domain'
import { HttpError } from '../../api/error'
import { getFilesByIdsForAttachment } from '../files'
import { type MeetingsModuleConfig, resolveStreamCredentials } from './byok'
import { MEETINGS_EVENTS } from './events'
import { authorizeMeetingsHost } from './policy'
import type { MeetingsMediaProvider } from './provider'
import {
	emitMeetingAuditAndOutbox,
	getAddonEntitlementRow,
	getMeetingRow,
	listGuestRequestsForMeeting
} from './repo'

export function hashSecretToken(token: string): string {
	return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function hashPasscode(passcode: string): string {
	return createHash('sha256').update(`huriro-meet-pass:${passcode}`, 'utf8').digest('hex')
}

export function verifyPasscodeHash(passcode: string, expectedHex: string): boolean {
	const actual = Buffer.from(hashPasscode(passcode), 'hex')
	const expected = Buffer.from(expectedHex, 'hex')
	return actual.length === expected.length && timingSafeEqual(actual, expected)
}

interface PublicCodeRow {
	readonly code: string
	readonly workspaceId: string
	readonly meetingId: string
	readonly status: 'scheduled' | 'active' | 'ended' | 'canceled'
	readonly requiresPasscode: boolean
	readonly expiresAt: string | null
}

async function resolvePublicCode(sql: Sql, code: string): Promise<PublicCodeRow> {
	const row = await withSystem(sql, async (tx) => {
		const [found] = await tx<PublicCodeRow[]>`
			SELECT
				code,
				workspace_id AS "workspaceId",
				meeting_id AS "meetingId",
				status,
				requires_passcode AS "requiresPasscode",
				expires_at::text AS "expiresAt"
			FROM meeting_public_codes
			WHERE code = ${code}
		`
		return found ?? null
	})
	if (!row || row.status === 'ended' || row.status === 'canceled') {
		throw new HttpError(404, 'not_found', 'Meeting link not found or already ended')
	}
	if (row.expiresAt && Date.parse(row.expiresAt) <= Date.now()) {
		throw new HttpError(404, 'not_found', 'Meeting link has expired')
	}
	return row
}

export async function getPublicMeetingPreview(sql: Sql, code: string): Promise<PublicMeetingPreviewDto> {
	const entry = await resolvePublicCode(sql, code)
	return withWorkspace(sql, { workspaceId: entry.workspaceId }, async (tx) => {
		const meeting = await getMeetingRow(tx, entry.workspaceId, entry.meetingId)
		if (!meeting?.allowExternalGuests || meeting.status === 'ended' || meeting.status === 'canceled') {
			throw new HttpError(404, 'not_found', 'Meeting link not found or already ended')
		}
		return {
			code: entry.code,
			title: meeting.title,
			tier: meeting.tier,
			status: meeting.status,
			scheduledStartAt: meeting.scheduledStartAt,
			waitingRoomEnabled: meeting.waitingRoomEnabled,
			requiresPasscode: meeting.hasPasscode,
			isLocked: meeting.isLocked
		}
	})
}

async function mintGuestJoinToken(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly meetingId: string
		readonly guestRequestId: string
		readonly displayName: string
		readonly cfg: MeetingsModuleConfig
		readonly provider: MeetingsMediaProvider
	}
): Promise<MeetingJoinTokenDto> {
	const meeting = await getMeetingRow(tx, args.workspaceId, args.meetingId)
	if (!meeting || (meeting.status !== 'active' && meeting.status !== 'scheduled')) {
		throw new HttpError(409, 'conflict', 'Meeting is no longer active')
	}
	const creds = await resolveStreamCredentials(tx, args.workspaceId, args.cfg)
	if (!creds) {
		throw new HttpError(503, 'internal', 'Meeting media provider is not configured')
	}
	let maxDurationSeconds: number | null = null
	let skipCloudCaps = false
	if (args.cfg.mode === 'cloud') {
		const ent = await getAddonEntitlementRow(tx, args.workspaceId)
		skipCloudCaps = ent.limitsExempt
		const evalResult = evaluateMeetingQuota({
			mode: 'cloud',
			byokConfigured: false,
			limitsExempt: ent.limitsExempt,
			workspacePlan: ent.workspacePlan,
			workspacePlanStatus: ent.workspacePlanStatus,
			addonTier: ent.addonTier,
			addonStatus: ent.addonStatus,
			monthlyIncludedMinutes: ent.monthlyIncludedMinutes,
			periodMinutesUsed: ent.periodMinutesUsed,
			topupMinutesBalance: ent.topupMinutesBalance,
			requestedTier: meeting.tier
		})
		if (!evalResult.allowed) {
			throw new HttpError(
				402,
				evalResult.reason === 'quota_exhausted' ? 'rate_limited' : 'forbidden',
				'Meeting quota or add-on unavailable for external guest admission'
			)
		}
		if (!skipCloudCaps) {
			const [cntRow] = await tx<{ cnt: number }[]>`
				SELECT COUNT(*)::int AS cnt
				FROM meeting_participants
				WHERE workspace_id = ${args.workspaceId}
					AND meeting_id = ${meeting.id}
					AND joined_at IS NOT NULL
					AND left_at IS NULL
			`
			maxDurationSeconds = computeSafeMaxDurationSeconds(
				evalResult.remainingMinutes,
				Math.max(1, (cntRow?.cnt ?? 1) + 1)
			)
		}
	}
	const callIdParts = meeting.externalCallCid.split(':')
	const callType = (callIdParts[0] === 'huriro_voice' ? 'huriro_voice' : 'huriro_video') as
		| 'huriro_voice'
		| 'huriro_video'
	const callId =
		callIdParts[1] ?? args.provider.buildCallIdentifier(args.workspaceId, meeting.id, meeting.tier).callId

	await args.provider.ensureCall({
		credentials: creds,
		workspaceId: args.workspaceId,
		meetingId: meeting.id,
		tier: meeting.tier,
		createdByUserId: meeting.hostUserId ?? `guest_${args.guestRequestId}`,
		...(args.cfg.mode === 'cloud' && !skipCloudCaps
			? {
					maxParticipants: args.cfg.cloudMaxParticipants ?? 25,
					...(maxDurationSeconds !== null ? { maxDurationSeconds } : {})
				}
			: {})
	})

	const guestUserId = `guest_${args.guestRequestId.replaceAll('-', '')}`
	const expiresIn = 900
	const token = args.provider.mintToken({
		credentials: creds,
		userId: guestUserId,
		callCid: meeting.externalCallCid,
		role: 'guest',
		ttlSeconds: expiresIn
	})

	return {
		meetingId: meeting.id,
		provider: 'getstream',
		apiKey: creds.apiKey,
		callType,
		callId,
		callCid: meeting.externalCallCid,
		token,
		userId: guestUserId,
		userName: args.displayName,
		expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
		expiresIn,
		tier: meeting.tier,
		capabilities: args.provider.capabilitiesForTier(meeting.tier)
	}
}

export async function knockOnPublicMeeting(
	sql: Sql,
	args: {
		readonly code: string
		readonly body: GuestKnockBody
		readonly cfg: MeetingsModuleConfig
		readonly provider: MeetingsMediaProvider
	}
): Promise<GuestKnockResponseDto> {
	const entry = await resolvePublicCode(sql, args.code)
	const displayName = args.body.displayName.trim()
	if (!displayName) throw new HttpError(422, 'validation_failed', 'Display name is required')

	return withWorkspace(sql, { workspaceId: entry.workspaceId }, async (tx) => {
		const meeting = await getMeetingRow(tx, entry.workspaceId, entry.meetingId)
		if (!meeting?.allowExternalGuests || meeting.status === 'ended' || meeting.status === 'canceled') {
			throw new HttpError(404, 'not_found', 'Meeting not available for external guests')
		}
		if (meeting.isLocked) {
			throw new HttpError(403, 'forbidden', 'This meeting is currently locked by the host')
		}
		if (meeting.passcodeHash) {
			if (!args.body.passcode || !verifyPasscodeHash(args.body.passcode, meeting.passcodeHash)) {
				throw new HttpError(403, 'forbidden', 'Invalid meeting passcode')
			}
		}

		const rawKnockToken = randomBytes(24).toString('base64url')
		const knockHash = hashSecretToken(rawKnockToken)
		const initialStatus: GuestRequestStatus = meeting.waitingRoomEnabled ? 'waiting' : 'admitted'
		const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString()

		const [inserted] = await tx<{ id: string; status: GuestRequestStatus }[]>`
			INSERT INTO meeting_guest_requests (
				workspace_id, meeting_id, display_name, knock_token_hash, status, decided_at, expires_at
			)
			VALUES (
				${entry.workspaceId}, ${meeting.id}, ${displayName}, ${knockHash}, ${initialStatus},
				${initialStatus === 'admitted' ? new Date().toISOString() : null}, ${expiresAt}
			)
			RETURNING id, status
		`
		if (!inserted) throw new Error('Failed to create guest knock request')

		let join: MeetingJoinTokenDto | null = null
		if (inserted.status === 'admitted') {
			await tx`
				INSERT INTO meeting_participants (workspace_id, meeting_id, principal_type, guest_name, role, rsvp_status, joined_at)
				VALUES (${entry.workspaceId}, ${meeting.id}, 'guest', ${displayName}, 'participant', 'accepted', now())
			`
			join = await mintGuestJoinToken(tx, {
				workspaceId: entry.workspaceId,
				meetingId: meeting.id,
				guestRequestId: inserted.id,
				displayName,
				cfg: args.cfg,
				provider: args.provider
			})
		} else {
			await emitMeetingAuditAndOutbox(tx, {
				workspaceId: entry.workspaceId,
				actorType: 'system',
				action: 'meetings.guest.knocked',
				targetType: 'meeting_guest_request',
				targetId: inserted.id,
				eventType: MEETINGS_EVENTS.GuestKnocked,
				payload: {
					workspaceId: entry.workspaceId,
					meetingId: meeting.id,
					requestId: inserted.id,
					displayName
				}
			})
		}

		return {
			requestId: inserted.id,
			status: inserted.status,
			knockToken: rawKnockToken,
			join
		}
	})
}

export async function getPublicGuestKnockStatus(
	sql: Sql,
	args: {
		readonly code: string
		readonly requestId: string
		readonly knockToken: string | null
		readonly cfg: MeetingsModuleConfig
		readonly provider: MeetingsMediaProvider
	}
): Promise<GuestStatusResponseDto> {
	if (!args.knockToken) {
		throw new HttpError(401, 'unauthorized', 'Missing guest knock token')
	}
	const entry = await resolvePublicCode(sql, args.code)
	const tokenHash = hashSecretToken(args.knockToken)

	return withWorkspace(sql, { workspaceId: entry.workspaceId }, async (tx) => {
		const [req] = await tx<
			{
				id: string
				displayName: string
				status: GuestRequestStatus
				expiresAt: string
			}[]
		>`
			SELECT id, display_name AS "displayName", status, expires_at::text AS "expiresAt"
			FROM meeting_guest_requests
			WHERE workspace_id = ${entry.workspaceId}
				AND meeting_id = ${entry.meetingId}
				AND id = ${args.requestId}
				AND knock_token_hash = ${tokenHash}
		`
		if (!req) throw new HttpError(404, 'not_found', 'Guest request not found')
		if (req.status === 'waiting' && Date.parse(req.expiresAt) <= Date.now()) {
			return { requestId: req.id, displayName: req.displayName, status: 'expired', join: null }
		}

		let join: MeetingJoinTokenDto | null = null
		if (req.status === 'admitted') {
			join = await mintGuestJoinToken(tx, {
				workspaceId: entry.workspaceId,
				meetingId: entry.meetingId,
				guestRequestId: req.id,
				displayName: req.displayName,
				cfg: args.cfg,
				provider: args.provider
			})
		}

		return {
			requestId: req.id,
			displayName: req.displayName,
			status: req.status,
			join
		}
	})
}

export async function listWaitingRoomRequests(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string
): Promise<MeetingGuestRequestDto[]> {
	authorizeMeetingsHost(actor)
	const meeting = await getMeetingRow(tx, actor.workspaceId, meetingId)
	if (!meeting) throw new HttpError(404, 'not_found', 'Meeting not found')
	return listGuestRequestsForMeeting(tx, actor.workspaceId, meetingId)
}

export async function decideGuestRequest(
	tx: Queryable,
	actor: ActorContext,
	args: {
		readonly meetingId: string
		readonly requestId: string
		readonly decision: 'admitted' | 'denied'
	}
): Promise<MeetingGuestRequestDto> {
	authorizeMeetingsHost(actor)
	const meeting = await getMeetingRow(tx, actor.workspaceId, args.meetingId)
	if (!meeting) throw new HttpError(404, 'not_found', 'Meeting not found')

	const [existing] = await tx<{ id: string; displayName: string; status: GuestRequestStatus }[]>`
		SELECT id, display_name AS "displayName", status
		FROM meeting_guest_requests
		WHERE workspace_id = ${actor.workspaceId} AND meeting_id = ${args.meetingId} AND id = ${args.requestId}
	`
	if (!existing) throw new HttpError(404, 'not_found', 'Guest request not found')
	if (!canTransitionGuestRequest(existing.status, args.decision)) {
		throw new HttpError(409, 'conflict', `Guest request is already ${existing.status}`)
	}

	const [updated] = await tx<MeetingGuestRequestDto[]>`
		UPDATE meeting_guest_requests
		SET status = ${args.decision}, decided_by = ${actor.userId}, decided_at = now()
		WHERE workspace_id = ${actor.workspaceId} AND id = ${args.requestId}
		RETURNING id, meeting_id AS "meetingId", display_name AS "displayName", status, created_at::text AS "createdAt"
	`
	if (!updated) throw new Error('Failed to update guest request')

	if (args.decision === 'admitted') {
		await tx`
			INSERT INTO meeting_participants (workspace_id, meeting_id, principal_type, guest_name, role, rsvp_status, joined_at)
			VALUES (${actor.workspaceId}, ${args.meetingId}, 'guest', ${existing.displayName}, 'participant', 'accepted', now())
		`
	}

	await emitMeetingAuditAndOutbox(tx, {
		workspaceId: actor.workspaceId,
		actorType: 'user',
		actorId: actor.userId,
		action: args.decision === 'admitted' ? 'meetings.guest.admitted' : 'meetings.guest.denied',
		targetType: 'meeting_guest_request',
		targetId: updated.id,
		eventType: args.decision === 'admitted' ? MEETINGS_EVENTS.GuestAdmitted : MEETINGS_EVENTS.GuestDenied,
		payload: {
			workspaceId: actor.workspaceId,
			meetingId: args.meetingId,
			requestId: updated.id,
			status: args.decision
		}
	})
	return updated
}

interface MeetingChatRow {
	readonly id: string
	readonly meetingId: string
	readonly senderUserId: string | null
	readonly channelMessageId: string | null
	readonly senderName: string
	readonly bodyText: string
	readonly createdAt: string
}

interface MeetingChatAttachmentJoinRow {
	readonly meetingChatMessageId: string
	readonly fileId: string
	readonly filename: string
	readonly contentType: string
	readonly byteSize: number
	readonly scanStatus: ChatAttachmentDto['scanStatus']
}

function toChatAttachmentDto(
	workspaceId: string,
	row: Omit<MeetingChatAttachmentJoinRow, 'meetingChatMessageId'>
): ChatAttachmentDto {
	return {
		fileId: row.fileId,
		filename: row.filename,
		contentType: row.contentType,
		byteSize: Number(row.byteSize),
		scanStatus: row.scanStatus,
		downloadUrl: `/api/v1/files/${encodeURIComponent(row.fileId)}/download?workspaceId=${encodeURIComponent(workspaceId)}`
	}
}

export async function listIsolatedMeetingChat(
	tx: Queryable,
	workspaceId: string,
	meetingId: string
): Promise<MeetingChatMessageDto[]> {
	const rows = await tx<MeetingChatRow[]>`
		SELECT
			id,
			meeting_id AS "meetingId",
			sender_user_id AS "senderUserId",
			channel_message_id AS "channelMessageId",
			sender_name AS "senderName",
			body_text AS "bodyText",
			created_at::text AS "createdAt"
		FROM meeting_chat_messages
		WHERE workspace_id = ${workspaceId} AND meeting_id = ${meetingId}
		ORDER BY created_at ASC
		LIMIT 200
	`
	if (rows.length === 0) return []
	const messageIds = rows.map((row) => row.id)
	const attachmentRows = await tx<MeetingChatAttachmentJoinRow[]>`
		SELECT
			a.meeting_chat_message_id AS "meetingChatMessageId",
			f.id AS "fileId",
			f.filename,
			f.content_type AS "contentType",
			f.byte_size::double precision AS "byteSize",
			f.scan_status AS "scanStatus"
		FROM meeting_chat_message_attachments a
		JOIN files f ON f.workspace_id = a.workspace_id AND f.id = a.file_id
		WHERE a.workspace_id = ${workspaceId}
			AND a.meeting_chat_message_id = ANY(${messageIds}::uuid[])
		ORDER BY a.position ASC, a.created_at ASC
	`
	const attachmentsByMessage = new Map<string, ChatAttachmentDto[]>()
	for (const att of attachmentRows) {
		const list = attachmentsByMessage.get(att.meetingChatMessageId) ?? []
		list.push(toChatAttachmentDto(workspaceId, att))
		attachmentsByMessage.set(att.meetingChatMessageId, list)
	}
	return rows.map((row) => ({
		...row,
		attachments: attachmentsByMessage.get(row.id) ?? []
	}))
}

export async function postIsolatedMeetingChat(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly meetingId: string
		readonly senderParticipantId?: string | null
		readonly senderUserId?: string | null
		readonly channelMessageId?: string | null
		readonly senderName: string
		readonly bodyText: string
		readonly attachmentFileIds?: readonly string[] | undefined
	}
): Promise<MeetingChatMessageDto> {
	const trimmedBody = args.bodyText.trim()
	const attachmentIds = [...new Set(args.attachmentFileIds ?? [])]
	if (trimmedBody.length === 0 && attachmentIds.length === 0) {
		throw new HttpError(422, 'validation_failed', 'Message text or at least one attachment is required')
	}

	let attachments: ChatAttachmentDto[] = []
	if (attachmentIds.length > 0) {
		const files = await getFilesByIdsForAttachment(tx, args.workspaceId, attachmentIds)
		if (files.length !== attachmentIds.length) {
			throw new HttpError(404, 'not_found', 'One or more attachment files do not exist')
		}
		const byId = new Map(files.map((file) => [file.id, file]))
		const orderedFiles = attachmentIds.map((fileId) => byId.get(fileId)).filter((file) => file !== undefined)
		for (const file of orderedFiles) {
			if (file.scanStatus === 'infected' || file.scanStatus === 'failed') {
				throw new HttpError(403, 'file_infected', `Attachment "${file.filename}" failed security scan`)
			}
		}
		attachments = orderedFiles.map((file) =>
			toChatAttachmentDto(args.workspaceId, {
				fileId: file.id,
				filename: file.filename,
				contentType: file.contentType,
				byteSize: file.byteSize,
				scanStatus: file.scanStatus
			})
		)
	}

	const [row] = await tx<MeetingChatRow[]>`
		INSERT INTO meeting_chat_messages (
			workspace_id, meeting_id, sender_participant_id, sender_user_id, channel_message_id, sender_name, body_text
		)
		VALUES (
			${args.workspaceId}, ${args.meetingId}, ${args.senderParticipantId ?? null},
			${args.senderUserId ?? null}, ${args.channelMessageId ?? null},
			${args.senderName}, ${trimmedBody}
		)
		RETURNING
			id,
			meeting_id AS "meetingId",
			sender_user_id AS "senderUserId",
			channel_message_id AS "channelMessageId",
			sender_name AS "senderName",
			body_text AS "bodyText",
			created_at::text AS "createdAt"
	`
	if (!row) throw new Error('Failed to post in-meeting message')

	for (const [position, fileId] of attachmentIds.entries()) {
		await tx`
			INSERT INTO meeting_chat_message_attachments (
				workspace_id, meeting_chat_message_id, file_id, position
			)
			VALUES (${args.workspaceId}, ${row.id}, ${fileId}, ${position})
			ON CONFLICT (workspace_id, meeting_chat_message_id, file_id) DO NOTHING
		`
	}

	return {
		...row,
		attachments
	}
}

export async function verifyAdmittedGuestAccess(
	sql: Sql,
	code: string,
	requestId: string,
	knockToken: string | null
): Promise<{ readonly workspaceId: string; readonly meetingId: string; readonly displayName: string }> {
	if (!knockToken) throw new HttpError(401, 'unauthorized', 'Missing guest token')
	const entry = await resolvePublicCode(sql, code)
	const hash = hashSecretToken(knockToken)
	return withWorkspace(sql, { workspaceId: entry.workspaceId }, async (tx) => {
		const [req] = await tx<{ displayName: string; status: GuestRequestStatus }[]>`
			SELECT display_name AS "displayName", status
			FROM meeting_guest_requests
			WHERE workspace_id = ${entry.workspaceId}
				AND meeting_id = ${entry.meetingId}
				AND id = ${requestId}
				AND knock_token_hash = ${hash}
		`
		if (req?.status !== 'admitted') {
			throw new HttpError(403, 'forbidden', 'Guest is not admitted to this meeting')
		}
		return { workspaceId: entry.workspaceId, meetingId: entry.meetingId, displayName: req.displayName }
	})
}
