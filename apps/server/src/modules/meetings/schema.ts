import {
	AttachMeetingBoardBody,
	CalendarProviderKind,
	CreateMeetingBoardBody,
	CreateMeetingBody,
	GuestKnockBody,
	MeetingControlBody,
	PostMeetingChatBody,
	UpdateMeetingBody,
	UpsertStreamByokBody
} from '@huriro/contracts'
import { Type } from 'typebox'

export {
	AttachMeetingBoardBody,
	CalendarProviderKind,
	CreateMeetingBoardBody,
	CreateMeetingBody,
	GuestKnockBody,
	MeetingControlBody,
	PostMeetingChatBody,
	UpdateMeetingBody,
	UpsertStreamByokBody
}

export const MeetingIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const MeetingBoardParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	pageId: Type.String({ format: 'uuid' })
})

export const GuestRequestParam = Type.Object({
	id: Type.String({ format: 'uuid' }),
	requestId: Type.String({ format: 'uuid' })
})

export const PublicCodeParam = Type.Object({
	code: Type.String({ minLength: 4, maxLength: 64 })
})

export const PublicKnockStatusParam = Type.Object({
	code: Type.String({ minLength: 4, maxLength: 64 }),
	requestId: Type.String({ format: 'uuid' })
})

export const PublicBoardTicketQuery = Type.Object({
	pageId: Type.Optional(Type.String({ format: 'uuid' }))
})

export const CalendarProviderParam = Type.Object({
	provider: CalendarProviderKind
})

export const CalendarConnectionIdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const CalendarConnectBody = Type.Object({
	redirectUri: Type.String({ minLength: 1, maxLength: 2048 })
})

export const CalendarCallbackQuery = Type.Object({
	code: Type.String({ minLength: 1 }),
	state: Type.String({ minLength: 1 })
})

export const ListMeetingsQuery = Type.Object({
	status: Type.Optional(
		Type.Union([
			Type.Literal('scheduled'),
			Type.Literal('active'),
			Type.Literal('ended'),
			Type.Literal('canceled')
		])
	),
	kind: Type.Optional(
		Type.Union([Type.Literal('huddle'), Type.Literal('instant'), Type.Literal('scheduled')])
	),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 }))
})
