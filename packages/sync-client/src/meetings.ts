import type {
	CalendarConnectionDto,
	CalendarConnectStartResponseDto,
	CalendarProviderKind,
	ChatHuddleJoinDto,
	ChatHuddleSessionDto,
	CreateMeetingBoardBody,
	CreateMeetingBody,
	MeetingBoardDto,
	MeetingChatMessageDto,
	MeetingControlBody,
	MeetingDto,
	MeetingGuestRequestDto,
	MeetingJoinTokenDto,
	MeetingKind,
	MeetingProviderConfigDto,
	MeetingQuotaDto,
	MeetingStatus,
	MeetingTier,
	UpdateMeetingBody,
	UpsertStreamByokBody
} from '@huriro/contracts'

/** Unified active call state shared across web (`@huriro/platform`) and mobile (`@huriro/mobile`). */
export interface SharedActiveCallSession {
	readonly meetingId: string
	readonly title: string
	readonly tier: MeetingTier
	readonly provider: 'getstream'
	readonly apiKey: string
	readonly callType: 'huriro_voice' | 'huriro_video'
	readonly callId: string
	readonly userId: string
	readonly userName?: string | undefined
	readonly token: string
	readonly channelId?: string | null | undefined
	readonly canManage: boolean
	readonly isPreview: boolean
}

/** Shared transport signature used by both fetch-based web bridge and axios-based mobile client. */
export type MeetingsJsonRequester = <T>(path: string, init?: RequestInit) => Promise<T>

/** Shared REST API client for Huriro Meetings, Huddles, Waiting Room & Calendar Sync. */
export interface SharedMeetingsApi {
	getMeetingsQuota(): Promise<MeetingQuotaDto>
	getMeetingProviderConfig(): Promise<MeetingProviderConfigDto>
	upsertMeetingProviderConfig(body: UpsertStreamByokBody): Promise<MeetingProviderConfigDto>
	listMeetings(filters?: {
		readonly status?: MeetingStatus | undefined
		readonly kind?: MeetingKind | undefined
		readonly limit?: number | undefined
	}): Promise<MeetingDto[]>
	createMeeting(body: CreateMeetingBody): Promise<MeetingDto>
	getMeeting(id: string): Promise<MeetingDto>
	updateMeeting(id: string, body: UpdateMeetingBody): Promise<MeetingDto>
	cancelMeeting(id: string): Promise<{ readonly id: string; readonly status: string }>
	joinMeeting(id: string): Promise<MeetingJoinTokenDto>
	leaveMeeting(id: string): Promise<{ readonly left: boolean; readonly autoEnded: boolean }>
	endMeeting(id: string): Promise<{ readonly id: string; readonly status: string }>
	applyMeetingControl(id: string, body: MeetingControlBody): Promise<{ readonly applied: boolean }>
	listMeetingWaitingRoom(id: string): Promise<MeetingGuestRequestDto[]>
	admitMeetingGuest(id: string, requestId: string): Promise<MeetingGuestRequestDto>
	denyMeetingGuest(id: string, requestId: string): Promise<MeetingGuestRequestDto>
	listMeetingChat(id: string): Promise<MeetingChatMessageDto[]>
	postMeetingChat(
		id: string,
		bodyText: string,
		opts?: { readonly attachmentFileIds?: readonly string[] | undefined }
	): Promise<MeetingChatMessageDto>
	listMeetingBoards(id: string): Promise<MeetingBoardDto[]>
	createMeetingBoard(id: string, body?: CreateMeetingBoardBody): Promise<MeetingBoardDto>
	attachMeetingBoard(id: string, pageId: string): Promise<MeetingBoardDto>
	detachMeetingBoard(id: string, pageId: string): Promise<void>
	startAndJoinChannelHuddle(
		channelId: string,
		opts?: { readonly tier?: MeetingTier | undefined }
	): Promise<ChatHuddleJoinDto>
	listCalendarConnections(): Promise<CalendarConnectionDto[]>
	startCalendarConnect(
		provider: CalendarProviderKind,
		redirectUri: string
	): Promise<CalendarConnectStartResponseDto>
	completeCalendarConnect(
		provider: CalendarProviderKind,
		code: string,
		state: string
	): Promise<CalendarConnectionDto>
	disconnectCalendarConnection(id: string): Promise<void>
	syncCalendarConnection(id: string): Promise<{ readonly syncedEvents: number }>
}

