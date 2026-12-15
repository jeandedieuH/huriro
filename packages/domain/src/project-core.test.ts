import { describe, expect, it } from 'bun:test'
import {
	canSubmitIntake,
	computeAnalyticsAggregate,
	computeModuleDrilldowns,
	computeModuleProgress,
	computeMoveClearPlan,
	DEFAULT_INTAKE_CONFIG,
	enumerateIsoDays,
	normalizeIntakeConfig,
	parseTablePaste,
	planTaskTablePaste,
	validateTaskReparent
} from './project-core'

const categories = new Map<string, 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled'>([
	['b', 'backlog'],
	['s', 'started'],
	['d', 'completed'],
	['c', 'cancelled']
])
const categoryOf = (id: string) => categories.get(id)

describe('T3.1 module progress & drilldowns', () => {
	it('counts distinct tasks once, excludes cancelled from denominator, keeps old completed work', () => {
		const tasks = [
			{
				id: '1',
				statusId: 'd',
				estimate: 3,
				priority: 1,
				assigneeType: 'user' as const,
				assigneeId: 'u1',
				labelIds: ['l1']
			},
			{
				id: '1',
				statusId: 'd',
				estimate: 3,
				priority: 1,
				assigneeType: 'user' as const,
				assigneeId: 'u1',
				labelIds: ['l1']
			},
			{
				id: '2',
				statusId: 's',
				estimate: null,
				priority: 2,
				assigneeType: null,
				assigneeId: null,
				labelIds: []
			},
			{
				id: '3',
				statusId: 'c',
				estimate: 8,
				priority: 4,
				assigneeType: 'user' as const,
				assigneeId: 'u2',
				labelIds: ['l1']
			}
		]
		const progress = computeModuleProgress(tasks, categoryOf)
		expect(progress.total).toBe(3)
		expect(progress.completed).toBe(1)
		expect(progress.open).toBe(1)
		expect(progress.cancelled).toBe(1)
		expect(progress.denominator).toBe(2)
		expect(progress.percentCompleted).toBe(50)
		expect(progress.unestimated).toBe(1)
		expect(progress.totalEstimate).toBe(3)
		expect(progress.estimatePercent).toBe(100)
		const drill = computeModuleDrilldowns(tasks)
		expect(drill.byStatus.find((row) => row.statusId === 'd')?.count).toBe(1)
		expect(drill.byLabel.find((row) => row.labelId === 'l1')?.count).toBe(2)
		expect(drill.byAssignee.find((row) => row.assigneeId === null)?.count).toBe(1)
	})

	it('returns null percentages for an empty or cancelled-only denominator', () => {
		const progress = computeModuleProgress([], categoryOf)
		expect(progress.percentCompleted).toBeNull()
		expect(progress.estimatePercent).toBeNull()
		expect(progress.hasEstimate).toBe(false)
	})
})

describe('T3.1/T3.3 hierarchy & cross-project move preview', () => {
	const tasks = new Map([
		['a', { id: 'a', projectId: 'p1', parentId: null }],
		['b', { id: 'b', projectId: 'p1', parentId: 'a' }],
		['c', { id: 'c', projectId: 'p1', parentId: 'b' }],
		['x', { id: 'x', projectId: 'p2', parentId: null }]
	])
	it('rejects self-parent, cross-project parents and ancestry cycles; allows detach/reparent', () => {
		expect(validateTaskReparent(tasks, tasks.get('a')!, 'a')).toMatchObject({
			ok: false,
			code: 'self_parent'
		})
		expect(validateTaskReparent(tasks, tasks.get('a')!, 'x')).toMatchObject({
			ok: false,
			code: 'cross_project'
		})
		expect(validateTaskReparent(tasks, tasks.get('a')!, 'c')).toMatchObject({ ok: false, code: 'cycle' })
		expect(validateTaskReparent(tasks, tasks.get('c')!, null)).toEqual({ ok: true })
		expect(validateTaskReparent(tasks, tasks.get('c')!, 'a')).toEqual({ ok: true })
	})

	it('clears invalid references and remaps status in a cross-project move preview', () => {
		const plan = computeMoveClearPlan(
			{
				id: 't1',
				projectId: 'p1',
				statusId: 's1',
				cycleId: 'cy1',
				milestoneId: 'm1',
				parentId: 'pa',
				moduleIds: ['mod1', 'mod2'],
				labelIds: ['l1', 'l2']
			},
			{
				projectId: 'p2',
				statuses: [{ id: 's2', name: 'Todo', category: 'unstarted', isDefault: true }],
				cycleIds: [],
				milestoneIds: [],
				moduleIds: ['mod3'],
				labelsRestricted: true,
				linkedLabelIds: ['l1']
			}
		)
		expect(plan.targetStatusId).toBe('s2')
		expect(plan.clears.cycleId).toBe(true)
		expect(plan.clears.milestoneId).toBe(true)
		expect(plan.clears.parentId).toBe(true)
		expect(plan.clears.moduleIds).toEqual(['mod1', 'mod2'])
		expect(plan.clears.labelIds).toEqual(['l2'])
		expect(plan.clears.statusRemapped).toBe(true)
		expect(plan.warnings.length).toBeGreaterThan(0)
	})
})

