import type {
	AddChannelMemberBody,
	AgentApprovalDto,
	AgentPrincipalDto,
	AiAssistantChatRequest,
	AiAssistantChatResponse,
	AiAssistantThreadDto,
	AiContextualActionRequest,
	AiContextualActionResponse,
	AiCreditsSummaryDto,
	AiMailAssistRequest,
	AiMailAssistResponse,
	AiScopedAvailabilityResponse,
	AiSemanticSearchResponse,
	AiSettingsResponse,
	ApprovalStatus,
	AutomationRuleDto,
	AvailabilityWindowDto,
	BillingSummaryResponse,
	BoardOp,
	ChannelChangesResponse,
	ChatBookmarkBody,
	ChatCanvasDto,
	ChatChannelBookmarkDto,
	ChatChannelCanvasResponse,
	ChatChannelDto,
	ChatChannelMemberDto,
	ChatDraftBody,
	ChatDraftDto,
	ChatHuddleJoinDto,
	ChatHuddleSessionDto,
	ChatMessageDto,
	ChatPinnedMessageDto,
	ChatPollDto,
	ChatSavedItemBody,
	ChatSavedItemDto,
	ChatScheduledMessageDto,
	ChatScheduleMessageBody,
	ChatSidebarSectionBody,
	ChatSidebarSectionDto,
	ChatSidebarSectionItemDto,
	ChatThreadSummaryDto,
	CompleteDraftReviewBody,
	ContactDto,
	ContactOrganizationDto,
	ConvertToTaskBody,
	CreateAvailabilityWindowBody,
	CreateChannelBody,
	CreateCycleBody,
	CreateDmBody,
	CreateDocCommentBody,
	CreateMailNoteBody,
	CreateMeetingBoardBody,
	CreateMeetingBody,
	CreateOutboundConversationBody,
	CreatePollBody,
	CreateProjectModuleBody,
	CreateTaskLinkBody,
	CreateTaskWorklogBody,
	CreateUserGroupBody,
	CreateWhiteboardBody,
	CreateWorkspaceEmojiBody,
	CycleAutoRolloverMode,
	CycleCompleteBody,
	CycleCompletionPreviewDto,
	CycleCompletionResultDto,
	CycleDto,
	DecideApprovalBody,
	DecideApprovalResult,
	DocCommentDto,
	DocDatabaseDetailDto,
	DocDatabaseDto,
	DocDatabaseRowsPageDto,
	DocExportMarkdownResponse,
	DocPageDetailDto,
	DocPageDto,
	DocPublicShareDto,
	DocSuggestionDto,
	DocVerificationDto,
	DocVersionDto,
	DuplicateTaskBody,
	EnsureChannelCanvasBody,
	EraseAccountResponse,
	FileDto,
	ForwardMessageBody,
	IntakeRequestDto,
	IntakeRequestState,
	LinkConversationBody,
	ListMessagesResponse,
	MailAccountDto,
	MailConversationDto,
	MailDraftDto,
	MailIdentityDto,
	MailInboxDto,
	MailMacroDto,
	MailNoteDto,
	MailOutboundResultDto,
	MailRouteResultDto,
	MailTagDto,
	MailTemplateDto,
	MailTimelineDto,
	MeetingBoardDto,
	MeetingChatMessageDto,
	MeetingDto,
	MeetingJoinTokenDto,
	MeetingQuotaDto,
	MobilePushPlatform,
	MobilePushTokenDto,
	MoveTaskPreviewBody,
	MoveTaskPreviewDto,
	NotificationPreferencesDto,
	ProjectAccessDto,
	ProjectAnalyticsDto,
	ProjectAnalyticsQuery,
	ProjectDto,
	ProjectModuleDetailDto,
	ProjectModuleDto,
	ProjectOverviewDto,
	ProjectPageLinkDto,
	ProjectPageSummaryDto,
	QueryDocDatabaseRowsBody,
	RenderedMailTemplateDto,
	RenderMailTemplateBody,
	RequestDraftReviewBody,
	RestoredTaskDto,
	SearchResponse,
	SendMailDraftBody,
	SendMessageBody,
	SetDocVerificationBody,
	SetTaskAssigneesBody,
	SetTaskTypeBody,
	SubmitIntakeRequestBody,
	SubmitIntakeRequestResponse,
	TaskActivityPage,
	TaskAssigneesResultDto,
	TaskAttachmentDto,
	TaskCommentDto,
	TaskDto,
	TaskLinkDto,
	TaskModulesResultDto,
	TaskPageSummaryDto,
	TaskSubscriptionDto,
	TaskTrashPage,
	TaskWorklogDto,
	TeamspaceDto,
	ToggleReactionBody,
	TriageActionBody,
	UpdateAvailabilityWindowBody,
	UpdateChannelBody,
	UpdateChatSavedItemBody,
	UpdateChatSidebarSectionBody,
	UpdateConversationBody,
	UpdateCycleBody,
	UpdateDocContentBody,
	UpdateDocPageBody,
	UpdateMessageBody,
	UpdateMyAvailabilityBody,
	UpdateMyProfileBody,
	UpdateNotificationPreferencesBody,
	UpdateProjectModuleBody,
	UpdateTaskCommentBody,
	UpdateTaskSubscriptionBody,
	UpdateUserStatusBody,
	UpsertDocPublicShareBody,
	UpsertMailDraftBody,
	UserAvailabilityDto,
	UserGroupDto,
	UserProfileDto,
	UserWorkspaceProfileDto,
	VotePollBody,
	WorkspaceEmojiDto
} from '@huriro/contracts'
import {
	type ChatDraftDeleted,
	createSharedMeetingsApi,
	createSharedNotificationsApi,
	createSharedWorkspaceExtrasApi,
	generateUuidV7
} from '@huriro/sync-client'
import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios'

export interface MobileApiClientOptions {
	readonly serverUrl: string
	readonly workspaceId: string
	readonly platform?: 'ios' | 'android' | 'web' | undefined
	readonly getToken: () => string | null
	/** Test seam — injects a custom axios adapter instead of real network I/O. */
	readonly httpAdapter?: AxiosRequestConfig['adapter'] | undefined
}

export interface MobileWorkspaceListResult {
	readonly workspaces: readonly {
		readonly id: string
		readonly slug: string
		readonly name: string
		readonly roleKey: string
	}[]
	readonly canCreateWorkspace: boolean
}

export interface MobileWorkspaceMemberSummary {
	readonly userId: string
	readonly displayName: string
	readonly email: string
	readonly role: string
	readonly avatarUrl?: string | null | undefined
	readonly status?: 'active' | 'suspended' | undefined
}

export class MobileApiError extends Error {
	readonly status: number
	readonly code: string

	constructor(status: number, code: string, message: string) {
		super(message)
		this.name = 'MobileApiError'
		this.status = status
		this.code = code
	}
}

/**
 * Typed mobile API client. Always sends `x-huriro-client: huriro-mobile` +
 * `x-huriro-platform` so the server enforces mobile transport rules (including
 * rejecting mobile billing checkout with 403 `web_only_billing`).
 */
export class HuriroMobileApiClient {
	private readonly workspaceId: string
	private readonly serverUrl: string
	private readonly platform: 'ios' | 'android' | 'web'
	private readonly getToken: () => string | null
	private readonly http: AxiosInstance

	constructor(opts: MobileApiClientOptions) {
		this.workspaceId = opts.workspaceId
		this.serverUrl = opts.serverUrl.replace(/\/$/, '')
		this.platform = opts.platform ?? 'ios'
		this.getToken = opts.getToken
		this.http = axios.create({
			baseURL: this.serverUrl,
			// Mobile auth is bearer-only — never send cookies (fetch `credentials: 'omit'`).
			withCredentials: false,
			// Resolve on any HTTP status (fetch semantics); handlers branch on res.status.
			validateStatus: () => true,
			...(opts.httpAdapter ? { adapter: opts.httpAdapter } : {})
		})
	}

	getServerUrl(): string {
		return this.serverUrl
	}

