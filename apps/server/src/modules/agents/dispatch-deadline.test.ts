import { describe, expect, test } from 'bun:test'
import type { Queryable } from '@huriro/db'
import { HttpError } from '../../api/error'
import {
	APPROVAL_EXECUTION_TIMEOUT_MS,
	createToolDeadline,
	MCP_TOOL_TIMEOUT_MS,
	REST_TOOL_TIMEOUT_MS,
	runToolHandlerWithDeadline,
	toolExecutionTimeoutMs
} from './dispatch'

function fakeTx() {
	const calls: string[] = []
	type Tx = ((strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>) & {
		json: (value: unknown) => unknown
	}
	const tx = (async (strings: TemplateStringsArray) => {
		const text = strings.join('?')
		calls.push(text)
		return []
	}) as unknown as Tx
	tx.json = (value) => value
	return { tx: tx as unknown as Queryable, calls }
}

describe('tool execution deadlines (P1-4)', () => {
	test('defines explicit per-transport deadlines', () => {
		expect(toolExecutionTimeoutMs('rest')).toBe(REST_TOOL_TIMEOUT_MS)
		expect(toolExecutionTimeoutMs('mcp')).toBe(MCP_TOOL_TIMEOUT_MS)
		expect(toolExecutionTimeoutMs('approval')).toBe(APPROVAL_EXECUTION_TIMEOUT_MS)
		expect(REST_TOOL_TIMEOUT_MS).toBe(60_000)
		expect(MCP_TOOL_TIMEOUT_MS).toBe(30_000)
		expect(APPROVAL_EXECUTION_TIMEOUT_MS).toBe(60_000)
	})

	test('a slow handler times out with tool_timeout and cannot write through the guarded tx afterwards', async () => {
		const { tx, calls } = fakeTx()
		const deadline = createToolDeadline(25)
		const holder: { guarded: Queryable | null } = { guarded: null }
		const releaseHolder: { release?: () => void } = {}
		const started = new Promise<void>((resolve) => {
			const promise = runToolHandlerWithDeadline(tx, deadline, async (safeTx) => {
				holder.guarded = safeTx
				await tx`SELECT 1`
				resolve()
				await new Promise<void>((r) => {
					releaseHolder.release = r
				})
				await safeTx`INSERT INTO should_not_happen VALUES (1)`
				return 'late'
			})
			void promise.catch(() => {})
		})
		await started
		await new Promise((r) => setTimeout(r, 40))
		await expect(runToolHandlerWithDeadline(tx, deadline, async () => 'never')).rejects.toMatchObject({
			code: 'tool_timeout',
			status: 504
		})
		expect(deadline.timedOut()).toBe(true)
		// A late-resolving handler cannot slip a query past the rolled-back savepoint.
		const lateTx = holder.guarded as Queryable
		expect(() => lateTx`INSERT INTO should_not_happen VALUES (2)`).toThrow(HttpError)
		expect(calls.some((c) => c.includes('should_not_happen'))).toBe(false)
		releaseHolder.release?.()
		deadline.dispose()
	})

	test('caller cancellation maps to tool_cancelled and preserves a clear outcome', async () => {
		const { tx } = fakeTx()
		const parent = new AbortController()
		const deadline = createToolDeadline(5_000, parent.signal)
		const promise = runToolHandlerWithDeadline(tx, deadline, () => new Promise(() => {}))
		parent.abort(new Error('client disconnected'))
		await expect(promise).rejects.toMatchObject({ code: 'tool_cancelled', status: 408 })
		deadline.dispose()
	})

	test('database statement_timeout errors are normalized to tool_timeout', async () => {
		const { tx } = fakeTx()
		const deadline = createToolDeadline(5_000)
		await expect(
			runToolHandlerWithDeadline(tx, deadline, async () => {
				throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' })
			})
		).rejects.toMatchObject({ code: 'tool_timeout' })
		deadline.dispose()
	})
})