describe('T3.2 spreadsheet paste planning', () => {
	const statuses = [
		{ id: 's1', name: 'Todo', projectId: 'p1' },
		{ id: 's2', name: 'Done', projectId: 'p1' },
		{ id: 'sx', name: 'Other', projectId: 'p2' }
	]
	const members = [{ userId: 'u1', displayName: 'Ada Lovelace', email: 'ada@example.com' }]
	const rows = [
		{
			id: 't1',
			version: 1,
			title: 'First',
			statusId: 's1',
			priority: 0,
			assigneeType: null,
			assigneeId: null,
			startDate: null,
			dueDate: null,
			estimate: null
		},
		{
			id: 't2',
			version: 2,
			title: 'Second',
			statusId: 's1',
			priority: 1,
			assigneeType: null,
			assigneeId: null,
			startDate: null,
			dueDate: null,
			estimate: 1
		}
	]
	const base = {
		startRow: 0,
		startColumn: 0,
		visibleColumns: ['title', 'status', 'priority', 'assignee', 'startDate', 'dueDate', 'estimate'] as const,
		rows,
		rowProjectIds: new Map([
			['t1', 'p1'],
			['t2', 'p1']
		]),
		statuses,
		members
	}
	it('parses TSV and plans typed updates', () => {
		expect(parseTablePaste('a\tb\r\nc\td\n')).toEqual([
			['a', 'b'],
			['c', 'd']
		])
		const plan = planTaskTablePaste({
			...base,
			text: 'Renamed\tDone\thigh\tada@example.com\t2026-01-01\t2026-01-05\t5\nSecond\tTodo\t2\t\t\t2026-01-09\t',
			visibleColumns: [...base.visibleColumns]
		})
		expect(plan.hasErrors).toBe(false)
		expect(plan.updates).toHaveLength(2)
		expect(plan.updates[0]?.patch).toMatchObject({
			title: 'Renamed',
			statusId: 's2',
			priority: 3,
			assigneeId: 'u1',
			assigneeType: 'user',
			startDate: '2026-01-01',
			dueDate: '2026-01-05',
			estimate: 5
		})
		expect(plan.updates[1]?.patch).toEqual({
			priority: 2,
			dueDate: '2026-01-09',
			estimate: null
		})
	})

	it('returns row/column errors for invalid dates, ranges, statuses, priorities and members', () => {
		const plan = planTaskTablePaste({
			...base,
			text: 'Bad\tOther\t9\tNobody\t2026-02-30\t2026-01-01\t-2',
			visibleColumns: [...base.visibleColumns]
		})
		expect(plan.hasErrors).toBe(true)
		expect(plan.errors.map((e) => e.column)).toEqual(
			expect.arrayContaining(['status', 'priority', 'assignee', 'startDate', 'estimate'])
		)
		expect(plan.errors.some((e) => e.code === 'invalid_value')).toBe(true)
		// No partial update can be applied when any error exists.
		expect(plan.hasErrors).toBe(true)
	})

	it('rejects read-only columns and pasting past the last row', () => {
		const plan = planTaskTablePaste({
			...base,
			startRow: 1,
			visibleColumns: ['identifier', 'title'],
			text: 'ENG-1\tNew title\nENG-2\tOverflow'
		})
		expect(plan.errors.some((e) => e.code === 'read_only')).toBe(true)
		expect(plan.errors.some((e) => e.code === 'no_row')).toBe(true)
	})
})

