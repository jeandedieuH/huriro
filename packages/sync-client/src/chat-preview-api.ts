import type {
	AddChannelMemberBody,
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
	UpdateChannelBody,
	UpdateChatSavedItemBody,
	UpdateChatSidebarSectionBody,
	UpdateMessageBody,
	UpdateUserStatusBody,
	UserGroupDto,
	UserWorkspaceProfileDto,
	WorkspaceEmojiDto
} from '@huriro/contracts'
import type { ChatDraftDeleted, SharedChatApi } from './chat-api'
import { sortChatMessages } from './chat-state'
import { generateUuidV7 } from './outbox'
import { MOBILE_PREVIEW_TEAMMATE_ID, MOBILE_PREVIEW_USER_ID, MOBILE_PREVIEW_WS_ID } from './preview-snapshot'

export const PREVIEW_CHAT_GENERAL_CHANNEL_ID = '0190a0b1-0000-7000-8000-000000000501'

export interface PreviewChatApiOptions {
	readonly workspaceId?: string | undefined
	readonly currentUserId?: string | undefined
	readonly currentDisplayName?: string | undefined
}

/**
 * In-memory preview implementation of {@link SharedChatApi}. Lets the mobile
 * chat surfaces run against the exact same ChatSession code paths as live
 * workspaces instead of hard-coded preview channels inside screens.
 */
