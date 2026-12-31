import { describe, expect, test } from 'bun:test'
import { createSharedMeetingsApi } from '@huriro/sync-client'
import { useMobileMeetingsStore } from '../stores/meetings-store'

describe('Mobile meetings API & store collaboration state', () => {
	test('shared meetings API sends attachmentFileIds and manages meeting boards', async () => {
		const requests: Array<{ path: string; method: string; body?: unknown }> = []
		const api = createSharedMeetingsApi(async <T>(path: string, init?: RequestInit): Promise<T> => {
			const method = init?.method ?? 'GET'
			const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
			requests.push({ path, method, body })
			if (path.endsWith('/chat') && method === 'POST') {
				return {
					id: 'msg-1',
					meetingId: 'm-1',
					senderName: 'Ada',
					bodyText: 'Check this file',
					attachments: [
						{
							fileId: 'f-1',
							filename: 'deck.pdf',
							contentType: 'application/pdf',
							byteSize: 1024,
							scanStatus: 'clean',
							downloadUrl: '/api/v1/files/f-1/download'
						}
					],
					createdAt: '2026-12-31T12:00:00.000Z'
				} as T
			}
			if (path.endsWith('/boards') && method === 'GET') {
				return {
					data: [
						{
							meetingId: 'm-1',
							pageId: 'b-1',
							title: 'Architecture Board',
							slug: 'architecture-board',
							attachedBy: 'u-1',
							createdAt: '2026-12-31T12:00:00.000Z',
							canWrite: true
						}
					]
				} as T
			}
			if (path.endsWith('/boards') && method === 'POST') {
				return {
					data: {
						meetingId: 'm-1',
						pageId: 'b-2',
						title: 'New Board',
						slug: 'new-board',
						attachedBy: 'u-1',
						createdAt: '2026-12-31T12:01:00.000Z',
						canWrite: true
					}
				} as T
			}
			if (path.endsWith('/boards/attach') && method === 'POST') {
				return {
					data: {
						meetingId: 'm-1',
						pageId: 'b-3',
						title: 'Existing Board',
						slug: 'existing-board',
						attachedBy: 'u-1',
						createdAt: '2026-12-31T12:02:00.000Z',
						canWrite: true
					}
				} as T
			}
			return {} as T
		})

		const sent = await api.postMeetingChat('m-1', 'Check this file', { attachmentFileIds: ['f-1'] })
		expect(sent.attachments?.[0]?.filename).toBe('deck.pdf')
		expect(requests[0]?.body).toEqual({ bodyText: 'Check this file', attachmentFileIds: ['f-1'] })

		const boards = await api.listMeetingBoards('m-1')
		expect(boards).toHaveLength(1)

		const created = await api.createMeetingBoard('m-1', { title: 'New Board' })
		expect(created.pageId).toBe('b-2')

		const attached = await api.attachMeetingBoard('m-1', 'b-3')
		expect(attached.pageId).toBe('b-3')
	})

	test('mobile meetings store preserves channelId and updates/resets minimized call badges', async () => {
		const store = useMobileMeetingsStore.getState()
		store.clearCall()

		await store.startOrJoinChannelHuddle(null as never, {
			channelId: 'chan-42',
			title: '#product huddle',
			audioOnly: false,
			isPreview: true
		})

		expect(useMobileMeetingsStore.getState().activeCall?.channelId).toBe('chan-42')
		expect(useMobileMeetingsStore.getState().badges).toEqual({
			unreadChatCount: 0,
			raisedHandCount: 0,
			hasActiveWhiteboard: false,
			hasActiveScreenShare: false
		})

		useMobileMeetingsStore.getState().setBadges({
			unreadChatCount: 3,
			raisedHandCount: 2,
			hasActiveWhiteboard: true,
			hasActiveScreenShare: true
		})
		expect(useMobileMeetingsStore.getState().badges).toEqual({
			unreadChatCount: 3,
			raisedHandCount: 2,
			hasActiveWhiteboard: true,
			hasActiveScreenShare: true
		})

		useMobileMeetingsStore.getState().clearCall()
		expect(useMobileMeetingsStore.getState().activeCall).toBeNull()
		expect(useMobileMeetingsStore.getState().badges.unreadChatCount).toBe(0)
		expect(useMobileMeetingsStore.getState().badges.raisedHandCount).toBe(0)
	})
})
