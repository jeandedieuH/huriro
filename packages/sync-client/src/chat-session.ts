import type {
	AddChannelMemberBody,
	ChatBookmarkBody,
	ChatChannelBookmarkDto,
	ChatChannelDto,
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
	ChatThreadSummaryDto,
	CreateChannelBody,
	CreateDmBody,
	CreatePollBody,
	CreateUserGroupBody,
	CreateWorkspaceEmojiBody,
	EnsureChannelCanvasBody,
	ForwardMessageBody,
	SendMessageBody,
	UpdateChannelBody,
	UpdateChatSavedItemBody,
	UpdateChatSidebarSectionBody,
	UpdateMessageBody,
	UserGroupDto,
	WorkspaceEmojiDto
} from '@huriro/contracts'
import { isDeletedChatDraft, type SharedChatApi } from './chat-api'
import {
	applyChatDeltaToMessages,
	applyChatSignalToChannel,
	type ChatSignal,
	type ChatThreadState,
	type ChatTypingEvent,
	clearChannelUnreadInList,
	mergeChatMessageIntoList,
	mergeChatMessageIntoThread,
	patchChannelRead,
	replaceChannelInList,
	sortChatMessages
} from './chat-state'

export interface ChatPageMeta {
	readonly hasMore: boolean
	readonly nextBeforeSeq: number | null
	readonly lastMsgSeq: number
	readonly lastRev: number
}

export interface ChatSessionState {
	readonly channels: readonly ChatChannelDto[]
	readonly channelsLoaded: boolean
	readonly metadataLoaded: boolean
	readonly threadsLoaded: boolean
	readonly messagesByChannel: Readonly<Record<string, readonly ChatMessageDto[]>>
	readonly pagesByChannel: Readonly<Record<string, ChatPageMeta>>
	readonly loadingOlderByChannel: Readonly<Record<string, boolean>>
	readonly messageErrorsByChannel: Readonly<Record<string, string | null>>
	readonly threadsByParent: Readonly<Record<string, ChatThreadState>>
	readonly subscribedThreads: readonly ChatThreadSummaryDto[]
	readonly drafts: readonly ChatDraftDto[]
	readonly scheduledMessages: readonly ChatScheduledMessageDto[]
	readonly savedItems: readonly ChatSavedItemDto[]
	readonly pinsByChannel: Readonly<Record<string, readonly ChatPinnedMessageDto[]>>
	readonly bookmarksByChannel: Readonly<Record<string, readonly ChatChannelBookmarkDto[]>>
	readonly pollsByChannel: Readonly<Record<string, readonly ChatPollDto[]>>
	readonly activeHuddleByChannel: Readonly<Record<string, ChatHuddleSessionDto | null>>
	readonly userGroups: readonly UserGroupDto[]
	readonly workspaceEmojis: readonly WorkspaceEmojiDto[]
	readonly sidebarSections: readonly ChatSidebarSectionDto[]
	readonly typingByChannel: Readonly<Record<string, Readonly<Record<string, number>>>>
	readonly activeChannelId: string | null
	readonly activeThreadParentId: string | null
	readonly loading: boolean
	readonly loadingMessages: boolean
	readonly loadingThread: boolean
	readonly threadError: string | null
	readonly error: string | null
}

export function createEmptyChatSessionState(): ChatSessionState {
	return {
		channels: [],
		channelsLoaded: false,
		metadataLoaded: false,
		threadsLoaded: false,
		messagesByChannel: {},
		pagesByChannel: {},
		loadingOlderByChannel: {},
		messageErrorsByChannel: {},
		threadsByParent: {},
		subscribedThreads: [],
		drafts: [],
		scheduledMessages: [],
		savedItems: [],
		pinsByChannel: {},
		bookmarksByChannel: {},
		pollsByChannel: {},
		activeHuddleByChannel: {},
		userGroups: [],
		workspaceEmojis: [],
		sidebarSections: [],
		typingByChannel: {},
		activeChannelId: null,
		activeThreadParentId: null,
		loading: false,
		loadingMessages: false,
		loadingThread: false,
		threadError: null,
		error: null
	}
}

export interface ChatSessionOptions {
	readonly api: SharedChatApi
	readonly currentUserId: string
	/** Trailing debounce for channel-list refresh after signals on non-active channels. */
	readonly refreshDebounceMs?: number
}

function errorMessage(err: unknown, fallback: string): string {
	return err instanceof Error && err.message ? err.message : fallback
}

function replaceMessageInChannelLists(
	state: ChatSessionState,
	updated: ChatMessageDto
): {
	readonly messagesByChannel: Readonly<Record<string, readonly ChatMessageDto[]>>
	readonly threadsByParent: Readonly<Record<string, ChatThreadState>>
} {
	const messagesByChannel: Record<string, readonly ChatMessageDto[]> = { ...state.messagesByChannel }
	for (const [channelId, list] of Object.entries(state.messagesByChannel)) {
		const idx = list.findIndex((m) => m.id === updated.id)
		if (idx < 0) continue
		if (updated.deletedAt !== null) {
			messagesByChannel[channelId] = list.filter((m) => m.id !== updated.id)
		} else {
			messagesByChannel[channelId] = list.map((m, i) => (i === idx ? updated : m))
		}
	}
	const threadsByParent: Record<string, ChatThreadState> = {}
	for (const [parentId, thread] of Object.entries(state.threadsByParent)) {
		if (thread.parent.id === updated.id) {
			if (updated.deletedAt !== null) {
				threadsByParent[parentId] = thread
			} else {
				threadsByParent[parentId] = { ...thread, parent: updated }
			}
		} else if (thread.replies.some((r) => r.id === updated.id)) {
			threadsByParent[parentId] = mergeChatMessageIntoThread(thread, updated)
		} else {
			threadsByParent[parentId] = thread
		}
	}
	return { messagesByChannel, threadsByParent }
}

