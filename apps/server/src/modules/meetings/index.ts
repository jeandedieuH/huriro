import type { Queryable, Sql } from '@huriro/db'
import { withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { Elysia } from 'elysia'
import { HttpError } from '../../api/error'
import type { EmailPipeline } from '../../email'
import type { RealtimePubSub } from '../../realtime/pubsub'
import type { Auth } from '../identity'
import { workspaceDerive } from '../tenancy'
import { getStreamProviderConfigStatus, type MeetingsModuleConfig, upsertStreamByokConfig } from './byok'
import {
	completeCalendarOAuth,
	disconnectCalendarConnection,
	listMyCalendarConnections,
	pushMeetingToUserCalendars,
	runCalendarSyncSweepOnce,
	startCalendarOAuth,
	syncCalendarConnectionOnce
} from './calendar-sync'
import { authorizeMeetingsJoin } from './policy'
import { getMeetingRow } from './repo'
import {
	AttachMeetingBoardBody,
	CalendarCallbackQuery,
	CalendarConnectBody,
	CalendarConnectionIdParam,
	CalendarProviderParam,
	CreateMeetingBoardBody,
	CreateMeetingBody,
	GuestKnockBody,
	GuestRequestParam,
	ListMeetingsQuery,
	MeetingBoardParam,
	MeetingControlBody,
	MeetingIdParam,
	PostMeetingChatBody,
	PublicBoardTicketQuery,
	PublicCodeParam,
	PublicKnockStatusParam,
	UpdateMeetingBody,
	UpsertStreamByokBody
} from './schema'
import {
	applyMeetingControl,
	createMeeting,
	endOrCancelMeeting,
	getActiveChannelHuddleInMeetings,
	getMeetingDetail,
	getMeetingsQuotaSummary,
	joinChannelHuddleInMeetings,
	joinMeeting,
	leaveMeeting,
	listMeetings,
	runIdleMeetingsSweepOnce,
	runMeetingRemindersOnce,
	startChannelHuddleInMeetings,
	terminateCloudStreamCall,
	updateMeeting
} from './service'
import {
	attachMeetingBoard,
	createMeetingBoard,
	detachMeetingBoard,
	issueMeetingBoardGuestTicket,
	listMeetingBoards
} from './service-boards'
import { createGetStreamVideoProvider } from './stream-provider'
import {
	decideGuestRequest,
	getPublicGuestKnockStatus,
	getPublicMeetingPreview,
	knockOnPublicMeeting,
	listIsolatedMeetingChat,
	listWaitingRoomRequests,
	postIsolatedMeetingChat,
	verifyAdmittedGuestAccess
} from './waiting-room'
import { ingestStreamWebhook } from './webhooks'

export type MirrorMeetingChatToChannelFn = (
	tx: Queryable,
	actor: ActorContext,
	input: {
		readonly channelId: string
		readonly messageId: string | null
		readonly bodyText: string
		readonly attachmentFileIds?: readonly string[] | undefined
	}
) => Promise<{ readonly channelMessageId: string; readonly cursor: number } | null>

export type { MeetingsModuleConfig } from './byok'
export {
	attachMeetingBoard,
	createMeeting,
	createMeetingBoard,
	detachMeetingBoard,
	endOrCancelMeeting,
	getActiveChannelHuddleInMeetings,
	getMeetingDetail,
	issueMeetingBoardGuestTicket,
	joinChannelHuddleInMeetings,
	listMeetingBoards,
	listMeetings,
	listMyCalendarConnections,
	runCalendarSyncSweepOnce,
	runIdleMeetingsSweepOnce,
	runMeetingRemindersOnce,
	startChannelHuddleInMeetings,
	terminateCloudStreamCall,
	updateMeeting
}

/** Narrow read helper for the notifications worker (stays behind `meetings/index.ts`). */
export async function getMeetingNotificationContext(
	tx: Queryable,
	workspaceId: string,
	meetingId: string
): Promise<{
	readonly title: string
	readonly hostUserId: string | null
	readonly cohostUserIds: readonly string[]
	readonly participantUserIds: readonly string[]
	readonly scheduledStartAt: string | null
} | null> {
	const [meeting] = await tx<{ title: string; hostUserId: string | null; scheduledStartAt: string | null }[]>`
		SELECT title, host_user_id AS "hostUserId", scheduled_start_at::text AS "scheduledStartAt"
		FROM meetings
		WHERE workspace_id = ${workspaceId} AND id = ${meetingId}
	`
	if (!meeting) return null
	const participants = await tx<{ userId: string; role: string; rsvpStatus: string }[]>`
		SELECT user_id AS "userId", role, rsvp_status AS "rsvpStatus"
		FROM meeting_participants
		WHERE workspace_id = ${workspaceId}
			AND meeting_id = ${meetingId}
			AND principal_type = 'user'
			AND user_id IS NOT NULL
	`
	const cohostUserIds = participants
		.filter((p) => p.role === 'host' || p.role === 'cohost')
		.map((p) => p.userId)
	const participantUserIds = participants.filter((p) => p.rsvpStatus !== 'declined').map((p) => p.userId)
	return {
		title: meeting.title,
		hostUserId: meeting.hostUserId,
		cohostUserIds,
		participantUserIds,
		scheduledStartAt: meeting.scheduledStartAt
	}
}

export function streamWebhookPublicModule(sql: Sql, cfg: MeetingsModuleConfig) {
	return new Elysia({ name: 'huriro.streamWebhook' }).post(
		'/webhooks/stream',
		{ parse: 'text' },
		async ({ body, request, set }) => {
			const rawBody = typeof body === 'string' ? body : await request.text()
			const signatureHeader = request.headers.get('x-signature')
			const res = await ingestStreamWebhook(sql, { rawBody, signatureHeader, cfg })
			set.status = 200
			return res
		}
	)
}

export function meetingsPublicModule(sql: Sql, cfg: MeetingsModuleConfig) {
	const provider = createGetStreamVideoProvider({ fetchImpl: cfg.fetchImpl, resolver: cfg.resolver })
	return new Elysia({ name: 'huriro.meetingsPublic' })
		.get('/public/meetings/:code', { params: PublicCodeParam }, ({ params }) =>
			getPublicMeetingPreview(sql, params.code)
		)
		.post(
			'/public/meetings/:code/knock',
			{ params: PublicCodeParam, body: GuestKnockBody },
			async ({ params, body, set }) => {
				const res = await knockOnPublicMeeting(sql, {
					code: params.code,
					body,
					cfg,
					provider
				})
				set.status = 201
				return res
			}
		)
		.get(
			'/public/meetings/:code/knock/:requestId',
			{ params: PublicKnockStatusParam },
			({ params, request }) =>
				getPublicGuestKnockStatus(sql, {
					code: params.code,
					requestId: params.requestId,
					knockToken: request.headers.get('x-huriro-guest-token'),
					cfg,
					provider
				})
		)
		.get(
			'/public/meetings/:code/knock/:requestId/chat',
			{ params: PublicKnockStatusParam },
			async ({ params, request }) => {
				const access = await verifyAdmittedGuestAccess(
					sql,
					params.code,
					params.requestId,
					request.headers.get('x-huriro-guest-token')
				)
				return withWorkspace(sql, { workspaceId: access.workspaceId }, async (tx) => ({
					messages: await listIsolatedMeetingChat(tx, access.workspaceId, access.meetingId)
				}))
			}
		)
		.post(
			'/public/meetings/:code/knock/:requestId/board-ticket',
			{ params: PublicKnockStatusParam, query: PublicBoardTicketQuery },
			async ({ params, query, request }) => {
				const access = await verifyAdmittedGuestAccess(
					sql,
					params.code,
					params.requestId,
					request.headers.get('x-huriro-guest-token')
				)
				return withWorkspace(sql, { workspaceId: access.workspaceId }, (tx) =>
					issueMeetingBoardGuestTicket(tx, {
						workspaceId: access.workspaceId,
						meetingId: access.meetingId,
						guestRequestId: params.requestId,
						ticketSecret: cfg.collabTicketSecret ?? 'huriro-dev-collab',
						pageId: query.pageId
					})
				)
			}
		)
		.post(
			'/public/meetings/:code/knock/:requestId/chat',
			{ params: PublicKnockStatusParam, body: PostMeetingChatBody },
			async ({ params, body, request, set }) => {
				if (body.attachmentFileIds && body.attachmentFileIds.length > 0) {
					throw new HttpError(403, 'forbidden', 'External guests cannot upload workspace file attachments')
				}
				if (body.bodyText.trim().length === 0) {
					throw new HttpError(422, 'validation_failed', 'Message text cannot be blank')
				}
				const access = await verifyAdmittedGuestAccess(
					sql,
					params.code,
					params.requestId,
					request.headers.get('x-huriro-guest-token')
				)
				const msg = await withWorkspace(sql, { workspaceId: access.workspaceId }, (tx) =>
					postIsolatedMeetingChat(tx, {
						workspaceId: access.workspaceId,
						meetingId: access.meetingId,
						senderName: access.displayName,
						bodyText: body.bodyText
					})
				)
				set.status = 201
				return msg
			}
		)
}

export function meetingsModule(
	sql: Sql,
	auth: Auth | null,
	cfg: MeetingsModuleConfig,
	deps?: {
		readonly pubsub?: RealtimePubSub | undefined
		readonly email?: EmailPipeline | undefined
		readonly mirrorMeetingChatToChannel?: MirrorMeetingChatToChannelFn | undefined
	}
) {
	const provider = createGetStreamVideoProvider({ fetchImpl: cfg.fetchImpl, resolver: cfg.resolver })

	return (
		new Elysia({ name: 'huriro.meetings' })
			.derive(workspaceDerive(sql, auth))
			.get('/meetings/quota', ({ inWorkspace }) =>
				inWorkspace((tx, actor) => getMeetingsQuotaSummary(tx, actor, cfg))
			)
			.get('/meetings/provider', ({ inWorkspace }) =>
				inWorkspace((tx, actor) => getStreamProviderConfigStatus(tx, actor, cfg))
			)
			.put('/meetings/provider', { body: UpsertStreamByokBody }, ({ body, inWorkspace }) =>
				inWorkspace((tx, actor) => upsertStreamByokConfig(tx, actor, body, cfg))
			)
			.get('/meetings', { query: ListMeetingsQuery }, ({ query, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					meetings: await listMeetings(tx, actor, query)
				}))
			)
			.post('/meetings', { body: CreateMeetingBody }, async ({ body, inWorkspace, set }) => {
				const created = await inWorkspace((tx, actor) =>
					createMeeting(tx, actor, body, cfg, {
						provider,
						...(deps?.email ? { email: deps.email } : {})
					})
				)
				if (created.kind === 'scheduled' && created.hostUserId) {
					void pushMeetingToUserCalendars(sql, {
						workspaceId: created.workspaceId,
						meetingId: created.id,
						userId: created.hostUserId,
						cfg
					})
				}
				set.status = 201
				return created
			})
			.get('/meetings/:id/boards', { params: MeetingIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => listMeetingBoards(tx, actor, params.id))
			)
			.post(
				'/meetings/:id/boards',
				{ params: MeetingIdParam, body: CreateMeetingBoardBody },
				async ({ params, body, inWorkspace, workspaceCtx, set }) => {
					const result = await inWorkspace((tx, actor) => createMeetingBoard(tx, actor, params.id, body))
					if (result.cursor > 0) await deps?.pubsub?.publishCursor(workspaceCtx.workspaceId, result.cursor)
					set.status = 201
					return { data: result.data }
				}
			)
			.post(
				'/meetings/:id/boards/attach',
				{ params: MeetingIdParam, body: AttachMeetingBoardBody },
				async ({ params, body, inWorkspace, workspaceCtx }) => {
					const result = await inWorkspace((tx, actor) =>
						attachMeetingBoard(tx, actor, params.id, body.pageId)
					)
					if (result.cursor > 0) await deps?.pubsub?.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { data: result.data }
				}
			)
			.delete(
				'/meetings/:id/boards/:pageId',
				{ params: MeetingBoardParam },
				async ({ params, inWorkspace, workspaceCtx }) => {
					const result = await inWorkspace((tx, actor) =>
						detachMeetingBoard(tx, actor, params.id, params.pageId)
					)
					if (result.cursor > 0) await deps?.pubsub?.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { detached: result.detached }
				}
			)
			.get('/meetings/:id', { params: MeetingIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getMeetingDetail(tx, actor, params.id))
			)
			.patch(
				'/meetings/:id',
				{ params: MeetingIdParam, body: UpdateMeetingBody },
				async ({ params, body, inWorkspace }) => {
					const updated = await inWorkspace((tx, actor) => updateMeeting(tx, actor, params.id, body))
					if (updated.kind === 'scheduled' && updated.hostUserId) {
						void pushMeetingToUserCalendars(sql, {
							workspaceId: updated.workspaceId,
							meetingId: updated.id,
							userId: updated.hostUserId,
							cfg
						})
					}
					return updated
				}
			)
			.delete('/meetings/:id', { params: MeetingIdParam }, async ({ params, inWorkspace, workspaceCtx }) => {
				const canceled = await inWorkspace((tx, actor) =>
					endOrCancelMeeting(tx, actor, params.id, cfg, 'cancel', provider)
				)
				await inWorkspace(async (tx, actor) => {
					void pushMeetingToUserCalendars(sql, {
						workspaceId: actor.workspaceId,
						meetingId: params.id,
						userId: actor.userId,
						canceled: true,
						cfg
					})
					void tx
				})
				// Guest board tickets are expired in the meeting transaction; this
				// signal makes already-open collab sockets revalidate immediately.
				await deps?.pubsub?.publishCollabReauth?.(workspaceCtx.workspaceId, { reason: 'meeting_canceled' })
				return canceled
			})
			.post('/meetings/:id/join', { params: MeetingIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => joinMeeting(tx, actor, params.id, cfg, provider))
			)
			.post(
				'/meetings/:id/leave',
				{ params: MeetingIdParam },
				async ({ params, inWorkspace, workspaceCtx }) => {
					const left = await inWorkspace((tx, actor) => leaveMeeting(tx, actor, params.id))
					if (left.autoEnded) {
						await deps?.pubsub?.publishCollabReauth?.(workspaceCtx.workspaceId, { reason: 'meeting_ended' })
					}
					return left
				}
			)
			.post(
				'/meetings/:id/end',
				{ params: MeetingIdParam },
				async ({ params, inWorkspace, workspaceCtx }) => {
					const ended = await inWorkspace((tx, actor) =>
						endOrCancelMeeting(tx, actor, params.id, cfg, 'end', provider)
					)
					await deps?.pubsub?.publishCollabReauth?.(workspaceCtx.workspaceId, { reason: 'meeting_ended' })
					return ended
				}
			)
			.post(
				'/meetings/:id/controls',
				{ params: MeetingIdParam, body: MeetingControlBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => applyMeetingControl(tx, actor, params.id, body, cfg, provider))
			)
			.get('/meetings/:id/waiting-room', { params: MeetingIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					requests: await listWaitingRoomRequests(tx, actor, params.id)
				}))
			)
			.post(
				'/meetings/:id/waiting-room/:requestId/admit',
				{ params: GuestRequestParam },
				({ params, inWorkspace }) =>
					inWorkspace((tx, actor) =>
						decideGuestRequest(tx, actor, {
							meetingId: params.id,
							requestId: params.requestId,
							decision: 'admitted'
						})
					)
			)
			.post(
				'/meetings/:id/waiting-room/:requestId/deny',
				{ params: GuestRequestParam },
				({ params, inWorkspace }) =>
					inWorkspace((tx, actor) =>
						decideGuestRequest(tx, actor, {
							meetingId: params.id,
							requestId: params.requestId,
							decision: 'denied'
						})
					)
			)
			.get('/meetings/:id/chat', { params: MeetingIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => {
					authorizeMeetingsJoin(actor)
					const meeting = await getMeetingRow(tx, actor.workspaceId, params.id)
					if (!meeting) throw new HttpError(404, 'not_found', 'Meeting not found')
					return { messages: await listIsolatedMeetingChat(tx, actor.workspaceId, params.id) }
				})
			)
			.post(
				'/meetings/:id/chat',
				{ params: MeetingIdParam, body: PostMeetingChatBody },
				async ({ params, body, inWorkspace, workspaceCtx, set }) => {
					const { msg, cursor } = await inWorkspace(async (tx, actor) => {
						authorizeMeetingsJoin(actor)
						const meeting = await getMeetingRow(tx, actor.workspaceId, params.id)
						if (!meeting) throw new HttpError(404, 'not_found', 'Meeting not found')
						const trimmed = body.bodyText.trim()
						const attachmentFileIds = body.attachmentFileIds?.length ? body.attachmentFileIds : undefined
						if (trimmed.length === 0 && !attachmentFileIds) {
							throw new HttpError(
								422,
								'validation_failed',
								'Message text or at least one attachment is required'
							)
						}
						const [u] = await tx<{ displayName: string | null }[]>`
							SELECT display_name AS "displayName" FROM users WHERE id = ${actor.userId}
						`
						// When the meeting is attached to a workspace channel, DM, or thread,
						// mirror the message and its attachments into the main conversation in one tx.
						const mirrored =
							meeting.channelId && deps?.mirrorMeetingChatToChannel
								? await deps.mirrorMeetingChatToChannel(tx, actor, {
										channelId: meeting.channelId,
										messageId: meeting.messageId,
										bodyText: trimmed,
										attachmentFileIds
									})
								: null
						const saved = await postIsolatedMeetingChat(tx, {
							workspaceId: actor.workspaceId,
							meetingId: params.id,
							senderUserId: actor.userId,
							channelMessageId: mirrored?.channelMessageId ?? null,
							senderName: u?.displayName ?? 'Workspace Member',
							bodyText: trimmed,
							attachmentFileIds
						})
						return { msg: saved, cursor: mirrored?.cursor ?? 0 }
					})
					if (cursor > 0) await deps?.pubsub?.publishCursor(workspaceCtx.workspaceId, cursor)
					set.status = 201
					return msg
				}
			)
			// Calendar OAuth & sync routes
			.get('/meetings/calendar/connections', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					connections: await listMyCalendarConnections(tx, actor)
				}))
			)
			.post(
				'/meetings/calendar/connect/:provider',
				{ params: CalendarProviderParam, body: CalendarConnectBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((_tx, actor) =>
						Promise.resolve(
							startCalendarOAuth(actor, {
								provider: params.provider,
								redirectUri: body.redirectUri,
								cfg
							})
						)
					)
			)
			.get(
				'/meetings/calendar/callback/:provider',
				{ params: CalendarProviderParam, query: CalendarCallbackQuery },
				async ({ params, query, workspaceCtx, inWorkspace }) => {
					const actor = await inWorkspace(async (_tx, resolved) => resolved)
					const conn = await completeCalendarOAuth(sql, actor, {
						provider: params.provider,
						code: query.code,
						state: query.state,
						cfg
					})
					void syncCalendarConnectionOnce(sql, {
						workspaceId: workspaceCtx.workspaceId,
						connectionId: conn.id,
						cfg
					})
					return conn
				}
			)
			.delete(
				'/meetings/calendar/connections/:id',
				{ params: CalendarConnectionIdParam },
				({ params, inWorkspace }) =>
					inWorkspace((tx, actor) => disconnectCalendarConnection(tx, actor, params.id))
			)
			.post(
				'/meetings/calendar/connections/:id/sync',
				{ params: CalendarConnectionIdParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					await inWorkspace(async (tx, actor) => {
						const conns = await listMyCalendarConnections(tx, actor)
						if (!conns.some((c) => c.id === params.id)) {
							throw new HttpError(404, 'not_found', 'Calendar connection not found')
						}
					})
					return syncCalendarConnectionOnce(sql, {
						workspaceId: workspaceCtx.workspaceId,
						connectionId: params.id,
						cfg
					})
				}
			)
	)
}
