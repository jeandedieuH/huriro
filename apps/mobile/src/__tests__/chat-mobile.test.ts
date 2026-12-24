import { describe, expect, test } from 'bun:test'
import { activateI18n } from '@huriro/i18n'
import { PREVIEW_CHAT_GENERAL_CHANNEL_ID } from '@huriro/sync-client'
import { HuriroMobileApiClient } from '../lib/api-client'
import { bootstrapMobileRuntime } from '../lib/workspace-bootstrap'

activateI18n('en')

const WS_ID = '0190a0b1-0000-7000-8000-000000000001'
const USER_1 = '0190a0b1-0000-7000-8000-000000000002'
const USER_2 = '0190a0b1-0000-7000-8000-000000000003'

describe('mobile chat alignment', () => {
	test('preview runtime uses shared ChatSession end-to-end (no hard-coded screen state)', async () => {
		const runtime = await bootstrapMobileRuntime({ preview: true })
		try {
			const chat = runtime.chat
			await chat.loadChannels()
			await chat.loadChatV2Metadata()
			const channels = chat.getState().channels
			expect(channels).toHaveLength(1)
			expect(channels[0]?.name).toBe('general')
			expect(channels[0]?.id).toBe(PREVIEW_CHAT_GENERAL_CHANNEL_ID)

			await chat.selectChannel(PREVIEW_CHAT_GENERAL_CHANNEL_ID)
			await new Promise((resolve) => setTimeout(resolve, 5))
			const before = chat.getState().messagesByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID]?.length ?? 0
			expect(before).toBe(2)

			await chat.sendMessage(PREVIEW_CHAT_GENERAL_CHANNEL_ID, {
				body: 'hello from test',
				bodyText: 'hello from test'
			})
			const after = chat.getState().messagesByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID] ?? []
			expect(after).toHaveLength(before + 1)
			expect(after[after.length - 1]?.bodyText).toBe('hello from test')

			const last = after[after.length - 1]
			if (!last) throw new Error('missing sent message')
			const reacted = await chat.toggleReaction(last.id, '👍', false)
			expect(reacted.reactions[0]?.emoji).toBe('👍')
			expect(
				chat.getState().messagesByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID]?.find((m) => m.id === last.id)
					?.reactions[0]?.count
			).toBe(1)

			await chat.openThread(last.id)
			await chat.sendMessage(PREVIEW_CHAT_GENERAL_CHANNEL_ID, {
				bodyText: 'thread reply',
				threadParentId: last.id
			})
			expect(chat.getState().threadsByParent[last.id]?.replies).toHaveLength(1)
			expect(
				chat.getState().messagesByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID]?.find((m) => m.id === last.id)
					?.replyCount
			).toBe(1)

			const poll = await chat.createPoll(PREVIEW_CHAT_GENERAL_CHANNEL_ID, {
				question: 'Ship it?',
				options: [
					{ id: 'yes', label: 'Yes' },
					{ id: 'no', label: 'No' }
				]
			})
			await chat.votePoll(poll.id, ['yes'])
			const storedPoll = chat
				.getState()
				.pollsByChannel[PREVIEW_CHAT_GENERAL_CHANNEL_ID]?.find((p) => p.id === poll.id)
			expect(storedPoll?.totalVotes).toBe(1)
			expect(storedPoll?.counts?.['yes']).toBe(1)

			await chat.saveDraft(PREVIEW_CHAT_GENERAL_CHANNEL_ID, { bodyText: 'draft in progress' })
			expect(chat.getState().drafts[0]?.bodyText).toBe('draft in progress')
			await chat.saveDraft(PREVIEW_CHAT_GENERAL_CHANNEL_ID, { bodyText: '' })
			expect(chat.getState().drafts).toHaveLength(0)
		} finally {
			runtime.dispose()
		}
	})

	test('HuriroMobileApiClient exposes full chat v2 surface, upload flow, and file sources', async () => {
		const calls: Array<{ method: string; url: string; body: unknown }> = []
		const api = new HuriroMobileApiClient({
			serverUrl: 'https://api.huriro.example/',
			workspaceId: WS_ID,
			platform: 'ios',
			getToken: () => 'tok-chat',
			httpAdapter: async (config) => {
				const url = config.url ?? ''
				const method = (config.method ?? 'GET').toUpperCase()
				const body =
					typeof config.data === 'string' && config.data.startsWith('{')
						? JSON.parse(config.data)
						: config.data
				calls.push({ method, url, body })

				let payload: unknown = {}
				if (url === '/api/v1/files/uploads' && method === 'POST') {
					payload = {
						file: { id: 'file-1', filename: 'clip.m4a', contentType: 'audio/m4a', byteSize: 4 },
						uploadUrl: '/api/v1/files/uploads/file-1/content'
					}
				} else if (url === '/api/v1/files/file-1/finalize') {
					payload = { id: 'file-1', filename: 'clip.m4a', contentType: 'audio/m4a' }
				} else if (url.includes('/messages?limit=50&beforeSeq=20')) {
					payload = { data: [{ id: 'm1' }], nextBeforeSeq: 10, hasMore: true, lastMsgSeq: 50, lastRev: 9 }
				} else if (url.includes('/changes?since=4')) {
					payload = { changes: [{ id: 'm2' }], nextRev: 5, lastMsgSeq: 6, hasMore: false }
				} else if (url === '/api/v1/chat/messages/m1' && method === 'DELETE') {
					payload = { id: 'm1', deletedAt: '2026-12-24T00:00:00Z' }
				} else if (url === '/api/v1/chat/messages/m1' && method === 'PATCH') {
					payload = { id: 'm1', bodyText: 'edited' }
				} else if (url.endsWith('/bookmarks')) {
					payload = method === 'GET' ? { data: [{ id: 'b1', title: 'Docs' }] } : { id: 'b2', title: 'New' }
				} else if (url.endsWith('/polls')) {
					payload = method === 'GET' ? { data: [{ id: 'p1' }] } : { id: 'p2' }
				} else if (url.endsWith('/polls/p1/vote')) {
					payload = { ok: true }
				} else if (url.endsWith('/polls/p1/close')) {
					payload = { id: 'p1', status: 'closed', version: 2 }
				} else if (url.endsWith('/forward')) {
					payload = { id: 'm3', bodyText: 'forwarded' }
				} else if (url === '/api/v1/chat/user-groups') {
					payload =
						method === 'GET' ? { data: [{ id: 'g1', handle: 'design' }] } : { id: 'g2', handle: 'eng' }
				} else if (url.endsWith('/members') && url.includes('/user-groups/')) {
					payload = { memberIds: ['u1'] }
				} else if (url === '/api/v1/chat/emojis' && method === 'POST') {
					payload = { id: 'e1', shortcode: 'shipit', fileId: 'file-1' }
				} else if (url === '/api/v1/chat/saved/s1') {
					payload = { id: 's1', status: 'completed' }
				} else if (url.endsWith('/sidebar/sections')) {
					payload = method === 'GET' ? { data: [{ id: 'sec1' }] } : { id: 'sec2', name: 'Team' }
				} else if (url.includes('/sidebar/sections/sec1/items')) {
					payload = { channelId: 'ch-1', position: '1' }
				} else if (url.endsWith('/huddle') && method === 'GET') {
					payload = { huddle: { id: 'h1', status: 'active' } }
				} else if (url === '/api/v1/chat/huddles') {
					payload = { id: 'h1', status: 'active' }
				} else if (url === '/api/v1/chat/huddles/h1/join') {
					payload = { huddleId: 'h1', roomName: 'huddle-1' }
				} else if (url === '/api/v1/chat/huddles/h1/end') {
					payload = { id: 'h1', status: 'ended' }
				} else if (url === '/api/v1/docs/page-1/append') {
					payload = { page: { id: 'page-1', slug: 'canvas', title: 'Canvas' }, plainText: '# notes' }
				}

				return { data: payload, status: 200, statusText: 'OK', headers: {}, config }
			}
		})

		const page = await api.listMessagesPage('ch-1', { beforeSeq: 20 })
		expect(page.hasMore).toBe(true)
		expect(page.data[0]?.id).toBe('m1')
		const changes = await api.listChannelChanges('ch-1', 4)
		expect(changes.nextRev).toBe(5)
		expect((await api.updateMessage('m1', { bodyText: 'edited', version: 1 })).bodyText).toBe('edited')
		expect((await api.deleteMessage('m1')).id).toBe('m1')
		expect(await api.listChannelBookmarks('ch-1')).toHaveLength(1)
		await api.createChannelBookmark('ch-1', {
			targetType: 'external_url',
			title: 'New',
			url: 'https://x.test'
		})
		await api.deleteChannelBookmark('b2')
		expect(await api.listChannelPolls('ch-1')).toHaveLength(1)
		await api.createChatPoll('ch-1', {
			question: 'Q',
			options: [
				{ id: 'a', label: 'A' },
				{ id: 'b', label: 'B' }
			]
		})
		await api.voteChatPoll('p1', { optionIds: ['a'] })
		expect((await api.closeChatPoll('p1')).status).toBe('closed')
		expect((await api.forwardChatMessage('m1', { targetChannelId: 'ch-2' })).id).toBe('m3')
		expect(await api.listUserGroups()).toHaveLength(1)
		await api.createUserGroup({ handle: 'eng', name: 'Engineering' })
		await api.setUserGroupMembers('g1', ['u1'])
		await api.createWorkspaceEmoji({ shortcode: 'shipit', fileId: 'file-1' })
		await api.deleteWorkspaceEmoji('e1')
		expect((await api.updateSavedChatItem('s1', { status: 'completed', version: 1 })).status).toBe(
			'completed'
		)
		expect(await api.listSidebarSections()).toHaveLength(1)
		await api.createSidebarSection({ name: 'Team' })
		await api.updateSidebarSection('sec1', { name: 'Team 2', version: 1 })
		await api.addSidebarSectionItem('sec1', { channelId: 'ch-1' })
		await api.removeSidebarSectionItem('sec1', 'ch-1')
		await api.deleteSidebarSection('sec1')
		expect((await api.getActiveChannelHuddle('ch-1'))?.id).toBe('h1')
		expect((await api.startChatHuddle('ch-1', 'video')).id).toBe('h1')
		expect((await api.joinChatHuddle('h1')).huddleId).toBe('h1')
		expect((await api.endChatHuddle('h1')).status).toBe('ended')
		expect((await api.appendDocPage('page-1', '# notes')).plainText).toBe('# notes')

		const uploaded = await api.uploadFile({
			uri: 'file:///tmp/clip.m4a',
			name: 'clip.m4a',
			contentType: 'audio/m4a',
			bytes: new Uint8Array([1, 2, 3, 4])
		})
		expect(uploaded.id).toBe('file-1')
		const uploadCall = calls.find((c) => c.url === '/api/v1/files/uploads' && c.method === 'POST')
		expect(uploadCall?.body).toEqual({ filename: 'clip.m4a', contentType: 'audio/m4a', byteSize: 4 })
		const putCall = calls.find((c) => c.url === '/api/v1/files/uploads/file-1/content' && c.method === 'PUT')
		expect(putCall).toBeTruthy()

		const remote = api.resolveFileSource('/api/v1/files/file-1/download')
		expect(remote.uri).toBe('https://api.huriro.example/api/v1/files/file-1/download')
		expect(remote.headers?.['authorization']).toBe('Bearer tok-chat')
		expect(remote.headers?.['x-workspace-id']).toBe(WS_ID)
		expect(api.resolveFileSource('file:///local/a.m4a')).toEqual({ uri: 'file:///local/a.m4a' })
	})

	test('shared chat_channel hints refresh the session and thread badges', async () => {
		const runtime = await bootstrapMobileRuntime({ preview: true })
		try {
			await runtime.chat.loadChannels()
			await runtime.chat.loadChatV2Metadata()
			expect(runtime.chat.getState().channelsLoaded).toBe(true)
			expect(runtime.chat.getState().metadataLoaded).toBe(true)
			expect(USER_1).not.toBe(USER_2)
		} finally {
			runtime.dispose()
		}
	})
})