	// `init` keeps a fetch-shaped surface (method/headers/body-string) for the
	// method helpers below; transport is the shared axios instance.
	async request<T>(path: string, init?: RequestInit): Promise<T> {
		const token = this.getToken()
		const headers: Record<string, string> = {
			'content-type': 'application/json',
			'x-huriro-client': 'huriro-mobile',
			'x-huriro-platform': this.platform
		}
		if (this.workspaceId) headers['x-workspace-id'] = this.workspaceId
		if (token) headers['authorization'] = `Bearer ${token}`
		if (init?.headers) {
			const extra = new Headers(init.headers)
			extra.forEach((value, key) => {
				headers[key] = value
			})
		}

		const res = await this.http.request<T>({
			url: path,
			...(init?.method ? { method: init.method } : {}),
			data: init?.body,
			headers
		})
		if (res.status >= 300) {
			let code = 'request_failed'
			let message = `Request failed (${res.status})`
			if (typeof res.data === 'object' && res.data !== null) {
				const errBody = res.data as { code?: string; title?: string; detail?: string }
				if (errBody.code) code = errBody.code
				if (errBody.detail || errBody.title) message = errBody.detail ?? errBody.title ?? message
			}
			throw new MobileApiError(res.status, code, message)
		}
		if (res.status === 204) return undefined as T
		return res.data as T
	}

	/** Absolute URL for a server-relative path (e.g. `/api/v1/files/:id/download`). */
	absoluteUrl(pathOrUrl: string): string {
		if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
		if (/^[a-z][a-z0-9+.-]*:\/\//i.test(pathOrUrl)) return pathOrUrl
		const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`
		return `${this.serverUrl}${normalized}`
	}

	/** Auth headers for native image/audio sources that cannot use the axios instance. */
	authHeaders(): Record<string, string> {
		const headers: Record<string, string> = {
			'x-huriro-client': 'huriro-mobile',
			'x-huriro-platform': this.platform
		}
		if (this.workspaceId) headers['x-workspace-id'] = this.workspaceId
		const token = this.getToken()
		if (token) headers['authorization'] = `Bearer ${token}`
		return headers
	}

	/**
	 * Resolve a file download URL into an absolute URI + auth headers suitable
	 * for React Native `Image`/`expo-audio` sources. Local device URIs pass through.
	 */
	resolveFileSource(pathOrUrl: string): { readonly uri: string; readonly headers?: Record<string, string> } {
		if (/^(file|content|ph|huriro-voice):/i.test(pathOrUrl)) return { uri: pathOrUrl }
		return { uri: this.absoluteUrl(pathOrUrl), headers: this.authHeaders() }
	}

	/**
	 * Resolve a user avatar URL into an `<Image source>` object.
	 * Attaches Huriro bearer auth headers ONLY for Huriro-hosted `/api/v1/users/...`
	 * paths (never leaks bearer tokens to external OAuth hosts like Google/GitHub).
	 */
	resolveAvatarSource(
		avatarUrl: string | null | undefined
	): { readonly uri: string; readonly headers?: Record<string, string> } | null {
		if (!avatarUrl) return null
		const trimmed = avatarUrl.trim()
		if (!trimmed) return null
		if (trimmed.startsWith('/')) {
			if (trimmed.startsWith('//')) return null
			return { uri: this.absoluteUrl(trimmed), headers: this.authHeaders() }
		}
		if (/^https?:\/\//i.test(trimmed)) {
			const sameServer =
				this.serverUrl.length > 0 && trimmed.toLowerCase().startsWith(`${this.serverUrl.toLowerCase()}/`)
			return sameServer ? { uri: trimmed, headers: this.authHeaders() } : { uri: trimmed }
		}
		if (/^(file|content|ph):/i.test(trimmed)) return { uri: trimmed }
		if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return { uri: trimmed }
		return null
	}

	async listWorkspaces(): Promise<MobileWorkspaceListResult> {
		const res = await this.request<{
			data: { id: string; slug: string; name: string; roleKey: string }[]
			// Older servers omit capabilities — treated as creation-allowed downstream.
			capabilities?: { canCreateWorkspace?: boolean }
		}>('/api/v1/workspaces/current')
		return { workspaces: res.data, canCreateWorkspace: res.capabilities?.canCreateWorkspace ?? true }
	}

	/**
	 * POST /api/v1/workspaces is session-only — the bearer session token
	 * authenticates it; the client's x-workspace-id header is ignored there.
	 * May fail with 403 `workspace_creation_restricted` on locked-down self-hosts.
	 */
	async createWorkspace(input: {
		readonly name: string
		readonly slug: string
	}): Promise<{ readonly id: string; readonly slug: string; readonly name: string }> {
		return this.request('/api/v1/workspaces', {
			method: 'POST',
			body: JSON.stringify({ name: input.name, slug: input.slug })
		})
	}

	async listMembers(): Promise<MobileWorkspaceMemberSummary[]> {
		const res = await this.request<{
			data: Array<{
				userId: string
				displayName: string
				email: string
				roleKey: string
				avatarUrl?: string | null
				status?: 'active' | 'suspended'
			}>
		}>('/api/v1/members')
		return res.data.map((member) => ({
			userId: member.userId,
			displayName: member.displayName,
			email: member.email,
			role: member.roleKey,
			...(member.avatarUrl !== undefined ? { avatarUrl: member.avatarUrl } : {}),
			...(member.status ? { status: member.status } : {})
		}))
	}

	async listChannels(): Promise<ChatChannelDto[]> {
		const res = await this.request<{ data: ChatChannelDto[] }>('/api/v1/chat/channels')
		return res.data
	}

	async createChannel(body: CreateChannelBody): Promise<ChatChannelDto> {
		return this.request<ChatChannelDto>('/api/v1/chat/channels', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async createDm(body: CreateDmBody): Promise<ChatChannelDto> {
		return this.request<ChatChannelDto>('/api/v1/chat/dms', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async listMessages(channelId: string): Promise<ChatMessageDto[]> {
		const res = await this.listMessagesPage(channelId)
		return res.data ?? []
	}

	async listMessagesPage(
		channelId: string,
		opts?: { readonly beforeSeq?: number | undefined; readonly limit?: number | undefined }
	): Promise<ListMessagesResponse> {
		const params = new URLSearchParams()
		params.set('limit', String(opts?.limit ?? 50))
		if (opts?.beforeSeq !== undefined) params.set('beforeSeq', String(opts.beforeSeq))
		return this.request<ListMessagesResponse>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/messages?${params.toString()}`
		)
	}

