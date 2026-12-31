import { type Static, Type } from 'typebox'
import { ChatAttachmentDto } from './chat'

export const MeetingKind = Type.Union([
	Type.Literal('huddle'),
	Type.Literal('instant'),
	Type.Literal('scheduled')
])
export type MeetingKind = Static<typeof MeetingKind>

export const MeetingTier = Type.Union([Type.Literal('voice'), Type.Literal('video')])
export type MeetingTier = Static<typeof MeetingTier>

export const MeetingStatus = Type.Union([
	Type.Literal('scheduled'),
	Type.Literal('active'),
	Type.Literal('ended'),
	Type.Literal('canceled')
])
export type MeetingStatus = Static<typeof MeetingStatus>

export const MeetingMediaProviderKind = Type.Literal('getstream')
export type MeetingMediaProviderKind = Static<typeof MeetingMediaProviderKind>

export const MeetingCapabilitiesDto = Type.Object({
	callType: Type.Union([Type.Literal('huriro_voice'), Type.Literal('huriro_video')]),
	allowAudio: Type.Boolean(),
	allowCamera: Type.Boolean(),
	allowScreenShare: Type.Boolean(),
	allowExternalGuests: Type.Boolean(),
	maxCameraHeight: Type.Integer({ minimum: 0 }),
	maxScreenShareHeight: Type.Integer({ minimum: 0 })
})
export type MeetingCapabilitiesDto = Static<typeof MeetingCapabilitiesDto>

export const MeetingQuotaDto = Type.Object({
	mode: Type.Union([Type.Literal('selfhost'), Type.Literal('cloud')]),
	byokConfigured: Type.Boolean(),
	addonTier: Type.Union([Type.Literal('none'), Type.Literal('voice'), Type.Literal('video')]),
	addonStatus: Type.Union([
		Type.Literal('inactive'),
		Type.Literal('active'),
		Type.Literal('past_due'),
		Type.Literal('canceled')
	]),
	monthlyIncludedMinutes: Type.Integer({ minimum: 0 }),
	periodMinutesUsed: Type.Integer({ minimum: 0 }),
	topupMinutesBalance: Type.Integer({ minimum: 0 }),
	remainingMinutes: Type.Integer({ minimum: 0 }),
	planIncludedAudioMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	planIncludedVideoMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	audioIncludedMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	audioMinutesUsed: Type.Optional(Type.Integer({ minimum: 0 })),
	audioRemainingMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	videoIncludedMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	videoMinutesUsed: Type.Optional(Type.Integer({ minimum: 0 })),
	videoRemainingMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	limitsExempt: Type.Optional(Type.Boolean()),
	warn80Pct: Type.Boolean(),
	capped100Pct: Type.Boolean(),
	canStartVoice: Type.Boolean(),
	canStartVideo: Type.Boolean(),
	reason: Type.String()
})
export type MeetingQuotaDto = Static<typeof MeetingQuotaDto>

export const MeetingProviderConfigDto = Type.Object({
	source: Type.Union([
		Type.Literal('workspace'),
		Type.Literal('instance_env'),
		Type.Literal('cloud'),
		Type.Literal('unconfigured')
	]),
	provider: MeetingMediaProviderKind,
	enabled: Type.Boolean(),
	apiKeyPreview: Type.Union([Type.String(), Type.Null()]),
	hasApiSecret: Type.Boolean(),
	hasWebhookSecret: Type.Boolean(),
	byokAllowed: Type.Boolean(),
	updatedAt: Type.Union([Type.String(), Type.Null()])
})
export type MeetingProviderConfigDto = Static<typeof MeetingProviderConfigDto>

export const UpsertStreamByokBody = Type.Object({
	apiKey: Type.String({ minLength: 4, maxLength: 128 }),
	apiSecret: Type.Optional(Type.String({ minLength: 8, maxLength: 512 })),
	webhookSecret: Type.Optional(Type.Union([Type.String({ minLength: 8, maxLength: 512 }), Type.Null()])),
	enabled: Type.Optional(Type.Boolean())
})
export type UpsertStreamByokBody = Static<typeof UpsertStreamByokBody>

export const MeetingParticipantDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	principalType: Type.Union([Type.Literal('user'), Type.Literal('guest'), Type.Literal('external_email')]),
	userId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	guestName: Type.Union([Type.String(), Type.Null()]),
	guestEmail: Type.Union([Type.String(), Type.Null()]),
	role: Type.Union([Type.Literal('host'), Type.Literal('cohost'), Type.Literal('participant')]),
	rsvpStatus: Type.Union([
		Type.Literal('pending'),
		Type.Literal('accepted'),
		Type.Literal('declined'),
		Type.Literal('tentative')
	]),
	joinedAt: Type.Union([Type.String(), Type.Null()]),
	leftAt: Type.Union([Type.String(), Type.Null()])
})
export type MeetingParticipantDto = Static<typeof MeetingParticipantDto>

