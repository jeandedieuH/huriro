import { describe, expect, it } from 'bun:test'
import { createResumeDebouncer } from './power-policy'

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
