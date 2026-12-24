import { describe, expect, test } from 'bun:test'
import type { ChatChannelDto, ChatMessageDto } from '@huriro/contracts'
import { createSharedChatApi, type SharedChatApi } from './chat-api'
import { createPreviewChatApi, PREVIEW_CHAT_GENERAL_CHANNEL_ID } from './chat-preview-api'
import { ChatSession } from './chat-session'
import {
	applyChatSignalToChannel,
	detectComposerTrigger,
	formatChatChannelLabel,
	formatChatDayLabel,
	mergeChatMessageIntoList,
	shouldGroupChatMessages,
	tokenizeChatBody,
	wrapComposerSelection
} from './chat-state'
import { MOBILE_PREVIEW_TEAMMATE_ID, MOBILE_PREVIEW_USER_ID, MOBILE_PREVIEW_WS_ID } from './preview-snapshot'

const WS = MOBILE_PREVIEW_WS_ID
const ME = MOBILE_PREVIEW_USER_ID
const PEER = MOBILE_PREVIEW_TEAMMATE_ID

function makeChannel(overrides: Partial<ChatChannelDto> = {}): ChatChannelDto {
	const iso = new Date().toISOString()
	return {
		id: PREVIEW_CHAT_GENERAL_CHANNEL_ID,
		workspaceId: WS,
		kind: 'public',
		name: 'general',
		topic: '',
		lastMsgSeq: 0,
		lastRev: 0,
		createdBy: ME,
		archivedAt: null,
		createdAt: iso,
		updatedAt: iso,
		version: 1,
		unreadCount: 0,
		hasUnread: false,
		mentionCount: 0,
		muted: false,
		lastReadSeq: 0,
		isMember: true,
		memberCount: 1,
		...overrides
	}
}

function makeMessage(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
	const iso = new Date().toISOString()
	return {
		id: `0190a0b1-0000-7000-8000-${String(Math.random()).slice(2, 14).padEnd(12, '0')}`,
		workspaceId: WS,
		channelId: PREVIEW_CHAT_GENERAL_CHANNEL_ID,
		channelSeq: 1,
		threadSeq: null,
		rev: 1,
		authorType: 'user',
		authorId: PEER,
		authorDisplayName: 'Amina Uwase',
		threadParentId: null,
		broadcastToChannel: false,
		replyToMessageId: null,
		messageKind: 'text',
		metadata: null,
		replyCount: 0,
		lastReplyAt: null,
		clientId: null,
		body: 'hello',
		bodyText: 'hello',
		reactions: [],
		attachments: [],
		linkPreviews: [],
		richLinks: [],
		editedAt: null,
		deletedAt: null,
		createdAt: iso,
		updatedAt: iso,
		version: 1,
		...overrides
	}
}

