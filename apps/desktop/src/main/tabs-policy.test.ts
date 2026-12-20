import { describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	computeContentLayout,
	createTabStateManager,
	createTabsStateStore,
	extractTrustedPath,
	MAX_CLOSED_TABS,
	SERVER_RAIL_WIDTH,
	SPLIT_DIVIDER_WIDTH,
	sanitizeRestorablePath,
	TAB_BAR_HEIGHT
} from './tabs-policy'

describe('sanitizeRestorablePath & extractTrustedPath', () => {
	it('preserves safe app paths and filters transient auth routes', () => {
		expect(sanitizeRestorablePath('/inbox?tab=mentions#top')).toBe('/inbox?tab=mentions#top')
		expect(sanitizeRestorablePath('/auth/callback?code=123')).toBe('/')
		expect(sanitizeRestorablePath('/reset-password')).toBe('/')
		expect(sanitizeRestorablePath('/auth/magic/')).toBe('/')
		expect(sanitizeRestorablePath('/oauth/callback')).toBe('/')
	})

	it('rejects protocol-relative, backslash, and traversal paths', () => {
		expect(sanitizeRestorablePath('//evil.example/phish')).toBe('/')
		expect(sanitizeRestorablePath('/docs/../admin')).toBe('/')
		expect(sanitizeRestorablePath('/docs\\secret')).toBe('/')
		expect(sanitizeRestorablePath('https://evil.example')).toBe('/')
	})

	it('extracts paths only from matching trusted origins', () => {
		expect(extractTrustedPath('https://app.huriro.xyz/tasks/ENG-1?open=1', 'https://app.huriro.xyz')).toBe(
			'/tasks/ENG-1?open=1'
		)
		expect(extractTrustedPath('https://app.huriro.xyz/auth/callback?code=x', 'https://app.huriro.xyz')).toBe(
			'/'
		)
		expect(extractTrustedPath('https://evil.example/tasks', 'https://app.huriro.xyz')).toBeNull()
	})
})

describe('computeContentLayout', () => {
	it('computes single-pane layout with and without server rail', () => {
		const withoutRail = computeContentLayout({
			width: 1200,
			height: 800,
			showServerRail: false,
			splitRatio: null
		})
		expect(withoutRail.primaryRect).toEqual({
			x: 0,
			y: TAB_BAR_HEIGHT,
			width: 1200,
			height: 800 - TAB_BAR_HEIGHT
		})
		expect(withoutRail.secondaryRect).toBeNull()
		expect(withoutRail.dividerRect).toBeNull()

		const withRail = computeContentLayout({
			width: 1200,
			height: 800,
			showServerRail: true,
			splitRatio: null
		})
		expect(withRail.primaryRect).toEqual({
			x: SERVER_RAIL_WIDTH,
			y: TAB_BAR_HEIGHT,
			width: 1200 - SERVER_RAIL_WIDTH,
			height: 800 - TAB_BAR_HEIGHT
		})
	})

	it('computes non-overlapping split-view panes and clamps extreme ratios', () => {
		const split = computeContentLayout({
			width: 1006,
			height: 736,
			showServerRail: false,
			splitRatio: 0.5
		})
		expect(split.primaryRect).toEqual({ x: 0, y: TAB_BAR_HEIGHT, width: 500, height: 700 })
		expect(split.dividerRect).toEqual({
			x: 500,
			y: TAB_BAR_HEIGHT,
			width: SPLIT_DIVIDER_WIDTH,
			height: 700
		})
		expect(split.secondaryRect).toEqual({
			x: 500 + SPLIT_DIVIDER_WIDTH,
			y: TAB_BAR_HEIGHT,
			width: 500,
			height: 700
		})

		const clampedLow = computeContentLayout({
			width: 1006,
			height: 736,
			showServerRail: false,
			splitRatio: 0.01
		})
		expect(clampedLow.primaryRect.width).toBe(200)
	})
})