export const MeetingDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	kind: MeetingKind,
	tier: MeetingTier,
	status: MeetingStatus,
	mediaProvider: MeetingMediaProviderKind,
	externalCallType: Type.Union([Type.Literal('huriro_voice'), Type.Literal('huriro_video')]),
	externalCallCid: Type.String(),
	channelId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	messageId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	linkedDocId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	linkedTaskId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	title: Type.String(),
	description: Type.String(),
	scheduledStartAt: Type.Union([Type.String(), Type.Null()]),
	scheduledEndAt: Type.Union([Type.String(), Type.Null()]),
	timezone: Type.String(),
	allowExternalGuests: Type.Boolean(),
	waitingRoomEnabled: Type.Boolean(),
	hasPasscode: Type.Boolean(),
	publicCode: Type.Union([Type.String(), Type.Null()]),
	isLocked: Type.Boolean(),
	hostUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	startedAt: Type.Union([Type.String(), Type.Null()]),
	endedAt: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer({ minimum: 1 }),
	participants: Type.Optional(Type.Array(MeetingParticipantDto))
})
export type MeetingDto = Static<typeof MeetingDto>

export const CreateMeetingBody = Type.Object({
	kind: Type.Optional(Type.Union([Type.Literal('instant'), Type.Literal('scheduled')])),
	tier: Type.Optional(MeetingTier),
	title: Type.String({ minLength: 1, maxLength: 200 }),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	channelId: Type.Optional(Type.String({ format: 'uuid' })),
	messageId: Type.Optional(Type.String({ format: 'uuid' })),
	linkedDocId: Type.Optional(Type.String({ format: 'uuid' })),
	linkedTaskId: Type.Optional(Type.String({ format: 'uuid' })),
	scheduledStartAt: Type.Optional(Type.String()),
	scheduledEndAt: Type.Optional(Type.String()),
	timezone: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
	allowExternalGuests: Type.Optional(Type.Boolean()),
	waitingRoomEnabled: Type.Optional(Type.Boolean()),
	passcode: Type.Optional(Type.String({ minLength: 4, maxLength: 32 })),
	participantUserIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50 })),
	externalInvitees: Type.Optional(
		Type.Array(
			Type.Object({
				email: Type.String({ format: 'email' }),
				name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 }))
			}),
			{ maxItems: 50 }
		)
	)
})
export type CreateMeetingBody = Static<typeof CreateMeetingBody>

export const UpdateMeetingBody = Type.Object({
	title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	scheduledStartAt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	scheduledEndAt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	timezone: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
	waitingRoomEnabled: Type.Optional(Type.Boolean()),
	isLocked: Type.Optional(Type.Boolean()),
	rsvpStatus: Type.Optional(
		Type.Union([
			Type.Literal('pending'),
			Type.Literal('accepted'),
			Type.Literal('declined'),
			Type.Literal('tentative')
		])
	),
	version: Type.Optional(Type.Integer({ minimum: 1 }))
})
export type UpdateMeetingBody = Static<typeof UpdateMeetingBody>

export const MeetingJoinTokenDto = Type.Object({
	meetingId: Type.String({ format: 'uuid' }),
	provider: MeetingMediaProviderKind,
	apiKey: Type.String(),
	callType: Type.Union([Type.Literal('huriro_voice'), Type.Literal('huriro_video')]),
	callId: Type.String(),
	callCid: Type.String(),
	token: Type.String(),
	userId: Type.String(),
	userName: Type.String(),
	expiresAt: Type.String(),
	expiresIn: Type.Integer({ minimum: 1 }),
	tier: MeetingTier,
	capabilities: MeetingCapabilitiesDto
})
export type MeetingJoinTokenDto = Static<typeof MeetingJoinTokenDto>