describe('T3.4/T3.5 intake config & analytics', () => {
	it('normalizes intake config and gates roles', () => {
		const config = normalizeIntakeConfig({ allowedSubmitterRoles: ['member', 'guest', 'bogus'] })
		expect(config.allowedSubmitterRoles).toEqual(['member', 'guest'])
		expect(config.reviewerUserIds).toEqual([])
		expect(canSubmitIntake('guest', config)).toBe(true)
		expect(canSubmitIntake('admin', config)).toBe(false)
		expect(DEFAULT_INTAKE_CONFIG.allowedSubmitterRoles).not.toContain('guest')
	})
	it('computes analytics scope, workload, trend and cycle scope with empty denominators null', () => {
		const tasks = [
			{
				id: '1',
				statusId: 'd',
				estimate: 3,
				assigneeType: 'user' as const,
				assigneeId: 'u1',
				dueDate: '2026-01-01',
				createdAt: '2026-01-01T10:00:00Z',
				closedAt: '2026-01-03T10:00:00Z',
				deletedAt: null,
				triageStatus: 'none',
				cycleId: 'cy1'
			},
			{
				id: '2',
				statusId: 's',
				estimate: null,
				assigneeType: 'user' as const,
				assigneeId: 'u1',
				dueDate: '2026-01-01',
				createdAt: '2026-01-01T10:00:00Z',
				closedAt: null,
				deletedAt: null,
				triageStatus: 'accepted',
				cycleId: 'cy1'
			},
			{
				id: '3',
				statusId: 'c',
				estimate: 5,
				assigneeType: null,
				assigneeId: null,
				dueDate: null,
				createdAt: '2026-01-02T10:00:00Z',
				closedAt: '2026-01-02T10:00:00Z',
				deletedAt: null,
				triageStatus: 'none',
				cycleId: 'cy1'
			},
			{
				id: 'x',
				statusId: 'd',
				estimate: 1,
				assigneeType: null,
				assigneeId: null,
				dueDate: null,
				createdAt: '2026-01-02T10:00:00Z',
				closedAt: null,
				deletedAt: null,
				triageStatus: 'pending',
				cycleId: 'cy1'
			},
			{
				id: 'y',
				statusId: 's',
				estimate: 1,
				assigneeType: null,
				assigneeId: null,
				dueDate: null,
				createdAt: '2026-01-02T10:00:00Z',
				closedAt: null,
				deletedAt: '2026-01-04T10:00:00Z',
				triageStatus: 'none',
				cycleId: 'cy1'
			}
		]
		const aggregate = computeAnalyticsAggregate({
			tasks,
			categoryOfStatus: categoryOf,
			relations: [{ sourceTaskId: '2', targetTaskId: '1', kind: 'blocks' }],
			today: '2026-01-10',
			from: '2026-01-01',
			to: '2026-01-05',
			cycleId: null,
			cycleScopeEvents: [
				{ cycleId: 'cy1', taskId: '1', action: 'added', createdAt: '2026-01-01T11:00:00Z' },
				{ cycleId: 'cy1', taskId: '2', action: 'removed', createdAt: '2026-01-03T11:00:00Z' }
			]
		})
		expect(aggregate.scope.total).toBe(3)
		expect(aggregate.scope.completed).toBe(1)
		expect(aggregate.scope.cancelled).toBe(1)
		expect(aggregate.scope.denominator).toBe(2)
		expect(aggregate.scope.percentCompleted).toBe(50)
		expect(aggregate.scope.overdue).toBe(1)
		expect(aggregate.scope.blocked).toBe(0) // target is completed (not open)
		expect(aggregate.scope.unestimated).toBe(1)
		expect(aggregate.workload).toHaveLength(1)
		expect(aggregate.deliveryTrend).toHaveLength(5)
		expect(aggregate.deliveryTrend.find((p) => p.date === '2026-01-03')?.completed).toBe(1)
		expect(aggregate.cycleScope).toEqual([{ cycleId: 'cy1', added: 1, removed: 1 }])
		const empty = computeAnalyticsAggregate({
			tasks: [],
			categoryOfStatus: categoryOf,
			relations: [],
			today: '2026-01-10',
			from: '2026-01-01',
			to: '2026-01-01',
			cycleId: null,
			cycleScopeEvents: []
		})
		expect(empty.empty).toBe(true)
		expect(empty.scope.percentCompleted).toBeNull()
		expect(enumerateIsoDays('2026-01-01', '2026-01-03')).toEqual(['2026-01-01', '2026-01-02', '2026-01-03'])
	})
})