/** Creates the shared Meetings & Huddles API wrapper over any authenticated JSON requester. */
export function createSharedMeetingsApi(request: MeetingsJsonRequester): SharedMeetingsApi {
	return {
		async getMeetingsQuota() {
			return request<MeetingQuotaDto>('/api/v1/meetings/quota')
		},
		async getMeetingProviderConfig() {
			return request<MeetingProviderConfigDto>('/api/v1/meetings/provider')
		},
		async upsertMeetingProviderConfig(body) {
			return request<MeetingProviderConfigDto>('/api/v1/meetings/provider', {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async listMeetings(filters) {
			const params = new URLSearchParams()
			if (filters?.status) params.set('status', filters.status)
			if (filters?.kind) params.set('kind', filters.kind)
			if (filters?.limit) params.set('limit', String(filters.limit))
			const qs = params.toString()
			const res = await request<{ meetings: MeetingDto[] }>(`/api/v1/meetings${qs ? `?${qs}` : ''}`)
			return res.meetings ?? []
		},
		async createMeeting(body) {
			return request<MeetingDto>('/api/v1/meetings', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async getMeeting(id) {
			return request<MeetingDto>(`/api/v1/meetings/${encodeURIComponent(id)}`)
		},
		async updateMeeting(id, body) {
			return request<MeetingDto>(`/api/v1/meetings/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async cancelMeeting(id) {
			return request<{ readonly id: string; readonly status: string }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/cancel`,
				{ method: 'POST' }
			)
		},
		async joinMeeting(id) {
			return request<MeetingJoinTokenDto>(`/api/v1/meetings/${encodeURIComponent(id)}/join`, {
				method: 'POST'
			})
		},
		async leaveMeeting(id) {
			return request<{ readonly left: boolean; readonly autoEnded: boolean }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/leave`,
				{ method: 'POST' }
			)
		},
		async endMeeting(id) {
			return request<{ readonly id: string; readonly status: string }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/end`,
				{ method: 'POST' }
			)
		},
		async applyMeetingControl(id, body) {
			return request<{ readonly applied: boolean }>(`/api/v1/meetings/${encodeURIComponent(id)}/controls`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listMeetingWaitingRoom(id) {
			const res = await request<{ requests: MeetingGuestRequestDto[] }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/waiting-room`
			)
			return res.requests ?? []
		},
		async admitMeetingGuest(id, requestId) {
			return request<MeetingGuestRequestDto>(
				`/api/v1/meetings/${encodeURIComponent(id)}/waiting-room/${encodeURIComponent(requestId)}/admit`,
				{ method: 'POST' }
			)
		},
		async denyMeetingGuest(id, requestId) {
			return request<MeetingGuestRequestDto>(
				`/api/v1/meetings/${encodeURIComponent(id)}/waiting-room/${encodeURIComponent(requestId)}/deny`,
				{ method: 'POST' }
			)
		},
		async listMeetingChat(id) {
			const res = await request<{ messages: MeetingChatMessageDto[] }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/chat`
			)
			return res.messages ?? []
		},
		async postMeetingChat(id, bodyText, opts) {
			return request<MeetingChatMessageDto>(`/api/v1/meetings/${encodeURIComponent(id)}/chat`, {
				method: 'POST',
				body: JSON.stringify({
					bodyText,
					...(opts?.attachmentFileIds && opts.attachmentFileIds.length > 0
						? { attachmentFileIds: [...opts.attachmentFileIds] }
						: {})
				})
			})
		},
		async listMeetingBoards(id) {
			const res = await request<{ data: MeetingBoardDto[] }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/boards`
			)
			return res.data ?? []
		},
		async createMeetingBoard(id, body = {}) {
			const res = await request<{ data: MeetingBoardDto }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/boards`,
				{
					method: 'POST',
					body: JSON.stringify(body)
				}
			)
			return res.data
		},
		async attachMeetingBoard(id, pageId) {
			const res = await request<{ data: MeetingBoardDto }>(
				`/api/v1/meetings/${encodeURIComponent(id)}/boards/attach`,
				{
					method: 'POST',
					body: JSON.stringify({ pageId })
				}
			)
			return res.data
		},
		async detachMeetingBoard(id, pageId) {
			await request<unknown>(
				`/api/v1/meetings/${encodeURIComponent(id)}/boards/${encodeURIComponent(pageId)}`,
				{ method: 'DELETE' }
			)
		},
		async startAndJoinChannelHuddle(channelId, opts) {
			const tier = opts?.tier ?? 'voice'
			const huddle = await request<ChatHuddleSessionDto>('/api/v1/chat/huddles', {
				method: 'POST',
				body: JSON.stringify({ channelId, tier })
			})
			return request<ChatHuddleJoinDto>(`/api/v1/chat/huddles/${encodeURIComponent(huddle.id)}/join`, {
				method: 'POST'
			})
		},
		async listCalendarConnections() {
			const res = await request<{ connections: CalendarConnectionDto[] }>(
				'/api/v1/meetings/calendar/connections'
			)
			return res.connections ?? []
		},
		async startCalendarConnect(provider, redirectUri) {
			return request<CalendarConnectStartResponseDto>(
				`/api/v1/meetings/calendar/connect/${encodeURIComponent(provider)}`,
				{
					method: 'POST',
					body: JSON.stringify({ redirectUri })
				}
			)
		},
		async completeCalendarConnect(provider, code, state) {
			const qs = new URLSearchParams({ code, state }).toString()
			return request<CalendarConnectionDto>(
				`/api/v1/meetings/calendar/callback/${encodeURIComponent(provider)}?${qs}`
			)
		},
		async disconnectCalendarConnection(id) {
			await request<unknown>(`/api/v1/meetings/calendar/connections/${encodeURIComponent(id)}`, {
				method: 'DELETE'
			})
		},
		async syncCalendarConnection(id) {
			return request<{ readonly syncedEvents: number }>(
				`/api/v1/meetings/calendar/connections/${encodeURIComponent(id)}/sync`,
				{ method: 'POST' }
			)
		}
	}
}

export function toActiveCallSessionFromJoin(
	joined: MeetingJoinTokenDto,
	title: string,
	canManage: boolean,
	channelId?: string | null
): SharedActiveCallSession {
	return {
		meetingId: joined.meetingId,
		title,
		tier: joined.tier,
		provider: joined.provider,
		apiKey: joined.apiKey,
		callType: joined.callType,
		callId: joined.callId,
		userId: joined.userId,
		userName: joined.userName,
		token: joined.token,
		...(channelId !== undefined ? { channelId } : {}),
		canManage,
		isPreview: false
	}
}

export function toActiveCallSessionFromHuddle(
	huddle: ChatHuddleJoinDto,
	title: string,
	canManage = true,
	channelId?: string | null
): SharedActiveCallSession {
	return {
		meetingId: huddle.huddleId,
		title,
		tier: huddle.tier,
		provider: huddle.provider,
		apiKey: huddle.apiKey,
		callType: huddle.callType,
		callId: huddle.callId,
		userId: huddle.userId,
		userName: huddle.userName,
		token: huddle.token,
		...(channelId !== undefined ? { channelId } : {}),
		canManage,
		isPreview: false
	}
}

export function buildPreviewCallSession(args: {
	readonly meetingId: string
	readonly title: string
	readonly tier: MeetingTier
	readonly channelId?: string | null | undefined
	readonly canManage?: boolean | undefined
}): SharedActiveCallSession {
	return {
		meetingId: args.meetingId,
		title: args.title,
		tier: args.tier,
		provider: 'getstream',
		apiKey: 'preview',
		callType: args.tier === 'video' ? 'huriro_video' : 'huriro_voice',
		callId: args.meetingId,
		userId: 'preview-user',
		token: 'preview',
		...(args.channelId !== undefined ? { channelId: args.channelId } : {}),
		canManage: Boolean(args.canManage),
		isPreview: true
	}
}

export function isMeetingJoinable(meeting: Pick<MeetingDto, 'status'>): boolean {
	return meeting.status === 'active' || meeting.status === 'scheduled'
}

export function formatMeetingScheduleSummary(meeting: Pick<MeetingDto, 'tier' | 'scheduledStartAt'>): string {
	const tierLabel = meeting.tier === 'video' ? 'Video + Screen Share' : 'Voice Huddle'
	const whenLabel = meeting.scheduledStartAt
		? new Date(meeting.scheduledStartAt).toLocaleString()
		: 'Instant room'
	return `${tierLabel} · ${whenLabel}`
}

export function formatMeetingShareUrl(webBaseUrl: string, publicCode: string | null): string | null {
	if (!publicCode) return null
	return `${webBaseUrl.replace(/\/$/, '')}/meet/${publicCode}`
}

export function formatMeetingQuotaBanner(quota: MeetingQuotaDto): {
	readonly shouldWarn: boolean
	readonly headline: string
	readonly detail: string
	readonly tierBadge: 'VIDEO' | 'VOICE' | 'OFF'
} {
	const totalPool = quota.monthlyIncludedMinutes + quota.topupMinutesBalance
	const tierBadge: 'VIDEO' | 'VOICE' | 'OFF' = quota.canStartVideo
		? 'VIDEO'
		: quota.canStartVoice
			? 'VOICE'
			: 'OFF'
	const shouldWarn = quota.warn80Pct || quota.capped100Pct || (!quota.canStartVoice && !quota.canStartVideo)
	const headline = quota.capped100Pct
		? 'Monthly meeting minutes reached (manage on web)'
		: !quota.canStartVoice && !quota.canStartVideo
			? 'Huddles & Meetings require Pro/Business or a calling add-on'
			: 'Meeting quota above 80%'
	const hasSplitPools = (quota.audioIncludedMinutes ?? 0) > 0 && (quota.videoIncludedMinutes ?? 0) > 0
	const detail =
		quota.mode === 'selfhost'
			? `Self-hosted BYOK · ${quota.periodMinutesUsed} min tracked this period`
			: hasSplitPools
				? `Audio: ${(quota.audioMinutesUsed ?? 0).toLocaleString()} / ${(quota.audioIncludedMinutes ?? 0).toLocaleString()} min · Video: ${(quota.videoMinutesUsed ?? 0).toLocaleString()} / ${(quota.videoIncludedMinutes ?? 0).toLocaleString()} min${quota.topupMinutesBalance > 0 ? ` (+${quota.topupMinutesBalance.toLocaleString()} top-up)` : ''}`
				: `${quota.periodMinutesUsed} / ${totalPool} participant-min used (${quota.remainingMinutes} left)`
	return { shouldWarn, headline, detail, tierBadge }
}

export function buildInstantMeetingPayload(tier: MeetingTier): CreateMeetingBody {
	return {
		kind: 'instant',
		tier,
		title: tier === 'voice' ? 'Instant Voice Huddle' : 'Instant Video Meeting'
	}
}

export function buildMeetingShareMessage(title: string, url: string): string {
	return `Join ${title}: ${url}`
}

export function resolveAudioDeviceIdForRoute(
	devices: ReadonlyArray<{ readonly id: string; readonly type: string }>,
	speakerOn: boolean
): string | null {
	const match = devices.find((d) =>
		speakerOn ? d.type === 'Speaker' : d.type === 'Earpiece' || d.type === 'Bluetooth Device'
	)
	return match?.id ?? null
}

export function getPreviewCallBannerCopy(isExpoGo: boolean): string {
	return isExpoGo
		? 'Native WebRTC media requires an Expo Development Build (eas:dev). Call signaling and state remain active here.'
		: 'Preview call simulation active.'
}