describe('shared chat API wrapper', () => {
	test('builds canonical chat v2 URLs, query strings, and bodies', async () => {
		const calls: Array<{ path: string; method: string; body: unknown }> = []
		const api = createSharedChatApi(async <T>(path: string, init?: RequestInit): Promise<T> => {
			calls.push({
				path,
				method: (init?.method ?? 'GET').toUpperCase(),
				body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
			})
			const payload = path.includes('/messages?')
				? { data: [], nextBeforeSeq: null, hasMore: false, lastMsgSeq: 0, lastRev: 0 }
				: path.includes('/bookmarks')
					? { data: [] }
					: path.includes('/polls')
						? { data: [] }
						: path.includes('/saved')
							? { data: [] }
							: path.includes('/threads')
								? { data: [] }
								: path.includes('/drafts')
									? { data: [] }
									: path.includes('/scheduled')
										? { data: [] }
										: path.includes('/emoji')
											? { data: [] }
											: path.includes('/user-groups')
												? { data: [] }
												: path.includes('/sidebar/sections')
													? { data: [] }
													: {}
			return payload as T
		})

		await api.listMessages('ch-1')
		await api.listMessages('ch-1', { beforeSeq: 42, limit: 25 })
		await api.listChannelChanges('ch-1', 7)
		await api.addReaction('msg-1', '🚀')
		await api.updateMessage('msg-1', { bodyText: 'edited', version: 2 })
		await api.deleteMessage('msg-1')
		await api.markChannelRead('ch-1', 9)
		await api.updateChannelMute('ch-1', true, { notifyLevel: 'mentions' })
		await api.listPinnedMessages('ch-1')
		await api.listChannelBookmarks('ch-1')
		await api.createChannelBookmark('ch-1', {
			targetType: 'external_url',
			title: 'Docs',
			url: 'https://x.test'
		})
		await api.deleteChannelBookmark('bm-1')
		await api.listChannelPolls('ch-1')
		await api.createChatPoll('ch-1', {
			question: 'Lunch?',
			options: [
				{ id: 'a', label: 'Yes' },
				{ id: 'b', label: 'No' }
			]
		})
		await api.voteChatPoll('poll-1', { optionIds: ['a'] })
		await api.closeChatPoll('poll-1')
		await api.forwardChatMessage('msg-1', { targetChannelId: 'ch-2', bodyText: 'note' })
		await api.listSavedChatItems()
		await api.updateSavedChatItem('saved-1', { status: 'completed', version: 1 })
		await api.listUserGroups()
		await api.createUserGroup({ handle: 'design', name: 'Design' })
		await api.setUserGroupMembers('grp-1', ['u1'])
		await api.createWorkspaceEmoji({ shortcode: 'shipit', fileId: 'f1' })
		await api.listChatSidebarSections()
		await api.createChatSidebarSection({ name: 'Team' })
		await api.addChatSidebarSectionItem('sec-1', { channelId: 'ch-1' })
		await api.getActiveChannelHuddle('ch-1')
		await api.startChatHuddle('ch-1', 'video')
		await api.joinChatHuddle('hud-1')
		await api.endChatHuddle('hud-1')
		await api.appendDocPage('page-1', '# notes')

		const find = (fragment: string, method?: string) =>
			calls.find((c) => c.path.includes(fragment) && (!method || c.method === method))

		expect(find('/channels/ch-1/messages?limit=50')).toBeTruthy()
		expect(find('/channels/ch-1/messages?limit=25&beforeSeq=42')).toBeTruthy()
		expect(find('/channels/ch-1/changes?since=7')).toBeTruthy()
		expect(find('/messages/msg-1/reactions', 'POST')?.body).toEqual({ emoji: '🚀' })
		expect(find('/messages/msg-1', 'PATCH')?.body).toEqual({ bodyText: 'edited', version: 2 })
		expect(find('/messages/msg-1', 'DELETE')).toBeTruthy()
		expect(find('/channels/ch-1/read', 'POST')?.body).toEqual({ seq: 9 })
		expect(find('/channels/ch-1/mute', 'PATCH')?.body).toEqual({ muted: true, notifyLevel: 'mentions' })
		expect(find('/channels/ch-1/pins')?.path).toBe('/api/v1/chat/channels/ch-1/pins')
		expect(find('/channels/ch-1/bookmarks', 'POST')?.body).toEqual({
			targetType: 'external_url',
			title: 'Docs',
			url: 'https://x.test'
		})
		expect(find('/bookmarks/bm-1', 'DELETE')).toBeTruthy()
		expect(find('/polls/poll-1/vote', 'POST')?.body).toEqual({ optionIds: ['a'] })
		expect(find('/messages/msg-1/forward', 'POST')?.body).toEqual({
			targetChannelId: 'ch-2',
			bodyText: 'note'
		})
		expect(find('/saved/saved-1', 'PATCH')?.body).toEqual({ status: 'completed', version: 1 })
		expect(find('/user-groups/grp-1/members', 'PUT')?.body).toEqual({ memberIds: ['u1'] })
		expect(find('/chat/huddles', 'POST')?.body).toEqual({ channelId: 'ch-1', tier: 'video' })
		expect(find('/huddles/hud-1/end', 'POST')).toBeTruthy()
		expect(find('/docs/page-1/append', 'POST')?.body).toEqual({ markdown: '# notes' })
	})
})