export const MeetingControlBody = Type.Object({
	action: Type.Union([
		Type.Literal('mute_all'),
		Type.Literal('kick'),
		Type.Literal('lock'),
		Type.Literal('unlock')
	]),
	targetUserId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type MeetingControlBody = Static<typeof MeetingControlBody>

export const PublicMeetingPreviewDto = Type.Object({
	code: Type.String(),
	title: Type.String(),
	tier: MeetingTier,
	status: MeetingStatus,
	scheduledStartAt: Type.Union([Type.String(), Type.Null()]),
	waitingRoomEnabled: Type.Boolean(),
	requiresPasscode: Type.Boolean(),
	isLocked: Type.Boolean()
})
export type PublicMeetingPreviewDto = Static<typeof PublicMeetingPreviewDto>

export const GuestKnockBody = Type.Object({
	displayName: Type.String({ minLength: 1, maxLength: 80 }),
	passcode: Type.Optional(Type.String({ minLength: 1, maxLength: 32 }))
})
export type GuestKnockBody = Static<typeof GuestKnockBody>

export const GuestKnockResponseDto = Type.Object({
	requestId: Type.String({ format: 'uuid' }),
	status: Type.Union([
		Type.Literal('waiting'),
		Type.Literal('admitted'),
		Type.Literal('denied'),
		Type.Literal('expired')
	]),
	knockToken: Type.String(),
	join: Type.Union([MeetingJoinTokenDto, Type.Null()])
})
export type GuestKnockResponseDto = Static<typeof GuestKnockResponseDto>

export const GuestStatusResponseDto = Type.Object({
	requestId: Type.String({ format: 'uuid' }),
	displayName: Type.String(),
	status: Type.Union([
		Type.Literal('waiting'),
		Type.Literal('admitted'),
		Type.Literal('denied'),
		Type.Literal('expired')
	]),
	join: Type.Union([MeetingJoinTokenDto, Type.Null()])
})
export type GuestStatusResponseDto = Static<typeof GuestStatusResponseDto>

export const MeetingGuestRequestDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	meetingId: Type.String({ format: 'uuid' }),
	displayName: Type.String(),
	status: Type.Union([
		Type.Literal('waiting'),
		Type.Literal('admitted'),
		Type.Literal('denied'),
		Type.Literal('expired')
	]),
	createdAt: Type.String()
})
export type MeetingGuestRequestDto = Static<typeof MeetingGuestRequestDto>

export const MeetingChatMessageDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	meetingId: Type.String({ format: 'uuid' }),
	senderUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	channelMessageId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	senderName: Type.String(),
	bodyText: Type.String(),
	attachments: Type.Optional(Type.Array(ChatAttachmentDto)),
	createdAt: Type.String()
})
export type MeetingChatMessageDto = Static<typeof MeetingChatMessageDto>

export const PostMeetingChatBody = Type.Object({
	bodyText: Type.String({ maxLength: 4000 }),
	attachmentFileIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 10 }))
})
export type PostMeetingChatBody = Static<typeof PostMeetingChatBody>

export const CalendarProviderKind = Type.Union([Type.Literal('google'), Type.Literal('microsoft')])
export type CalendarProviderKind = Static<typeof CalendarProviderKind>

export const CalendarConnectionDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	provider: CalendarProviderKind,
	accountEmail: Type.String(),
	calendarId: Type.String(),
	syncStatus: Type.Union([Type.Literal('active'), Type.Literal('error'), Type.Literal('paused')]),
	lastSyncedAt: Type.Union([Type.String(), Type.Null()]),
	lastError: Type.Union([Type.String(), Type.Null()])
})
export type CalendarConnectionDto = Static<typeof CalendarConnectionDto>

export const CalendarConnectStartResponseDto = Type.Object({
	provider: CalendarProviderKind,
	authorizationUrl: Type.String()
})
export type CalendarConnectStartResponseDto = Static<typeof CalendarConnectStartResponseDto>

// ---- W4 meeting board contracts ----

export const MeetingBoardDto = Type.Object({
	meetingId: Type.String({ format: 'uuid' }),
	pageId: Type.String({ format: 'uuid' }),
	title: Type.String(),
	slug: Type.String(),
	attachedBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	canWrite: Type.Boolean()
})
export type MeetingBoardDto = Static<typeof MeetingBoardDto>

export const MeetingBoardsResponse = Type.Object({
	data: Type.Array(MeetingBoardDto)
})
export type MeetingBoardsResponse = Static<typeof MeetingBoardsResponse>

export const AttachMeetingBoardBody = Type.Object({
	pageId: Type.String({ format: 'uuid' })
})
export type AttachMeetingBoardBody = Static<typeof AttachMeetingBoardBody>

export const CreateMeetingBoardBody = Type.Object({
	title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 }))
})
export type CreateMeetingBoardBody = Static<typeof CreateMeetingBoardBody>

export const MeetingBoardGuestTicketDto = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	token: Type.String(),
	permission: Type.Literal('read'),
	expiresAt: Type.String()
})
export type MeetingBoardGuestTicketDto = Static<typeof MeetingBoardGuestTicketDto>