function insertOutgoingMessage(
	state: ChatSessionState,
	channelId: string,
	msg: ChatMessageDto
): Partial<ChatSessionState> {
	if (msg.threadParentId === null) {
		const list = mergeChatMessageIntoList(state.messagesByChannel[channelId] ?? [], msg)
		return {
			messagesByChannel: { ...state.messagesByChannel, [channelId]: list },
			channels: state.channels.map((c) =>
				c.id === channelId
					? {
							...c,
							lastMsgSeq: Math.max(c.lastMsgSeq, msg.channelSeq ?? c.lastMsgSeq),
							lastRev: Math.max(c.lastRev, msg.rev),
							lastReadSeq: Math.max(c.lastReadSeq, msg.channelSeq ?? c.lastReadSeq),
							unreadCount: 0,
							hasUnread: false,
							mentionCount: 0
						}
					: c
			)
		}
	}
	const isBroadcast = msg.broadcastToChannel
	let updatedTopLevel = (state.messagesByChannel[channelId] ?? []).map((m) =>
		m.id === msg.threadParentId ? { ...m, replyCount: m.replyCount + 1, lastReplyAt: msg.createdAt } : m
	)
	if (isBroadcast) {
		updatedTopLevel = mergeChatMessageIntoList(updatedTopLevel, msg)
	}
	const existingThread = state.threadsByParent[msg.threadParentId]
	let nextThreads = state.threadsByParent
	if (existingThread) {
		nextThreads = {
			...state.threadsByParent,
			[msg.threadParentId]: {
				parent: {
					...existingThread.parent,
					replyCount: existingThread.parent.replyCount + 1,
					lastReplyAt: msg.createdAt
				},
				replies: existingThread.replies.some((r) => r.id === msg.id)
					? existingThread.replies
					: [...existingThread.replies, msg]
			}
		}
	}
	return {
		messagesByChannel: { ...state.messagesByChannel, [channelId]: updatedTopLevel },
		threadsByParent: nextThreads,
		...(isBroadcast
			? {
					channels: state.channels.map((c) =>
						c.id === channelId
							? {
									...c,
									lastMsgSeq: Math.max(c.lastMsgSeq, msg.channelSeq ?? c.lastMsgSeq),
									lastRev: Math.max(c.lastRev, msg.rev),
									lastReadSeq: Math.max(c.lastReadSeq, msg.channelSeq ?? c.lastReadSeq)
								}
							: c
					)
				}
			: {})
	}
}

/**
 * Framework-agnostic chat session shared by mobile today (and a drop-in
 * replacement for the web Zustand store's state transitions). All mutations
 * mirror the web chat store: optimistic unread patches, per-channel rev delta
 * sync, mark-read receipts, thread read clearing, and v2 metadata lists.
 */
export class ChatSession {
	private readonly api: SharedChatApi
	private readonly currentUserId: string
	private readonly refreshDebounceMs: number
	private state: ChatSessionState = createEmptyChatSessionState()
	private readonly listeners = new Set<() => void>()
	private refreshTimer: ReturnType<typeof setTimeout> | null = null
	private disposed = false

	constructor(opts: ChatSessionOptions) {
		this.api = opts.api
		this.currentUserId = opts.currentUserId
		this.refreshDebounceMs = opts.refreshDebounceMs ?? 1500
	}

	get currentUserIdValue(): string {
		return this.currentUserId
	}

