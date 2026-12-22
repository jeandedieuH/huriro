import { describe, expect, test } from 'bun:test'
import { getTool } from '@huriro/agent-tools'
import {
	assertRegistryCoverage,
	assertToolDependencies,
	getToolHandler,
	type ToolDeps
} from './tool-handlers'

describe('agent tool handler dependencies', () => {
	test('registry coverage passes', () => {
		expect(() => assertRegistryCoverage()).not.toThrow()
	})

	test('boot assertion fails when a required tool bridge is missing', () => {
		expect(() => assertToolDependencies({ hasCollabBridge: false })).toThrow(/meetings\.schedule/)
		expect(() => assertToolDependencies({ hasCollabBridge: false })).toThrow(/automations\.list/)
	})

	test('boot assertion passes with meetings and automations bridges', () => {
		const deps: ToolDeps = {
			hasCollabBridge: false,
			meetings: { mode: 'selfhost', rootSecret: 'r'.repeat(32) },
			automations: {
				listRules: async () => [],
				requirePermission: () => {},
				dryRunRuleInTx: async () => ({
					ruleName: 'r',
					matchedTrigger: true,
					depthOk: true,
					simulatedSteps: []
				})
			}
		}
		expect(() => assertToolDependencies(deps)).not.toThrow()
	})

	test('meetings.schedule fails clearly instead of using a dev fallback secret', async () => {
		const spec = getTool('meetings.schedule')
		if (!spec) throw new Error('meetings.schedule missing from registry')
		const handler = getToolHandler(spec)
		await expect(handler({} as never, {} as never, {}, { hasCollabBridge: false })).rejects.toMatchObject({
			code: 'not_implemented'
		})
	})
})
