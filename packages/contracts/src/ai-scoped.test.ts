import { describe, expect, test } from 'bun:test'
import Value from 'typebox/value'
import { AiScopedAvailabilityResponse, AiScopedRequest, AiScopedResponse } from './index'

const id1 = '0190a0b1-9a9a-7000-8000-000000000001'
const id2 = '0190a0b1-9a9a-7000-8000-000000000002'
const id3 = '0190a0b1-9a9a-7000-8000-000000000003'

const coverage = {
	label: 'Task ENG-1',
	sourceCount: 2,
	includedCount: 2,
	truncated: false
}

describe('scoped AI wire contracts', () => {
	test('accepts a representative valid request for each scope family', () => {
		const valid = [
			{ action: 'tasks.summarize', scope: { type: 'task', taskId: id1 } },
			{ action: 'tasks.find_blockers', scope: { type: 'task_list', projectId: id1 } },
			{
				action: 'mail.draft_reply',
				scope: { type: 'mail_conversation', conversationId: id1 },
				audience: 'customer'
			},
			{ action: 'mail.triage', scope: { type: 'mail_selection', conversationIds: [id1, id2] } },
			{ action: 'docs.answer', scope: { type: 'doc_page', pageId: id1 }, query: 'what changed?' },
			{
				action: 'docs.rewrite',
				scope: { type: 'doc_selection', pageId: id1, blockId: 'block-1', targetText: 'exact text' },
				instruction: 'make it concise'
			},
			{ action: 'whiteboard.cluster', scope: { type: 'whiteboard', pageId: id1, elementIds: ['s1', 's2'] } },
			{ action: 'chat.catch_up', scope: { type: 'chat_channel', channelId: id1, fromSeq: 4, toSeq: 27 } },
			{ action: 'chat.draft_reply', scope: { type: 'chat_thread', parentMessageId: id1 } }
		]
		for (const request of valid) {
			expect(Value.Check(AiScopedRequest, request), JSON.stringify(request)).toBe(true)
		}
	})

	test('action discriminates the required scope shape', () => {
		expect(
			Value.Check(AiScopedRequest, {
				action: 'tasks.summarize',
				scope: { type: 'doc_page', pageId: id1 }
			})
		).toBe(false)
		expect(
			Value.Check(AiScopedRequest, {
				action: 'chat.catch_up',
				scope: { type: 'chat_channel', channelId: id1, fromSeq: 1 }
			})
		).toBe(false)
		expect(
			Value.Check(AiScopedRequest, {
				action: 'mail.triage',
				scope: { type: 'mail_conversation', conversationId: id1 }
			})
		).toBe(false)
	})

	test('closed wire shape rejects assistant thread/tool/role/policy escapes', () => {
		for (const escapeField of [
			{ threadId: id3 },
			{ tool: 'tasks.create' },
			{ role: 'system' },
			{ policy: { allowAll: true } }
		]) {
			expect(
				Value.Check(AiScopedRequest, {
					action: 'tasks.summarize',
					scope: { type: 'task', taskId: id1 },
					...escapeField
				})
			).toBe(false)
		}
	})

	test('bounds explicit references, follow-ups, mail selection, and task ids', () => {
		const base = { action: 'tasks.break_down', scope: { type: 'task', taskId: id1 } }
		expect(
			Value.Check(AiScopedRequest, {
				...base,
				references: Array(6).fill({ entityType: 'task', entityId: id2 })
			})
		).toBe(false)
		expect(
			Value.Check(AiScopedRequest, {
				...base,
				followUps: Array(7).fill({ role: 'user', content: 'refine' })
			})
		).toBe(false)
		expect(
			Value.Check(AiScopedRequest, {
				action: 'mail.triage',
				scope: { type: 'mail_selection', conversationIds: Array.from({ length: 11 }, () => id2) }
			})
		).toBe(false)
		expect(
			Value.Check(AiScopedRequest, {
				action: 'tasks.nl_filter',
				scope: {
					type: 'task_list',
					taskIds: Array.from({ length: 101 }, (_, i) =>
						i === 0 ? id2 : `0190a0b1-9a9a-7000-8000-${String(i).padStart(12, '0')}`
					)
				},
				query: 'urgent'
			})
		).toBe(false)
	})

	test('typed response requires cached false, coverage, citations, and result discriminator', () => {
		const response = {
			requestId: 'req_scoped_1',
			action: 'tasks.summarize',
			result: {
				type: 'text',
				text: 'Summary',
				model: 'gpt-test',
				cached: false,
				citations: [
					{
						entityType: 'task',
						entityId: id1,
						label: 'ENG-1 — Example',
						deepLink: '/tasks?task=ENG-1'
					}
				],
				coverage
			}
		}
		expect(Value.Check(AiScopedResponse, response)).toBe(true)
		expect(
			Value.Check(AiScopedResponse, {
				...response,
				result: { ...response.result, cached: true }
			})
		).toBe(false)
		expect(
			Value.Check(AiScopedResponse, {
				...response,
				result: { ...response.result, type: 'unknown' }
			})
		).toBe(false)
	})

	test('availability is coarse and contains no provider details', () => {
		expect(Value.Check(AiScopedAvailabilityResponse, { available: true, defaultModelTier: 'balanced' })).toBe(
			true
		)
		expect(
			Value.Check(AiScopedAvailabilityResponse, {
				available: false,
				reason: 'ai_provider_unconfigured',
				defaultModelTier: 'fast'
			})
		).toBe(true)
		expect(
			Value.Check(AiScopedAvailabilityResponse, {
				available: false,
				reason: 'ai_provider_unconfigured',
				defaultModelTier: 'fast',
				provider: 'openai-internal-name'
			})
		).toBe(false)
	})
})
