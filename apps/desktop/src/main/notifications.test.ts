import { describe, expect, it } from 'bun:test'
import { redactNotificationWhenLocked } from './app-lock-policy'
import {
	buildElectronNotificationOptions,
	buildFallbackNotificationOptions,
	buildNotificationSpec,
	createPendingNotificationQueue,
	getNotificationCapabilities,
	hasRichNotificationOptions,
	MAX_WINDOWS_TOAST_IDENTIFIER_LEN,
	sanitizeNotificationRoute,
	shouldFocusBeforeNotificationAction
} from './notifications-policy'

describe('sanitizeNotificationRoute', () => {
	it('allows safe relative app paths', () => {
		expect(sanitizeNotificationRoute('/inbox')).toBe('/inbox')
		expect(sanitizeNotificationRoute('/tasks?task=ENG-12')).toBe('/tasks?task=ENG-12')
		expect(sanitizeNotificationRoute('/docs/spec#comments')).toBe('/docs/spec#comments')
	})

	it('rejects protocol-relative, absolute, traversal, and backslash paths', () => {
		expect(sanitizeNotificationRoute(undefined)).toBeNull()
		expect(sanitizeNotificationRoute('//evil.com')).toBeNull()
		expect(sanitizeNotificationRoute('https://evil.com')).toBeNull()
		expect(sanitizeNotificationRoute('/docs/../admin')).toBeNull()
		expect(sanitizeNotificationRoute('/docs/%2e%2e/admin')).toBeNull()
		expect(sanitizeNotificationRoute('/a\\b')).toBeNull()
	})
})

describe('getNotificationCapabilities & buildNotificationSpec', () => {
	it('enables inline reply on macOS/Windows and falls back cleanly on Linux', () => {
		expect(getNotificationCapabilities('darwin')).toEqual({
			supportsInlineReply: true,
			supportsActions: true
		})
		expect(getNotificationCapabilities('win32')).toEqual({
			supportsInlineReply: true,
			supportsActions: true
		})
		expect(getNotificationCapabilities('linux')).toEqual({
			supportsInlineReply: false,
			supportsActions: true
		})

		const macSpec = buildNotificationSpec(
			{ title: 'DM', body: 'Hello', category: 'chat', hasReply: true, routePath: '/chat?channel=dm-1' },
			'darwin'
		)
		expect(macSpec.hasReply).toBe(true)
		expect(macSpec.replyPlaceholder).toBe('Write a reply…')

		const linuxSpec = buildNotificationSpec(
			{ title: 'DM', body: 'Hello', category: 'chat', hasReply: true, routePath: '/chat?channel=dm-1' },
			'linux'
		)
		expect(linuxSpec.hasReply).toBe(false)
		expect(linuxSpec.replyPlaceholder).toBeUndefined()
	})

	it('populates default R2 approval and waiting-room actions capped at 3', () => {
		const r2 = buildNotificationSpec(
			{ title: 'Agent Approval', body: 'Delete stale branch?', category: 'r2-approval' },
			'darwin'
		)
		expect(r2.actions.map((a) => a.id)).toEqual(['approve', 'deny', 'review'])
		expect(r2.requireFocusForDestructive).toBe(true)

		const waiting = buildNotificationSpec(
			{ title: 'Waiting Room', body: 'Alex wants to join', category: 'waiting-room' },
			'win32'
		)
		expect(waiting.actions.map((a) => a.id)).toEqual(['admit', 'deny', 'open'])
		expect(waiting.requireFocusForDestructive).toBe(false)
	})

	it('gates focus requirement for review/open and destructive R2 actions', () => {
		expect(shouldFocusBeforeNotificationAction({ id: 'review', label: 'Review' }, false)).toBe(true)
		expect(shouldFocusBeforeNotificationAction({ id: 'open', label: 'Open' }, false)).toBe(true)
		expect(
			shouldFocusBeforeNotificationAction({ id: 'approve', label: 'Approve', destructive: true }, true)
		).toBe(true)
		expect(
			shouldFocusBeforeNotificationAction({ id: 'approve', label: 'Approve', destructive: true }, false)
		).toBe(false)
		expect(shouldFocusBeforeNotificationAction({ id: 'deny', label: 'Deny' }, true)).toBe(false)
	})
})

describe('createPendingNotificationQueue', () => {
	it('isolates queued items per server, enforces cap, and drains in FIFO order', () => {
		const queue = createPendingNotificationQueue(2)
		queue.enqueue('server-a', {
			kind: 'reply',
			payload: { notificationId: 'n1', serverId: 'server-a', targetPath: '/chat', replyText: 'first' }
		})
		queue.enqueue('server-a', {
			kind: 'reply',
			payload: { notificationId: 'n2', serverId: 'server-a', targetPath: '/chat', replyText: 'second' }
		})
		queue.enqueue('server-a', {
			kind: 'reply',
			payload: { notificationId: 'n3', serverId: 'server-a', targetPath: '/chat', replyText: 'third' }
		})
		queue.enqueue('server-b', {
			kind: 'action',
			payload: { notificationId: 'n4', serverId: 'server-b', actionId: 'admit', targetPath: '/meet/abc' }
		})

		expect(queue.count('server-a')).toBe(2)
		expect(queue.count('server-b')).toBe(1)
		expect(queue.count()).toBe(3)

		const drainedA = queue.drain('server-a')
		expect(drainedA.map((i) => i.payload.notificationId)).toEqual(['n2', 'n3'])
		expect(queue.count('server-a')).toBe(0)
		expect(queue.count('server-b')).toBe(1)

		queue.clearServer('server-b')
		expect(queue.count()).toBe(0)
	})

	it('strips body, inline reply, and action buttons when app lock is engaged', () => {
		const redacted = redactNotificationWhenLocked(
			{
				title: 'Secret Approval',
				body: 'Transfer $10,000',
				category: 'r2-approval',
				hasReply: true
			},
			true
		)
		const spec = buildNotificationSpec(redacted, 'darwin')
		expect(spec.body).toBe('Unlock Huriro to view notification')
		expect(spec.hasReply).toBe(false)
		expect(spec.actions).toEqual([])
	})

	it('clamps Windows toast Tag/Group identifiers to 64 chars and produces a minimal fallback spec', () => {
		const longId = `notif-${'a'.repeat(100)}`
		const longServerId = `srv-${'b'.repeat(80)}`
		const spec = buildNotificationSpec(
			{
				notificationId: longId,
				title: 'New DM',
				body: 'Ping',
				category: 'chat',
				hasReply: true,
				routePath: '/chat?channel=dm-1'
			},
			'win32'
		)
		const winOpts = buildElectronNotificationOptions(
			spec,
			{ serverId: longServerId, serverLabel: 'Huriro Cloud' },
			'win32'
		)
		expect(winOpts.id?.length).toBe(MAX_WINDOWS_TOAST_IDENTIFIER_LEN)
		expect(winOpts.groupId?.length).toBe(MAX_WINDOWS_TOAST_IDENTIFIER_LEN)
		expect(winOpts.groupTitle).toBe('Huriro Cloud')
		expect(winOpts.hasReply).toBe(true)
		expect(hasRichNotificationOptions(winOpts)).toBe(true)

		const fallback = buildFallbackNotificationOptions(spec)
		expect(fallback).toEqual({ title: 'New DM', body: 'Ping', silent: false })
	})
})
