import { describe, expect, test } from 'bun:test'
import { type PingableSql, waitForDatabase } from './wait-for-db'

function dbError(code: string, message: string): Error & { code: string } {
	const err = new Error(message) as Error & { code: string }
	err.code = code
	return err
}

describe('waitForDatabase', () => {
	test('resolves immediately when Postgres answers on first attempt', async () => {
		let calls = 0
		const sql: PingableSql = async () => {
			calls += 1
			return [{ '?column?': 1 }]
		}

		await waitForDatabase(sql, {
			sleep: async () => {
				throw new Error('should not sleep')
			}
		})
		expect(calls).toBe(1)
	})

	test('retries transient startup errors with capped backoff until ready', async () => {
		let calls = 0
		const delays: number[] = []
		const retries: { attempt: number; code: string; delayMs: number }[] = []

		const sql: PingableSql = async () => {
			calls += 1
			if (calls === 1) throw dbError('ECONNREFUSED', 'connect ECONNREFUSED 10.0.0.2:5432')
			if (calls === 2) throw dbError('57P03', 'the database system is starting up')
			return [{ '?column?': 1 }]
		}

		await waitForDatabase(sql, {
			timeoutMs: 10_000,
			initialDelayMs: 250,
			maxDelayMs: 400,
			now: () => 0,
			sleep: async (ms) => {
				delays.push(ms)
			},
			onRetry: (attempt, err, delayMs) => {
				retries.push({
					attempt,
					code: (err as { code: string }).code,
					delayMs
				})
			}
		})

		expect(calls).toBe(3)
		expect(delays).toEqual([250, 400])
		expect(retries).toEqual([
			{ attempt: 1, code: 'ECONNREFUSED', delayMs: 250 },
			{ attempt: 2, code: '57P03', delayMs: 400 }
		])
	})

	test('fails fast without retrying on authentication error (28P01)', async () => {
		let calls = 0
		let slept = false
		const sql: PingableSql = async () => {
			calls += 1
			throw dbError('28P01', 'password authentication failed for user "huriro"')
		}

		await expect(
			waitForDatabase(sql, {
				sleep: async () => {
					slept = true
				}
			})
		).rejects.toThrow('password authentication failed')

		expect(calls).toBe(1)
		expect(slept).toBe(false)
	})

	test('throws the last transient error once the timeout is exceeded', async () => {
		let clock = 0
		let calls = 0
		const sql: PingableSql = async () => {
			calls += 1
			throw dbError('ECONNREFUSED', `refused on attempt ${calls}`)
		}

		await expect(
			waitForDatabase(sql, {
				timeoutMs: 500,
				initialDelayMs: 200,
				maxDelayMs: 300,
				now: () => clock,
				sleep: async (ms) => {
					clock += ms
				}
			})
		).rejects.toThrow('refused on attempt 3')

		expect(calls).toBe(3)
	})
})
