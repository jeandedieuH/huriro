import type { DesktopNotificationInput, HuriroDesktopBridge } from '@huriro/contracts/desktop'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store/chat-store'
import {
	executeDesktopNotificationAction,
	executeDesktopNotificationReply
} from '@/features/notifications/desktop-notification-actions'
import { useNotificationArrivals } from '@/features/notifications/hooks/use-notification-arrivals'
import {
	desktopCategoryForNotification,
	isUrgentNotification,
	notificationRoutePath
} from '@/features/notifications/notification-routing'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { useUnreadBadge } from '@/lib/use-unread-badge'
import { urlBase64ToUint8Array } from '@/lib/web-push'
import { WorkspaceProvider } from '@/lib/workspace'
import { useDesktopNotificationsStore } from '@/stores/desktop-notifications-store'
import { useUiStore } from '@/stores/ui-store'

activateI18n('en')

describe('web notification routing & desktop action execution', () => {
	afterEach(() => {
		useUiStore.setState({ toasts: [] })
		useChatStore.setState({ channels: [], activeChannelId: null })
		delete window.huriroDesktop
		window.localStorage.removeItem('huriro-desktop-notifications')
		useDesktopNotificationsStore.setState({ preference: null, enabled: false })
		vi.restoreAllMocks()
	})

	it('routes every notification entityType consistently and classifies categories', () => {
		expect(notificationRoutePath({ entityType: 'channel', entityId: 'ch-1', metadata: {} })).toBe(
			'/chat?channel=ch-1'
		)
		expect(
			notificationRoutePath({
				entityType: 'chat_message',
				entityId: 'm-1',
				metadata: { channelId: 'ch-9' }
			})
		).toBe('/chat?channel=ch-9&message=m-1')
		expect(
			notificationRoutePath({
				entityType: 'mail_draft',
				entityId: 'd-1',
				metadata: { conversationId: 'conv-4' }
			})
		).toBe('/mail?conversation=conv-4')
		expect(notificationRoutePath({ entityType: 'agent_approval', entityId: 'app-7', metadata: {} })).toBe(
			'/approvals/app-7'
		)
		expect(
			notificationRoutePath({
				entityType: 'meeting_guest_request',
				entityId: 'req-1',
				metadata: { meetingId: 'meet-2' }
			})
		).toBe('/meetings?meeting=meet-2')
		expect(
			notificationRoutePath({
				entityType: 'project',
				entityId: 'proj-1',
				metadata: { projectKey: 'eng' }
			})
		).toBe('/projects/ENG')

		expect(desktopCategoryForNotification({ kind: 'approval.requested', entityType: 'agent_approval' })).toBe(
			'r2-approval'
		)
		expect(
			desktopCategoryForNotification({
				kind: 'meeting.waiting_room_knock',
				entityType: 'meeting_guest_request'
			})
		).toBe('waiting-room')
		expect(desktopCategoryForNotification({ kind: 'chat.dm', entityType: 'channel' })).toBe('chat')
		expect(isUrgentNotification({ kind: 'meeting.waiting_room_knock' })).toBe(true)
		expect(isUrgentNotification({ kind: 'task.status_changed' })).toBe(false)
	})

	it('converts base64url VAPID key to Uint8Array cleanly', () => {
		const raw = new Uint8Array([4, 1, 2, 3, 255])
		const b64url = btoa(String.fromCharCode(...raw))
			.replace(/\+/g, '-')
			.replace(/\//g, '_')
			.replace(/=+$/, '')
		expect(Array.from(urlBase64ToUint8Array(b64url))).toEqual([4, 1, 2, 3, 255])
	})

	it('sends real chat reply, approval decision, and waiting-room admission from desktop actions', async () => {
		const sendMessage = vi.fn(async () => ({}) as never)
		const decideApproval = vi.fn(async () => ({ status: 'executed' as const }) as never)
		const admitMeetingGuest = vi.fn(async () => ({}) as never)
		const denyMeetingGuest = vi.fn(async () => ({}) as never)
		const markNotificationRead = vi.fn(async () => {})
		const navigate = vi.fn()
		const pushToast = vi.fn()

		const rows = new Map([
			[
				'n-chat',
				{
					id: 'n-chat',
					entityType: 'channel',
					entityId: 'ch-123',
					metadata: { threadParentId: 'th-1' }
				}
			],
			[
				'n-approval',
				{
					id: 'n-approval',
					kind: 'approval.requested',
					entityType: 'agent_approval',
					entityId: 'app-9',
					metadata: {}
				}
			],
			[
				'n-guest',
				{
					id: 'n-guest',
					kind: 'meeting.waiting_room_knock',
					entityType: 'meeting_guest_request',
					entityId: 'req-4',
					metadata: { meetingId: 'meet-8', requestId: 'req-4' }
				}
			]
		])
		const deps = {
			api: { sendMessage, decideApproval, admitMeetingGuest, denyMeetingGuest },
			engine: {
				collections: {
					notifications: { get: (id: string) => rows.get(id) }
				} as never,
				markNotificationRead
			},
			navigate,
			pushToast
		}

		await executeDesktopNotificationReply(
			{
				notificationId: 'n-chat',
				serverId: 'srv-1',
				targetPath: '/chat?channel=ch-123',
				replyText: 'On my way!'
			},
			deps
		)
		expect(sendMessage).toHaveBeenCalledWith('ch-123', {
			bodyText: 'On my way!',
			threadParentId: 'th-1'
		})
		expect(markNotificationRead).toHaveBeenCalledWith('n-chat')

		await executeDesktopNotificationAction(
			{
				notificationId: 'n-approval',
				serverId: 'srv-1',
				actionId: 'approve',
				targetPath: '/approvals/app-9'
			},
			deps
		)
		expect(decideApproval).toHaveBeenCalledWith('app-9', { decision: 'approve' })

		await executeDesktopNotificationAction(
			{
				notificationId: 'n-guest',
				serverId: 'srv-1',
				actionId: 'admit',
				targetPath: '/meetings?meeting=meet-8'
			},
			deps
		)
		expect(admitMeetingGuest).toHaveBeenCalledWith('meet-8', 'req-4')
	})

	it('deduplicates chat unreads in document title badge and ignores resync toast storms', async () => {
		const boot = await createPreviewWorkspace()
		try {
			useChatStore.setState({
				channels: [
					{
						id: 'ch-1',
						workspaceId: boot.workspaceId,
						kind: 'dm',
						name: null,
						topic: '',
						lastMsgSeq: 5,
						lastReadSeq: 2,
						unreadCount: 3,
						mentionCount: 0,
						muted: false,
						notifyLevel: 'default',
						mutedUntil: null,
						archivedAt: null,
						createdAt: '',
						updatedAt: '',
						lastRev: 5,
						members: [],
						position: 'a'
					} as never
				]
			})
			boot.engine.collections.notificationsManaged.upsertMany([
				{
					id: '0190a0b1-0000-7000-8000-000000009001',
					workspaceId: boot.workspaceId,
					recipientUserId: boot.currentUserId,
					actorType: 'user',
					actorId: '0190a0b1-0000-7000-8000-000000009999',
					kind: 'chat.dm',
					entityType: 'channel',
					entityId: 'ch-1',
					title: 'DM',
					body: 'hi',
					metadata: {},
					readAt: null,
					archivedAt: null,
					createdAt: new Date().toISOString()
				},
				{
					id: '0190a0b1-0000-7000-8000-000000009002',
					workspaceId: boot.workspaceId,
					recipientUserId: boot.currentUserId,
					actorType: 'user',
					actorId: '0190a0b1-0000-7000-8000-000000009999',
					kind: 'task.assigned',
					entityType: 'task',
					entityId: '0190a0b1-0000-7000-8000-000000008001',
					title: 'Assigned task',
					body: '',
					metadata: {},
					readAt: null,
					archivedAt: null,
					createdAt: new Date().toISOString()
				},
				{
					id: '0190a0b1-0000-7000-8000-000000009003',
					workspaceId: boot.workspaceId,
					recipientUserId: boot.currentUserId,
					actorType: 'user',
					actorId: '0190a0b1-0000-7000-8000-000000009999',
					kind: 'task.assigned',
					entityType: 'task',
					entityId: '0190a0b1-0000-7000-8000-000000008002',
					title: 'Archived unread',
					body: '',
					metadata: {},
					readAt: null,
					archivedAt: new Date().toISOString(),
					createdAt: new Date().toISOString()
				}
			])

			const wrapper = ({ children }: { readonly children: ReactNode }) => (
				<SyncProvider engine={boot.engine}>
					<WorkspaceProvider boot={boot}>{children}</WorkspaceProvider>
				</SyncProvider>
			)

			renderHook(
				() => {
					useUnreadBadge('Huriro')
					useNotificationArrivals()
				},
				{ wrapper }
			)

			// 1 non-chat unread (archived excluded) + max(chatUnread=3, chatNotif=1) = 4
			const nonChat = boot.engine.collections.notifications.toArray.filter(
				(n) => n.archivedAt === null && n.readAt === null && !n.kind.startsWith('chat.')
			).length
			expect(document.title).toBe(`(${nonChat + 3}) Huriro`)
			// Mounting / hydrating existing rows must never fire arrival toasts.
			expect(useUiStore.getState().toasts.length).toBe(0)
		} finally {
			boot.engine.dispose()
		}
	})

	it('delivers native desktop notifications by default on Huriro Desktop, includes chat/comment kinds, clamps long payloads, and honors explicit opt-out', async () => {
		const boot = await createPreviewWorkspace()
		try {
			const showNotification = vi.fn(async () => {})
			window.huriroDesktop = {
				platform: 'win32',
				version: '1.2.8',
				showNotification,
				setBadgeCount: vi.fn(async () => {})
			} as unknown as HuriroDesktopBridge

			vi.spyOn(document, 'hasFocus').mockReturnValue(false)

			let emitBatch:
				| ((batch: {
						readonly changes: ReadonlyArray<{
							readonly entity: string
							readonly id: string
							readonly action: 'upsert' | 'delete' | 'grant' | 'revoke'
						}>
						readonly resync: boolean
				  }) => void)
				| null = null
			vi.spyOn(boot.engine, 'subscribeEntityChanges').mockImplementation((listener) => {
				emitBatch = listener as typeof emitBatch
				return () => {
					emitBatch = null
				}
			})

			const wrapper = ({ children }: { readonly children: ReactNode }) => (
				<SyncProvider engine={boot.engine}>
					<WorkspaceProvider boot={boot}>{children}</WorkspaceProvider>
				</SyncProvider>
			)

			renderHook(() => useNotificationArrivals(), { wrapper })
			if (!emitBatch) throw new Error('expected subscribeEntityChanges listener')
			const fireBatch = emitBatch as (batch: {
				readonly changes: ReadonlyArray<{
					readonly entity: string
					readonly id: string
					readonly action: 'upsert' | 'delete' | 'grant' | 'revoke'
				}>
				readonly resync: boolean
			}) => void

			const dmId = '0190a0b1-0000-7000-8000-000000009101'
			const chatMsgId = '0190a0b1-0000-7000-8000-000000009102'
			const longTaskId = '0190a0b1-0000-7000-8000-000000009103'
			const optedOutId = '0190a0b1-0000-7000-8000-000000009104'

			boot.engine.collections.notificationsManaged.upsertMany([
				{
					id: dmId,
					workspaceId: boot.workspaceId,
					recipientUserId: boot.currentUserId,
					actorType: 'user',
					actorId: '0190a0b1-0000-7000-8000-000000009999',
					kind: 'chat.dm',
					entityType: 'channel',
					entityId: 'ch-dm-1',
					title: 'Alex sent a direct message',
					body: 'Are you free for a quick sync?',
					metadata: { channelId: 'ch-dm-1' },
					readAt: null,
					archivedAt: null,
					createdAt: new Date().toISOString()
				},
				{
					id: chatMsgId,
					workspaceId: boot.workspaceId,
					recipientUserId: boot.currentUserId,
					actorType: 'user',
					actorId: '0190a0b1-0000-7000-8000-000000009999',
					kind: 'chat.message',
					entityType: 'channel',
					entityId: 'ch-gen-1',
					title: 'Alex posted in #general',
					body: 'Deployed v1.2.8',
					metadata: { channelId: 'ch-gen-1' },
					readAt: null,
					archivedAt: null,
					createdAt: new Date().toISOString()
				},
				{
					id: longTaskId,
					workspaceId: boot.workspaceId,
					recipientUserId: boot.currentUserId,
					actorType: 'user',
					actorId: '0190a0b1-0000-7000-8000-000000009999',
					kind: 'task.commented',
					entityType: 'task',
					entityId: '0190a0b1-0000-7000-8000-000000008103',
					title: 'T'.repeat(200),
					body: 'B'.repeat(700),
					metadata: {},
					readAt: null,
					archivedAt: null,
					createdAt: new Date().toISOString()
				}
			])

			fireBatch({
				resync: false,
				changes: [
					{ entity: 'notification', id: dmId, action: 'upsert' },
					{ entity: 'notification', id: chatMsgId, action: 'upsert' },
					{ entity: 'notification', id: longTaskId, action: 'upsert' }
				]
			})

			expect(showNotification).toHaveBeenCalledTimes(3)
			for (const [payload] of showNotification.mock.calls as unknown as Array<[DesktopNotificationInput]>) {
				expect(payload.title.length).toBeGreaterThanOrEqual(1)
				expect(payload.title.length).toBeLessThanOrEqual(140)
				expect(payload.body.length).toBeLessThanOrEqual(500)
				if (payload.routePath !== undefined) {
					expect(payload.routePath.length).toBeLessThanOrEqual(512)
				}
			}

			// Explicit opt-out on desktop must suppress native OS notifications.
			useDesktopNotificationsStore.getState().setEnabled(false)
			boot.engine.collections.notificationsManaged.upsertMany([
				{
					id: optedOutId,
					workspaceId: boot.workspaceId,
					recipientUserId: boot.currentUserId,
					actorType: 'user',
					actorId: '0190a0b1-0000-7000-8000-000000009999',
					kind: 'chat.dm',
					entityType: 'channel',
					entityId: 'ch-dm-1',
					title: 'Should be suppressed',
					body: 'Opted out',
					metadata: { channelId: 'ch-dm-1' },
					readAt: null,
					archivedAt: null,
					createdAt: new Date().toISOString()
				}
			])
			fireBatch({
				resync: false,
				changes: [{ entity: 'notification', id: optedOutId, action: 'upsert' }]
			})
			expect(showNotification).toHaveBeenCalledTimes(3)
		} finally {
			boot.engine.dispose()
		}
	})
})
