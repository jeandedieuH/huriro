import { describe, expect, it } from 'bun:test'
import {
	DEFAULT_HIBERNATION_CONFIG,
	type HibernationViewSnapshot,
	isHibernationExempt,
	selectViewsToHibernate
} from './hibernation-policy'

function makeView(overrides: Partial<HibernationViewSnapshot> = {}): HibernationViewSnapshot {
	return {
		tabId: 't1',
		serverId: 's1',
		isActiveServer: true,
		isVisible: false,
		isPinned: false,
		isCallActive: false,
		isScreenSharing: false,
		isDirty: false,
		hasActiveDownload: false,
		lastActiveAtMs: 0,
		...overrides
	}
}

describe('isHibernationExempt', () => {
	it('exempts visible, call, screen-share, dirty, download, and pinned views', () => {
		expect(isHibernationExempt(makeView(), DEFAULT_HIBERNATION_CONFIG)).toBe(false)
		expect(isHibernationExempt(makeView({ isVisible: true }), DEFAULT_HIBERNATION_CONFIG)).toBe(true)
		expect(isHibernationExempt(makeView({ isCallActive: true }), DEFAULT_HIBERNATION_CONFIG)).toBe(true)
		expect(isHibernationExempt(makeView({ isScreenSharing: true }), DEFAULT_HIBERNATION_CONFIG)).toBe(true)
		expect(isHibernationExempt(makeView({ isDirty: true }), DEFAULT_HIBERNATION_CONFIG)).toBe(true)
		expect(isHibernationExempt(makeView({ hasActiveDownload: true }), DEFAULT_HIBERNATION_CONFIG)).toBe(true)
		expect(isHibernationExempt(makeView({ isPinned: true }), DEFAULT_HIBERNATION_CONFIG)).toBe(true)
		expect(
			isHibernationExempt(makeView({ isPinned: true }), {
				...DEFAULT_HIBERNATION_CONFIG,
				exemptPinned: false
			})
		).toBe(false)
	})
})

describe('selectViewsToHibernate', () => {
	it('applies 30 min active-server and 60 min background-server idle timeouts', () => {
		const now = 100 * 60_000
		const views: HibernationViewSnapshot[] = [
			makeView({ tabId: 'active-old', isActiveServer: true, lastActiveAtMs: now - 31 * 60_000 }),
			makeView({ tabId: 'active-fresh', isActiveServer: true, lastActiveAtMs: now - 20 * 60_000 }),
			makeView({ tabId: 'bg-mid', isActiveServer: false, lastActiveAtMs: now - 45 * 60_000 }),
			makeView({ tabId: 'bg-old', isActiveServer: false, lastActiveAtMs: now - 61 * 60_000 }),
			makeView({
				tabId: 'active-old-dirty',
				isActiveServer: true,
				isDirty: true,
				lastActiveAtMs: now - 90 * 60_000
			})
		]

		expect(selectViewsToHibernate(views, now, DEFAULT_HIBERNATION_CONFIG)).toEqual(['active-old', 'bg-old'])
	})

	it('evicts least-recently-active non-exempt views when over maxWarmViews cap', () => {
		const now = 10 * 60_000
		const views: HibernationViewSnapshot[] = [
			makeView({ tabId: 'visible-1', isVisible: true, lastActiveAtMs: now - 5 * 60_000 }),
			makeView({ tabId: 'visible-2', isVisible: true, lastActiveAtMs: now - 4 * 60_000 }),
			makeView({ tabId: 'pinned', isPinned: true, lastActiveAtMs: now - 9 * 60_000 }),
			makeView({ tabId: 'old-a', lastActiveAtMs: now - 8 * 60_000 }),
			makeView({ tabId: 'old-b', lastActiveAtMs: now - 7 * 60_000 }),
			makeView({ tabId: 'fresh-c', lastActiveAtMs: now - 2 * 60_000 }),
			makeView({ tabId: 'fresh-d', lastActiveAtMs: now - 1 * 60_000 })
		]

		const evicted = selectViewsToHibernate(views, now, {
			...DEFAULT_HIBERNATION_CONFIG,
			maxWarmViews: 5
		})
		// 7 warm views, cap 5 => evict 2 oldest non-exempt (old-a, old-b).
		expect(evicted).toEqual(['old-a', 'old-b'])
	})
})