	async listChannelChanges(
		channelId: string,
		sinceRev: number,
		limit?: number
	): Promise<ChannelChangesResponse> {
		const params = new URLSearchParams({ since: String(sinceRev) })
		if (limit !== undefined) params.set('limit', String(limit))
		return this.request<ChannelChangesResponse>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/changes?${params.toString()}`
		)
	}

	async getChannel(channelId: string): Promise<ChatChannelDto> {
		return this.request<ChatChannelDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}`)
	}

	async updateChannel(channelId: string, body: UpdateChannelBody): Promise<ChatChannelDto> {
		return this.request<ChatChannelDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async updateMessage(messageId: string, body: UpdateMessageBody): Promise<ChatMessageDto> {
		return this.request<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async deleteMessage(messageId: string): Promise<ChatMessageDto> {
		return this.request<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}`, {
			method: 'DELETE'
		})
	}

	async addChannelMember(channelId: string, body: AddChannelMemberBody): Promise<ChatChannelMemberDto> {
		return this.request<ChatChannelMemberDto>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/members`,
			{ method: 'POST', body: JSON.stringify(body) }
		)
	}

	async removeChannelMember(channelId: string, principalId: string): Promise<void> {
		await this.request(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(principalId)}`,
			{ method: 'DELETE' }
		)
	}

	async updateChannelMute(
		channelId: string,
		muted: boolean,
		opts?: {
			readonly notifyLevel?: 'default' | 'all' | 'mentions' | 'none' | undefined
			readonly mutedUntil?: string | null | undefined
		}
	): Promise<{
		readonly channelId: string
		readonly muted: boolean
		readonly notifyLevel: 'default' | 'all' | 'mentions' | 'none'
		readonly mutedUntil: string | null
	}> {
		return this.request(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/mute`, {
			method: 'PATCH',
			body: JSON.stringify({ muted, ...opts })
		})
	}

	async sendMessage(channelId: string, body: SendMessageBody): Promise<ChatMessageDto> {
		return this.request<ChatMessageDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/messages`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async listThread(
		messageId: string
	): Promise<{ readonly parent: ChatMessageDto; readonly replies: ChatMessageDto[] }> {
		return this.request<{ readonly parent: ChatMessageDto; readonly replies: ChatMessageDto[] }>(
			`/api/v1/chat/messages/${encodeURIComponent(messageId)}/thread`
		)
	}

	async listThreads(): Promise<ChatThreadSummaryDto[]> {
		const res = await this.request<{ data: ChatThreadSummaryDto[] }>('/api/v1/chat/threads')
		return res.data ?? []
	}

	async addReaction(messageId: string, body: ToggleReactionBody): Promise<ChatMessageDto> {
		return this.request<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async removeReaction(messageId: string, emoji: string): Promise<ChatMessageDto> {
		return this.request<ChatMessageDto>(
			`/api/v1/chat/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}`,
			{ method: 'DELETE' }
		)
	}

	async listWorkspaceEmojis(): Promise<WorkspaceEmojiDto[]> {
		const res = await this.request<{ data: WorkspaceEmojiDto[] }>('/api/v1/chat/emojis')
		return res.data ?? []
	}

	async listDrafts(): Promise<ChatDraftDto[]> {
		const res = await this.request<{ data: ChatDraftDto[] }>('/api/v1/chat/drafts')
		return res.data ?? []
	}

	async upsertDraft(channelId: string, body: ChatDraftBody): Promise<ChatDraftDto | ChatDraftDeleted> {
		return this.request<ChatDraftDto | ChatDraftDeleted>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/draft`,
			{
				method: 'PUT',
				body: JSON.stringify(body)
			}
		)
	}

	async deleteDraft(draftId: string): Promise<void> {
		await this.request(`/api/v1/chat/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' })
	}

	async listScheduledMessages(): Promise<ChatScheduledMessageDto[]> {
		const res = await this.request<{ data: ChatScheduledMessageDto[] }>('/api/v1/chat/scheduled')
		return res.data ?? []
	}

	async scheduleMessage(channelId: string, body: ChatScheduleMessageBody): Promise<ChatScheduledMessageDto> {
		return this.request<ChatScheduledMessageDto>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/scheduled`,
			{
				method: 'POST',
				body: JSON.stringify(body)
			}
		)
	}

	async cancelScheduledMessage(
		id: string,
		version: number
	): Promise<{ readonly id: string; readonly status: string; readonly version: number }> {
		return this.request(`/api/v1/chat/scheduled/${encodeURIComponent(id)}/cancel`, {
			method: 'POST',
			body: JSON.stringify({ version })
		})
	}

	async markChannelRead(
		channelId: string,
		seq: number
	): Promise<{ readonly channelId: string; readonly lastReadSeq: number; readonly unreadCount: number }> {
		return this.request(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/read`, {
			method: 'POST',
			body: JSON.stringify({ seq })
		})
	}

	async listSidebarSections(): Promise<ChatSidebarSectionDto[]> {
		const res = await this.request<{ data: ChatSidebarSectionDto[] }>('/api/v1/chat/sidebar/sections')
		return res.data ?? []
	}

	async createSidebarSection(body: ChatSidebarSectionBody): Promise<ChatSidebarSectionDto> {
		return this.request<ChatSidebarSectionDto>('/api/v1/chat/sidebar/sections', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async updateSidebarSection(id: string, body: UpdateChatSidebarSectionBody): Promise<ChatSidebarSectionDto> {
		return this.request<ChatSidebarSectionDto>(`/api/v1/chat/sidebar/sections/${encodeURIComponent(id)}`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async deleteSidebarSection(id: string): Promise<void> {
		await this.request(`/api/v1/chat/sidebar/sections/${encodeURIComponent(id)}`, { method: 'DELETE' })
	}

	async addSidebarSectionItem(
		sectionId: string,
		body: { readonly channelId: string; readonly position?: string | undefined }
	): Promise<ChatSidebarSectionItemDto> {
		return this.request<ChatSidebarSectionItemDto>(
			`/api/v1/chat/sidebar/sections/${encodeURIComponent(sectionId)}/items`,
			{ method: 'POST', body: JSON.stringify(body) }
		)
	}

	async removeSidebarSectionItem(sectionId: string, channelId: string): Promise<void> {
		await this.request(
			`/api/v1/chat/sidebar/sections/${encodeURIComponent(sectionId)}/items/${encodeURIComponent(channelId)}`,
			{ method: 'DELETE' }
		)
	}

	async listChannelBookmarks(channelId: string): Promise<ChatChannelBookmarkDto[]> {
		const res = await this.request<{ data: ChatChannelBookmarkDto[] }>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/bookmarks`
		)
		return res.data ?? []
	}

	async createChannelBookmark(channelId: string, body: ChatBookmarkBody): Promise<ChatChannelBookmarkDto> {
		return this.request<ChatChannelBookmarkDto>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/bookmarks`,
			{ method: 'POST', body: JSON.stringify(body) }
		)
	}

	async deleteChannelBookmark(id: string): Promise<void> {
		await this.request(`/api/v1/chat/bookmarks/${encodeURIComponent(id)}`, { method: 'DELETE' })
	}

	async listChannelPolls(channelId: string): Promise<ChatPollDto[]> {
		const res = await this.request<{ data: ChatPollDto[] }>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/polls`
		)
		return res.data ?? []
	}

	async createChatPoll(channelId: string, body: CreatePollBody): Promise<ChatPollDto> {
		return this.request<ChatPollDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/polls`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async getChatPoll(pollId: string): Promise<ChatPollDto> {
		return this.request<ChatPollDto>(`/api/v1/chat/polls/${encodeURIComponent(pollId)}`)
	}

	async voteChatPoll(pollId: string, body: VotePollBody): Promise<unknown> {
		return this.request(`/api/v1/chat/polls/${encodeURIComponent(pollId)}/vote`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async closeChatPoll(
		pollId: string
	): Promise<{ readonly id: string; readonly status: string; readonly version: number }> {
		return this.request(`/api/v1/chat/polls/${encodeURIComponent(pollId)}/close`, { method: 'POST' })
	}

	async forwardChatMessage(messageId: string, body: ForwardMessageBody): Promise<ChatMessageDto> {
		return this.request<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/forward`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async listUserGroups(): Promise<UserGroupDto[]> {
		const res = await this.request<{ data: UserGroupDto[] }>('/api/v1/chat/user-groups')
		return res.data ?? []
	}

	async createUserGroup(body: CreateUserGroupBody): Promise<UserGroupDto> {
		return this.request<UserGroupDto>('/api/v1/chat/user-groups', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async setUserGroupMembers(
		groupId: string,
		memberIds: readonly string[]
	): Promise<{ readonly memberIds: readonly string[] }> {
		return this.request(`/api/v1/chat/user-groups/${encodeURIComponent(groupId)}/members`, {
			method: 'PUT',
			body: JSON.stringify({ memberIds })
		})
	}

	async createWorkspaceEmoji(body: CreateWorkspaceEmojiBody): Promise<WorkspaceEmojiDto> {
		return this.request<WorkspaceEmojiDto>('/api/v1/chat/emojis', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async deleteWorkspaceEmoji(id: string): Promise<void> {
		await this.request(`/api/v1/chat/emojis/${encodeURIComponent(id)}`, { method: 'DELETE' })
	}

	async updateSavedChatItem(id: string, body: UpdateChatSavedItemBody): Promise<ChatSavedItemDto> {
		return this.request<ChatSavedItemDto>(`/api/v1/chat/saved/${encodeURIComponent(id)}`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async getActiveChannelHuddle(channelId: string): Promise<ChatHuddleSessionDto | null> {
		const res = await this.request<{ huddle: ChatHuddleSessionDto | null }>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/huddle`
		)
		return res.huddle ?? null
	}

	async startChatHuddle(channelId: string, tier?: 'voice' | 'video'): Promise<ChatHuddleSessionDto> {
		return this.request<ChatHuddleSessionDto>('/api/v1/chat/huddles', {
			method: 'POST',
			body: JSON.stringify(tier ? { channelId, tier } : { channelId })
		})
	}

	async joinChatHuddle(huddleId: string): Promise<ChatHuddleJoinDto> {
		return this.request<ChatHuddleJoinDto>(`/api/v1/chat/huddles/${encodeURIComponent(huddleId)}/join`, {
			method: 'POST'
		})
	}

	async endChatHuddle(huddleId: string): Promise<{ readonly id: string; readonly status: string }> {
		return this.request(`/api/v1/chat/huddles/${encodeURIComponent(huddleId)}/end`, {
			method: 'POST'
		})
	}

	async listApprovals(status?: ApprovalStatus): Promise<AgentApprovalDto[]> {
		const qs = status ? `?status=${encodeURIComponent(status)}` : ''
		const res = await this.request<{ data: AgentApprovalDto[] }>(`/api/v1/approvals${qs}`)
		return res.data ?? []
	}

	async getApproval(id: string): Promise<AgentApprovalDto> {
		const res = await this.request<{ data: AgentApprovalDto }>(`/api/v1/approvals/${encodeURIComponent(id)}`)
		return res.data
	}

	async decideApproval(id: string, body: DecideApprovalBody): Promise<DecideApprovalResult> {
		const res = await this.request<{ data: DecideApprovalResult }>(
			`/api/v1/approvals/${encodeURIComponent(id)}/decide`,
			{
				method: 'POST',
				body: JSON.stringify(body)
			}
		)
		return res.data
	}

	async archiveNotification(id: string): Promise<void> {
		await this.request(`/api/v1/notifications/${encodeURIComponent(id)}/archive`, {
			method: 'POST'
		})
	}

	async markAllNotificationsRead(): Promise<{ readonly updatedCount: number }> {
		return this.request<{ readonly updatedCount: number }>('/api/v1/notifications/read-all', {
			method: 'POST'
		})
	}

	// Cold deep-link resolution (§3.6): uuid refs hit the id route, readable
	// keys the by-key route. Null on 404/403 — never a thrown leak.
	async resolveTaskRef(ref: string): Promise<TaskDto | null> {
		const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref)
		try {
			if (isUuid) {
				const data = await this.request<{ task: TaskDto }>(`/api/v1/tasks/${encodeURIComponent(ref)}`)
				return data.task
			}
			const data = await this.request<{ task: TaskDto }>(`/api/v1/tasks/by-key/${encodeURIComponent(ref)}`)
			return data.task
		} catch {
			return null
		}
	}

	async triageTask(taskId: string, body: TriageActionBody): Promise<TaskDto> {
		return this.request<TaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/triage`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async listPinnedMessages(channelId: string): Promise<ChatPinnedMessageDto[]> {
		const res = await this.request<{ data: ChatPinnedMessageDto[] }>(
			`/api/v1/chat/channels/${encodeURIComponent(channelId)}/pins`
		)
		return res.data ?? []
	}

	async pinMessage(messageId: string): Promise<unknown> {
		return this.request(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/pin`, {
			method: 'POST'
		})
	}

	async unpinMessage(messageId: string): Promise<unknown> {
		return this.request(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/pin`, {
			method: 'DELETE'
		})
	}

	async listSavedMessages(): Promise<ChatSavedItemDto[]> {
		const res = await this.request<{ data: ChatSavedItemDto[] }>('/api/v1/chat/saved')
		return res.data ?? []
	}

	async saveMessage(body: ChatSavedItemBody): Promise<ChatSavedItemDto> {
		return this.request<ChatSavedItemDto>('/api/v1/chat/saved', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async unsaveMessage(savedItemId: string): Promise<unknown> {
		return this.request(`/api/v1/chat/saved/${encodeURIComponent(savedItemId)}`, {
			method: 'DELETE'
		})
	}

	async getMyStatus(): Promise<UserWorkspaceProfileDto> {
		return this.request<UserWorkspaceProfileDto>('/api/v1/chat/me/status')
	}

	async updateMyStatus(body: UpdateUserStatusBody): Promise<UserWorkspaceProfileDto> {
		return this.request<UserWorkspaceProfileDto>('/api/v1/chat/me/status', {
			method: 'PUT',
			body: JSON.stringify(body)
		})
	}

	async getMyAvailability(): Promise<UserAvailabilityDto> {
		return this.request<UserAvailabilityDto>('/api/v1/availability/me')
	}

	async listWorkspaceAvailability(): Promise<UserAvailabilityDto[]> {
		const res = await this.request<{ data: UserAvailabilityDto[] }>('/api/v1/availability')
		return res.data ?? []
	}

	async updateMyAvailability(body: UpdateMyAvailabilityBody): Promise<UserAvailabilityDto> {
		return this.request<UserAvailabilityDto>('/api/v1/availability/me', {
			method: 'PUT',
			body: JSON.stringify(body)
		})
	}

	async listAvailabilityWindows(): Promise<AvailabilityWindowDto[]> {
		const res = await this.request<{ data: AvailabilityWindowDto[] }>('/api/v1/availability/windows')
		return res.data ?? []
	}

	async createAvailabilityWindow(body: CreateAvailabilityWindowBody): Promise<AvailabilityWindowDto> {
		return this.request<AvailabilityWindowDto>('/api/v1/availability/windows', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async deleteAvailabilityWindow(id: string): Promise<void> {
		await this.request(`/api/v1/availability/windows/${encodeURIComponent(id)}`, { method: 'DELETE' })
	}

	async updateAvailabilityWindow(
		id: string,
		body: UpdateAvailabilityWindowBody
	): Promise<AvailabilityWindowDto> {
		return this.request<AvailabilityWindowDto>(`/api/v1/availability/windows/${encodeURIComponent(id)}`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async listMailInboxes(): Promise<MailInboxDto[]> {
		const res = await this.request<{ data: MailInboxDto[] }>('/api/v1/mail/inboxes')
		return res.data ?? []
	}

	async listMailIdentities(accountId?: string): Promise<MailIdentityDto[]> {
		const qs = accountId ? `?accountId=${encodeURIComponent(accountId)}` : ''
		const res = await this.request<{ data: MailIdentityDto[] }>(`/api/v1/mail/identities${qs}`)
		return res.data ?? []
	}

	async listMailConversations(query?: {
		readonly inboxId?: string
		readonly status?: string
		readonly assignee?: string
		readonly q?: string
	}): Promise<{ readonly data: MailConversationDto[]; readonly nextCursor: string | null }> {
		const params = new URLSearchParams()
		if (query?.inboxId) params.set('inboxId', query.inboxId)
		if (query?.status) params.set('status', query.status)
		if (query?.assignee) params.set('assignee', query.assignee)
		if (query?.q) params.set('q', query.q)
		const qs = params.toString()
		return this.request<{ readonly data: MailConversationDto[]; readonly nextCursor: string | null }>(
			`/api/v1/mail/conversations${qs ? `?${qs}` : ''}`
		)
	}

	async getMailTimeline(conversationId: string): Promise<MailTimelineDto> {
		return this.request<MailTimelineDto>(
			`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/timeline`
		)
	}

	async updateMailConversation(
		conversationId: string,
		body: UpdateConversationBody
	): Promise<MailConversationDto> {
		return this.request<MailConversationDto>(
			`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}`,
			{
				method: 'PATCH',
				body: JSON.stringify(body)
			}
		)
	}

	async createMailNote(conversationId: string, body: CreateMailNoteBody): Promise<MailNoteDto> {
		return this.request<MailNoteDto>(
			`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/notes`,
			{
				method: 'POST',
				body: JSON.stringify(body)
			}
		)
	}

	async listMailTags(inboxId?: string): Promise<MailTagDto[]> {
		const qs = inboxId ? `?inboxId=${encodeURIComponent(inboxId)}` : ''
		return this.request<MailTagDto[]>(`/api/v1/mail/tags${qs}`)
	}

	async listConversationTags(conversationId: string): Promise<MailTagDto[]> {
		return this.request<MailTagDto[]>(`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/tags`)
	}

	async setConversationTags(
		conversationId: string,
		tagIds: readonly string[]
	): Promise<{ readonly tagIds: readonly string[] }> {
		return this.request<{ readonly tagIds: readonly string[] }>(
			`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/tags`,
			{
				method: 'PUT',
				body: JSON.stringify({ tagIds })
			}
		)
	}

	async listMailTemplates(filter?: {
		readonly inboxId?: string
		readonly personal?: boolean
	}): Promise<MailTemplateDto[]> {
		const params = new URLSearchParams()
		if (filter?.inboxId) params.set('inboxId', filter.inboxId)
		if (filter?.personal !== undefined) params.set('personal', String(filter.personal))
		const qs = params.toString()
		return this.request<MailTemplateDto[]>(`/api/v1/mail/templates${qs ? `?${qs}` : ''}`)
	}

	async renderMailTemplate(
		templateId: string,
		body: RenderMailTemplateBody
	): Promise<RenderedMailTemplateDto> {
		return this.request<RenderedMailTemplateDto>(
			`/api/v1/mail/templates/${encodeURIComponent(templateId)}/render`,
			{
				method: 'POST',
				body: JSON.stringify(body)
			}
		)
	}

	async listMailMacros(inboxId?: string): Promise<MailMacroDto[]> {
		const qs = inboxId ? `?inboxId=${encodeURIComponent(inboxId)}` : ''
		return this.request<MailMacroDto[]>(`/api/v1/mail/macros${qs}`)
	}

	async applyMailMacro(
		macroId: string,
		conversationIds: readonly string[]
	): Promise<{ readonly appliedCount: number }> {
		return this.request<{ readonly appliedCount: number }>(
			`/api/v1/mail/macros/${encodeURIComponent(macroId)}/apply`,
			{
				method: 'POST',
				body: JSON.stringify({ conversationIds })
			}
		)
	}

	async upsertMailDraft(conversationId: string, body: UpsertMailDraftBody): Promise<MailDraftDto> {
		return this.request<MailDraftDto>(
			`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/drafts`,
			{
				method: 'POST',
				body: JSON.stringify(body)
			}
		)
	}

	async updateMailDraft(draftId: string, body: UpsertMailDraftBody): Promise<MailDraftDto> {
		return this.request<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async sendMailDraft(draftId: string, body?: SendMailDraftBody): Promise<MailDraftDto> {
		return this.request<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/send`, {
			method: 'POST',
			body: JSON.stringify(body ?? {})
		})
	}

	async undoMailDraft(draftId: string): Promise<MailDraftDto> {
		return this.request<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/undo`, {
			method: 'POST'
		})
	}

	async requestMailDraftReview(draftId: string, body: RequestDraftReviewBody): Promise<MailDraftDto> {
		return this.request<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/review`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async completeMailDraftReview(draftId: string, body: CompleteDraftReviewBody): Promise<MailDraftDto> {
		return this.request<MailDraftDto>(`/api/v1/mail/drafts/${encodeURIComponent(draftId)}/review/complete`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async routeConversationRoundRobin(conversationId: string): Promise<MailRouteResultDto> {
		return this.request<MailRouteResultDto>(
			`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/route`,
			{ method: 'POST' }
		)
	}

	async convertMailToTask(
		conversationId: string,
		body: ConvertToTaskBody
	): Promise<{ readonly taskId: string; readonly identifier: string }> {
		return this.request<{ readonly taskId: string; readonly identifier: string }>(
			`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/convert-to-task`,
			{
				method: 'POST',
				body: JSON.stringify(body)
			}
		)
	}

	async createOutboundMail(body: CreateOutboundConversationBody): Promise<MailOutboundResultDto> {
		return this.request<MailOutboundResultDto>('/api/v1/mail/outbound', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async listMailContacts(q?: string): Promise<ContactDto[]> {
		const qs = q ? `?q=${encodeURIComponent(q)}` : ''
		return this.request<ContactDto[]>(`/api/v1/mail/contacts${qs}`)
	}

	async listMailOrganizations(): Promise<ContactOrganizationDto[]> {
		return this.request<ContactOrganizationDto[]>('/api/v1/mail/contact-organizations')
	}

	async linkMailEntity(conversationId: string, body: LinkConversationBody): Promise<void> {
		await this.request(`/api/v1/mail/conversations/${encodeURIComponent(conversationId)}/links`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async aiMailAssist(body: AiMailAssistRequest): Promise<AiMailAssistResponse> {
		return this.request<AiMailAssistResponse>('/api/v1/ai/mail/assist', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async listTeamspaces(): Promise<TeamspaceDto[]> {
		const res = await this.request<{ data: TeamspaceDto[] }>('/api/v1/teamspaces')
		return res.data ?? []
	}

	async getDocBySlug(slug: string): Promise<DocPageDetailDto> {
		return this.request<DocPageDetailDto>(`/api/v1/docs/by-slug/${encodeURIComponent(slug)}`)
	}

	async getDocById(pageId: string): Promise<DocPageDetailDto> {
		return this.request<DocPageDetailDto>(`/api/v1/docs/${encodeURIComponent(pageId)}`)
	}

	async updateDocPageMeta(pageId: string, body: UpdateDocPageBody): Promise<DocPageDto> {
		return this.request<DocPageDto>(`/api/v1/docs/${encodeURIComponent(pageId)}`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async updateDocContent(pageId: string, body: UpdateDocContentBody): Promise<DocPageDetailDto> {
		return this.request<DocPageDetailDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/content`, {
			method: 'PUT',
			body: JSON.stringify(body)
		})
	}

	async listDocSuggestions(pageId: string): Promise<DocSuggestionDto[]> {
		const res = await this.request<{ data: DocSuggestionDto[] }>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/suggestions`
		)
		return res.data ?? []
	}

	async decideDocSuggestion(
		pageId: string,
		groupId: string,
		decision: 'accept' | 'reject'
	): Promise<DocSuggestionDto[]> {
		return this.request<DocSuggestionDto[]>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/suggestions/${encodeURIComponent(groupId)}/decision`,
			{
				method: 'POST',
				body: JSON.stringify({ decision })
			}
		)
	}

	async decideAllDocSuggestions(
		pageId: string,
		decision: 'accept' | 'reject'
	): Promise<{ readonly updatedCount: number }> {
		return this.request<{ readonly updatedCount: number }>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/suggestions/decide-all`,
			{
				method: 'POST',
				body: JSON.stringify({ decision })
			}
		)
	}

	async getDocVerification(pageId: string): Promise<DocVerificationDto | null> {
		const res = await this.request<{ verification: DocVerificationDto | null }>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/verification`
		)
		return res.verification ?? null
	}

	async setDocVerification(pageId: string, body: SetDocVerificationBody): Promise<DocVerificationDto> {
		return this.request<DocVerificationDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/verification`, {
			method: 'PUT',
			body: JSON.stringify(body)
		})
	}

	async listDocVersions(pageId: string): Promise<DocVersionDto[]> {
		const res = await this.request<{ data: DocVersionDto[] }>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/versions`
		)
		return res.data ?? []
	}

	async createDocVersion(pageId: string, label: string): Promise<DocVersionDto> {
		return this.request<DocVersionDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/versions`, {
			method: 'POST',
			body: JSON.stringify({ label })
		})
	}

	async restoreDocVersion(
		pageId: string,
		versionId: string,
		label?: string
	): Promise<{ readonly detail: DocPageDetailDto; readonly checkpointVersion: DocVersionDto }> {
		return this.request<{ readonly detail: DocPageDetailDto; readonly checkpointVersion: DocVersionDto }>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/versions/${encodeURIComponent(versionId)}/restore`,
			{
				method: 'POST',
				body: JSON.stringify(label ? { label } : {})
			}
		)
	}

	async createDocComment(pageId: string, body: CreateDocCommentBody): Promise<DocCommentDto> {
		return this.request<DocCommentDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/comments`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async resolveDocComment(pageId: string, commentId: string, resolved: boolean): Promise<DocCommentDto> {
		return this.request<DocCommentDto>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/comments/${encodeURIComponent(commentId)}/resolve`,
			{
				method: 'POST',
				body: JSON.stringify({ resolved })
			}
		)
	}

	async exportDocMarkdown(pageId: string): Promise<DocExportMarkdownResponse> {
		return this.request<DocExportMarkdownResponse>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/export?format=markdown`
		)
	}

	async getDocPublicShare(pageId: string): Promise<DocPublicShareDto | null> {
		const res = await this.request<{ share: DocPublicShareDto | null }>(
			`/api/v1/docs/${encodeURIComponent(pageId)}/public-share`
		)
		return res.share
	}

	async upsertDocPublicShare(pageId: string, body: UpsertDocPublicShareBody): Promise<DocPublicShareDto> {
		return this.request<DocPublicShareDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/public-share`, {
			method: 'PUT',
			body: JSON.stringify(body)
		})
	}

	async revokeDocPublicShare(pageId: string): Promise<void> {
		await this.request(`/api/v1/docs/${encodeURIComponent(pageId)}/public-share`, { method: 'DELETE' })
	}

	async listDocDatabases(): Promise<DocDatabaseDto[]> {
		const res = await this.request<{ data: DocDatabaseDto[] }>('/api/v1/docs/databases')
		return res.data ?? []
	}

	async getDocDatabaseDetail(databaseId: string): Promise<DocDatabaseDetailDto> {
		return this.request<DocDatabaseDetailDto>(`/api/v1/docs/databases/${encodeURIComponent(databaseId)}`)
	}

	async queryDocDatabaseRows(
		databaseId: string,
		body?: QueryDocDatabaseRowsBody
	): Promise<DocDatabaseRowsPageDto> {
		return this.request<DocDatabaseRowsPageDto>(
			`/api/v1/docs/databases/${encodeURIComponent(databaseId)}/rows/query`,
			{
				method: 'POST',
				body: JSON.stringify(body ?? {})
			}
		)
	}

	async ensureDocDatabaseRowPage(
		databaseId: string,
		rowId: string
	): Promise<{ readonly pageId: string; readonly created: boolean }> {
		return this.request<{ readonly pageId: string; readonly created: boolean }>(
			`/api/v1/docs/databases/${encodeURIComponent(databaseId)}/rows/${encodeURIComponent(rowId)}/page`,
			{ method: 'POST' }
		)
	}

	private extrasApi() {
		return createSharedWorkspaceExtrasApi((path, init) => this.request(path, init))
	}

	searchWorkspace(q: string, limit = 20): Promise<SearchResponse> {
		return this.extrasApi().searchWorkspace(q, limit)
	}

	semanticSearch(q: string, limit = 15): Promise<AiSemanticSearchResponse> {
		return this.extrasApi().semanticSearch(q, limit)
	}

	listAiThreads(): Promise<AiAssistantThreadDto[]> {
		return this.extrasApi().listAiThreads()
	}

	chatWithAssistant(body: AiAssistantChatRequest): Promise<AiAssistantChatResponse> {
		return this.extrasApi().chatWithAssistant(body)
	}

	async getAiAvailability(): Promise<AiScopedAvailabilityResponse> {
		return this.request<AiScopedAvailabilityResponse>('/api/v1/ai/availability')
	}

	async undoAgentAction(undoId: string): Promise<{ readonly undone: boolean }> {
		return this.request<{ readonly undone: boolean }>(
			`/api/v1/agents/activity/${encodeURIComponent(undoId)}/undo`,
			{ method: 'POST' }
		)
	}

	runContextualAiAction(body: AiContextualActionRequest): Promise<AiContextualActionResponse> {
		return this.extrasApi().runContextualAiAction(body)
	}

	async getAiSettings(): Promise<AiSettingsResponse | null> {
		try {
			return await this.request<AiSettingsResponse>('/api/v1/ai/settings')
		} catch (err) {
			if (err instanceof MobileApiError && (err.status === 403 || err.status === 404)) {
				return null
			}
			throw err
		}
	}

	async listMailAccounts(): Promise<MailAccountDto[]> {
		try {
			const res = await this.request<{ data: MailAccountDto[] }>('/api/v1/mail/accounts')
			return res.data ?? []
		} catch (err) {
			if (err instanceof MobileApiError && (err.status === 403 || err.status === 404)) {
				return []
			}
			throw err
		}
	}

	async listWorkspaceAgents(): Promise<AgentPrincipalDto[]> {
		try {
			const res = await this.request<{ data: AgentPrincipalDto[] }>('/api/v1/agents')
			return res.data ?? []
		} catch (err) {
			if (err instanceof MobileApiError && (err.status === 403 || err.status === 404)) {
				return []
			}
			throw err
		}
	}

	async listAutomationRules(): Promise<AutomationRuleDto[]> {
		try {
			const res = await this.request<{ data: AutomationRuleDto[] }>('/api/v1/automations/rules')
			return res.data ?? []
		} catch (err) {
			if (err instanceof MobileApiError && (err.status === 403 || err.status === 404)) {
				return []
			}
			throw err
		}
	}

	getChannelCanvas(channelId: string, kind?: 'doc' | 'whiteboard'): Promise<ChatChannelCanvasResponse> {
		return this.extrasApi().getChannelCanvas(channelId, kind)
	}

	ensureChannelCanvas(channelId: string, body?: EnsureChannelCanvasBody): Promise<ChatCanvasDto> {
		return this.extrasApi().ensureChannelCanvas(channelId, body)
	}

	appendDocPage(pageId: string, markdown: string): Promise<DocPageDetailDto> {
		return this.request<DocPageDetailDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/append`, {
			method: 'POST',
			headers: { 'idempotency-key': generateUuidV7() },
			body: JSON.stringify({ markdown })
		})
	}

	/**
	 * Upload a local device file (e.g. a recorded voice note) through the
	 * three-step files flow: init → raw bytes PUT → finalize.
	 */
	async uploadFile(args: {
		readonly uri: string
		readonly name: string
		readonly contentType: string
		readonly bytes?: Uint8Array | undefined
	}): Promise<FileDto> {
		let bytes: Uint8Array
		try {
			if (args.bytes) {
				bytes = args.bytes
			} else if (/^(file|content):/i.test(args.uri)) {
				const modName = 'expo-file-system'
				const fs = (await import(modName)) as {
					readonly File?: new (
						uri: string
					) => {
						readonly bytes?: () => Uint8Array | Promise<Uint8Array>
					}
				}
				const local = fs.File ? await Promise.resolve(new fs.File(args.uri).bytes?.()) : undefined
				if (!local) throw new Error('Unable to read local file')
				bytes = local
			} else {
				const res = await fetch(args.uri)
				bytes = new Uint8Array(await res.arrayBuffer())
			}
		} catch {
			throw new MobileApiError(0, 'file_read_failed', `Unable to read ${args.name}`)
		}
		const init = await this.request<{ file: FileDto; uploadUrl: string }>('/api/v1/files/uploads', {
			method: 'POST',
			body: JSON.stringify({
				filename: args.name,
				contentType: args.contentType || 'application/octet-stream',
				byteSize: bytes.byteLength
			})
		})
		const res = await this.http.request({
			url: init.uploadUrl,
			method: 'PUT',
			data: bytes,
			headers: {
				...this.authHeaders(),
				'content-type': args.contentType || 'application/octet-stream'
			}
		})
		if (res.status >= 300) {
			throw new MobileApiError(res.status, 'upload_failed', `Upload content failed (${res.status})`)
		}
		return this.request<FileDto>(`/api/v1/files/${encodeURIComponent(init.file.id)}/finalize`, {
			method: 'POST'
		})
	}

	async applyBoardOps(
		pageId: string,
		ops: readonly BoardOp[]
	): Promise<{ readonly appliedInDb: boolean; readonly cursor: number }> {
		const res = await this.request<{ data: { readonly appliedInDb: boolean; readonly cursor: number } }>(
			`/api/v1/docs/pages/${encodeURIComponent(pageId)}/board/ops`,
			{
				method: 'POST',
				body: JSON.stringify({ ops })
			}
		)
		return res.data
	}

	ensureChannelWhiteboard(channelId: string, title?: string): Promise<ChatCanvasDto> {
		return this.extrasApi().ensureChannelCanvas(channelId, {
			kind: 'whiteboard',
			...(title ? { title } : {})
		})
	}

	private notificationsApi() {
		return createSharedNotificationsApi((path, init) => this.request(path, init))
	}

	getNotificationPreferences(): Promise<NotificationPreferencesDto> {
		return this.notificationsApi().getNotificationPreferences()
	}

	updateNotificationPreferences(
		body: UpdateNotificationPreferencesBody
	): Promise<NotificationPreferencesDto> {
		return this.notificationsApi().updateNotificationPreferences(body)
	}

	listMobilePushTokens(): Promise<MobilePushTokenDto[]> {
		return this.notificationsApi().listMobilePushTokens()
	}

	registerMobilePushToken(args: {
		readonly token: string
		readonly platform: MobilePushPlatform
		readonly deviceId: string
		readonly deviceName?: string
	}): Promise<MobilePushTokenDto> {
		return this.notificationsApi().registerMobilePushToken(args)
	}

	revokeMobilePushToken(id: string): Promise<void> {
		return this.notificationsApi().revokeMobilePushToken(id)
	}

	markNotificationRead(id: string): Promise<unknown> {
		return this.notificationsApi().markNotificationRead(id)
	}

	/** Read-only workspace billing summary — checkout is strictly web-only. */
	async getBillingSummaryReadOnly(): Promise<BillingSummaryResponse | null> {
		try {
			return await this.request<BillingSummaryResponse>('/api/v1/billing/subscription')
		} catch (err) {
			if (err instanceof MobileApiError && (err.status === 404 || err.status === 403)) {
				return null
			}
			throw err
		}
	}

	/** Read-only Cloud AI credit summary (returns null on selfhost / unavailable). */
	async getAiCreditsReadOnly(): Promise<AiCreditsSummaryDto | null> {
		try {
			return await this.request<AiCreditsSummaryDto>('/api/v1/ai/credits')
		} catch (err) {
			if (err instanceof MobileApiError && (err.status === 404 || err.status === 403)) {
				return null
			}
			throw err
		}
	}

	private meetingsApi() {
		return createSharedMeetingsApi((path, init) => this.request(path, init))
	}

	listMeetings(): Promise<MeetingDto[]> {
		return this.meetingsApi().listMeetings()
	}

	getMeeting(id: string): Promise<MeetingDto> {
		return this.meetingsApi().getMeeting(id)
	}

	createMeeting(body: CreateMeetingBody): Promise<MeetingDto> {
		return this.meetingsApi().createMeeting(body)
	}

	joinMeeting(id: string): Promise<MeetingJoinTokenDto> {
		return this.meetingsApi().joinMeeting(id)
	}

	async leaveMeeting(id: string): Promise<void> {
		await this.meetingsApi().leaveMeeting(id)
	}

	endMeeting(id: string): Promise<{ readonly id: string; readonly status: string }> {
		return this.meetingsApi().endMeeting(id)
	}

	joinChannelHuddle(
		channelId: string,
		body?: { readonly audioOnly?: boolean | undefined }
	): Promise<ChatHuddleJoinDto> {
		return this.meetingsApi().startAndJoinChannelHuddle(channelId, {
			tier: body?.audioOnly === false ? 'video' : 'voice'
		})
	}

	listMeetingChat(id: string): Promise<MeetingChatMessageDto[]> {
		return this.meetingsApi().listMeetingChat(id)
	}

	postMeetingChat(
		id: string,
		bodyText: string,
		opts?: { readonly attachmentFileIds?: readonly string[] | undefined }
	): Promise<MeetingChatMessageDto> {
		return this.meetingsApi().postMeetingChat(id, bodyText, opts)
	}

	listMeetingBoards(id: string): Promise<MeetingBoardDto[]> {
		return this.meetingsApi().listMeetingBoards(id)
	}

	createMeetingBoard(id: string, body?: CreateMeetingBoardBody): Promise<MeetingBoardDto> {
		return this.meetingsApi().createMeetingBoard(id, body)
	}

	attachMeetingBoard(id: string, pageId: string): Promise<MeetingBoardDto> {
		return this.meetingsApi().attachMeetingBoard(id, pageId)
	}

	detachMeetingBoard(id: string, pageId: string): Promise<void> {
		return this.meetingsApi().detachMeetingBoard(id, pageId)
	}

	/** Read-only meetings & huddles quota/tier status — web checkout only (ADR-0024). */
	async getMeetingsQuotaReadOnly(): Promise<MeetingQuotaDto | null> {
		try {
			return await this.meetingsApi().getMeetingsQuota()
		} catch (err) {
			if (err instanceof MobileApiError && (err.status === 404 || err.status === 403)) return null
			throw err
		}
	}

	/**
	 * GDPR Art. 17 self-erasure (Apple Guideline 5.1.1(v) & Play Data Deletion).
	 * Requires typing the exact account email; caller must sign out & wipe local replica after.
	 */
	async eraseMyAccount(confirmEmail: string): Promise<EraseAccountResponse> {
		return this.request<EraseAccountResponse>('/api/v1/governance/erase-me', {
			method: 'POST',
			body: JSON.stringify({ confirmEmail })
		})
	}

	// ---------- Projects v2 ----------

	async listArchivedProjects(): Promise<ProjectDto[]> {
		const res = await this.request<{ data: ProjectDto[] }>('/api/v1/projects/archived')
		return res.data ?? []
	}

	async toggleProjectFavorite(projectId: string, favorite: boolean): Promise<void> {
		await this.request(`/api/v1/projects/${encodeURIComponent(projectId)}/favorite`, {
			method: favorite ? 'POST' : 'DELETE'
		})
	}

	async getProjectOverview(projectId: string): Promise<ProjectOverviewDto> {
		return this.request<ProjectOverviewDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/overview`)
	}

	async getProjectAccess(projectId: string): Promise<ProjectAccessDto> {
		return this.request<ProjectAccessDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/access`)
	}

	async listProjectPages(projectId: string): Promise<ProjectPageSummaryDto[]> {
		const res = await this.request<{ data: ProjectPageSummaryDto[] }>(
			`/api/v1/projects/${encodeURIComponent(projectId)}/pages`
		)
		return res.data ?? []
	}

	async linkProjectPage(projectId: string, pageId: string, pinned?: boolean): Promise<ProjectPageLinkDto> {
		return this.request<ProjectPageLinkDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/pages`, {
			method: 'POST',
			body: JSON.stringify({ pageId, ...(pinned !== undefined ? { pinned } : {}) })
		})
	}

	async unlinkProjectPage(projectId: string, pageId: string): Promise<void> {
		await this.request(
			`/api/v1/projects/${encodeURIComponent(projectId)}/pages/${encodeURIComponent(pageId)}`,
			{ method: 'DELETE' }
		)
	}

	async getProjectAnalytics(projectId: string, query?: ProjectAnalyticsQuery): Promise<ProjectAnalyticsDto> {
		const params = new URLSearchParams()
		if (query?.from) params.set('from', query.from)
		if (query?.to) params.set('to', query.to)
		if (query?.cycleId) params.set('cycleId', query.cycleId)
		const qs = params.toString()
		return this.request<ProjectAnalyticsDto>(
			`/api/v1/projects/${encodeURIComponent(projectId)}/analytics${qs ? `?${qs}` : ''}`
		)
	}

	// ---------- Cycles ----------

	async createCycle(body: CreateCycleBody): Promise<CycleDto> {
		return this.request<CycleDto>('/api/v1/cycles', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async updateCycle(cycleId: string, body: UpdateCycleBody): Promise<CycleDto> {
		return this.request<CycleDto>(`/api/v1/cycles/${encodeURIComponent(cycleId)}`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async getCycleCompletionPreview(
		cycleId: string,
		rolloverMode?: CycleAutoRolloverMode
	): Promise<CycleCompletionPreviewDto> {
		const qs = rolloverMode ? `?rolloverMode=${encodeURIComponent(rolloverMode)}` : ''
		return this.request<CycleCompletionPreviewDto>(
			`/api/v1/cycles/${encodeURIComponent(cycleId)}/completion-preview${qs}`
		)
	}

	async completeCycle(cycleId: string, body: CycleCompleteBody): Promise<CycleCompletionResultDto> {
		return this.request<CycleCompletionResultDto>(`/api/v1/cycles/${encodeURIComponent(cycleId)}/complete`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	// ---------- Modules ----------

	async listModules(
		projectId: string,
		archived: 'active' | 'archived' | 'all' = 'active'
	): Promise<ProjectModuleDto[]> {
		const res = await this.request<{ data: ProjectModuleDto[] }>(
			`/api/v1/projects/${encodeURIComponent(projectId)}/modules?archived=${archived}`
		)
		return res.data ?? []
	}

	async createModule(projectId: string, body: CreateProjectModuleBody): Promise<ProjectModuleDto> {
		return this.request<ProjectModuleDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/modules`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async getModuleDetail(projectId: string, moduleId: string): Promise<ProjectModuleDetailDto> {
		return this.request<ProjectModuleDetailDto>(
			`/api/v1/projects/${encodeURIComponent(projectId)}/modules/${encodeURIComponent(moduleId)}`
		)
	}

	async updateModule(
		projectId: string,
		moduleId: string,
		body: UpdateProjectModuleBody
	): Promise<ProjectModuleDto> {
		return this.request<ProjectModuleDto>(
			`/api/v1/projects/${encodeURIComponent(projectId)}/modules/${encodeURIComponent(moduleId)}`,
			{ method: 'PATCH', body: JSON.stringify(body) }
		)
	}

	async setTaskModules(
		taskId: string,
		body: { readonly moduleIds: readonly string[]; readonly version: number }
	): Promise<TaskModulesResultDto> {
		return this.request<TaskModulesResultDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/modules`, {
			method: 'PUT',
			body: JSON.stringify(body)
		})
	}

	// ---------- Tasks Recovery, Intake, Collaboration & Advanced ----------

	async listTrashedTasks(projectId?: string, cursor?: string): Promise<TaskTrashPage> {
		const params = new URLSearchParams()
		if (projectId) params.set('projectId', projectId)
		if (cursor) params.set('cursor', cursor)
		const qs = params.toString()
		return this.request<TaskTrashPage>(`/api/v1/tasks/trash${qs ? `?${qs}` : ''}`)
	}

	async restoreTask(taskId: string, version: number): Promise<RestoredTaskDto> {
		return this.request<RestoredTaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/restore`, {
			method: 'POST',
			body: JSON.stringify({ version })
		})
	}

	async listTaskComments(taskId: string): Promise<TaskCommentDto[]> {
		const data = await this.request<{ comments: TaskCommentDto[] }>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}`
		)
		return data.comments ?? []
	}

	async createTaskComment(
		taskId: string,
		bodyText: string,
		parentCommentId?: string | null
	): Promise<TaskCommentDto> {
		return this.request<TaskCommentDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/comments`, {
			method: 'POST',
			body: JSON.stringify({
				body: bodyText,
				bodyText,
				...(parentCommentId ? { parentCommentId } : {})
			})
		})
	}

	async updateTaskComment(
		taskId: string,
		commentId: string,
		body: UpdateTaskCommentBody
	): Promise<TaskCommentDto> {
		return this.request<TaskCommentDto>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}`,
			{ method: 'PATCH', body: JSON.stringify(body) }
		)
	}

	async deleteTaskComment(taskId: string, commentId: string): Promise<void> {
		await this.request(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}`,
			{ method: 'DELETE' }
		)
	}

	async addTaskCommentReaction(taskId: string, commentId: string, emoji: string): Promise<TaskCommentDto> {
		return this.request<TaskCommentDto>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}/reactions`,
			{ method: 'POST', body: JSON.stringify({ emoji }) }
		)
	}

	async removeTaskCommentReaction(taskId: string, commentId: string, emoji: string): Promise<TaskCommentDto> {
		return this.request<TaskCommentDto>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}/reactions/${encodeURIComponent(emoji)}`,
			{ method: 'DELETE' }
		)
	}

	async listTaskActivity(taskId: string, cursor?: string, limit?: number): Promise<TaskActivityPage> {
		const params = new URLSearchParams()
		if (cursor) params.set('cursor', cursor)
		if (limit) params.set('limit', String(limit))
		const qs = params.toString()
		return this.request<TaskActivityPage>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/activity${qs ? `?${qs}` : ''}`
		)
	}

	async listTaskAttachments(taskId: string): Promise<TaskAttachmentDto[]> {
		const res = await this.request<{ data: TaskAttachmentDto[] }>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/attachments`
		)
		return res.data ?? []
	}

	async listTaskLinks(taskId: string): Promise<TaskLinkDto[]> {
		const res = await this.request<{ data: TaskLinkDto[] }>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/links`
		)
		return res.data ?? []
	}

	async createTaskLink(taskId: string, body: CreateTaskLinkBody): Promise<TaskLinkDto> {
		return this.request<TaskLinkDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/links`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async deleteTaskLink(taskId: string, linkId: string): Promise<void> {
		await this.request(`/api/v1/tasks/${encodeURIComponent(taskId)}/links/${encodeURIComponent(linkId)}`, {
			method: 'DELETE'
		})
	}

	async listTaskPages(taskId: string): Promise<TaskPageSummaryDto[]> {
		const res = await this.request<{ data: TaskPageSummaryDto[] }>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/pages`
		)
		return res.data ?? []
	}

	async linkTaskPage(taskId: string, pageId: string): Promise<TaskPageSummaryDto> {
		return this.request<TaskPageSummaryDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/pages`, {
			method: 'POST',
			body: JSON.stringify({ pageId })
		})
	}

	async unlinkTaskPage(taskId: string, pageId: string): Promise<void> {
		await this.request(`/api/v1/tasks/${encodeURIComponent(taskId)}/pages/${encodeURIComponent(pageId)}`, {
			method: 'DELETE'
		})
	}

	async getTaskSubscription(taskId: string): Promise<TaskSubscriptionDto> {
		return this.request<TaskSubscriptionDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/subscription`)
	}

	async updateTaskSubscription(
		taskId: string,
		body: UpdateTaskSubscriptionBody
	): Promise<TaskSubscriptionDto> {
		return this.request<TaskSubscriptionDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/subscription`, {
			method: 'PUT',
			body: JSON.stringify(body)
		})
	}

	async duplicateTask(taskId: string, body: DuplicateTaskBody = {}): Promise<TaskDto> {
		return this.request<TaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/duplicate`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async previewTaskMove(taskId: string, body: MoveTaskPreviewBody): Promise<MoveTaskPreviewDto> {
		return this.request<MoveTaskPreviewDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/move-preview`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async listIntakeRequests(
		projectId: string | null,
		state: IntakeRequestState = 'pending'
	): Promise<IntakeRequestDto[]> {
		const path = projectId
			? `/api/v1/projects/${encodeURIComponent(projectId)}/intake?state=${state}`
			: `/api/v1/intake?state=${state}`
		return this.request<IntakeRequestDto[]>(path)
	}

	async submitIntakeRequest(
		projectId: string,
		body: SubmitIntakeRequestBody
	): Promise<SubmitIntakeRequestResponse> {
		return this.request<SubmitIntakeRequestResponse>(
			`/api/v1/projects/${encodeURIComponent(projectId)}/intake/requests`,
			{
				method: 'POST',
				body: JSON.stringify(body)
			}
		)
	}

	async setTaskAssignees(taskId: string, body: SetTaskAssigneesBody): Promise<TaskAssigneesResultDto> {
		return this.request<TaskAssigneesResultDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/assignees`, {
			method: 'PUT',
			body: JSON.stringify(body)
		})
	}

	async setTaskType(taskId: string, body: SetTaskTypeBody): Promise<TaskDto> {
		return this.request<TaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/type`, {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async listTaskWorklogs(taskId: string): Promise<TaskWorklogDto[]> {
		const res = await this.request<{ data: TaskWorklogDto[] }>(
			`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs`
		)
		return res.data ?? []
	}

	async createTaskWorklog(taskId: string, body: CreateTaskWorklogBody): Promise<TaskWorklogDto> {
		return this.request<TaskWorklogDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async startTaskTimer(taskId: string): Promise<TaskWorklogDto> {
		return this.request<TaskWorklogDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs/timer/start`, {
			method: 'POST',
			body: JSON.stringify({})
		})
	}

	async stopTaskTimer(taskId: string): Promise<TaskWorklogDto> {
		return this.request<TaskWorklogDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs/timer/stop`, {
			method: 'POST',
			body: JSON.stringify({})
		})
	}

	async createWhiteboard(body: CreateWhiteboardBody): Promise<DocPageDto> {
		return this.request<DocPageDto>('/api/v1/docs/whiteboards', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	}

	async getMyProfile(): Promise<UserProfileDto> {
		return this.request<UserProfileDto>('/api/v1/me/profile')
	}

	async updateMyProfile(body: UpdateMyProfileBody): Promise<UserProfileDto> {
		return this.request<UserProfileDto>('/api/v1/me/profile', {
			method: 'PATCH',
			body: JSON.stringify(body)
		})
	}

	async uploadMyAvatar(bytes: Uint8Array, contentType = 'application/octet-stream'): Promise<UserProfileDto> {
		const res = await this.http.request({
			url: '/api/v1/me/avatar',
			method: 'PUT',
			headers: {
				...this.authHeaders(),
				'content-type': contentType
			},
			data: bytes
		})
		if (res.status < 200 || res.status >= 300) {
			let code = 'http_error'
			let message = `Avatar upload failed (${res.status})`
			if (res.data && typeof res.data === 'object') {
				const errBody = res.data as { code?: string; title?: string; detail?: string }
				if (errBody.code) code = errBody.code
				if (errBody.detail || errBody.title) message = errBody.detail ?? errBody.title ?? message
			}
			throw new MobileApiError(res.status, code, message)
		}
		return res.data as UserProfileDto
	}

	async deleteMyAvatar(): Promise<UserProfileDto> {
		return this.request<UserProfileDto>('/api/v1/me/avatar', {
			method: 'DELETE'
		})
	}
}
