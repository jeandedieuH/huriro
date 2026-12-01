import type {
	GuestKnockBody,
	GuestKnockResponseDto,
	GuestStatusResponseDto,
	MeetingChatMessageDto,
	PublicMeetingPreviewDto
} from '@huriro/contracts'

export type PublicMeetingsRequester = <T>(path: string, init?: RequestInit) => Promise<T>

/** Shared unauthenticated public guest client for `/meet/:code` waiting rooms and in-meeting chat. */
export interface SharedPublicMeetingsApi {
	getPublicPreview(code: string): Promise<PublicMeetingPreviewDto>
	knock(code: string, body: GuestKnockBody): Promise<GuestKnockResponseDto>
	pollGuestStatus(code: string, requestId: string, token: string): Promise<GuestStatusResponseDto>
	listGuestChat(code: string, requestId: string, token: string): Promise<MeetingChatMessageDto[]>
	postGuestChat(
		code: string,
		requestId: string,
		token: string,
		bodyText: string
	): Promise<MeetingChatMessageDto>
}

export function createPublicMeetingsApi(request: PublicMeetingsRequester): SharedPublicMeetingsApi {
	return {
		getPublicPreview(code) {
			return request<PublicMeetingPreviewDto>(`/api/v1/public/meetings/${encodeURIComponent(code)}`)
		},
		knock(code, body) {
			return request<GuestKnockResponseDto>(`/api/v1/public/meetings/${encodeURIComponent(code)}/knock`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		pollGuestStatus(code, requestId, token) {
			const qs = new URLSearchParams({ requestId, token }).toString()
			return request<GuestStatusResponseDto>(
				`/api/v1/public/meetings/${encodeURIComponent(code)}/status?${qs}`
			)
		},
		async listGuestChat(code, requestId, token) {
			const qs = new URLSearchParams({ requestId, token }).toString()
			const res = await request<{ messages: MeetingChatMessageDto[] }>(
				`/api/v1/public/meetings/${encodeURIComponent(code)}/chat?${qs}`
			)
			return res.messages ?? []
		},
		postGuestChat(code, requestId, token, bodyText) {
			const qs = new URLSearchParams({ requestId, token }).toString()
			return request<MeetingChatMessageDto>(
				`/api/v1/public/meetings/${encodeURIComponent(code)}/chat?${qs}`,
				{ method: 'POST', body: JSON.stringify({ bodyText }) }
			)
		}
	}
}
