import { describe, expect, it } from 'bun:test'
import { buildDesktopAuthStartUrl, createPendingAuthRegistry } from './oauth-policy'

describe('createPendingAuthRegistry', () => {
	it('consumes matching state once and rejects unknown, expired, or replayed states', () => {
		let now = 1000
		const registry = createPendingAuthRegistry({ ttlMs: 60_000, maxEntries: 3, now: () => now })

		registry.register({ state: 'state_aaa_11111111', serverId: 'srv-1', origin: 'https://app.huriro.xyz' })
		expect(registry.size()).toBe(1)

		expect(registry.consume('state_wrong_00000')).toBeNull()
		expect(registry.size()).toBe(1)

		expect(registry.consume('state_aaa_11111111')).toEqual({
			serverId: 'srv-1',
			origin: 'https://app.huriro.xyz'
		})
		expect(registry.size()).toBe(0)
		expect(registry.consume('state_aaa_11111111')).toBeNull()

		registry.register({ state: 'state_exp_22222222', serverId: 'srv-2', origin: 'https://self.example' })
		now += 60_001
		expect(registry.consume('state_exp_22222222')).toBeNull()
	})

	it('bounds pending entries by evicting oldest flows', () => {
		const registry = createPendingAuthRegistry({ maxEntries: 2 })
		registry.register({ state: 'state_111111111111', serverId: 's1', origin: 'https://a.example' })
		registry.register({ state: 'state_222222222222', serverId: 's2', origin: 'https://b.example' })
		registry.register({ state: 'state_333333333333', serverId: 's3', origin: 'https://c.example' })
		expect(registry.size()).toBe(2)
		expect(registry.consume('state_111111111111')).toBeNull()
		expect(registry.consume('state_222222222222')?.serverId).toBe('s2')
		expect(registry.consume('state_333333333333')?.serverId).toBe('s3')
	})
})

describe('buildDesktopAuthStartUrl', () => {
	it('builds safe HTTPS start URLs and permits loopback HTTP only when allowed', () => {
		expect(
			buildDesktopAuthStartUrl({
				origin: 'https://app.huriro.xyz',
				provider: 'google',
				state: 'nonce_1234567890abcd',
				redirectPath: '/inbox'
			})
		).toBe(
			'https://app.huriro.xyz/api/v1/auth/desktop/start?provider=google&state=nonce_1234567890abcd&redirect=%2Finbox'
		)

		expect(
			buildDesktopAuthStartUrl({
				origin: 'http://localhost:3000',
				provider: 'github',
				state: 'nonce_1234567890abcd',
				allowLocalHttp: false
			})
		).toBeNull()

		expect(
			buildDesktopAuthStartUrl({
				origin: 'http://localhost:3000',
				provider: 'github',
				state: 'nonce_1234567890abcd',
				redirectPath: 'https://evil.example',
				allowLocalHttp: true
			})
		).toBe(
			'http://localhost:3000/api/v1/auth/desktop/start?provider=github&state=nonce_1234567890abcd&redirect=%2F'
		)
	})
})
