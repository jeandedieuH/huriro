import { describe, expect, test } from 'bun:test'
import type { ActorContext } from '@huriro/domain'
import { validateFilter } from '@huriro/domain'
import { validateAndClampProposalOps } from '@huriro/whiteboard'
import { brainstormOps, clusterOps, shiftCreateOps, validateProposalOps } from './board'
import {
	computeDocSelectionTargetHash,
	parseBlockersOutput,
	parseBrainstormOutput,
	parseChatDigestOutput,
	parseClusterOutput,
	parseDiagramOpsOutput,
	parseDocEditOutput,
	parseMailTriageOutput,
	parseStrictJsonObject,
	parseSubtasksOutput,
	parseTaskFilterOutput,
	ScopedOutputValidationError
} from './output'

const taskA = '0190a0b1-9a9a-7000-8000-00000000000a'
const taskB = '0190a0b1-9a9a-7000-8000-00000000000b'
const outside = '0190a0b1-9a9a-7000-8000-000000000099'
const convA = '0190a0b1-9a9a-7000-8000-0000000000ca'
const messageA = '0190a0b1-9a9a-7000-8000-0000000000aa'

const actor = {
	principalId: '0190a0b1-9a9a-7000-8000-0000000000aa',
	userId: '0190a0b1-9a9a-7000-8000-0000000000aa',
	workspaceId: '0190a0b1-9a9a-7000-8000-000000000001',
	kind: 'user',
	membership: 'active',
	roleKey: 'member',
	roleRank: 20,
	permissions: new Set()
} as ActorContext