	getState = (): ChatSessionState => this.state

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener)
		return () => {
			this.listeners.delete(listener)
		}
	}

	private set(
		updater: Partial<ChatSessionState> | ((state: ChatSessionState) => Partial<ChatSessionState>)
	): void {
		if (this.disposed) return
		const patch = typeof updater === 'function' ? updater(this.state) : updater
		this.state = { ...this.state, ...patch }
		for (const listener of this.listeners) listener()
	}

	dispose(): void {
		this.disposed = true
		if (this.refreshTimer) {
			clearTimeout(this.refreshTimer)
			this.refreshTimer = null
		}
		this.listeners.clear()
	}

	// -------------------------------------------------------------------------
	// Channels & metadata
	// -------------------------------------------------------------------------

	async loadChannels(): Promise<void> {
		this.set({ loading: true, error: null })
		try {
			const channels = await this.api.listChannels()
			const active = this.state.activeChannelId
			const stillExists = active ? channels.some((c) => c.id === active) : false
			this.set({
				channels,
				channelsLoaded: true,
				loading: false,
				error: null,
				...(active && !stillExists ? { activeChannelId: null, activeThreadParentId: null } : {})
			})
		} catch (err) {
			this.set({
				loading: false,
				channelsLoaded: true,
				error: errorMessage(err, 'Failed to load chat channels')
			})
		}
	}

	async loadChatV2Metadata(): Promise<void> {
		const [drafts, scheduled, saved, sections, groups, emojis] = await Promise.allSettled([
			this.api.listChatDrafts(),
			this.api.listScheduledChatMessages(),
			this.api.listSavedChatItems(),
			this.api.listChatSidebarSections(),
			this.api.listUserGroups(),
			this.api.listWorkspaceEmojis()
		])
		this.set({
			metadataLoaded: true,
			...(drafts.status === 'fulfilled' ? { drafts: drafts.value } : {}),
			...(scheduled.status === 'fulfilled' ? { scheduledMessages: scheduled.value } : {}),
			...(saved.status === 'fulfilled' ? { savedItems: saved.value } : {}),
			...(sections.status === 'fulfilled' ? { sidebarSections: sections.value } : {}),
			...(groups.status === 'fulfilled' ? { userGroups: groups.value } : {}),
			...(emojis.status === 'fulfilled' ? { workspaceEmojis: emojis.value } : {})
		})
	}

	async loadSubscribedThreads(): Promise<void> {
		try {
			const subscribedThreads = await this.api.listThreads()
			this.set({ subscribedThreads, threadsLoaded: true })
		} catch (err) {
			this.set({
				threadsLoaded: true,
				error: errorMessage(err, 'Failed to load chat threads')
			})
		}
	}

	/** ADR-0037: chat_channel metadata hints — refresh lists + active channel extras. */
	async refreshFromHint(): Promise<void> {
		await Promise.allSettled([this.loadChannels(), this.loadSubscribedThreads()])
		const active = this.state.activeChannelId
		if (active) {
			await Promise.allSettled([
				this.loadPins(active),
				this.loadBookmarks(active),
				this.loadPolls(active),
				this.loadActiveHuddle(active),
				this.refreshChannelDetail(active)
			])
		}
	}

	async refreshChannelDetail(channelId: string): Promise<void> {
		try {
			const detail = await this.api.getChannel(channelId)
			this.set((state) => ({ channels: replaceChannelInList(state.channels, detail) }))
		} catch {
			// Best-effort refresh
		}
	}

	async refreshChannelExtras(channelId: string): Promise<void> {
		await Promise.allSettled([
			this.loadPins(channelId),
			this.loadBookmarks(channelId),
			this.loadPolls(channelId),
			this.loadActiveHuddle(channelId)
		])
	}

	// -------------------------------------------------------------------------
	// Active channel, messages & pagination
	// -------------------------------------------------------------------------

	async selectChannel(channelId: string): Promise<void> {
		const switched = this.state.activeChannelId !== channelId
		this.set((state) => ({
			activeChannelId: channelId,
			...(switched ? { activeThreadParentId: null } : {}),
			loadingMessages: true,
			channels: clearChannelUnreadInList(state.channels, channelId),
			messageErrorsByChannel: { ...state.messageErrorsByChannel, [channelId]: null }
		}))
		void this.refreshChannelExtras(channelId)
		try {
			const [detail, page] = await Promise.all([
				this.api.getChannel(channelId),
				this.api.listMessages(channelId, { limit: 50 })
			])
			const list = sortChatMessages(page.data ?? [])
			this.set((state) => ({
				channels: replaceChannelInList(state.channels, detail),
				messagesByChannel: { ...state.messagesByChannel, [channelId]: list },
				pagesByChannel: {
					...state.pagesByChannel,
					[channelId]: {
						hasMore: page.hasMore ?? false,
						nextBeforeSeq: page.nextBeforeSeq ?? null,
						lastMsgSeq: Math.max(page.lastMsgSeq ?? 0, detail.lastMsgSeq),
						lastRev: Math.max(page.lastRev ?? 0, detail.lastRev)
					}
				},
				loadingMessages: state.activeChannelId === channelId ? false : state.loadingMessages,
				messageErrorsByChannel: { ...state.messageErrorsByChannel, [channelId]: null }
			}))
			if (detail.lastMsgSeq > detail.lastReadSeq) {
				await this.markChannelRead(channelId, detail.lastMsgSeq)
			}
		} catch (err) {
			this.set((state) => ({
				...(state.activeChannelId === channelId ? { loadingMessages: false } : {}),
				messageErrorsByChannel: {
					...state.messageErrorsByChannel,
					[channelId]: errorMessage(err, 'Failed to load channel messages')
				}
			}))
		}
	}

	setActiveChannel(channelId: string): void {
		this.set((state) => ({
			activeChannelId: channelId,
			channels: clearChannelUnreadInList(state.channels, channelId)
		}))
	}

	clearActiveChannel(channelId: string): void {
		if (this.state.activeChannelId !== channelId) return
		this.set({ activeChannelId: null, loadingMessages: false })
	}

	async loadOlderMessages(channelId: string): Promise<void> {
		const page = this.state.pagesByChannel[channelId]
		if (!page?.hasMore || page.nextBeforeSeq === null) return
		if (this.state.loadingOlderByChannel[channelId]) return
		this.set((state) => ({
			loadingOlderByChannel: { ...state.loadingOlderByChannel, [channelId]: true }
		}))
		try {
			const res = await this.api.listMessages(channelId, {
				beforeSeq: page.nextBeforeSeq,
				limit: 50
			})
			this.set((state) => {
				const existing = state.messagesByChannel[channelId] ?? []
				const byId = new Map<string, ChatMessageDto>()
				for (const m of res.data ?? []) byId.set(m.id, m)
				for (const m of existing) byId.set(m.id, m)
				const merged = sortChatMessages(Array.from(byId.values()))
				return {
					messagesByChannel: { ...state.messagesByChannel, [channelId]: merged },
					pagesByChannel: {
						...state.pagesByChannel,
						[channelId]: {
							hasMore: res.hasMore ?? false,
							nextBeforeSeq: res.nextBeforeSeq ?? null,
							lastMsgSeq: Math.max(page.lastMsgSeq, res.lastMsgSeq ?? 0),
							lastRev: Math.max(page.lastRev, res.lastRev ?? 0)
						}
					},
					loadingOlderByChannel: { ...state.loadingOlderByChannel, [channelId]: false },
					messageErrorsByChannel: { ...state.messageErrorsByChannel, [channelId]: null }
				}
			})
		} catch (err) {
			this.set((state) => ({
				loadingOlderByChannel: { ...state.loadingOlderByChannel, [channelId]: false },
				messageErrorsByChannel: {
					...state.messageErrorsByChannel,
					[channelId]: errorMessage(err, 'Failed to load earlier messages')
				}
			}))
		}
	}

	async markChannelRead(
		channelId: string,
		seq: number
	): Promise<{
		readonly channelId: string
		readonly lastReadSeq: number
		readonly unreadCount: number
	} | null> {
		const res = await this.api.markChannelRead(channelId, seq).catch(() => null)
		if (!res) return null
		this.set((state) => ({ channels: patchChannelRead(state.channels, res) }))
		return res
	}

	/**
	 * Per-channel rev delta sync (ADR-0037). Chat messages never ride the
	 * workspace change feed, so this is the only live path for the open channel.
	 */
	async syncChannelDelta(channelId: string): Promise<void> {
		const initialChannel = this.state.channels.find((c) => c.id === channelId)
		let since = initialChannel?.lastRev ?? 0
		let lastMsgSeq = initialChannel?.lastMsgSeq ?? 0
		let nextRev = since
		const allChanges: ChatMessageDto[] = []
		for (let page = 0; page < 10; page++) {
			const delta = await this.api.listChannelChanges(channelId, since).catch(() => null)
			if (!delta) return
			if (delta.changes.length > 0) allChanges.push(...delta.changes)
			lastMsgSeq = Math.max(lastMsgSeq, delta.lastMsgSeq)
			nextRev = Math.max(nextRev, delta.nextRev)
			if (!delta.hasMore || delta.nextRev <= since) break
			since = delta.nextRev
		}
		if (allChanges.length === 0 && nextRev === (initialChannel?.lastRev ?? 0)) return
		this.set((state) => {
			const currentChannel = state.channels.find((c) => c.id === channelId) ?? initialChannel
			const applied = applyChatDeltaToMessages({
				topLevel: state.messagesByChannel[channelId] ?? [],
				threadsByParent: state.threadsByParent,
				changes: allChanges,
				channelId,
				activeChannelId: state.activeChannelId,
				channel: currentChannel,
				deltaLastMsgSeq: lastMsgSeq,
				deltaNextRev: nextRev
			})
			let typingByChannel = state.typingByChannel
			if (applied.typingClearedAuthors.length > 0 && typingByChannel[channelId]) {
				const channelTyping = { ...(typingByChannel[channelId] ?? {}) }
				for (const authorId of applied.typingClearedAuthors) delete channelTyping[authorId]
				typingByChannel = { ...typingByChannel, [channelId]: channelTyping }
			}
			const page = state.pagesByChannel[channelId]
			return {
				messagesByChannel: { ...state.messagesByChannel, [channelId]: applied.topLevel },
				threadsByParent: applied.threadsByParent,
				channels:
					currentChannel && applied.channelPatch
						? state.channels.map((c) => (c.id === channelId ? { ...c, ...applied.channelPatch } : c))
						: state.channels,
				typingByChannel,
				pagesByChannel: page
					? {
							...state.pagesByChannel,
							[channelId]: {
								...page,
								lastMsgSeq: Math.max(page.lastMsgSeq, lastMsgSeq),
								lastRev: Math.max(page.lastRev, nextRev)
							}
						}
					: state.pagesByChannel
			}
		})
		if (this.state.pollsByChannel[channelId]) void this.loadPolls(channelId)
	}

	applyTyping(ev: ChatTypingEvent): void {
		this.set((state) => ({
			typingByChannel: {
				...state.typingByChannel,
				[ev.channelId]: {
					...(state.typingByChannel[ev.channelId] ?? {}),
					[ev.userId]: ev.until
				}
			}
		}))
	}

	activeTypingUserIds(channelId: string, now = Date.now()): string[] {
		const map = this.state.typingByChannel[channelId] ?? {}
		return Object.entries(map)
			.filter(([userId, until]) => userId !== this.currentUserId && until > now)
			.map(([userId]) => userId)
	}

	// -------------------------------------------------------------------------
	// Realtime signals / resume
	// -------------------------------------------------------------------------

	async handleChatSignal(ev: ChatSignal): Promise<void> {
		if (this.state.activeChannelId === ev.channelId) {
			await this.syncChannelDelta(ev.channelId)
			const pageLastSeq = this.state.pagesByChannel[ev.channelId]?.lastMsgSeq ?? 0
			const channelLastSeq = this.state.channels.find((c) => c.id === ev.channelId)?.lastMsgSeq ?? 0
			const seq = Math.max(ev.lastMsgSeq, pageLastSeq, channelLastSeq)
			if (seq > 0) {
				const channel = this.state.channels.find((c) => c.id === ev.channelId)
				if (!channel || seq > channel.lastReadSeq) {
					await this.markChannelRead(ev.channelId, seq)
				}
			}
			return
		}
		this.set((state) => ({
			channels: state.channels.map((c) => (c.id === ev.channelId ? applyChatSignalToChannel(c, ev) : c))
		}))
		this.scheduleDeferredRefresh()
	}

	private scheduleDeferredRefresh(): void {
		if (this.refreshTimer !== null || this.disposed) return
		this.refreshTimer = setTimeout(() => {
			this.refreshTimer = null
			if (this.disposed) return
			void Promise.allSettled([
				this.api.listChannels().then((channels) => this.set({ channels })),
				this.api.listThreads().then((subscribedThreads) => this.set({ subscribedThreads }))
			])
		}, this.refreshDebounceMs)
	}

	async handleDegradedPoll(): Promise<void> {
		const active = this.state.activeChannelId
		if (active) await this.syncChannelDelta(active)
	}

	async handleResume(): Promise<void> {
		const active = this.state.activeChannelId
		if (active) await this.syncChannelDelta(active).catch(() => {})
		const channels = await this.api.listChannels().catch(() => null)
		if (channels) {
			this.set({ channels, channelsLoaded: true })
			if (active) {
				const current = channels.find((c) => c.id === active)
				if (current && current.lastMsgSeq > current.lastReadSeq) {
					await this.markChannelRead(active, current.lastMsgSeq)
				}
			}
		}
		void this.loadChatV2Metadata().catch(() => {})
	}

	// -------------------------------------------------------------------------
	// Messages
	// -------------------------------------------------------------------------

	async sendMessage(channelId: string, body: SendMessageBody): Promise<ChatMessageDto> {
		const msg = await this.api.sendMessage(channelId, body)
		this.set((state) => insertOutgoingMessage(state, channelId, msg))
		return msg
	}

	async editMessage(messageId: string, body: UpdateMessageBody): Promise<ChatMessageDto> {
		const updated = await this.api.updateMessage(messageId, body)
		this.set((state) => replaceMessageInChannelLists(state, updated))
		return updated
	}

	async deleteMessage(messageId: string): Promise<ChatMessageDto> {
		const deleted = await this.api.deleteMessage(messageId)
		this.set((state) => {
			const next = replaceMessageInChannelLists(state, deleted)
			const threadsByParent = { ...next.threadsByParent }
			if (threadsByParent[deleted.id]) {
				delete threadsByParent[deleted.id]
			}
			if (state.activeThreadParentId === deleted.id) {
				return { ...next, threadsByParent, activeThreadParentId: null }
			}
			return { ...next, threadsByParent }
		})
		return deleted
	}

	async toggleReaction(messageId: string, emoji: string, currentlyReacted: boolean): Promise<ChatMessageDto> {
		const updated = currentlyReacted
			? await this.api.removeReaction(messageId, emoji)
			: await this.api.addReaction(messageId, emoji)
		this.set((state) => replaceMessageInChannelLists(state, updated))
		return updated
	}

	// -------------------------------------------------------------------------
	// Threads
	// -------------------------------------------------------------------------

	async openThread(parentMessageId: string): Promise<void> {
		this.set({ activeThreadParentId: parentMessageId, loadingThread: true, threadError: null })
		try {
			const res = await this.api.listThread(parentMessageId)
			const lastThreadSeq = res.replies.reduce((max, r) => Math.max(max, r.threadSeq ?? 0), 0)
			this.set((state) => ({
				threadsByParent: { ...state.threadsByParent, [parentMessageId]: res },
				subscribedThreads: state.subscribedThreads.map((th) =>
					th.parentMessage.id === parentMessageId
						? {
								...th,
								unreadReplyCount: 0,
								lastReadThreadSeq: Math.max(th.lastReadThreadSeq, lastThreadSeq)
							}
						: th
				),
				loadingThread: false,
				threadError: null
			}))
		} catch (err) {
			this.set({
				loadingThread: false,
				threadError: errorMessage(err, 'Failed to load thread')
			})
		}
	}

	closeThread(): void {
		this.set({ activeThreadParentId: null, loadingThread: false, threadError: null })
	}

	// -------------------------------------------------------------------------
	// Drafts, scheduled, saved
	// -------------------------------------------------------------------------

	async saveDraft(channelId: string, body: ChatDraftBody): Promise<ChatDraftDto | null> {
		const res = await this.api.upsertChatDraft(channelId, body)
		const targetThread = body.threadParentId ?? null
		this.set((state) => {
			const filtered = state.drafts.filter(
				(d) => !(d.channelId === channelId && (d.threadParentId ?? null) === targetThread)
			)
			if (isDeletedChatDraft(res)) return { drafts: filtered }
			return { drafts: [res, ...filtered] }
		})
		return isDeletedChatDraft(res) ? null : res
	}

	async discardDraft(draftId: string): Promise<void> {
		await this.api.deleteChatDraft(draftId)
		this.set((state) => ({ drafts: state.drafts.filter((d) => d.id !== draftId) }))
	}

	async scheduleMessage(channelId: string, body: ChatScheduleMessageBody): Promise<ChatScheduledMessageDto> {
		const created = await this.api.scheduleChatMessage(channelId, body)
		this.set((state) => ({ scheduledMessages: [...state.scheduledMessages, created] }))
		return created
	}

	async cancelScheduledMessage(id: string, version: number): Promise<void> {
		const updated = await this.api.cancelScheduledChatMessage(id, version)
		this.set((state) => ({
			scheduledMessages: state.scheduledMessages.map((item) =>
				item.id === id
					? { ...item, status: updated.status as ChatScheduledMessageDto['status'], version: updated.version }
					: item
			)
		}))
	}

	async loadSavedItems(): Promise<void> {
		try {
			const savedItems = await this.api.listSavedChatItems()
			this.set({ savedItems })
		} catch (err) {
			this.set({ error: errorMessage(err, 'Failed to load saved items') })
		}
	}

	async saveItem(body: ChatSavedItemBody): Promise<ChatSavedItemDto> {
		const created = await this.api.createSavedChatItem(body)
		this.set((state) => ({
			savedItems: [created, ...state.savedItems.filter((item) => item.id !== created.id)]
		}))
		return created
	}

	async updateSavedItem(id: string, body: UpdateChatSavedItemBody): Promise<ChatSavedItemDto> {
		const updated = await this.api.updateSavedChatItem(id, body)
		this.set((state) => ({
			savedItems: state.savedItems.map((item) => (item.id === id ? { ...item, ...updated } : item))
		}))
		return updated
	}

	async removeSavedItem(id: string): Promise<void> {
		await this.api.deleteSavedChatItem(id)
		this.set((state) => ({ savedItems: state.savedItems.filter((item) => item.id !== id) }))
	}

	// -------------------------------------------------------------------------
	// Pins, bookmarks, polls, forward
	// -------------------------------------------------------------------------

	async loadPins(channelId: string): Promise<void> {
		try {
			const pins = await this.api.listPinnedMessages(channelId)
			this.set((state) => ({ pinsByChannel: { ...state.pinsByChannel, [channelId]: pins } }))
		} catch {
			// Pins are best-effort
		}
	}

	async pinMessage(channelId: string, messageId: string): Promise<void> {
		await this.api.pinMessage(messageId)
		await this.loadPins(channelId)
	}

	async unpinMessage(channelId: string, messageId: string): Promise<void> {
		await this.api.unpinMessage(messageId)
		this.set((state) => ({
			pinsByChannel: {
				...state.pinsByChannel,
				[channelId]: (state.pinsByChannel[channelId] ?? []).filter((p) => p.messageId !== messageId)
			}
		}))
	}

	async loadBookmarks(channelId: string): Promise<void> {
		try {
			const items = await this.api.listChannelBookmarks(channelId)
			this.set((state) => ({ bookmarksByChannel: { ...state.bookmarksByChannel, [channelId]: items } }))
		} catch {
			// Best-effort per channel
		}
	}

	async addBookmark(channelId: string, body: ChatBookmarkBody): Promise<ChatChannelBookmarkDto> {
		const created = await this.api.createChannelBookmark(channelId, body)
		this.set((state) => ({
			bookmarksByChannel: {
				...state.bookmarksByChannel,
				[channelId]: [...(state.bookmarksByChannel[channelId] ?? []), created]
			}
		}))
		return created
	}

	async removeBookmark(channelId: string, bookmarkId: string): Promise<void> {
		await this.api.deleteChannelBookmark(bookmarkId)
		this.set((state) => ({
			bookmarksByChannel: {
				...state.bookmarksByChannel,
				[channelId]: (state.bookmarksByChannel[channelId] ?? []).filter((b) => b.id !== bookmarkId)
			}
		}))
	}

	async loadPolls(channelId: string): Promise<void> {
		try {
			const polls = await this.api.listChannelPolls(channelId)
			this.set((state) => ({ pollsByChannel: { ...state.pollsByChannel, [channelId]: polls } }))
		} catch {
			// Polls are best-effort
		}
	}

	async createPoll(channelId: string, body: CreatePollBody): Promise<ChatPollDto> {
		const created = await this.api.createChatPoll(channelId, body)
		this.set((state) => {
			const poll: ChatPollDto = {
				...created,
				totalVotes: created.totalVotes ?? 0,
				counts: created.counts ?? {},
				voters: created.voters ?? []
			}
			const nextPolls = [...(state.pollsByChannel[channelId] ?? []).filter((p) => p.id !== poll.id), poll]
			const msg = created.message
			if (!msg) {
				return { pollsByChannel: { ...state.pollsByChannel, [channelId]: nextPolls } }
			}
			return {
				pollsByChannel: { ...state.pollsByChannel, [channelId]: nextPolls },
				...insertOutgoingMessage(state, channelId, msg)
			}
		})
		return created
	}

	async votePoll(pollId: string, optionIds: readonly string[]): Promise<void> {
		await this.api.voteChatPoll(pollId, { optionIds: [...optionIds] })
		const fresh = await this.api.getChatPoll(pollId)
		this.set((state) => {
			const pollsByChannel: Record<string, readonly ChatPollDto[]> = { ...state.pollsByChannel }
			for (const [channelId, polls] of Object.entries(state.pollsByChannel)) {
				if (polls.some((p) => p.id === pollId)) {
					pollsByChannel[channelId] = polls.map((p) =>
						p.id === pollId ? { ...fresh, ...(p.message ? { message: p.message } : {}) } : p
					)
				}
			}
			if (!Object.values(pollsByChannel).some((polls) => polls.some((p) => p.id === pollId))) {
				const ch = fresh.channelId
				pollsByChannel[ch] = [...(pollsByChannel[ch] ?? []), fresh]
			}
			return { pollsByChannel }
		})
	}

	async closePoll(pollId: string): Promise<void> {
		const res = await this.api.closeChatPoll(pollId)
		const fresh = await this.api.getChatPoll(pollId).catch(() => null)
		this.set((state) => {
			const pollsByChannel: Record<string, readonly ChatPollDto[]> = {}
			for (const [channelId, polls] of Object.entries(state.pollsByChannel)) {
				pollsByChannel[channelId] = polls.map((p) => {
					if (p.id !== pollId) return p
					if (fresh) return { ...fresh, ...(p.message ? { message: p.message } : {}) }
					return { ...p, status: res.status === 'closed' ? 'closed' : p.status }
				})
			}
			return { pollsByChannel }
		})
	}

	async forwardMessage(messageId: string, body: ForwardMessageBody): Promise<ChatMessageDto> {
		const sent = await this.api.forwardChatMessage(messageId, body)
		this.set((state) => {
			const existing = state.messagesByChannel[body.targetChannelId]
			if (!existing) return {}
			return {
				messagesByChannel: {
					...state.messagesByChannel,
					[body.targetChannelId]: mergeChatMessageIntoList(existing, sent)
				}
			}
		})
		return sent
	}

	// -------------------------------------------------------------------------
	// Huddles
	// -------------------------------------------------------------------------

	async loadActiveHuddle(channelId: string): Promise<void> {
		try {
			const huddle = await this.api.getActiveChannelHuddle(channelId)
			this.set((state) => ({
				activeHuddleByChannel: { ...state.activeHuddleByChannel, [channelId]: huddle }
			}))
		} catch {
			// Huddles might be disabled
		}
	}

	async startHuddle(channelId: string, tier: 'voice' | 'video' = 'voice'): Promise<ChatHuddleSessionDto> {
		const huddle = await this.api.startChatHuddle(channelId, tier)
		this.set((state) => ({
			activeHuddleByChannel: { ...state.activeHuddleByChannel, [channelId]: huddle }
		}))
		await this.syncChannelDelta(channelId).catch(() => {})
		return huddle
	}

	async joinHuddle(huddleId: string): Promise<ChatHuddleJoinDto> {
		return this.api.joinChatHuddle(huddleId)
	}

	async endHuddle(channelId: string, huddleId: string): Promise<void> {
		await this.api.endChatHuddle(huddleId)
		this.set((state) => ({
			activeHuddleByChannel: { ...state.activeHuddleByChannel, [channelId]: null }
		}))
		await this.syncChannelDelta(channelId).catch(() => {})
	}

	// -------------------------------------------------------------------------
	// Channel lifecycle & membership
	// -------------------------------------------------------------------------

	async createChannel(body: CreateChannelBody): Promise<ChatChannelDto> {
		const created = await this.api.createChannel(body)
		this.set((state) => ({ channels: replaceChannelInList(state.channels, created) }))
		return created
	}

	async createDm(body: CreateDmBody): Promise<ChatChannelDto> {
		const dm = await this.api.createOrGetDm(body)
		this.set((state) => ({ channels: replaceChannelInList(state.channels, dm) }))
		return dm
	}

	async updateChannel(channelId: string, body: UpdateChannelBody): Promise<ChatChannelDto> {
		const updated = await this.api.updateChannel(channelId, body)
		this.set((state) => ({
			channels: state.channels.some((c) => c.id === channelId)
				? state.channels.map((c) => (c.id === channelId ? updated : c))
				: [...state.channels, updated]
		}))
		return updated
	}

	async addChannelMember(channelId: string, body: AddChannelMemberBody): Promise<void> {
		await this.api.addChannelMember(channelId, body)
		await this.refreshChannelDetail(channelId)
	}

	async removeChannelMember(channelId: string, principalId: string): Promise<void> {
		await this.api.removeChannelMember(channelId, principalId)
		await this.refreshChannelDetail(channelId)
	}

	async toggleMute(
		channelId: string,
		muted: boolean,
		opts?: {
			readonly notifyLevel?: 'default' | 'all' | 'mentions' | 'none'
			readonly mutedUntil?: string | null
		}
	): Promise<void> {
		const res = await this.api.updateChannelMute(channelId, muted, opts)
		this.set((state) => ({
			channels: state.channels.map((c) =>
				c.id === channelId
					? {
							...c,
							muted: res.muted,
							notifyLevel: res.notifyLevel,
							mutedUntil: res.mutedUntil
						}
					: c
			)
		}))
	}

	markUnreadFromMessage(channelId: string, channelSeq: number): void {
		const nextLastRead = Math.max(0, channelSeq - 1)
		this.set((state) => ({
			channels: state.channels.map((c) => {
				if (c.id !== channelId) return c
				const unreadCount = Math.max(1, c.lastMsgSeq - nextLastRead)
				return { ...c, lastReadSeq: nextLastRead, unreadCount, hasUnread: true }
			})
		}))
	}

	// -------------------------------------------------------------------------
	// User groups, workspace emojis, sidebar sections, canvas
	// -------------------------------------------------------------------------

	async loadUserGroups(): Promise<void> {
		try {
			this.set({ userGroups: await this.api.listUserGroups() })
		} catch {
			// Best-effort
		}
	}

	async createUserGroup(body: CreateUserGroupBody): Promise<UserGroupDto> {
		const created = await this.api.createUserGroup(body)
		const normalized: UserGroupDto = {
			...created,
			memberIds: created.memberIds ?? body.memberIds ?? []
		}
		this.set((state) => ({ userGroups: [...state.userGroups, normalized] }))
		return normalized
	}

	async setUserGroupMembers(groupId: string, memberIds: readonly string[]): Promise<void> {
		const res = await this.api.setUserGroupMembers(groupId, memberIds)
		this.set((state) => ({
			userGroups: state.userGroups.map((g) =>
				g.id === groupId ? { ...g, memberIds: [...res.memberIds] } : g
			)
		}))
	}

	async loadWorkspaceEmojis(): Promise<void> {
		try {
			this.set({ workspaceEmojis: await this.api.listWorkspaceEmojis() })
		} catch {
			// Best-effort
		}
	}

	async createWorkspaceEmoji(body: CreateWorkspaceEmojiBody): Promise<WorkspaceEmojiDto> {
		const created = await this.api.createWorkspaceEmoji(body)
		this.set((state) => ({ workspaceEmojis: [...state.workspaceEmojis, created] }))
		return created
	}

	async deleteWorkspaceEmoji(id: string): Promise<void> {
		await this.api.deleteWorkspaceEmoji(id)
		this.set((state) => ({ workspaceEmojis: state.workspaceEmojis.filter((e) => e.id !== id) }))
	}

	async loadSidebarSections(): Promise<void> {
		try {
			this.set({ sidebarSections: await this.api.listChatSidebarSections() })
		} catch {
			// Best-effort
		}
	}

	async createSidebarSection(body: ChatSidebarSectionBody): Promise<ChatSidebarSectionDto> {
		const created = await this.api.createChatSidebarSection(body)
		const withItems: ChatSidebarSectionDto = { ...created, items: created.items ?? [] }
		this.set((state) => ({ sidebarSections: [...state.sidebarSections, withItems] }))
		return withItems
	}

	async updateSidebarSection(id: string, body: UpdateChatSidebarSectionBody): Promise<void> {
		const updated = await this.api.updateChatSidebarSection(id, body)
		this.set((state) => ({
			sidebarSections: state.sidebarSections.map((sec) => (sec.id === id ? { ...sec, ...updated } : sec))
		}))
	}

	async deleteSidebarSection(id: string): Promise<void> {
		await this.api.deleteChatSidebarSection(id)
		this.set((state) => ({ sidebarSections: state.sidebarSections.filter((sec) => sec.id !== id) }))
	}

	async addChannelToSection(sectionId: string, channelId: string): Promise<void> {
		const item = await this.api.addChatSidebarSectionItem(sectionId, { channelId })
		this.set((state) => ({
			sidebarSections: state.sidebarSections.map((sec) => {
				if (sec.id !== sectionId) return sec
				const rest = (sec.items ?? []).filter((i) => i.channelId !== channelId)
				return { ...sec, items: [...rest, item] }
			})
		}))
	}

	async removeChannelFromSection(sectionId: string, channelId: string): Promise<void> {
		await this.api.removeChatSidebarSectionItem(sectionId, channelId)
		this.set((state) => ({
			sidebarSections: state.sidebarSections.map((sec) =>
				sec.id === sectionId
					? { ...sec, items: (sec.items ?? []).filter((i) => i.channelId !== channelId) }
					: sec
			)
		}))
	}

	async appendMessageToCanvas(
		channelId: string,
		markdown: string,
		body?: EnsureChannelCanvasBody
	): Promise<{ readonly slug: string; readonly title: string }> {
		const canvas = await this.api.ensureChannelCanvas(channelId, body)
		const detail = await this.api.appendDocPage(canvas.pageId, markdown)
		this.set((state) => ({
			channels: state.channels.map((c) => (c.id === channelId ? { ...c, canvasPageId: detail.page.id } : c))
		}))
		return { slug: detail.page.slug, title: detail.page.title }
	}
}

// Re-exported here for convenience so apps can type helper params without
// importing the contract list separately.
export type { SharedChatApi }