describe('createTabStateManager', () => {
	it('handles create, close, MRU reopen stack (bounded), and Mod+1..9 activation', () => {
		const manager = createTabStateManager()
		const t1 = manager.createTab({ id: 't1', serverId: 's1', path: '/inbox', title: 'Inbox' })
		const t2 = manager.createTab({ id: 't2', serverId: 's1', path: '/docs', title: 'Docs' })
		const t3 = manager.createTab({ id: 't3', serverId: 's2', path: '/chat', title: 'Chat' })

		expect(manager.getActiveTabId()).toBe(t3.id)
		expect(manager.activateTabByIndex(1)?.id).toBe(t1.id)
		expect(manager.activateTabByIndex(9)?.id).toBe(t3.id)

		const closed = manager.closeTab(t2.id)
		expect(closed.closed?.id).toBe(t2.id)
		expect(manager.getClosedTabsCount()).toBe(1)

		const restored = manager.restoreClosedTab()
		expect(restored?.path).toBe('/docs')
		expect(manager.getActiveTabId()).toBe(restored?.id ?? null)

		// Bound the closed stack to MAX_CLOSED_TABS.
		for (let i = 0; i < MAX_CLOSED_TABS + 5; i += 1) {
			const extra = manager.createTab({ id: `x-${i}`, serverId: 's1', path: `/p/${i}`, title: `T${i}` })
			manager.closeTab(extra.id)
		}
		expect(manager.getClosedTabsCount()).toBe(MAX_CLOSED_TABS)
	})

	it('enforces pinned-before-unpinned ordering invariant', () => {
		const manager = createTabStateManager()
		manager.createTab({ id: 'a', serverId: 's1', title: 'A' })
		manager.createTab({ id: 'b', serverId: 's1', title: 'B' })
		manager.createTab({ id: 'c', serverId: 's1', title: 'C' })

		manager.togglePin('c')
		expect(manager.getTabs().map((t) => t.id)).toEqual(['c', 'a', 'b'])

		// Reordering an unpinned tab cannot cross into the pinned prefix.
		manager.reorderTab('b', 0)
		expect(manager.getTabs().map((t) => t.id)).toEqual(['c', 'b', 'a'])

		// Reordering a pinned tab stays inside the pinned prefix.
		manager.togglePin('a')
		expect(manager.getTabs().map((t) => t.id)).toEqual(['c', 'a', 'b'])
		manager.reorderTab('a', 0)
		expect(manager.getTabs().map((t) => t.id)).toEqual(['a', 'c', 'b'])
	})

	it('manages split-view pairs, visibility, ratio clamping, and teardown on close', () => {
		const manager = createTabStateManager()
		manager.createTab({ id: 't1', serverId: 's1', title: 'Left' })
		manager.createTab({ id: 't2', serverId: 's2', title: 'Right' })
		manager.createTab({ id: 't3', serverId: 's1', title: 'Other' })

		expect(manager.splitTabs('t1', 't1')).toBeNull()
		const split = manager.splitTabs('t1', 't2')
		expect(split).not.toBeNull()
		expect(manager.getVisibleTabIds()).toEqual(['t1', 't2'])

		expect(manager.setSplitRatio(0.95)?.ratio).toBe(0.8)
		manager.activateTab('t3')
		expect(manager.getVisibleTabIds()).toEqual(['t3'])

		manager.activateTab('t2')
		expect(manager.getVisibleTabIds()).toEqual(['t1', 't2'])

		manager.closeTab('t2')
		expect(manager.getSplitLayout()).toBeNull()
	})
})

describe('createTabsStateStore', () => {
	it('persists atomically, strips auth callback paths, and drops removed servers', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-tabs-store-'))
		try {
			const filePath = join(dir, 'tabs-state.json')
			const store = createTabsStateStore(filePath)
			store.save({
				tabs: [
					{
						id: 't1',
						serverId: 's1',
						path: '/tasks/ENG-1',
						title: 'Tasks',
						pinned: true,
						lastActiveAt: '2026-12-20T00:00:00.000Z'
					},
					{
						id: 't2',
						serverId: 's1',
						path: '/auth/callback?code=secret',
						title: 'Callback',
						pinned: false,
						lastActiveAt: '2026-12-20T00:01:00.000Z'
					},
					{
						id: 't3',
						serverId: 'removed-server',
						path: '/inbox',
						title: 'Old',
						pinned: false,
						lastActiveAt: '2026-12-20T00:02:00.000Z'
					}
				],
				activeTabId: 't3',
				closedTabs: [],
				splitLayout: {
					splitGroupId: 'sp1',
					primaryTabId: 't1',
					secondaryTabId: 't3',
					ratio: 0.5
				}
			})

			const loaded = store.load(new Set(['s1']))
			expect(loaded.tabs.map((t) => ({ id: t.id, path: t.path }))).toEqual([
				{ id: 't1', path: '/tasks/ENG-1' },
				{ id: 't2', path: '/' }
			])
			expect(loaded.activeTabId).toBe('t1')
			expect(loaded.splitLayout).toBeNull()

			writeFileSync(filePath, '{corrupt', 'utf8')
			expect(store.load(new Set(['s1'])).tabs).toEqual([])
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})