describe('scoped AI strict output parsing', () => {
	test('parseStrictJsonObject accepts one object and rejects prose or truncation', () => {
		expect(parseStrictJsonObject('{"ok":true}')['ok']).toBe(true)
		expect(parseStrictJsonObject('  {"ok":true}\n')['ok']).toBe(true)
		expect(() => parseStrictJsonObject('Here is the JSON: {"ok":true}')).toThrow(ScopedOutputValidationError)
		expect(() => parseStrictJsonObject('{"ok":true}\nThanks!')).toThrow(ScopedOutputValidationError)
		expect(() => parseStrictJsonObject('{"ok":')).toThrow(ScopedOutputValidationError)
		expect(() => parseStrictJsonObject('[{"ok":true}]')).toThrow(ScopedOutputValidationError)
	})

	test('subtask proposals receive stable ordered ids and malformed rows are not trusted', () => {
		const parsed = parseSubtasksOutput(
			JSON.stringify({
				subtasks: [
					{ title: 'Design schema', description: 'Tables and indexes', rationale: 'foundation' },
					{ title: '   ' },
					{ title: 'Add API', description: '', rationale: 'expose it', id: 'model-controlled-id' }
				]
			})
		)
		expect(parsed).toHaveLength(2)
		expect(parsed.map((item) => item.id)).toEqual(['subtask-1', 'subtask-2'])
		expect(parsed[0]?.title).toBe('Design schema')
	})

	test('nl filter output is validated and normalized by the domain filter schema', () => {
		const parsed = parseTaskFilterOutput(
			JSON.stringify({
				filter: { kind: 'pred', field: 'priority', op: 'gte', value: 3 },
				explanation: 'high and urgent priority'
			})
		)
		const validation = validateFilter(parsed.filter)
		expect(validation.ok).toBe(true)
		expect(parsed.explanation).toContain('high')
		expect(() =>
			parseTaskFilterOutput(
				JSON.stringify({ filter: { kind: 'pred', field: 'password', op: 'eq', value: 'x' } })
			)
		).toThrow(ScopedOutputValidationError)
	})

	test('blockers distinguish recorded relations and drop fabricated/out-of-scope claims', () => {
		const raw = JSON.stringify({
			blockers: [
				{
					taskId: taskA,
					kind: 'recorded',
					severity: 'high',
					reason: 'ENG-2 blocks it',
					blockingTaskId: taskB
				},
				{ taskId: taskA, kind: 'inferred', severity: 'medium', reason: 'due tomorrow and unestimated' },
				{ taskId: outside, kind: 'inferred', severity: 'high', reason: 'fabricated' },
				{ taskId: taskB, kind: 'recorded', severity: 'high', reason: 'no relation exists' }
			]
		})
		const parsed = parseBlockersOutput(raw, [
			{ taskId: taskA, identifier: 'ENG-1', title: 'A', recordedBlockingTaskIds: [taskB] },
			{ taskId: taskB, identifier: 'ENG-2', title: 'B', recordedBlockingTaskIds: [] }
		])
		expect(parsed).toHaveLength(2)
		expect(parsed[0]).toMatchObject({
			taskId: taskA,
			kind: 'recorded',
			blockingTaskId: taskB,
			identifier: 'ENG-1'
		})
		expect(parsed[1]).toMatchObject({ taskId: taskA, kind: 'inferred' })
		expect(parsed.some((item) => item.taskId === outside)).toBe(false)
	})

	test('mail triage uses authorized subjects and preserves unmatched tags for review-only display', () => {
		const parsed = parseMailTriageOutput(
			JSON.stringify({
				items: [
					{
						conversationId: convA,
						subject: 'model fabricated subject',
						urgency: 'urgent',
						reason: 'customer says outage',
						suggestedTags: ['VIP', 'not-a-real-tag'],
						summary: 'Outage complaint'
					},
					{ conversationId: outside, urgency: 'high', reason: 'fabricated', summary: 'drop me' }
				]
			}),
			[{ conversationId: convA, subject: 'Real subject', availableTagNames: ['vip', 'billing'] }]
		)
		expect(parsed).toHaveLength(1)
		expect(parsed[0]?.subject).toBe('Real subject')
		expect(parsed[0]?.suggestedTags).toEqual(['vip', 'not-a-real-tag'])
	})

	test('doc edit requires exact target echo and target hash is stable/canonical', () => {
		const target = { targetText: 'Exact selected text' }
		const parsed = parseDocEditOutput(
			JSON.stringify({ originalText: 'Exact selected text', replacementText: 'Concise text' }),
			target
		)
		expect(parsed.replacementText).toBe('Concise text')
		expect(() =>
			parseDocEditOutput(
				JSON.stringify({ originalText: 'exact selected text', replacementText: 'x' }),
				target
			)
		).toThrow(ScopedOutputValidationError)

		const hashA = computeDocSelectionTargetHash({
			pageId: convA,
			blockId: 'b1',
			targetText: target.targetText
		})
		const hashB = computeDocSelectionTargetHash({
			pageId: convA,
			blockId: 'b1',
			targetText: target.targetText
		})
		const hashC = computeDocSelectionTargetHash({
			pageId: convA,
			blockId: 'b2',
			targetText: target.targetText
		})
		expect(hashA).toMatch(/^[0-9a-f]{64}$/)
		expect(hashA).toBe(hashB)
		expect(hashA).not.toBe(hashC)
	})

	test('chat digest drops links to messages outside the authorized frozen scope', () => {
		const parsed = parseChatDigestOutput(
			JSON.stringify({
				summary: 'Digest',
				decisions: [
					{ text: 'Use SSE', messageId: messageA },
					{ text: 'Bad link', messageId: outside }
				],
				openQuestions: [],
				actionItems: [{ text: 'Ship it' }]
			}),
			[messageA]
		)
		expect(parsed.decisions[0]?.messageId).toBe(messageA)
		expect(parsed.decisions[1]?.messageId).toBeUndefined()
		expect(parsed.actionItems[0]?.messageId).toBeUndefined()
	})

	test('whiteboard structured parsers reject malformed output and invalid ids', () => {
		expect(
			parseBrainstormOutput(JSON.stringify({ stickies: [{ text: ' Idea one ' }, 'Idea two'] })).stickyTexts
		).toEqual(['Idea one', 'Idea two'])
		expect(() => parseBrainstormOutput(JSON.stringify({ stickies: [] }))).toThrow(ScopedOutputValidationError)
		const clusters = parseClusterOutput(
			JSON.stringify({ clusters: [{ title: 'Theme', elementIds: ['s1', 'outside'] }] }),
			['s1', 's2']
		)
		expect(clusters).toEqual([{ title: 'Theme', elementIds: ['s1'] }])
		expect(() => parseDiagramOpsOutput(JSON.stringify({ ops: [] }))).toThrow(ScopedOutputValidationError)
		expect(
			parseDiagramOpsOutput(
				JSON.stringify({ ops: [{ op: 'create', element: { id: 'n1', type: 'shape', x: 0, y: 0 } }] })
			).ops
		).toHaveLength(1)
		expect(() =>
			parseDiagramOpsOutput(JSON.stringify({ ops: [{ op: 'update', element: { id: 'n1', type: 'shape' } }] }))
		).toThrow(ScopedOutputValidationError)
		expect(() =>
			parseDiagramOpsOutput(
				JSON.stringify({
					ops: [{ op: 'create', element: { id: 'card', type: 'entity_card', entityId: 'secret' } }]
				})
			)
		).toThrow(ScopedOutputValidationError)
	})
})

