import type { ChatChannelDto, ChatMessageDto } from '@huriro/contracts'
import { beforeEach, describe, expect, it } from 'vitest'
import { clearChatChannelUnreadBaseline, recordChatChannelUnreadBaseline } from '../../chat-unread-baseline'
import { insertTextIntoChatComposer, registerChatComposerInserter } from './chat-composer-insertion'
import {
	CHAT_SCOPED_AI_LOADED_RANGE_LIMIT,
	captureChatChannelScope,
	captureChatThreadScope
} from './chat-scoped-ai-utils'

function channelFixture(patch: Partial<ChatChannelDto>): ChatChannelDto {
	return {
		id: 'channel-1',
		lastMsgSeq: 10,
		lastReadSeq: 7,
		unreadCount: 3,
		...patch
	} as ChatChannelDto
}

function messageWithSeq(seq: number): ChatMessageDto {
	return { id: `message-${seq}`, channelSeq: seq } as ChatMessageDto
}

describe('chat scoped scope capture', () => {
	beforeEach(() => {
		clearChatChannelUnreadBaseline('channel-1')
	})
	it('captures unread sequence bounds without mutating read state', () => {
		const channel = channelFixture({})
		const before = JSON.stringify(channel)

		const capture = captureChatChannelScope(channel, [])

		expect(capture).toMatchObject({
			rangeKind: 'unread',
			rangeCount: 3,
			scope: { type: 'chat_channel', channelId: 'channel-1', fromSeq: 8, toSeq: 10 }
		})
		expect(JSON.stringify(channel)).toBe(before)
	})

	it('uses memory-only pre-open provenance after the automatic read receipt advances', () => {
		recordChatChannelUnreadBaseline('channel-1', 7, 10)
		const channel = channelFixture({ lastMsgSeq: 12, lastReadSeq: 10, unreadCount: 0 })

		const capture = captureChatChannelScope(channel, [])

		expect(capture).toMatchObject({
			rangeKind: 'unread',
			scope: { type: 'chat_channel', channelId: 'channel-1', fromSeq: 8, toSeq: 12 }
		})
	})

	it('falls back to the bounded loaded range and never widens beyond fifty messages', () => {
		const channel = channelFixture({ lastMsgSeq: 60, lastReadSeq: 60, unreadCount: 0 })
		const messages = Array.from({ length: 60 }, (_, index) => messageWithSeq(index + 1))

		const capture = captureChatChannelScope(channel, messages)

		expect(capture?.rangeKind).toBe('loaded')
		expect(capture?.rangeCount).toBe(CHAT_SCOPED_AI_LOADED_RANGE_LIMIT)
		expect(capture?.scope).toEqual({ type: 'chat_channel', channelId: 'channel-1', fromSeq: 11, toSeq: 60 })
	})

	it('captures thread scope by parent id only', () => {
		expect(captureChatThreadScope('parent-1')).toEqual({
			scope: { type: 'chat_thread', parentMessageId: 'parent-1' },
			rangeKind: 'thread'
		})
	})
})

describe('chat composer insertion registry', () => {
	it('inserts only into a mounted composer and reports missing targets without sending', () => {
		const inserted: string[] = []
		const unregister = registerChatComposerInserter('composer-1', (text) => inserted.push(text))

		expect(insertTextIntoChatComposer('composer-1', 'reviewed draft')).toBe(true)
		expect(inserted).toEqual(['reviewed draft'])
		unregister()
		expect(insertTextIntoChatComposer('composer-1', 'must not appear')).toBe(false)
		expect(inserted).toEqual(['reviewed draft'])
	})
})