describe('chat-state helpers', () => {
	test('formatChatChannelLabel prefers DM member display names', () => {
		const dm = makeChannel({
			kind: 'dm',
			name: null,
			members: [
				{
					channelId: PREVIEW_CHAT_GENERAL_CHANNEL_ID,
					principalType: 'user',
					principalId: ME,
					role: 'admin',
					displayName: 'Owner',
					joinedAt: new Date().toISOString()
				},
				{
					channelId: PREVIEW_CHAT_GENERAL_CHANNEL_ID,
					principalType: 'user',
					principalId: PEER,
					role: 'member',
					displayName: 'Amina Uwase',
					joinedAt: new Date().toISOString()
				}
			]
		})
		expect(formatChatChannelLabel(dm, ME)).toBe('Amina Uwase')
		expect(formatChatChannelLabel(makeChannel({ name: 'eng' }), ME)).toBe('eng')
	})

	test('mergeChatMessageIntoList removes deleted and sorts by channelSeq', () => {
		const a = makeMessage({ id: 'a', channelSeq: 2 })
		const b = makeMessage({ id: 'b', channelSeq: 1 })
		const merged = mergeChatMessageIntoList([a], b)
		expect(merged.map((m) => m.id)).toEqual(['b', 'a'])
		const updated = { ...a, deletedAt: new Date().toISOString() }
		expect(mergeChatMessageIntoList(merged, updated).map((m) => m.id)).toEqual(['b'])
	})

	test('applyChatSignalToChannel increments unread by seq delta', () => {
		const channel = makeChannel({
			lastMsgSeq: 4,
			lastRev: 4,
			lastReadSeq: 4,
			unreadCount: 0,
			hasUnread: false
		})
		const next = applyChatSignalToChannel(channel, { channelId: channel.id, rev: 6, lastMsgSeq: 6 })
		expect(next.unreadCount).toBe(2)
		expect(next.hasUnread).toBe(true)
		expect(next.lastRev).toBe(6)
	})

	test('tokenizes markdown-lite, mentions, channels, and custom emoji', () => {
		const tokens = tokenizeChatBody('**bold** *it* ~~gone~~ `code` :shipit: @amina #general')
		expect(tokens.map((t) => t.kind)).toEqual([
			'bold',
			'text',
			'italic',
			'text',
			'strike',
			'text',
			'inline_code',
			'text',
			'custom_emoji',
			'text',
			'mention',
			'text',
			'channel'
		])
	})

	test('detects composer triggers and wraps selections', () => {
		expect(detectComposerTrigger('hello @am', 9)).toEqual({
			kind: 'mention',
			query: 'am',
			startIndex: 6,
			endIndex: 9
		})
		expect(detectComposerTrigger('go #gen', 7)).toEqual({
			kind: 'channel',
			query: 'gen',
			startIndex: 3,
			endIndex: 7
		})
		expect(detectComposerTrigger('/po', 3)?.kind).toBe('command')
		expect(detectComposerTrigger('email a@b', 10)).toBeNull()
		const wrapped = wrapComposerSelection('hello world', 6, 11, '**', '**')
		expect(wrapped.text).toBe('hello **world**')
	})

	test('groups messages within five minutes and formats day labels', () => {
		const now = new Date('2026-12-24T12:00:00.000Z')
		const a = makeMessage({ authorId: ME, createdAt: '2026-12-24T11:57:00.000Z' })
		const b = makeMessage({ authorId: ME, createdAt: '2026-12-24T11:59:00.000Z' })
		const old = makeMessage({ authorId: ME, createdAt: '2026-12-24T11:00:00.000Z' })
		expect(shouldGroupChatMessages(a, b)).toBe(true)
		expect(shouldGroupChatMessages(old, b)).toBe(false)
		expect(formatChatDayLabel('2026-12-24T09:00:00.000Z', now)).toBe('Today')
		expect(formatChatDayLabel('2026-12-23T09:00:00.000Z', now)).toBe('Yesterday')
	})
})

