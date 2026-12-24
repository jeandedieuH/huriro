import type {
	AddChannelMemberBody,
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
	CreateChannelBody,
	CreateDmBody,
	CreatePollBody,
	CreateUserGroupBody,
	CreateWorkspaceEmojiBody,
	DocPageDetailDto,
	EnsureChannelCanvasBody,
	ForwardMessageBody,
	ListMessagesResponse,
	SendMessageBody,
	ToggleReactionBody,
	UpdateChannelBody,
	UpdateChannelMuteBody,
	UpdateChatSavedItemBody,
	UpdateChatSidebarSectionBody,
	UpdateMessageBody,
	UpdateUserStatusBody,
	UserGroupDto,
	UserWorkspaceProfileDto,
	VotePollBody,
	WorkspaceEmojiDto
} from '@huriro/contracts'

/** Shared transport signature used by both fetch-based web bridge and axios-based mobile client. */
export type ChatJsonRequester = <T>(path: string, init?: RequestInit) => Promise<T>

export type ChatDraftDeleted = {
	readonly deleted: true
	readonly channelId: string
	readonly threadParentId: string | null
}

export function isDeletedChatDraft(res: ChatDraftDto | ChatDraftDeleted): res is ChatDraftDeleted {
	return 'deleted' in res && res.deleted === true
}

/**
 * Shared REST client for Chat v1/v2 + channel canvas endpoints. Mirrors the
 * method names of the platform `TaskApiBridge` so both apps speak the exact
 * same wire surface (ADR-0037: metadata hints ride `chat_channel`; messages
 * ride the per-channel rev feed via `listChannelChanges`).
 */
export interface SharedChatApi {
	listChannels(): Promise<ChatChannelDto[]>
	getChannel(channelId: string): Promise<ChatChannelDto>
	createChannel(body: CreateChannelBody): Promise<ChatChannelDto>
	createOrGetDm(body: CreateDmBody): Promise<ChatChannelDto>
	updateChannel(channelId: string, body: UpdateChannelBody): Promise<ChatChannelDto>
	addChannelMember(channelId: string, body: AddChannelMemberBody): Promise<ChatChannelMemberDto>
	removeChannelMember(channelId: string, principalId: string): Promise<void>
	listMessages(
		channelId: string,
		opts?: { readonly beforeSeq?: number; readonly limit?: number }
	): Promise<ListMessagesResponse>
	listChannelChanges(channelId: string, sinceRev: number, limit?: number): Promise<ChannelChangesResponse>
	sendMessage(channelId: string, body: SendMessageBody): Promise<ChatMessageDto>
	updateMessage(messageId: string, body: UpdateMessageBody): Promise<ChatMessageDto>
	deleteMessage(messageId: string): Promise<ChatMessageDto>
	listThread(
		parentMessageId: string
	): Promise<{ readonly parent: ChatMessageDto; readonly replies: ChatMessageDto[] }>
	addReaction(messageId: string, emoji: string): Promise<ChatMessageDto>
	removeReaction(messageId: string, emoji: string): Promise<ChatMessageDto>
	markChannelRead(
		channelId: string,
		seq: number
	): Promise<{ readonly channelId: string; readonly lastReadSeq: number; readonly unreadCount: number }>
	updateChannelMute(
		channelId: string,
		muted: boolean,
		opts?: {
			readonly notifyLevel?: UpdateChannelMuteBody['notifyLevel']
			readonly mutedUntil?: string | null
		}
	): Promise<{
		readonly channelId: string
		readonly muted: boolean
		readonly notifyLevel: 'default' | 'all' | 'mentions' | 'none'
		readonly mutedUntil: string | null
	}>
	listThreads(): Promise<ChatThreadSummaryDto[]>
	listPinnedMessages(channelId: string): Promise<ChatPinnedMessageDto[]>
	pinMessage(messageId: string): Promise<unknown>
	unpinMessage(messageId: string): Promise<unknown>
	listChatDrafts(): Promise<ChatDraftDto[]>
	upsertChatDraft(channelId: string, body: ChatDraftBody): Promise<ChatDraftDto | ChatDraftDeleted>
	deleteChatDraft(draftId: string): Promise<void>
	listScheduledChatMessages(): Promise<ChatScheduledMessageDto[]>
	scheduleChatMessage(channelId: string, body: ChatScheduleMessageBody): Promise<ChatScheduledMessageDto>
	cancelScheduledChatMessage(
		id: string,
		version: number
	): Promise<{ readonly id: string; readonly status: string; readonly version: number }>
	listSavedChatItems(): Promise<ChatSavedItemDto[]>
	createSavedChatItem(body: ChatSavedItemBody): Promise<ChatSavedItemDto>
	updateSavedChatItem(id: string, body: UpdateChatSavedItemBody): Promise<ChatSavedItemDto>
	deleteSavedChatItem(id: string): Promise<void>
	listChatSidebarSections(): Promise<ChatSidebarSectionDto[]>
	createChatSidebarSection(body: ChatSidebarSectionBody): Promise<ChatSidebarSectionDto>
	updateChatSidebarSection(id: string, body: UpdateChatSidebarSectionBody): Promise<ChatSidebarSectionDto>
	deleteChatSidebarSection(id: string): Promise<void>
	addChatSidebarSectionItem(
		sectionId: string,
		body: { readonly channelId: string; readonly position?: string }
	): Promise<ChatSidebarSectionItemDto>
	removeChatSidebarSectionItem(sectionId: string, channelId: string): Promise<void>
	listChannelBookmarks(channelId: string): Promise<ChatChannelBookmarkDto[]>
	createChannelBookmark(channelId: string, body: ChatBookmarkBody): Promise<ChatChannelBookmarkDto>
	deleteChannelBookmark(id: string): Promise<void>
	getMyChatStatus(): Promise<UserWorkspaceProfileDto>
	updateMyChatStatus(body: UpdateUserStatusBody): Promise<UserWorkspaceProfileDto>
	listUserGroups(): Promise<UserGroupDto[]>
	createUserGroup(body: CreateUserGroupBody): Promise<UserGroupDto>
	setUserGroupMembers(
		groupId: string,
		memberIds: readonly string[]
	): Promise<{ readonly memberIds: readonly string[] }>
	listWorkspaceEmojis(): Promise<WorkspaceEmojiDto[]>
	createWorkspaceEmoji(body: CreateWorkspaceEmojiBody): Promise<WorkspaceEmojiDto>
	deleteWorkspaceEmoji(id: string): Promise<void>
	listChannelPolls(channelId: string): Promise<ChatPollDto[]>
	createChatPoll(channelId: string, body: CreatePollBody): Promise<ChatPollDto>
	getChatPoll(pollId: string): Promise<ChatPollDto>
	voteChatPoll(pollId: string, body: VotePollBody): Promise<unknown>
	closeChatPoll(
		pollId: string
	): Promise<{ readonly id: string; readonly status: string; readonly version: number }>
	forwardChatMessage(messageId: string, body: ForwardMessageBody): Promise<ChatMessageDto>
	getChannelCanvas(channelId: string, kind?: 'doc' | 'whiteboard'): Promise<ChatChannelCanvasResponse>
	ensureChannelCanvas(channelId: string, body?: EnsureChannelCanvasBody): Promise<ChatCanvasDto>
	appendDocPage(pageId: string, markdown: string): Promise<DocPageDetailDto>
	getActiveChannelHuddle(channelId: string): Promise<ChatHuddleSessionDto | null>
	startChatHuddle(channelId: string, tier?: 'voice' | 'video'): Promise<ChatHuddleSessionDto>
	joinChatHuddle(huddleId: string): Promise<ChatHuddleJoinDto>
	endChatHuddle(huddleId: string): Promise<{ readonly id: string; readonly status: string }>
}

