import { describe, expect, test } from 'bun:test'
import { taskWebHref } from '@huriro/contracts'
import { parseHuriroDeepLink, parseTaskDeepLink } from './deep-links'

const WS = '0190a0b1-0000-7000-8000-0000000000aa'
const UUID = '0190a0b1-0000-7000-8000-0000000000bb'

describe('taskWebHref producer', () => {
	test('readable keys get the nested canonical path with workspace param', () => {
		expect(taskWebHref(WS, 'ENG-123')).toBe(`/projects/ENG/tasks/ENG-123?workspace=${WS}`)
	})
	test('opaque refs get the flat fallback', () => {
		expect(taskWebHref(WS, UUID)).toBe(`/tasks?task=${UUID}&workspace=${WS}`)
	})
	test('segments are encoded', () => {
		expect(taskWebHref(WS, UUID)).not.toContain(' ')
	})
})

describe('parseTaskDeepLink', () => {
	test('canonical key link parses with workspace hint', () => {
		const res = parseTaskDeepLink(`/projects/ENG/tasks/ENG-123?workspace=${WS}`)
		expect(res).toEqual({ workspaceId: WS, ref: 'ENG-123', kind: 'key', canonicalPath: 'project' })
	})
	test('canonical flat fallback parses', () => {
		const res = parseTaskDeepLink(`/tasks?task=${UUID}&workspace=${WS}`)
		expect(res?.ref).toBe(UUID)
		expect(res?.kind).toBe('id')
	})
	test('absolute and custom-scheme URLs parse', () => {
		expect(
			parseTaskDeepLink(`https://app.huriro.example/projects/ENG/tasks/ENG-1?workspace=${WS}`)?.ref
		).toBe('ENG-1')
		expect(parseTaskDeepLink(`huriro://tasks?task=${UUID}`)?.ref).toBe(UUID)
	})
	test('legacy shapes parse', () => {
		expect(parseTaskDeepLink('/task/ENG-7')?.ref).toBe('ENG-7')
		expect(parseTaskDeepLink(`/tasks/${UUID}`)?.ref).toBe(UUID)
		expect(parseTaskDeepLink('/tasks/tasks/ENG-9')?.ref).toBe('ENG-9')
	})
	test('mismatched project key prefix rejects', () => {
		expect(parseTaskDeepLink('/projects/ENG/tasks/SEC-1')).toBeNull()
	})
	test('malformed refs reject — never a guess', () => {
		expect(parseTaskDeepLink('/tasks/tasks/not a ref')).toBeNull()
		expect(parseTaskDeepLink('/projects/ENG')).toBeNull()
		expect(parseTaskDeepLink('/tasks')).toBeNull()
		expect(parseTaskDeepLink('')).toBeNull()
	})
	test('round-trip: every producer href parses back', () => {
		for (const ref of ['ENG-123', UUID]) {
			const parsed = parseTaskDeepLink(taskWebHref(WS, ref))
			expect(parsed?.ref).toBe(ref)
			expect(parsed?.workspaceId).toBe(WS)
		}
	})
})

describe('parseHuriroDeepLink (native)', () => {
	test('canonical key link routes to the native task screen preserving workspace', () => {
		const res = parseHuriroDeepLink(`https://app.huriro.example/projects/ENG/tasks/ENG-123?workspace=${WS}`)
		expect(res?.kind).toBe('task')
		if (res?.kind === 'task') {
			expect(res.id).toBe('ENG-123')
			expect(res.href).toContain('workspace=')
		}
	})
	test('flat fallback with query routes natively', () => {
		const res = parseHuriroDeepLink(`/tasks?task=${UUID}&workspace=${WS}`)
		expect(res?.kind).toBe('task')
		if (res?.kind === 'task') expect(res.id).toBe(UUID)
	})
	test('legacy producer shape keeps working', () => {
		const res = parseHuriroDeepLink('/tasks/tasks/ENG-5')
		expect(res?.kind).toBe('task')
		if (res?.kind === 'task') expect(res.id).toBe('ENG-5')
	})
	test('unrelated paths and query-form chat deep links parse or reject safely', () => {
		expect(parseHuriroDeepLink('javascript:alert(1)')).toBeNull()
		expect(parseHuriroDeepLink('/chat/aa-bb')?.kind).toBe('chat')
		expect(parseHuriroDeepLink('/chat?channel=ch-1&view=canvas')).toEqual({
			kind: 'chat',
			channelId: 'ch-1',
			href: '/chat/ch-1'
		})
		expect(parseHuriroDeepLink('/chat?channel=ch-1&view=board')).toEqual({
			kind: 'chat',
			channelId: 'ch-1',
			href: '/chat/ch-1'
		})
		expect(parseHuriroDeepLink('/chat?channel=ch-1&message=msg-9')).toEqual({
			kind: 'chat',
			channelId: 'ch-1',
			href: '/chat/ch-1?messageId=msg-9'
		})
	})
	test('approval deep links target the dedicated native approval screen with workspace hint', () => {
		expect(parseHuriroDeepLink(`/approvals/${UUID}?workspace=${WS}`)).toEqual({
			kind: 'approval',
			id: UUID,
			href: `/approval/${UUID}?workspace=${WS}`
		})
		expect(parseHuriroDeepLink(`huriro://approval/${UUID}`)).toEqual({
			kind: 'approval',
			id: UUID,
			href: `/approval/${UUID}`
		})
	})

	test('assistant deep links carry an optional bounded prompt', () => {
		expect(parseHuriroDeepLink('huriro://ai')).toEqual({ kind: 'ai', href: '/(tabs)/inbox' })
		expect(parseHuriroDeepLink('/ai?prompt=Summarize%20my%20queue')).toEqual({
			kind: 'ai',
			href: '/(tabs)/inbox',
			prompt: 'Summarize my queue'
		})
		expect(parseHuriroDeepLink(`/assistant?prompt=${'x'.repeat(3000)}`)).toMatchObject({
			kind: 'ai'
		})
	})

	test('project directory, project home sections, and tasks trash parse cleanly', () => {
		expect(parseHuriroDeepLink('https://app.huriro.xyz/projects')).toEqual({
			kind: 'projects',
			href: '/projects'
		})
		expect(parseHuriroDeepLink('/projects/archived')).toEqual({
			kind: 'projects',
			archived: true,
			href: '/projects?archived=1'
		})
		expect(parseHuriroDeepLink('/projects/eng')).toEqual({
			kind: 'project',
			key: 'ENG',
			href: '/projects/ENG'
		})
		expect(parseHuriroDeepLink('/projects/eng/modules')).toEqual({
			kind: 'project',
			key: 'ENG',
			section: 'modules',
			href: '/projects/ENG?section=modules'
		})
		expect(parseHuriroDeepLink('/projects/eng/settings')).toEqual({
			kind: 'project',
			key: 'ENG',
			section: 'settings',
			href: '/projects/ENG/settings'
		})
		expect(parseHuriroDeepLink('/tasks/trash')).toEqual({
			kind: 'tasks_trash',
			href: '/tasks-trash'
		})
	})
})