describe('ChatSession', () => {
	function makeSession(api: SharedChatApi, refreshDebounceMs = 20): ChatSession {
		return new ChatSession({ api, currentUserId: ME, refreshDebounceMs })
	}

	test('empty workspace stays empty (no phantom preview channel)', async () => {
		const base = createPreviewChatApi({ workspaceId: WS, currentUserId: ME })
		const api: SharedChatApi = { ...base, listChannels: async () => [] }
		const session = makeSession(api)
		await session.loadChannels()
		expect(session.getState().channels).toEqual([])
		expect(session.getState().channelsLoaded).toBe(true)
	})

	test('selectChannel loads detail + page, clears unread, and marks read', async () => {
		const base = createPreviewChatApi({ workspaceId: WS, currentUserId: ME })
		const readCalls: Array<{ channelId: string; seq: number }> = []
		const channel = makeChannel({ lastMsgSeq: 3, lastReadSeq: 0, unreadCount: 3, hasUnread: true })
		const api: SharedChatApi = {
			...base,
			listChannels: async () => [channel],
			getChannel: async () => channel,
			listMessages: async () => ({
				data: [makeMessage({ channelSeq: 3 }), makeMessage({ channelSeq: 2 })],
				nextBeforeSeq: 2,
				hasMore: true,
				lastMsgSeq: 3,
				lastRev: 5
			}),
			markChannelRead: async (channelId, seq) => {
				readCalls.push({ channelId, seq })
				return { channelId, lastReadSeq: seq, unreadCount: 0 }
			},
			listPinnedMessages: async () => [],
			listChannelBookmarks: async () => [],
			listChannelPolls: async () => [],
			getActiveChannelHuddle: async () => null
		}
		const session = makeSession(api)
		await session.loadChannels()
		await session.selectChannel(channel.id)
		await new Promise((resolve) => setTimeout(resolve, 5))
		const state = session.getState()
		expect(state.activeChannelId).toBe(channel.id)
		expect(state.messagesByChannel[channel.id]?.map((m) => m.channelSeq)).toEqual([2, 3])
		expect(state.pagesByChannel[channel.id]?.hasMore).toBe(true)
		expect(state.pagesByChannel[channel.id]?.nextBeforeSeq).toBe(2)
		expect(readCalls).toEqual([{ channelId: channel.id, seq: 3 }])
		expect(state.channels[0]?.unreadCount).toBe(0)
		expect(state.channels[0]?.lastReadSeq).toBe(3)
	})

	test('loadOlderMessages prepends earlier history and updates pagination', async () => {
		const base = createPreviewChatApi({ workspaceId: WS, currentUserId: ME })
		const channel = makeChannel({ lastMsgSeq: 60, lastReadSeq: 60 })
		const page1 = Array.from({ length: 10 }, (_, i) => makeMessage({ id: `m-${i + 51}`, channelSeq: i + 51 }))
		const page2 = Array.from({ length: 10 }, (_, i) => makeMessage({ id: `m-${i + 1}`, channelSeq: i + 1 }))
		const api: SharedChatApi = {
			...base,
			listChannels: async () => [channel],
			getChannel: async () => channel,
			listMessages: async (_channelId, opts) => {
				if (opts?.beforeSeq === 51) {
					return { data: page2, nextBeforeSeq: null, hasMore: false, lastMsgSeq: 60, lastRev: 60 }
				}
				return { data: page1, nextBeforeSeq: 51, hasMore: true, lastMsgSeq: 60, lastRev: 60 }
			},
			markChannelRead: async (channelId, seq) => ({ channelId, lastReadSeq: seq, unreadCount: 0 }),
			listPinnedMessages: async () => [],
			listChannelBookmarks: async () => [],
			listChannelPolls: async () => [],
			getActiveChannelHuddle: async () => null
		}
		const session = makeSession(api)
		await session.loadChannels()
		await session.selectChannel(channel.id)
		await new Promise((resolve) => setTimeout(resolve, 5))
		await session.loadOlderMessages(channel.id)
		const list = session.getState().messagesByChannel[channel.id] ?? []
		expect(list).toHaveLength(20)
		expect(list[0]?.channelSeq).toBe(1)
		expect(list[19]?.channelSeq).toBe(60)
		expect(session.getState().pagesByChannel[channel.id]?.hasMore).toBe(false)
	})

	test('active channel signal syncs delta, updates loaded thread replies, and marks read', async () => {
		const base = createPreviewChatApi({ workspaceId: WS, currentUserId: ME })
		const channel = makeChannel({
			lastMsgSeq: 2,
			lastRev: 1,
			lastReadSeq: 1,
			unreadCount: 1,
			hasUnread: true
		})
		const parent = makeMessage({ id: 'parent-1', channelSeq: 1, rev: 1, replyCount: 0 })
		const reply = makeMessage({
			id: 'reply-1',
			channelSeq: null,
			threadSeq: 1,
			rev: 2,
			threadParentId: 'parent-1',
			bodyText: 'first reply'
		})
		const readSeqs: number[] = []
		const api: SharedChatApi = {
			...base,
			listChannels: async () => [channel],
			getChannel: async () => channel,
			listMessages: async () => ({
				data: [parent],
				nextBeforeSeq: null,
				hasMore: false,
				lastMsgSeq: 2,
				lastRev: 1
			}),
			listThread: async () => ({ parent, replies: [] }),
			listChannelChanges: async () => ({
				changes: [reply],
				nextRev: 2,
				lastMsgSeq: 2,
				hasMore: false
			}),
			markChannelRead: async (channelId, seq) => {
				readSeqs.push(seq)
				return { channelId, lastReadSeq: seq, unreadCount: 0 }
			},
			listPinnedMessages: async () => [],
			listChannelBookmarks: async () => [],
			listChannelPolls: async () => [],
			getActiveChannelHuddle: async () => null
		}
		const session = makeSession(api)
		await session.loadChannels()
		await session.selectChannel(channel.id)
		await new Promise((resolve) => setTimeout(resolve, 5))
		await session.openThread(parent.id)
		await session.handleChatSignal({ channelId: channel.id, rev: 2, lastMsgSeq: 2 })
		expect(session.getState().threadsByParent[parent.id]?.replies.map((r) => r.id)).toEqual(['reply-1'])
		expect(session.getState().channels[0]?.lastRev).toBe(2)
		expect(readSeqs.length).toBeGreaterThan(0)
	})

	test('non-active signal patches unread optimistically then refreshes lists', async () => {
		const base = createPreviewChatApi({ workspaceId: WS, currentUserId: ME })
		const otherId = '0190a0b1-0000-7000-8000-000000000777'
		let listCalls = 0
		let unreadOnServer = 0
		const api: SharedChatApi = {
			...base,
			listChannels: async () => {
				listCalls += 1
				if (listCalls === 1) {
					return [
						makeChannel({
							id: otherId,
							name: 'random',
							lastMsgSeq: 3,
							lastRev: 3,
							lastReadSeq: 3
						})
					]
				}
				unreadOnServer = 2
				return [
					makeChannel({
						id: otherId,
						name: 'random',
						lastMsgSeq: 5,
						lastRev: 5,
						lastReadSeq: 3,
						unreadCount: unreadOnServer,
						hasUnread: true
					})
				]
			},
			listThreads: async () => []
		}
		const session = makeSession(api, 15)
		await session.loadChannels()
		await session.handleChatSignal({ channelId: otherId, rev: 5, lastMsgSeq: 5 })
		expect(session.getState().channels[0]?.unreadCount).toBe(2)
		await new Promise((resolve) => setTimeout(resolve, 60))
		expect(unreadOnServer).toBe(2)
		expect(session.getState().channels[0]?.unreadCount).toBe(2)
		expect(listCalls).toBeGreaterThanOrEqual(2)
	})

	test('sendMessage thread reply bumps parent replyCount and updates thread state', async () => {
		const base = createPreviewChatApi({ workspaceId: WS, currentUserId: ME })
		const session = makeSession(base)
		await session.loadChannels()
		await session.selectChannel(PREVIEW_CHAT_GENERAL_CHANNEL_ID)
		const parent = session.getState().messagesByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID]?.[0]
		expect(parent).toBeTruthy()
		if (!parent) return
		await session.openThread(parent.id)
		await session.sendMessage(PREVIEW_CHAT_GENERAL_CHANNEL_ID, {
			bodyText: 'thread reply',
			threadParentId: parent.id
		})
		const state = session.getState()
		expect(state.threadsByParent[parent.id]?.replies).toHaveLength(1)
		const updatedParent = state.messagesByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID]?.find(
			(m) => m.id === parent.id
		)
		expect(updatedParent?.replyCount).toBe(1)
	})

	test('thread reactions update both parent and reply state', async () => {
		const base = createPreviewChatApi({ workspaceId: WS, currentUserId: ME })
		const session = makeSession(base)
		await session.loadChannels()
		await session.selectChannel(PREVIEW_CHAT_GENERAL_CHANNEL_ID)
		const parent = session.getState().messagesByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID]?.[0]
		if (!parent) throw new Error('missing seed parent')
		await session.openThread(parent.id)
		await session.toggleReaction(parent.id, '🚀', false)
		const state = session.getState()
		expect(
			state.threadsByParent[parent.id]?.parent.reactions.some((r) => r.emoji === '🚀' && r.reactedByMe)
		).toBe(true)
		expect(
			state.messagesByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID]
				?.find((m) => m.id === parent.id)
				?.reactions.some((r) => r.emoji === '🚀')
		).toBe(true)
	})

	test('draft save replaces per channel/thread and empty text deletes', async () => {
		const session = makeSession(createPreviewChatApi({ workspaceId: WS, currentUserId: ME }))
		await session.loadChatV2Metadata()
		await session.saveDraft(PREVIEW_CHAT_GENERAL_CHANNEL_ID, { bodyText: 'first' })
		await session.saveDraft(PREVIEW_CHAT_GENERAL_CHANNEL_ID, { bodyText: 'second' })
		expect(session.getState().drafts).toHaveLength(1)
		expect(session.getState().drafts[0]?.bodyText).toBe('second')
		await session.saveDraft(PREVIEW_CHAT_GENERAL_CHANNEL_ID, {
			bodyText: 'thread draft',
			threadParentId: 'p1'
		})
		expect(session.getState().drafts).toHaveLength(2)
		await session.saveDraft(PREVIEW_CHAT_GENERAL_CHANNEL_ID, { bodyText: '' })
		expect(session.getState().drafts.map((d) => d.bodyText)).toEqual(['thread draft'])
	})

	test('markUnreadFromMessage sets unread baseline back to the given seq', async () => {
		const base = createPreviewChatApi({ workspaceId: WS, currentUserId: ME })
		const channel = makeChannel({ lastMsgSeq: 10, lastReadSeq: 10, unreadCount: 0 })
		const api: SharedChatApi = { ...base, listChannels: async () => [channel] }
		const session = makeSession(api)
		await session.loadChannels()
		session.markUnreadFromMessage(channel.id, 7)
		const updated = session.getState().channels[0]
		expect(updated?.lastReadSeq).toBe(6)
		expect(updated?.unreadCount).toBe(4)
		expect(updated?.hasUnread).toBe(true)
	})
})