export function createSharedChatApi(request: ChatJsonRequester): SharedChatApi {
	const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) })
	return {
		async listChannels() {
			const res = await request<{ data: ChatChannelDto[] }>('/api/v1/chat/channels')
			return res.data ?? []
		},
		getChannel(channelId) {
			return request<ChatChannelDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}`)
		},
		createChannel(body) {
			return request<ChatChannelDto>('/api/v1/chat/channels', { method: 'POST', ...json(body) })
		},
		createOrGetDm(body) {
			return request<ChatChannelDto>('/api/v1/chat/dms', { method: 'POST', ...json(body) })
		},
		updateChannel(channelId, body) {
			return request<ChatChannelDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}`, {
				method: 'PATCH',
				...json(body)
			})
		},
		addChannelMember(channelId, body) {
			return request<ChatChannelMemberDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/members`, {
				method: 'POST',
				...json(body)
			})
		},
		async removeChannelMember(channelId, principalId) {
			await request<unknown>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(principalId)}`,
				{ method: 'DELETE' }
			)
		},
		listMessages(channelId, opts) {
			const params = new URLSearchParams()
			params.set('limit', String(opts?.limit ?? 50))
			if (opts?.beforeSeq !== undefined) params.set('beforeSeq', String(opts.beforeSeq))
			return request<ListMessagesResponse>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/messages?${params.toString()}`
			)
		},
		listChannelChanges(channelId, sinceRev, limit) {
			const params = new URLSearchParams({ since: String(sinceRev) })
			if (limit !== undefined) params.set('limit', String(limit))
			return request<ChannelChangesResponse>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/changes?${params.toString()}`
			)
		},
		sendMessage(channelId, body) {
			return request<ChatMessageDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/messages`, {
				method: 'POST',
				...json(body)
			})
		},
		updateMessage(messageId, body) {
			return request<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}`, {
				method: 'PATCH',
				...json(body)
			})
		},
		deleteMessage(messageId) {
			return request<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}`, {
				method: 'DELETE'
			})
		},
		listThread(parentMessageId) {
			return request<{ readonly parent: ChatMessageDto; readonly replies: ChatMessageDto[] }>(
				`/api/v1/chat/messages/${encodeURIComponent(parentMessageId)}/thread`
			)
		},
		addReaction(messageId, emoji) {
			const body: ToggleReactionBody = { emoji }
			return request<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
				method: 'POST',
				...json(body)
			})
		},
		removeReaction(messageId, emoji) {
			return request<ChatMessageDto>(
				`/api/v1/chat/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}`,
				{ method: 'DELETE' }
			)
		},
		markChannelRead(channelId, seq) {
			return request<{
				readonly channelId: string
				readonly lastReadSeq: number
				readonly unreadCount: number
			}>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/read`, {
				method: 'POST',
				...json({ seq })
			})
		},
		updateChannelMute(channelId, muted, opts) {
			return request<{
				readonly channelId: string
				readonly muted: boolean
				readonly notifyLevel: 'default' | 'all' | 'mentions' | 'none'
				readonly mutedUntil: string | null
			}>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/mute`, {
				method: 'PATCH',
				...json({
					muted,
					...(opts?.notifyLevel !== undefined ? { notifyLevel: opts.notifyLevel } : {}),
					...(opts?.mutedUntil !== undefined ? { mutedUntil: opts.mutedUntil } : {})
				})
			})
		},
		async listThreads() {
			const res = await request<{ data: ChatThreadSummaryDto[] }>('/api/v1/chat/threads')
			return res.data ?? []
		},
		async listPinnedMessages(channelId) {
			const res = await request<{ data: ChatPinnedMessageDto[] }>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/pins`
			)
			return res.data ?? []
		},
		pinMessage(messageId) {
			return request(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/pin`, { method: 'POST' })
		},
		unpinMessage(messageId) {
			return request(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/pin`, { method: 'DELETE' })
		},
		async listChatDrafts() {
			const res = await request<{ data: ChatDraftDto[] }>('/api/v1/chat/drafts')
			return res.data ?? []
		},
		upsertChatDraft(channelId, body) {
			return request<ChatDraftDto | ChatDraftDeleted>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/draft`,
				{ method: 'PUT', ...json(body) }
			)
		},
		async deleteChatDraft(draftId) {
			await request<unknown>(`/api/v1/chat/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' })
		},
		async listScheduledChatMessages() {
			const res = await request<{ data: ChatScheduledMessageDto[] }>('/api/v1/chat/scheduled')
			return res.data ?? []
		},
		scheduleChatMessage(channelId, body) {
			return request<ChatScheduledMessageDto>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/scheduled`,
				{ method: 'POST', ...json(body) }
			)
		},
		cancelScheduledChatMessage(id, version) {
			return request<{ readonly id: string; readonly status: string; readonly version: number }>(
				`/api/v1/chat/scheduled/${encodeURIComponent(id)}/cancel`,
				{ method: 'POST', ...json({ version }) }
			)
		},
		async listSavedChatItems() {
			const res = await request<{ data: ChatSavedItemDto[] }>('/api/v1/chat/saved')
			return res.data ?? []
		},
		createSavedChatItem(body) {
			return request<ChatSavedItemDto>('/api/v1/chat/saved', { method: 'POST', ...json(body) })
		},
		updateSavedChatItem(id, body) {
			return request<ChatSavedItemDto>(`/api/v1/chat/saved/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				...json(body)
			})
		},
		async deleteSavedChatItem(id) {
			await request<unknown>(`/api/v1/chat/saved/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listChatSidebarSections() {
			const res = await request<{ data: ChatSidebarSectionDto[] }>('/api/v1/chat/sidebar/sections')
			return res.data ?? []
		},
		createChatSidebarSection(body) {
			return request<ChatSidebarSectionDto>('/api/v1/chat/sidebar/sections', {
				method: 'POST',
				...json(body)
			})
		},
		updateChatSidebarSection(id, body) {
			return request<ChatSidebarSectionDto>(`/api/v1/chat/sidebar/sections/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				...json(body)
			})
		},
		async deleteChatSidebarSection(id) {
			await request<unknown>(`/api/v1/chat/sidebar/sections/${encodeURIComponent(id)}`, {
				method: 'DELETE'
			})
		},
		addChatSidebarSectionItem(sectionId, body) {
			return request<ChatSidebarSectionItemDto>(
				`/api/v1/chat/sidebar/sections/${encodeURIComponent(sectionId)}/items`,
				{ method: 'POST', ...json(body) }
			)
		},
		async removeChatSidebarSectionItem(sectionId, channelId) {
			await request<unknown>(
				`/api/v1/chat/sidebar/sections/${encodeURIComponent(sectionId)}/items/${encodeURIComponent(channelId)}`,
				{ method: 'DELETE' }
			)
		},
		async listChannelBookmarks(channelId) {
			const res = await request<{ data: ChatChannelBookmarkDto[] }>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/bookmarks`
			)
			return res.data ?? []
		},
		createChannelBookmark(channelId, body) {
			return request<ChatChannelBookmarkDto>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/bookmarks`,
				{ method: 'POST', ...json(body) }
			)
		},
		async deleteChannelBookmark(id) {
			await request<unknown>(`/api/v1/chat/bookmarks/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		getMyChatStatus() {
			return request<UserWorkspaceProfileDto>('/api/v1/chat/me/status')
		},
		updateMyChatStatus(body) {
			return request<UserWorkspaceProfileDto>('/api/v1/chat/me/status', { method: 'PUT', ...json(body) })
		},
		async listUserGroups() {
			const res = await request<{ data: UserGroupDto[] }>('/api/v1/chat/user-groups')
			return res.data ?? []
		},
		createUserGroup(body) {
			return request<UserGroupDto>('/api/v1/chat/user-groups', { method: 'POST', ...json(body) })
		},
		setUserGroupMembers(groupId, memberIds) {
			return request<{ readonly memberIds: readonly string[] }>(
				`/api/v1/chat/user-groups/${encodeURIComponent(groupId)}/members`,
				{ method: 'PUT', ...json({ memberIds }) }
			)
		},
		async listWorkspaceEmojis() {
			const res = await request<{ data: WorkspaceEmojiDto[] }>('/api/v1/chat/emojis')
			return res.data ?? []
		},
		createWorkspaceEmoji(body) {
			return request<WorkspaceEmojiDto>('/api/v1/chat/emojis', { method: 'POST', ...json(body) })
		},
		async deleteWorkspaceEmoji(id) {
			await request<unknown>(`/api/v1/chat/emojis/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async listChannelPolls(channelId) {
			const res = await request<{ data: ChatPollDto[] }>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/polls`
			)
			return res.data ?? []
		},
		createChatPoll(channelId, body) {
			return request<ChatPollDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/polls`, {
				method: 'POST',
				...json(body)
			})
		},
		getChatPoll(pollId) {
			return request<ChatPollDto>(`/api/v1/chat/polls/${encodeURIComponent(pollId)}`)
		},
		async voteChatPoll(pollId, body) {
			return request<unknown>(`/api/v1/chat/polls/${encodeURIComponent(pollId)}/vote`, {
				method: 'POST',
				...json(body)
			})
		},
		closeChatPoll(pollId) {
			return request<{ readonly id: string; readonly status: string; readonly version: number }>(
				`/api/v1/chat/polls/${encodeURIComponent(pollId)}/close`,
				{ method: 'POST' }
			)
		},
		forwardChatMessage(messageId, body) {
			return request<ChatMessageDto>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/forward`, {
				method: 'POST',
				...json(body)
			})
		},
		getChannelCanvas(channelId, kind) {
			const suffix = kind ? `?kind=${encodeURIComponent(kind)}` : ''
			return request<ChatChannelCanvasResponse>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/canvas${suffix}`
			)
		},
		ensureChannelCanvas(channelId, body) {
			return request<ChatCanvasDto>(`/api/v1/chat/channels/${encodeURIComponent(channelId)}/canvas`, {
				method: 'POST',
				...json(body ?? {})
			})
		},
		appendDocPage(pageId, markdown) {
			return request<DocPageDetailDto>(`/api/v1/docs/${encodeURIComponent(pageId)}/append`, {
				method: 'POST',
				...json({ markdown })
			})
		},
		async getActiveChannelHuddle(channelId) {
			const res = await request<{ huddle: ChatHuddleSessionDto | null }>(
				`/api/v1/chat/channels/${encodeURIComponent(channelId)}/huddle`
			)
			return res.huddle ?? null
		},
		startChatHuddle(channelId, tier) {
			return request<ChatHuddleSessionDto>('/api/v1/chat/huddles', {
				method: 'POST',
				...json(tier ? { channelId, tier } : { channelId })
			})
		},
		joinChatHuddle(huddleId) {
			return request<ChatHuddleJoinDto>(`/api/v1/chat/huddles/${encodeURIComponent(huddleId)}/join`, {
				method: 'POST'
			})
		},
		endChatHuddle(huddleId) {
			return request<{ readonly id: string; readonly status: string }>(
				`/api/v1/chat/huddles/${encodeURIComponent(huddleId)}/end`,
				{ method: 'POST' }
			)
		}
	}
}