describe('scoped whiteboard pure proposal construction', () => {
	test('brainstorm creates only validated sticky create ops in a bounded grid', () => {
		const ops = brainstormOps(['one', 'two', 'three'], actor, { x: 10, y: 20 })
		expect(ops).toHaveLength(3)
		expect(ops.every((op) => op.op === 'create')).toBe(true)
		expect(ops.every((op) => op.op === 'create' && op.element['type'] === 'sticky')).toBe(true)
		expect(ops[0]?.op === 'create' && ops[0].element['x']).toBe(10)
		expect(validateAndClampProposalOps(ops).ops).toHaveLength(3)
		expect(validateProposalOps(ops, 10)).toHaveLength(3)
	})

	test('cluster ops are server-constructed frame creates plus validated moves', () => {
		const elements = [
			{ id: 's1', type: 'sticky', x: 100, y: 100 },
			{ id: 's2', type: 'sticky', x: 340, y: 120 }
		]
		const built = clusterOps({
			clusters: [{ title: 'Theme', elementIds: ['s1'] }],
			stickyIds: ['s1', 's2'],
			elements,
			actor
		})
		expect(built.clusterCount).toBe(2) // explicit theme plus remaining notes
		expect(built.ops.some((op) => op.op === 'create')).toBe(true)
		expect(built.ops.some((op) => op.op === 'move')).toBe(true)
		expect(validateAndClampProposalOps(built.ops).ops.length).toBe(built.ops.length)
	})

	test('shiftCreateOps remaps model ids/connector references and applies offsets', () => {
		const shifted = shiftCreateOps(
			[
				{ op: 'create', element: { id: 'model-node', type: 'shape', x: 0, y: 0, w: 100, h: 50 }, text: 'A' },
				{
					op: 'create',
					element: {
						id: 'model-edge',
						type: 'connector',
						x: 0,
						y: 0,
						start: { elementId: 'model-node' },
						end: { elementId: 'model-node' }
					}
				}
			],
			25,
			40,
			actor.principalId
		)
		const first = shifted[0]
		const edge = shifted[1]
		expect(first?.op).toBe('create')
		expect(edge?.op).toBe('create')
		if (first?.op === 'create' && edge?.op === 'create') {
			expect(first.element['id']).not.toBe('model-node')
			expect(first.element['x']).toBe(25)
			expect(first.element['y']).toBe(40)
			expect((edge.element['start'] as { elementId?: unknown }).elementId).toBe(first.element['id'])
		}
	})
})
