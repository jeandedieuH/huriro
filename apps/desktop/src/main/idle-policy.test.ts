import { describe, expect, it } from 'bun:test'
import type { DesktopIdleState } from '@huriro/contracts/desktop'
import { createIdleStateTracker, resolveOsIdleState } from './idle-policy'

describe('resolveOsIdleState', () => {
	it('prioritizes locked over idle and active thresholds', () => {
		expect(resolveOsIdleState({ isScreenLocked: true, idleSeconds: 0, thresholdSeconds: 300 })).toBe('locked')
		expect(
			resolveOsIdleState({
				isScreenLocked: false,
				idleSeconds: 10,
				thresholdSeconds: 300,
				systemIdleState: 'locked'
			})
		).toBe('locked')
		expect(resolveOsIdleState({ isScreenLocked: false, idleSeconds: 300, thresholdSeconds: 300 })).toBe(
			'idle'
		)
		expect(resolveOsIdleState({ isScreenLocked: false, idleSeconds: 45, thresholdSeconds: 300 })).toBe(
			'active'
		)
	})
})

describe('createIdleStateTracker', () => {
	it('debounces active->idle transitions and emits lock/active immediately without duplicates', () => {
		let now = 1_000
		const events: DesktopIdleState[] = []
		const tracker = createIdleStateTracker({
			enabled: true,
			thresholdSeconds: 300,
			idleConfirmMs: 10_000,
			now: () => now,
			onChange: (state) => events.push(state)
		})

		expect(tracker.sample(100)).toBe('active')
		expect(events).toEqual([])

		// First idle sample starts hysteresis timer; does not emit yet.
		expect(tracker.sample(305)).toBe('active')
		expect(events).toEqual([])

		now += 9_999
		expect(tracker.sample(315)).toBe('active')
		expect(events).toEqual([])

		now += 1
		expect(tracker.sample(315)).toBe('idle')
		expect(tracker.sample(340)).toBe('idle')
		expect(events).toEqual(['idle'])

		// Active transition fires immediately.
		expect(tracker.sample(0)).toBe('active')
		expect(events).toEqual(['idle', 'active'])

		// Lock/unlock fire immediately and suppress duplicate lock.
		expect(tracker.handleLock()).toBe('locked')
		expect(tracker.handleLock()).toBe('locked')
		expect(tracker.sample(0)).toBe('locked')
		expect(tracker.handleUnlock()).toBe('active')
		expect(events).toEqual(['idle', 'active', 'locked', 'active'])
	})

	it('releases state to active when disabled and ignores samples while off', () => {
		const events: DesktopIdleState[] = []
		const tracker = createIdleStateTracker({
			enabled: true,
			thresholdSeconds: 300,
			idleConfirmMs: 0,
			onChange: (state) => events.push(state)
		})

		tracker.sample(320)
		expect(events).toEqual(['idle'])

		tracker.setConfig({ enabled: false, thresholdSeconds: 300 })
		expect(events).toEqual(['idle', 'active'])

		tracker.sample(999)
		expect(events).toEqual(['idle', 'active'])
	})
})
