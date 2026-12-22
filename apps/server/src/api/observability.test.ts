import { describe, expect, test } from 'bun:test'
import {
	agentApprovalDecisionsTotal,
	agentToolCallsTotal,
	agentUndoTotal,
	aiRunsTotal,
	metrics,
	scrubSecrets
} from './observability'

describe('observability correlation & redaction (P2-8)', () => {
	test('scrubs workspace keys, provider keys, bearer tokens, and JWTs from log text', () => {
		// Dummy fixture for the scrubber's JWT regex — not a real credential.
		const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyXzEifQ.signaturevalue123' // gitleaks:allow
		const text = [
			'key hrk_AbCdEfGh_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG',
			'sk-proj-abcdefghijklmnopqrstuv',
			'Authorization: Bearer abcdefghijklmnopqrstuvwxyz',
			jwt
		].join(' ')
		const scrubbed = scrubSecrets(text)
		expect(scrubbed).not.toContain('hrk_AbCdEfGh_')
		expect(scrubbed).not.toContain('sk-proj-')
		expect(scrubbed).not.toContain('abcdefghijklmnopqrstuvwxyz')
		expect(scrubbed).not.toContain(jwt)
		expect(scrubbed).toContain('[redacted]')
	})

	test('registers correlation counters used by agent tool calls, approvals, undo, and AI runs', async () => {
		const names = (await metrics.getMetricsAsJSON()).map((m) => m.name)
		expect(names).toEqual(
			expect.arrayContaining([
				'huriro_agent_tool_calls_total',
				'huriro_agent_approval_decisions_total',
				'huriro_agent_undo_total',
				'huriro_ai_runs_total'
			])
		)
		agentToolCallsTotal.inc({ tool: 'tasks.get', status: 'ok', transport: 'rest' })
		agentApprovalDecisionsTotal.inc({ decision: 'approve', outcome: 'executed' })
		agentUndoTotal.inc({ outcome: 'ok' })
		aiRunsTotal.inc({ run_type: 'chat', outcome: 'ok' })
	})
})
