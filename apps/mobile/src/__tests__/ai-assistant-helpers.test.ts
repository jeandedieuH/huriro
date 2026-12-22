import { describe, expect, test } from 'bun:test'
import type { AiAssistantMessageDto, DecideApprovalResult } from '@huriro/contracts'
import {
	approvalOutcomeLabel,
	assistantMessageAuthorLabel,
	isLocalReplicaMessage,
	mobileAiUnavailableMessage,
	mobileAssistantErrorMessage,
	undoStaleMessage
} from '../components/ai/ai-assistant-helpers'
import { HuriroMobileApiClient } from '../lib/api-client'

const WS_ID = '0190a0b1-0000-7000-8000-000000000001'

function message(overrides: Partial<AiAssistantMessageDto>): AiAssistantMessageDto {
	return {
		id: '00000000-0000-7000-8000-000000000010',
		threadId: '00000000-0000-7000-8000-000000000011',
		role: 'assistant',
		content: 'hello',
		citations: [],
		toolCalls: [],
		model: null,
		createdAt: '2026-12-01T00:00:00Z',
		...overrides
	}
}

describe('mobile assistant helpers (P1-6)', () => {
	test('labels local replica fallback provenance separately from server answers', () => {
		const local = message({ model: 'local-replica-snapshot' })
		expect(isLocalReplicaMessage(local)).toBe(true)
		expect(assistantMessageAuthorLabel(local)).toContain('Local replica')
		const server = message({ model: 'gpt-4o-mini' })
		expect(isLocalReplicaMessage(server)).toBe(false)
		expect(assistantMessageAuthorLabel(server)).toBe('Huriro AI · gpt-4o-mini')
		expect(assistantMessageAuthorLabel(message({ role: 'user' }))).toBe('You')
	})

	test('maps every shared availability reason to member-safe copy', () => {
		expect(mobileAiUnavailableMessage('ai_disabled')).toContain('disabled')
		expect(mobileAiUnavailableMessage('ai_provider_unconfigured')).toContain('No AI provider')
		expect(mobileAiUnavailableMessage('ai_credits_exhausted')).toContain('credits')
		expect(mobileAiUnavailableMessage('ai_unavailable')).toContain('temporarily unavailable')
	})

	test('handles expired sessions, quota, disabled AI, and generic failures distinctly', () => {
		expect(mobileAssistantErrorMessage({ status: 401, code: 'unauthorized' })).toContain('Session expired')
		expect(mobileAssistantErrorMessage({ status: 402, code: 'member_cap_exceeded' })).toContain(
			'allocation limit'
		)
		expect(mobileAssistantErrorMessage({ status: 402, code: 'ai_credits_exhausted' })).toContain('credits')
		expect(mobileAssistantErrorMessage({ status: 403, code: 'ai_disabled' })).toContain('disabled')
		expect(mobileAssistantErrorMessage(new Error('offline'))).toBe('offline')
	})

	test('formats approval and undo outcomes without falsely claiming success', () => {
		expect(approvalOutcomeLabel({ status: 'executed', executionResult: {} } as DecideApprovalResult)).toBe(
			'Executed'
		)
		expect(approvalOutcomeLabel({ status: 'failed', executionResult: 'tool_timeout' })).toBe(
			'Failed: tool_timeout'
		)
		expect(undoStaleMessage(new Error('Undo is stale — the item changed after the agent write'))).toContain(
			'Undo unavailable'
		)
	})

	test('API client exposes availability and undo endpoints for mobile parity', async () => {
		const seen: Array<{ method: string; url: string }> = []
		const api = new HuriroMobileApiClient({
			serverUrl: 'https://api.huriro.example',
			workspaceId: WS_ID,
			platform: 'ios',
			getToken: () => 'tok-ai',
			httpAdapter: async (config) => {
				const url = config.url ?? ''
				seen.push({ method: (config.method ?? 'GET').toUpperCase(), url })
				let data: unknown = {}
				if (url === '/api/v1/ai/availability') {
					data = { available: false, reason: 'ai_credits_exhausted', defaultModelTier: 'balanced' }
				} else if (url.includes('/undo')) {
					data = { undone: true }
				}
				return { data, status: 200, statusText: 'OK', headers: {}, config }
			}
		})
		expect(await api.getAiAvailability()).toMatchObject({
			available: false,
			reason: 'ai_credits_exhausted'
		})
		expect(await api.undoAgentAction('undo-1')).toEqual({ undone: true })
		expect(seen).toEqual([
			{ method: 'GET', url: '/api/v1/ai/availability' },
			{ method: 'POST', url: '/api/v1/agents/activity/undo-1/undo' }
		])
	})
})
