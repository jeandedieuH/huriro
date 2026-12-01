import { getTool } from '@huriro/agent-tools'
import { describe, expect, test } from 'vitest'
import { inputRows } from './prepare-mcp'

describe('prepare-mcp inputRows', () => {
	test('extracts required and optional fields from registry schemas', () => {
		const tool = getTool('tasks.search')
		expect(tool).toBeDefined()
		const rows = inputRows(tool!)
		expect(rows.length).toBeGreaterThan(0)
		expect(rows.some((row) => row.name === 'query')).toBe(true)
		for (const row of rows) {
			expect(row.name).toBeTruthy()
			expect(row.type).toBeTruthy()
			expect(typeof row.required).toBe('boolean')
		}
	})
})
