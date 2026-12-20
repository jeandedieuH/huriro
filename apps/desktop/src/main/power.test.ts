import { describe, expect, it } from 'bun:test'
import { createCallSleepBlocker, createResumeDebouncer } from './power-policy'

describe('createResumeDebouncer', () => {
	it('collapses resume + unlock bursts inside cooldown window', () => {
		let now = 1000
		let calls = 0
		const trigger = createResumeDebouncer(
			1500,
			() => {
				calls += 1
			},
			() => now
		)

		trigger()
		now += 300
		trigger()
		now += 1199
		trigger()
		expect(calls).toBe(1)

		now += 1
		trigger()
		expect(calls).toBe(2)
	})
})

describe('createCallSleepBlocker', () => {
	it('starts and stops prevent-display-sleep idempotently without leaking IDs', () => {
		let nextId = 1
		const activeIds = new Set<number>()
		const starts: number[] = []
		const stops: number[] = []

		const blocker = createCallSleepBlocker({
			start: () => {
				const id = nextId++
				activeIds.add(id)
				starts.push(id)
				return id
			},
			stop: (id) => {
				activeIds.delete(id)
				stops.push(id)
			},
			isStarted: (id) => activeIds.has(id)
		})

		expect(blocker.isBlocking()).toBe(false)
		blocker.setActive(true)
		blocker.setActive(true)
		expect(starts).toEqual([1])
		expect(blocker.isBlocking()).toBe(true)

		blocker.setActive(false)
		blocker.setActive(false)
		expect(stops).toEqual([1])
		expect(blocker.isBlocking()).toBe(false)

		blocker.setActive(true)
		expect(starts).toEqual([1, 2])
		blocker.dispose()
		expect(stops).toEqual([1, 2])
		expect(blocker.isBlocking()).toBe(false)
	})
})
