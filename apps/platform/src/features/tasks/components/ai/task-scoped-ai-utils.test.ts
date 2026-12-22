import { describe, expect, it } from 'vitest'
import {
	buildTaskDetailScopedRequest,
	buildTaskListScopedRequest,
	combineTaskFilterWithExisting,
	freezeTaskListScope,
	summarizeScopedTaskResult
} from './task-scoped-ai-utils'

const TASK_ID = '0190a0b1-0000-7000-8000-000000000501'
const DOC_ID = '0190a0b1-0000-7000-8000-000000000502'

describe('scoped task request builders', () => {
	it('builds a closed detail request with normalized explicit references', () => {
		const request = buildTaskDetailScopedRequest(
			'tasks.summarize',
			{ type: 'task', taskId: TASK_ID },
			[
				{ entityType: 'doc_page', entityId: DOC_ID },
				{ entityType: 'doc_page', entityId: DOC_ID }
			],
			{ input: 'summarize', followUps: [] }
		)

		expect(request).toMatchObject({
			action: 'tasks.summarize',
			scope: { type: 'task', taskId: TASK_ID },
			input: 'summarize',
			references: [{ entityType: 'doc_page', entityId: DOC_ID }]
		})
		expect(JSON.stringify(request)).not.toMatch(/threadId|tool|cache/i)
	})

	it('preserves the frozen sorted selection in the wire scope', () => {
		const taskIds = ['task-a', 'task-b', 'task-c']
		const request = buildTaskListScopedRequest(
			'tasks.find_blockers',
			{ type: 'task_list', taskIds: [...taskIds] },
			[],
			{ followUps: [] }
		)

		expect(request.scope).toEqual({ type: 'task_list', taskIds })
	})

	it('freezes a deterministic sorted selection independent of visible order/filter order', () => {
		const visible = [{ id: 'task-c' }, { id: 'task-a' }, { id: 'task-b' }, { id: 'task-a' }]
		const frozen = freezeTaskListScope(visible)
		expect(frozen).toEqual({
			taskIds: ['task-a', 'task-b', 'task-c'],
			includedCount: 3,
			visibleCount: 3,
			truncated: false
		})
		expect(freezeTaskListScope([...visible].reverse())).toEqual(frozen)
	})

	it('deterministically caps >100 visible tasks and reports truncation', () => {
		const visible = Array.from({ length: 137 }, (_, i) => ({
			id: `task-${String(i).padStart(3, '0')}`
		}))
		const forward = freezeTaskListScope(visible)
		const reversed = freezeTaskListScope([...visible].reverse())
		expect(forward.includedCount).toBe(100)
		expect(forward.visibleCount).toBe(137)
		expect(forward.truncated).toBe(true)
		expect(forward.taskIds).toEqual(reversed.taskIds)
		expect(forward.taskIds[0]).toBe('task-000')
		expect(forward.taskIds.at(-1)).toBe('task-099')
	})

	it('combines a reviewed filter with existing constraints instead of replacing them', () => {
		const existing = { kind: 'pred' as const, field: 'priority' as const, op: 'eq' as const, value: 3 }
		const proposed = {
			kind: 'pred' as const,
			field: 'due_date' as const,
			op: 'lt' as const,
			value: '2027-01-01'
		}
		expect(combineTaskFilterWithExisting(existing, proposed)).toEqual({
			kind: 'and',
			args: [existing, proposed]
		})
		expect(combineTaskFilterWithExisting(null, proposed)).toEqual(proposed)
	})

	it('summarizes structured results only for bounded follow-up memory', () => {
		expect(
			summarizeScopedTaskResult({
				type: 'subtasks',
				items: [
					{
						id: 'one',
						title: 'Write tests',
						description: 'Cover privacy behavior',
						rationale: 'Protects user data'
					}
				],
				model: 'test',
				cached: false,
				citations: [],
				coverage: { label: 'Task', sourceCount: 1, includedCount: 1, truncated: false }
			})
		).toBe('• Write tests\nCover privacy behavior')
	})
})