export function createPreviewChatApi(opts?: PreviewChatApiOptions): SharedChatApi {
	const workspaceId = opts?.workspaceId ?? MOBILE_PREVIEW_WS_ID
	const currentUserId = opts?.currentUserId ?? MOBILE_PREVIEW_USER_ID
	const currentDisplayName = opts?.currentDisplayName ?? 'Owner'
	const teammateId = MOBILE_PREVIEW_TEAMMATE_ID
	const teammateName = 'Amina Uwase'
	const now = () => new Date().toISOString()

	const members: ChatChannelMemberDto[] = [
		{
			channelId: PREVIEW_CHAT_GENERAL_CHANNEL_ID,
			principalType: 'user',
			principalId: currentUserId,
			role: 'admin',
			displayName: currentDisplayName,
			joinedAt: now()
		},
		{
			channelId: PREVIEW_CHAT_GENERAL_CHANNEL_ID,
			principalType: 'user',
			principalId: teammateId,
			role: 'member',
			displayName: teammateName,
			joinedAt: now()
		}
	]

	let channels: ChatChannelDto[] = [
		{
			id: PREVIEW_CHAT_GENERAL_CHANNEL_ID,
			workspaceId,
			kind: 'public',
			name: 'general',
			topic: 'General workspace updates',
			lastMsgSeq: 2,
			lastRev: 3,
			createdBy: currentUserId,
			archivedAt: null,
			createdAt: now(),
			updatedAt: now(),
			version: 1,
			unreadCount: 0,
			hasUnread: false,
			mentionCount: 0,
			muted: false,
			notifyLevel: 'default',
			mutedUntil: null,
			lastReadSeq: 2,
			isMember: true,
			memberCount: members.length,
			members
		}
	]

	const seedA = now()
	const seedMessages: ChatMessageDto[] = [
		makeMessage({
			channelSeq: 1,
			rev: 1,
			authorId: teammateId,
			authorDisplayName: teammateName,
			bodyText: 'Welcome to #general — try reactions, threads, polls, or a voice note.',
			createdAt: seedA
		}),
		makeMessage({
			channelSeq: 2,
			rev: 2,
			authorId: currentUserId,
			authorDisplayName: currentDisplayName,
			bodyText: 'Synced drafts, pins, bookmarks, and huddles all work in preview too.',
			createdAt: seedA
		})
	]

	function makeMessage(input: {
		readonly channelId?: string
		readonly channelSeq?: number | null
		readonly threadSeq?: number | null
		readonly rev?: number
		readonly authorId?: string
		readonly authorDisplayName?: string
		readonly threadParentId?: string | null
		readonly broadcastToChannel?: boolean
		readonly replyToMessageId?: string | null
		readonly messageKind?: ChatMessageDto['messageKind']
		readonly metadata?: unknown
		readonly body?: unknown
		readonly bodyText: string
		readonly createdAt?: string
		readonly replyCount?: number
		readonly attachments?: ChatMessageDto['attachments']
	}): ChatMessageDto {
		const iso = input.createdAt ?? now()
		return {
			id: generateUuidV7(),
			workspaceId,
			channelId: input.channelId ?? PREVIEW_CHAT_GENERAL_CHANNEL_ID,
			channelSeq: input.channelSeq ?? null,
			threadSeq: input.threadSeq ?? null,
			rev: input.rev ?? 1,
			authorType: 'user',
			authorId: input.authorId ?? currentUserId,
			authorDisplayName: input.authorDisplayName ?? currentDisplayName,
			threadParentId: input.threadParentId ?? null,
			broadcastToChannel: input.broadcastToChannel ?? false,
			replyToMessageId: input.replyToMessageId ?? null,
			messageKind: input.messageKind ?? 'text',
			metadata: input.metadata ?? null,
			replyCount: input.replyCount ?? 0,
			lastReplyAt: null,
			clientId: null,
			body: input.body ?? input.bodyText,
			bodyText: input.bodyText,
			reactions: [],
			attachments: input.attachments ?? [],
			linkPreviews: [],
			richLinks: [],
			editedAt: null,
			deletedAt: null,
			createdAt: iso,
			updatedAt: iso,
			version: 1
		}
	}

	let messages: ChatMessageDto[] = seedMessages
	let drafts: ChatDraftDto[] = []
	let scheduled: ChatScheduledMessageDto[] = []
	let saved: ChatSavedItemDto[] = []
	let userGroups: UserGroupDto[] = []
	let workspaceEmojis: WorkspaceEmojiDto[] = []
	let sidebarSections: ChatSidebarSectionDto[] = []
	const pinsByChannel = new Map<string, ChatPinnedMessageDto[]>()
	const bookmarksByChannel = new Map<string, ChatChannelBookmarkDto[]>()
	const pollsByChannel = new Map<string, ChatPollDto[]>()
	const activeHuddleByChannel = new Map<string, ChatHuddleSessionDto | null>()
	const canvasByChannel = new Map<string, ChatCanvasDto>()
	let myStatus: UserWorkspaceProfileDto = {
		statusEmoji: null,
		statusText: '',
		statusExpiresAt: null,
		dndUntil: null,
		workingHours: {},
		lastSeenAt: now(),
		updatedAt: now()
	}

	function requireChannel(channelId: string): ChatChannelDto {
		const channel = channels.find((c) => c.id === channelId)
		if (!channel) throw new Error('Channel not found')
		return channel
	}

	function patchChannel(
		channelId: string,
		patch: (channel: ChatChannelDto) => ChatChannelDto
	): ChatChannelDto {
		const next = patch(requireChannel(channelId))
		channels = channels.map((c) => (c.id === channelId ? next : c))
		return next
	}

	function bumpChannel(channelId: string, opts: { readonly allocateSeq: boolean }): number {
		const channel = requireChannel(channelId)
		const nextRev = channel.lastRev + 1
		patchChannel(channelId, (c) => ({
			...c,
			lastRev: nextRev,
			lastMsgSeq: opts.allocateSeq ? c.lastMsgSeq + 1 : c.lastMsgSeq,
			updatedAt: now()
		}))
		return nextRev
	}

	function addMemberRow(channelId: string, principalId: string): ChatChannelMemberDto {
		const existing = members.find((m) => m.channelId === channelId && m.principalId === principalId)
		if (existing) return existing
		const member: ChatChannelMemberDto = {
			channelId,
			principalType: 'user',
			principalId,
			role: 'member',
			displayName:
				principalId === teammateId
					? teammateName
					: principalId === currentUserId
						? currentDisplayName
						: 'Workspace member',
			joinedAt: now()
		}
		members.push(member)
		return member
	}

	function membersFor(channelId: string): ChatChannelMemberDto[] {
		return members.filter((m) => m.channelId === channelId)
	}

	function listTopLevel(channelId: string): ChatMessageDto[] {
		return sortChatMessages(
			messages.filter((m) => m.channelId === channelId && (m.threadParentId === null || m.broadcastToChannel))
		)
	}

	function findMessage(messageId: string): ChatMessageDto {
		const msg = messages.find((m) => m.id === messageId)
		if (!msg) throw new Error('Message not found')
		return msg
	}

	function updateMessageEverywhere(updated: ChatMessageDto): ChatMessageDto {
		messages = messages.map((m) => (m.id === updated.id ? updated : m))
		return updated
	}

	function updatePoll(poll: ChatPollDto): void {
		const list = pollsByChannel.get(poll.channelId) ?? []
		pollsByChannel.set(
			poll.channelId,
			list.some((p) => p.id === poll.id) ? list.map((p) => (p.id === poll.id ? poll : p)) : [...list, poll]
		)
	}

	function computePoll(poll: ChatPollDto): ChatPollDto {
		const voters = poll.voters ?? []
		const counts: Record<string, number> = {}
		for (const option of poll.options) counts[option.id] = 0
		for (const vote of voters) {
			for (const optionId of vote.optionIds) counts[optionId] = (counts[optionId] ?? 0) + 1
		}
		return { ...poll, counts, totalVotes: voters.length }
	}

	const api: SharedChatApi = {
		async listChannels() {
			return channels.map((c) => ({
				...c,
				members: membersFor(c.id),
				memberCount: membersFor(c.id).length
			}))
		},
		async getChannel(channelId) {
			const channel = requireChannel(channelId)
			return { ...channel, members: membersFor(channelId), memberCount: membersFor(channelId).length }
		},
		async createChannel(body: CreateChannelBody) {
			const id = generateUuidV7()
			const iso = now()
			const channel: ChatChannelDto = {
				id,
				workspaceId,
				kind: body.kind ?? 'public',
				name: body.name,
				topic: body.topic ?? '',
				lastMsgSeq: 0,
				lastRev: 0,
				createdBy: currentUserId,
				archivedAt: null,
				createdAt: iso,
				updatedAt: iso,
				version: 1,
				unreadCount: 0,
				hasUnread: false,
				mentionCount: 0,
				muted: false,
				notifyLevel: 'default',
				mutedUntil: null,
				lastReadSeq: 0,
				isMember: true,
				memberCount: 1,
				members: []
			}
			addMemberRow(id, currentUserId)
			for (const memberId of body.memberIds ?? []) addMemberRow(id, memberId)
			channel.members = membersFor(id)
			channel.memberCount = channel.members.length
			channels = [...channels, channel]
			return channel
		},
		async createOrGetDm(body: CreateDmBody) {
			const participantIds = [...new Set([currentUserId, ...body.memberIds])].sort()
			const existing = channels.find(
				(c) =>
					c.kind === 'dm' &&
					membersFor(c.id)
						.map((m) => m.principalId)
						.sort()
						.join(',') === participantIds.join(',')
			)
			if (existing) {
				return { ...existing, members: membersFor(existing.id), memberCount: membersFor(existing.id).length }
			}
			const id = generateUuidV7()
			const iso = now()
			const dmMembers = participantIds.map((pid) => addMemberRow(id, pid))
			const channel: ChatChannelDto = {
				id,
				workspaceId,
				kind: 'dm',
				name: null,
				topic: '',
				lastMsgSeq: 0,
				lastRev: 0,
				createdBy: currentUserId,
				archivedAt: null,
				createdAt: iso,
				updatedAt: iso,
				version: 1,
				unreadCount: 0,
				hasUnread: false,
				mentionCount: 0,
				muted: false,
				notifyLevel: 'default',
				mutedUntil: null,
				lastReadSeq: 0,
				isMember: true,
				memberCount: dmMembers.length,
				members: dmMembers
			}
			channels = [...channels, channel]
			return channel
		},
		async updateChannel(channelId: string, body: UpdateChannelBody) {
			return patchChannel(channelId, (c) => ({
				...c,
				...(body.name !== undefined ? { name: body.name } : {}),
				...(body.topic !== undefined ? { topic: body.topic } : {}),
				...(body.archived !== undefined ? { archivedAt: body.archived ? now() : null } : {}),
				version: c.version + 1,
				updatedAt: now()
			}))
		},
		async addChannelMember(channelId: string, body: AddChannelMemberBody) {
			const member = addMemberRow(channelId, body.principalId)
			patchChannel(channelId, (c) => ({
				...c,
				memberCount: membersFor(channelId).length,
				members: membersFor(channelId),
				version: c.version + 1,
				updatedAt: now()
			}))
			return member
		},
		async removeChannelMember(channelId: string, principalId: string) {
			const idx = members.findIndex((m) => m.channelId === channelId && m.principalId === principalId)
			if (idx >= 0) members.splice(idx, 1)
			patchChannel(channelId, (c) => ({
				...c,
				memberCount: membersFor(channelId).length,
				members: membersFor(channelId),
				version: c.version + 1,
				updatedAt: now()
			}))
		},
		async listMessages(channelId: string, opts): Promise<ListMessagesResponse> {
			const channel = requireChannel(channelId)
			const limit = opts?.limit ?? 50
			const all = listTopLevel(channelId)
			const before = opts?.beforeSeq
			const filtered = before !== undefined ? all.filter((m) => (m.channelSeq ?? 0) < before) : all
			const hasMore = filtered.length > limit
			const page = hasMore ? filtered.slice(filtered.length - limit) : filtered
			return {
				data: page,
				nextBeforeSeq: hasMore ? (page[0]?.channelSeq ?? null) : null,
				hasMore,
				lastMsgSeq: channel.lastMsgSeq,
				lastRev: channel.lastRev
			}
		},
		async listChannelChanges(channelId: string, sinceRev: number) {
			const channel = requireChannel(channelId)
			const changes = messages
				.filter((m) => m.channelId === channelId && m.rev > sinceRev)
				.sort((a, b) => a.rev - b.rev)
			return {
				changes,
				nextRev: Math.max(
					channel.lastRev,
					changes.reduce((max, m) => Math.max(max, m.rev), sinceRev)
				),
				lastMsgSeq: channel.lastMsgSeq,
				hasMore: false
			}
		},
		async sendMessage(channelId: string, body: SendMessageBody) {
			requireChannel(channelId)
			const isTopLevel = !body.threadParentId
			const broadcast = body.broadcastToChannel === true && !isTopLevel
			const rev = bumpChannel(channelId, { allocateSeq: isTopLevel || broadcast })
			const updatedChannel = requireChannel(channelId)
			let threadSeq: number | null = null
			let parent: ChatMessageDto | undefined
			if (body.threadParentId) {
				parent = findMessage(body.threadParentId)
				if (parent.threadParentId !== null) throw new Error('Nested replies are not allowed')
				threadSeq =
					messages
						.filter((m) => m.threadParentId === body.threadParentId)
						.reduce((max, m) => Math.max(max, m.threadSeq ?? 0), 0) + 1
			}
			const msg = makeMessage({
				channelId,
				channelSeq: isTopLevel || broadcast ? updatedChannel.lastMsgSeq : null,
				threadSeq,
				rev,
				threadParentId: body.threadParentId ?? null,
				broadcastToChannel: broadcast,
				replyToMessageId: body.replyToMessageId ?? null,
				body: body.body ?? body.bodyText,
				bodyText: body.bodyText,
				metadata: body.replyToMessageId ? { quoteOf: body.replyToMessageId } : null,
				attachments: (body.attachmentFileIds ?? []).map((fileId) => ({
					fileId,
					filename: 'Attachment',
					contentType: 'application/octet-stream',
					byteSize: 0,
					scanStatus: 'clean' as const,
					downloadUrl: `/api/v1/files/${fileId}/download`
				}))
			})
			messages = [...messages, msg]
			if (parent && body.threadParentId) {
				const parentId = body.threadParentId
				const updatedParent: ChatMessageDto = {
					...findMessage(parentId),
					replyCount: findMessage(parentId).replyCount + 1,
					lastReplyAt: msg.createdAt
				}
				updateMessageEverywhere(updatedParent)
			}
			if (isTopLevel) {
				patchChannel(channelId, (c) => ({
					...c,
					lastReadSeq: Math.max(c.lastReadSeq, updatedChannel.lastMsgSeq),
					unreadCount: 0,
					hasUnread: false
				}))
			}
			return msg
		},
		async updateMessage(messageId: string, body: UpdateMessageBody) {
			const existing = findMessage(messageId)
			const rev = bumpChannel(existing.channelId, { allocateSeq: false })
			const updated: ChatMessageDto = {
				...existing,
				body: body.body ?? body.bodyText,
				bodyText: body.bodyText,
				editedAt: now(),
				updatedAt: now(),
				rev,
				version: existing.version + 1
			}
			return updateMessageEverywhere(updated)
		},
		async deleteMessage(messageId: string) {
			const existing = findMessage(messageId)
			const rev = bumpChannel(existing.channelId, { allocateSeq: false })
			const updated: ChatMessageDto = {
				...existing,
				deletedAt: now(),
				updatedAt: now(),
				rev,
				version: existing.version + 1
			}
			return updateMessageEverywhere(updated)
		},
		async listThread(parentMessageId: string) {
			const parent = findMessage(parentMessageId)
			const replies = messages
				.filter((m) => m.threadParentId === parentMessageId)
				.sort((a, b) => (a.threadSeq ?? 0) - (b.threadSeq ?? 0))
			return { parent, replies }
		},
		async addReaction(messageId: string, emoji: string) {
			const existing = findMessage(messageId)
			const reaction = existing.reactions.find((r) => r.emoji === emoji)
			const reactions = reaction
				? existing.reactions.map((r) =>
						r.emoji === emoji && !r.reactedByMe
							? {
									...r,
									count: r.count + 1,
									reactedByMe: true,
									userIds: [...r.userIds, currentUserId]
								}
							: r
					)
				: [...existing.reactions, { emoji, count: 1, reactedByMe: true, userIds: [currentUserId] }]
			const rev = bumpChannel(existing.channelId, { allocateSeq: false })
			return updateMessageEverywhere({ ...existing, reactions, rev, updatedAt: now() })
		},
		async removeReaction(messageId: string, emoji: string) {
			const existing = findMessage(messageId)
			const reaction = existing.reactions.find((r) => r.emoji === emoji)
			const reactions = !reaction?.reactedByMe
				? existing.reactions
				: reaction.count <= 1
					? existing.reactions.filter((r) => r.emoji !== emoji)
					: existing.reactions.map((r) =>
							r.emoji === emoji
								? {
										...r,
										count: r.count - 1,
										reactedByMe: false,
										userIds: r.userIds.filter((id) => id !== currentUserId)
									}
								: r
						)
			const rev = bumpChannel(existing.channelId, { allocateSeq: false })
			return updateMessageEverywhere({ ...existing, reactions, rev, updatedAt: now() })
		},
		async markChannelRead(channelId: string, seq: number) {
			const channel = requireChannel(channelId)
			const target = Math.min(seq, channel.lastMsgSeq)
			const lastReadSeq = Math.max(channel.lastReadSeq, target)
			const unreadCount = Math.max(0, channel.lastMsgSeq - lastReadSeq)
			patchChannel(channelId, (c) => ({
				...c,
				lastReadSeq,
				unreadCount,
				hasUnread: unreadCount > 0,
				mentionCount: unreadCount === 0 ? 0 : c.mentionCount
			}))
			return { channelId, lastReadSeq, unreadCount }
		},
		async updateChannelMute(channelId, muted, opts) {
			const notifyLevel = opts?.notifyLevel ?? (muted ? 'none' : 'default')
			const mutedUntil = opts?.mutedUntil ?? null
			patchChannel(channelId, (c) => ({
				...c,
				muted,
				notifyLevel,
				mutedUntil,
				version: c.version + 1
			}))
			return { channelId, muted, notifyLevel, mutedUntil }
		},
		async listThreads(): Promise<ChatThreadSummaryDto[]> {
			const parents = messages.filter(
				(m) => m.threadParentId === null && messages.some((r) => r.threadParentId === m.id)
			)
			return parents.map((parent) => {
				const channel = requireChannel(parent.channelId)
				const replies = messages
					.filter((r) => r.threadParentId === parent.id)
					.sort((a, b) => (a.threadSeq ?? 0) - (b.threadSeq ?? 0))
				return {
					parentMessage: parent,
					channelId: parent.channelId,
					channelName: channel.name,
					channelKind: channel.kind,
					lastReadThreadSeq: replies.reduce((max, r) => Math.max(max, r.threadSeq ?? 0), 0),
					unreadReplyCount: 0,
					latestReplies: replies.slice(-3)
				}
			})
		},
		async listPinnedMessages(channelId: string) {
			return pinsByChannel.get(channelId) ?? []
		},
		async pinMessage(messageId: string) {
			const msg = findMessage(messageId)
			const list = pinsByChannel.get(msg.channelId) ?? []
			if (!list.some((p) => p.messageId === messageId)) {
				const pin: ChatPinnedMessageDto = {
					messageId,
					pinnedBy: currentUserId,
					position: String(list.length + 1),
					createdAt: now(),
					bodyText: msg.bodyText,
					authorId: msg.authorId,
					messageCreatedAt: msg.createdAt
				}
				pinsByChannel.set(msg.channelId, [...list, pin])
			}
			return { pinned: true }
		},
		async unpinMessage(messageId: string) {
			const msg = findMessage(messageId)
			pinsByChannel.set(
				msg.channelId,
				(pinsByChannel.get(msg.channelId) ?? []).filter((p) => p.messageId !== messageId)
			)
			return { pinned: false }
		},
		async listChatDrafts() {
			return drafts
		},
		async upsertChatDraft(channelId: string, body: ChatDraftBody) {
			const targetThread = body.threadParentId ?? null
			const filtered = drafts.filter(
				(d) => !(d.channelId === channelId && (d.threadParentId ?? null) === targetThread)
			)
			if (!body.bodyText) {
				drafts = filtered
				const deleted: ChatDraftDeleted = { deleted: true, channelId, threadParentId: targetThread }
				return deleted
			}
			const existing = drafts.find(
				(d) => d.channelId === channelId && (d.threadParentId ?? null) === targetThread
			)
			const next: ChatDraftDto = {
				id: existing?.id ?? generateUuidV7(),
				channelId,
				threadParentId: targetThread,
				body: body.body ?? body.bodyText,
				bodyText: body.bodyText,
				attachmentFileIds: body.attachmentFileIds ?? existing?.attachmentFileIds ?? [],
				createdAt: existing?.createdAt ?? now(),
				updatedAt: now()
			}
			drafts = [next, ...filtered]
			return next
		},
		async deleteChatDraft(draftId: string) {
			drafts = drafts.filter((d) => d.id !== draftId)
		},
		async listScheduledChatMessages() {
			return scheduled
		},
		async scheduleChatMessage(channelId: string, body: ChatScheduleMessageBody) {
			const item: ChatScheduledMessageDto = {
				id: generateUuidV7(),
				channelId,
				threadParentId: body.threadParentId ?? null,
				bodyText: body.bodyText,
				attachmentFileIds: body.attachmentFileIds ?? [],
				scheduledFor: body.scheduledFor,
				status: 'scheduled',
				version: 1,
				createdAt: now()
			}
			scheduled = [...scheduled, item]
			return item
		},
		async cancelScheduledChatMessage(id: string, version: number) {
			const nextVersion = version + 1
			scheduled = scheduled.map((s) =>
				s.id === id ? { ...s, status: 'cancelled', version: nextVersion } : s
			)
			return { id, status: 'cancelled', version: nextVersion }
		},
		async listSavedChatItems() {
			return saved
		},
		async createSavedChatItem(body: ChatSavedItemBody) {
			const message = body.messageId ? messages.find((m) => m.id === body.messageId) : undefined
			const created: ChatSavedItemDto = {
				id: generateUuidV7(),
				messageId: body.messageId ?? null,
				customText: body.customText ?? null,
				note: body.note ?? null,
				status: 'saved',
				remindAt: body.remindAt ?? null,
				completedAt: null,
				version: 1,
				createdAt: now(),
				updatedAt: now(),
				channelId: message?.channelId ?? null,
				messageText: message?.bodyText ?? null
			}
			saved = [created, ...saved]
			return created
		},
		async updateSavedChatItem(id: string, body: UpdateChatSavedItemBody) {
			const existing = saved.find((s) => s.id === id)
			if (!existing) throw new Error('Saved item not found')
			const updated: ChatSavedItemDto = {
				...existing,
				...(body.status !== undefined ? { status: body.status } : {}),
				...(body.note !== undefined ? { note: body.note } : {}),
				...(body.remindAt !== undefined ? { remindAt: body.remindAt } : {}),
				completedAt: body.status === 'completed' ? now() : existing.completedAt,
				version: existing.version + 1,
				updatedAt: now()
			}
			saved = saved.map((s) => (s.id === id ? updated : s))
			return updated
		},
		async deleteSavedChatItem(id: string) {
			saved = saved.filter((s) => s.id !== id)
		},
		async listChatSidebarSections() {
			return sidebarSections
		},
		async createChatSidebarSection(body: ChatSidebarSectionBody) {
			const section: ChatSidebarSectionDto = {
				id: generateUuidV7(),
				name: body.name,
				position: body.position ?? String(sidebarSections.length + 1),
				collapsed: body.collapsed ?? false,
				unreadOnly: body.unreadOnly ?? false,
				version: 1,
				createdAt: now(),
				items: []
			}
			sidebarSections = [...sidebarSections, section]
			return section
		},
		async updateChatSidebarSection(id: string, body: UpdateChatSidebarSectionBody) {
			const existing = sidebarSections.find((s) => s.id === id)
			if (!existing) throw new Error('Section not found')
			const updated: ChatSidebarSectionDto = {
				...existing,
				...(body.name !== undefined ? { name: body.name } : {}),
				...(body.position !== undefined ? { position: body.position } : {}),
				...(body.collapsed !== undefined ? { collapsed: body.collapsed } : {}),
				...(body.unreadOnly !== undefined ? { unreadOnly: body.unreadOnly } : {}),
				version: existing.version + 1
			}
			sidebarSections = sidebarSections.map((s) => (s.id === id ? updated : s))
			return updated
		},
		async deleteChatSidebarSection(id: string) {
			sidebarSections = sidebarSections.filter((s) => s.id !== id)
		},
		async addChatSidebarSectionItem(sectionId: string, body) {
			const item: ChatSidebarSectionItemDto = { channelId: body.channelId, position: body.position ?? '1' }
			sidebarSections = sidebarSections.map((s) =>
				s.id === sectionId
					? { ...s, items: [...(s.items ?? []).filter((i) => i.channelId !== item.channelId), item] }
					: s
			)
			return item
		},
		async removeChatSidebarSectionItem(sectionId: string, channelId: string) {
			sidebarSections = sidebarSections.map((s) =>
				s.id === sectionId ? { ...s, items: (s.items ?? []).filter((i) => i.channelId !== channelId) } : s
			)
		},
		async listChannelBookmarks(channelId: string) {
			return bookmarksByChannel.get(channelId) ?? []
		},
		async createChannelBookmark(channelId: string, body: ChatBookmarkBody) {
			const list = bookmarksByChannel.get(channelId) ?? []
			const created: ChatChannelBookmarkDto = {
				id: generateUuidV7(),
				targetType: body.targetType,
				targetId: body.targetId ?? null,
				title: body.title,
				url: body.url ?? null,
				icon: body.icon ?? null,
				folder: body.folder ?? null,
				position: body.position ?? String(list.length + 1),
				createdBy: currentUserId,
				version: 1,
				createdAt: now()
			}
			bookmarksByChannel.set(channelId, [...list, created])
			return created
		},
		async deleteChannelBookmark(id: string) {
			for (const [channelId, list] of bookmarksByChannel.entries()) {
				bookmarksByChannel.set(
					channelId,
					list.filter((b) => b.id !== id)
				)
			}
		},
		async getMyChatStatus() {
			return myStatus
		},
		async updateMyChatStatus(body: UpdateUserStatusBody) {
			myStatus = {
				...myStatus,
				statusEmoji: body.statusEmoji ?? myStatus.statusEmoji,
				statusText: body.statusText ?? myStatus.statusText,
				statusExpiresAt: body.statusExpiresAt ?? myStatus.statusExpiresAt,
				dndUntil: body.dndUntil ?? myStatus.dndUntil,
				workingHours: (body.workingHours as Record<string, unknown> | undefined) ?? myStatus.workingHours,
				updatedAt: now()
			}
			return myStatus
		},
		async listUserGroups() {
			return userGroups
		},
		async createUserGroup(body: CreateUserGroupBody) {
			const created: UserGroupDto = {
				id: generateUuidV7(),
				handle: body.handle,
				name: body.name,
				description: body.description ?? null,
				autoJoinChannelIds: body.autoJoinChannelIds ?? [],
				memberIds: body.memberIds ?? [],
				version: 1,
				createdAt: now(),
				updatedAt: now()
			}
			userGroups = [...userGroups, created]
			return created
		},
		async setUserGroupMembers(groupId: string, memberIds: readonly string[]) {
			userGroups = userGroups.map((g) =>
				g.id === groupId ? { ...g, memberIds: [...memberIds], version: g.version + 1 } : g
			)
			return { memberIds }
		},
		async listWorkspaceEmojis() {
			return workspaceEmojis
		},
		async createWorkspaceEmoji(body: CreateWorkspaceEmojiBody) {
			const created: WorkspaceEmojiDto = {
				id: generateUuidV7(),
				shortcode: body.shortcode,
				fileId: body.fileId,
				createdBy: currentUserId,
				createdAt: now()
			}
			workspaceEmojis = [...workspaceEmojis, created]
			return created
		},
		async deleteWorkspaceEmoji(id: string) {
			workspaceEmojis = workspaceEmojis.filter((e) => e.id !== id)
		},
		async listChannelPolls(channelId: string) {
			return (pollsByChannel.get(channelId) ?? []).map(computePoll)
		},
		async createChatPoll(channelId: string, body: CreatePollBody) {
			const sent = await api.sendMessage(channelId, {
				bodyText: body.question,
				...(body.threadParentId ? { threadParentId: body.threadParentId } : {}),
				...(body.broadcastToChannel !== undefined ? { broadcastToChannel: body.broadcastToChannel } : {})
			})
			const pollId = generateUuidV7()
			const poll: ChatPollDto = {
				id: pollId,
				channelId,
				messageId: sent.id,
				question: body.question,
				options: body.options,
				multiChoice: body.multiChoice ?? false,
				anonymous: body.anonymous ?? false,
				status: 'open',
				closesAt: body.closesAt ?? null,
				createdBy: currentUserId,
				version: 1,
				createdAt: now(),
				totalVotes: 0,
				counts: Object.fromEntries(body.options.map((o) => [o.id, 0])),
				voters: []
			}
			updatePoll(poll)
			const messageWithMeta: ChatMessageDto = {
				...sent,
				messageKind: 'poll',
				metadata: {
					pollId,
					pollQuestion: body.question,
					options: body.options,
					multiChoice: poll.multiChoice,
					anonymous: poll.anonymous
				}
			}
			updateMessageEverywhere(messageWithMeta)
			return { ...poll, message: messageWithMeta }
		},
		async getChatPoll(pollId: string) {
			for (const list of pollsByChannel.values()) {
				const found = list.find((p) => p.id === pollId)
				if (found) return computePoll(found)
			}
			throw new Error('Poll not found')
		},
		async voteChatPoll(pollId, body) {
			for (const [channelId, list] of pollsByChannel.entries()) {
				const found = list.find((p) => p.id === pollId)
				if (!found) continue
				const others = (found.voters ?? []).filter((v) => v.userId !== currentUserId)
				const next: ChatPollDto = {
					...found,
					voters: [...others, { userId: currentUserId, optionIds: [...body.optionIds] }],
					version: found.version + 1
				}
				pollsByChannel.set(
					channelId,
					list.map((p) => (p.id === pollId ? next : p))
				)
				return computePoll(next)
			}
			throw new Error('Poll not found')
		},
		async closeChatPoll(pollId) {
			for (const [channelId, list] of pollsByChannel.entries()) {
				const found = list.find((p) => p.id === pollId)
				if (!found) continue
				const next: ChatPollDto = { ...found, status: 'closed', version: found.version + 1 }
				pollsByChannel.set(
					channelId,
					list.map((p) => (p.id === pollId ? next : p))
				)
				return { id: pollId, status: 'closed', version: next.version }
			}
			throw new Error('Poll not found')
		},
		async forwardChatMessage(messageId: string, body: ForwardMessageBody) {
			const source = findMessage(messageId)
			const prefix = body.bodyText?.trim() ? `${body.bodyText.trim()}\n\n` : ''
			const sent = await api.sendMessage(body.targetChannelId, {
				bodyText: `${prefix}${source.bodyText}`
			})
			const forwarded: ChatMessageDto = {
				...sent,
				metadata: {
					forwardedFrom: {
						messageId: source.id,
						channelId: source.channelId,
						channelKind: requireChannel(source.channelId).kind,
						snapshot: true
					}
				}
			}
			return updateMessageEverywhere(forwarded)
		},
		async getChannelCanvas(
			channelId: string,
			kind: 'doc' | 'whiteboard' = 'doc'
		): Promise<ChatChannelCanvasResponse> {
			const channel = requireChannel(channelId)
			const canvas = canvasByChannel.get(`${channelId}:${kind}`)
			if (!canvas) return { exists: false, canCreate: true, canvas: null, detail: null }
			const detail = buildCanvasDetail(canvas, channelId, channel.kind)
			return { exists: true, canCreate: false, canvas, detail }
		},
		async ensureChannelCanvas(channelId: string, body?: EnsureChannelCanvasBody) {
			const channel = requireChannel(channelId)
			const kind = body?.kind ?? 'doc'
			const key = `${channelId}:${kind}`
			const existing = canvasByChannel.get(key)
			if (existing) return existing
			const label = channel.kind === 'dm' ? 'Direct Message' : `#${channel.name ?? 'channel'}`
			const canvas: ChatCanvasDto = {
				pageId: generateUuidV7(),
				pageKind: kind,
				slug: `${kind === 'whiteboard' ? 'board' : 'canvas'}-${channelId.slice(-6)}`,
				title: body?.title ?? (kind === 'whiteboard' ? `${label} Board` : `${label} Canvas`),
				created: true
			}
			canvasByChannel.set(key, canvas)
			return canvas
		},
		async appendDocPage(pageId: string, markdown: string) {
			const entry = [...canvasByChannel.entries()].find(([, c]) => c.pageId === pageId)
			const channelId = entry?.[0]?.split(':')[0] ?? null
			const channel = channelId ? channels.find((c) => c.id === channelId) : undefined
			const canvas = entry?.[1] ?? {
				pageId,
				slug: 'canvas-preview',
				title: 'Channel Canvas'
			}
			const detail = buildCanvasDetail({ ...canvas, pageId }, channelId, channel?.kind ?? 'public', markdown)
			return detail
		},
		async getActiveChannelHuddle(channelId: string) {
			return activeHuddleByChannel.get(channelId) ?? null
		},
		async startChatHuddle(channelId: string, tier = 'voice') {
			requireChannel(channelId)
			const huddle: ChatHuddleSessionDto = {
				id: generateUuidV7(),
				channelId,
				roomName: `huddle-${channelId.slice(-6)}`,
				tier,
				status: 'active',
				hostUserId: currentUserId,
				startedAt: now()
			}
			activeHuddleByChannel.set(channelId, huddle)
			await api.sendMessage(channelId, { bodyText: `Started a ${tier} huddle` })
			return huddle
		},
		async joinChatHuddle(huddleId: string): Promise<ChatHuddleJoinDto> {
			let found: ChatHuddleSessionDto | undefined
			for (const list of activeHuddleByChannel.values()) {
				if (list?.id === huddleId) found = list
			}
			if (!found) throw new Error('Huddle not found')
			const tier = found.tier ?? 'voice'
			return {
				huddleId: found.id,
				roomName: found.roomName,
				provider: 'getstream',
				apiKey: 'preview-api-key',
				callType: tier === 'video' ? 'huriro_video' : 'huriro_voice',
				callId: found.roomName,
				callCid: `${tier === 'video' ? 'huriro_video' : 'huriro_voice'}:${found.roomName}`,
				token: 'preview-token',
				userId: currentUserId,
				userName: currentDisplayName,
				tier,
				capabilities: {
					callType: tier === 'video' ? 'huriro_video' : 'huriro_voice',
					allowAudio: true,
					allowCamera: tier === 'video',
					allowScreenShare: false,
					allowExternalGuests: false,
					maxCameraHeight: tier === 'video' ? 720 : 0,
					maxScreenShareHeight: 0
				},
				expiresIn: 3600
			}
		},
		async endChatHuddle(huddleId: string) {
			for (const [channelId, huddle] of activeHuddleByChannel.entries()) {
				if (huddle?.id === huddleId) activeHuddleByChannel.set(channelId, null)
			}
			return { id: huddleId, status: 'ended' }
		}
	}

	function buildCanvasDetail(
		canvas: ChatCanvasDto,
		channelId: string | null = null,
		channelKind: 'public' | 'private' | 'dm' = 'public',
		markdown = ''
	): DocPageDetailDto {
		return {
			page: {
				id: canvas.pageId,
				workspaceId,
				slug: canvas.slug,
				title: canvas.title,
				parentPageId: null,
				canvasChannelId: channelId,
				pageKind: canvas.pageKind ?? 'doc',
				visibility: channelKind === 'public' ? 'workspace' : 'private',
				isLocked: false,
				icon: null,
				position: '1',
				createdBy: currentUserId,
				archivedAt: null,
				createdAt: now(),
				updatedAt: now(),
				version: 1
			} as unknown as DocPageDetailDto['page'],
			stateBase64: '',
			stateVectorBase64: '',
			byteSize: markdown.length,
			plainText: markdown,
			headings: [],
			comments: [],
			canWrite: true,
			canComment: true,
			canShare: false,
			canPublish: false,
			verification: null,
			publicShare: null,
			suggestions: []
		}
	}

	return api
}
