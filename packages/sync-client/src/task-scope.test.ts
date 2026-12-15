import { describe, expect, test } from 'bun:test'
import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import {
	addDaysToYmd,
	boardColumns,
	categoryOfColumnId,
	evaluateTaskView,
	isCommittedTask,
	isValidMoveTarget,
	localDateYmd,
	resolveCategoryTarget,
	statusChoices,
	unassignedPredicate
} from './task-scope'

const WS = '11111111-1111-4111-8111-111111111111'
const PROJECT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PROJECT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const USER_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const USER_2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

let statusSeq = 0
function makeStatus(
	projectId: string,
	category: ProjectStatusDto['category'],
	overrides: Partial<ProjectStatusDto> = {}
): ProjectStatusDto {
	statusSeq += 1
	return {
		id: overrides.id ?? `00000000-0000-4000-8000-${String(statusSeq).padStart(12, '0')}`,
		workspaceId: WS,
		projectId,
		name: overrides.name ?? `${category}-${statusSeq}`,
		category,
		color: 'neutral',
		position: overrides.position ?? String(statusSeq).padStart(4, '0'),
		isDefault: overrides.isDefault ?? false,
		createdAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-01T00:00:00.000Z',
		version: 1
	}
}

let taskSeq = 0
function makeTask(overrides: Partial<TaskDto> = {}): TaskDto {
	taskSeq += 1
	const id = overrides.id ?? `10000000-0000-4000-8000-${String(taskSeq).padStart(12, '0')}`
	return {
		id,
		workspaceId: WS,
		projectId: PROJECT_A,
		projectKey: 'AAA',
		number: taskSeq,
		identifier: `AAA-${taskSeq}`,
		parentId: null,
		cycleId: null,
		title: `Task ${taskSeq}`,
		description: null,
		descriptionText: '',
		statusId: '',
		priority: 0,
		assigneeType: null,
		assigneeId: null,
		creatorId: USER_1,
		position: String(taskSeq).padStart(6, '0'),
		startDate: null,
		dueDate: null,
		estimate: null,
		triageStatus: 'none',
		triageSnoozedUntil: null,
		triageDeclinedReason: null,
		sourceKind: 'manual',
		closedAt: null,
		labelIds: [],
		createdAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-01T00:00:00.000Z',
		deletedAt: null,
		version: 1,
		...overrides
	}
}

describe('isCommittedTask', () => {
	test('excludes deleted and all non-committed triage rows — declined/merged are history, not active work', () => {
		expect(isCommittedTask(makeTask({ triageStatus: 'none' }))).toBe(true)
		expect(isCommittedTask(makeTask({ triageStatus: 'accepted' }))).toBe(true)
		expect(isCommittedTask(makeTask({ triageStatus: 'pending' }))).toBe(false)
		expect(isCommittedTask(makeTask({ triageStatus: 'snoozed' }))).toBe(false)
		// Aligned with the server's ordinary list exclusion: a declined or
		// merged request leaves the backlog even though its status is cancelled.
		expect(isCommittedTask(makeTask({ triageStatus: 'declined' }))).toBe(false)
		expect(isCommittedTask(makeTask({ triageStatus: 'merged' }))).toBe(false)
		expect(isCommittedTask(makeTask({ deletedAt: '2026-02-01T00:00:00.000Z' }))).toBe(false)
	})
})

describe('statusChoices and boardColumns', () => {
	// Two projects with DISTINCT status ids but duplicate display names — the
	// core T1.1 regression shape.
	const aBacklog = makeStatus(PROJECT_A, 'backlog', { name: 'Todo', position: '1' })
	const aTodo = makeStatus(PROJECT_A, 'unstarted', { name: 'Todo', position: '2' })
	const aDone = makeStatus(PROJECT_A, 'completed', { name: 'Done', position: '3' })
	const bBacklog = makeStatus(PROJECT_B, 'backlog', { name: 'Todo', position: '1' })
	const bDoing = makeStatus(PROJECT_B, 'started', { name: 'Doing', position: '2' })
	const bCustom = makeStatus(PROJECT_B, 'started', { name: 'In review', position: '2b' })
	const bDone = makeStatus(PROJECT_B, 'completed', { name: 'Done', position: '3' })
	const all = [aBacklog, aTodo, aDone, bBacklog, bDoing, bCustom, bDone]

	test('project scope returns the exact workflow in position order', () => {
		const cols = boardColumns(all, PROJECT_B)
		expect(cols.map((c) => c.id)).toEqual([bBacklog.id, bDoing.id, bCustom.id, bDone.id])
		expect(cols.every((c) => !c.id.startsWith('category:'))).toBe(true)
	})

	test('workspace scope builds one column per category ordered by category', () => {
		const cols = boardColumns(all, null)
		expect(cols.map((c) => c.category)).toEqual(['backlog', 'unstarted', 'started', 'completed'])
		expect(cols.every((c) => c.id.startsWith('category:'))).toBe(true)
		const started = cols.find((c) => c.category === 'started')
		expect(started?.statuses.map((s) => s.id).sort()).toEqual([bDoing.id, bCustom.id].sort())
	})

	test('workspace scope with a single participating project keeps exact workflow', () => {
		const onlyB = all.filter((s) => s.projectId === PROJECT_B)
		const cols = boardColumns(onlyB, null)
		expect(cols.map((c) => c.id)).toEqual([bBacklog.id, bDoing.id, bCustom.id, bDone.id])
	})

	test('statusChoices filters by project and category in position order', () => {
		const choices = statusChoices(all, PROJECT_B, 'started')
		expect(choices.map((s) => s.id)).toEqual([bDoing.id, bCustom.id])
	})
})

describe('resolveCategoryTarget', () => {
	const aTodo = makeStatus(PROJECT_A, 'unstarted', { name: 'Todo' })
	const bStarted1 = makeStatus(PROJECT_B, 'started', { position: '1' })
	const bStarted2 = makeStatus(PROJECT_B, 'started', { position: '2' })
	const all = [aTodo, bStarted1, bStarted2]

	test('exactly one matching state resolves to it', () => {
		const res = resolveCategoryTarget(all, PROJECT_A, 'unstarted')
		expect(res.kind).toBe('single')
		if (res.kind === 'single') expect(res.status.id).toBe(aTodo.id)
	})

	test('duplicate states inside one category are ambiguous — never guessed', () => {
		const res = resolveCategoryTarget(all, PROJECT_B, 'started')
		expect(res.kind).toBe('ambiguous')
		if (res.kind === 'ambiguous') expect(res.choices).toHaveLength(2)
	})

	test('absent category resolves unavailable', () => {
		expect(resolveCategoryTarget(all, PROJECT_A, 'started').kind).toBe('unavailable')
	})
})

describe('isValidMoveTarget', () => {
	const aTodo = makeStatus(PROJECT_A, 'unstarted')
	const bTodo = makeStatus(PROJECT_B, 'unstarted')
	const task = makeTask({ projectId: PROJECT_A })

	test('accepts same-project concrete status', () => {
		expect(isValidMoveTarget([aTodo, bTodo], task, aTodo.id)).toBe(true)
	})

	test('rejects a foreign project status id', () => {
		expect(isValidMoveTarget([aTodo, bTodo], task, bTodo.id)).toBe(false)
	})

	test('rejects synthetic category ids and unknown statuses', () => {
		expect(isValidMoveTarget([aTodo], task, 'category:started')).toBe(false)
		expect(isValidMoveTarget([aTodo], task, 'ffffffff-0000-4000-8000-000000000000')).toBe(false)
	})
})

describe('date helpers', () => {
	test('localDateYmd uses local calendar fields', () => {
		const d = new Date(2026, 0, 5, 23, 30)
		expect(localDateYmd(d)).toBe('2026-01-05')
	})

	test('addDaysToYmd crosses month boundaries in local time', () => {
		expect(addDaysToYmd('2026-01-31', 1)).toBe('2026-02-01')
		expect(addDaysToYmd('2026-03-01', -1)).toBe('2026-02-28')
	})

	test('categoryOfColumnId parses only synthetic ids', () => {
		expect(categoryOfColumnId('category:started')).toBe('started')
		expect(categoryOfColumnId('not-a-category')).toBeNull()
	})
})

describe('evaluateTaskView', () => {
	const s1 = makeStatus(PROJECT_A, 'unstarted', { position: '1' })
	const s2 = makeStatus(PROJECT_A, 'completed', { position: '2' })
	const statuses = [s1, s2]
	const now = new Date('2026-06-15T12:00:00.000Z')
	const base = {
		projectId: null,
		displayOptions: {},
		sort: {}
	}

	test('mine filter is viewer-relative', () => {
		const mine = makeTask({ assigneeId: USER_1, statusId: s1.id })
		const theirs = makeTask({ assigneeId: USER_2, statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [mine, theirs],
			statuses,
			view: { ...base, filters: { mine: true }, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.invalid).toBe(false)
		expect(res.tasks.map((i) => i.id)).toEqual([mine.id])
	})

	test('named assignee arrays match membership', () => {
		const a = makeTask({ assigneeId: USER_2, statusId: s1.id })
		const b = makeTask({ assigneeId: USER_1, statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [a, b],
			statuses,
			view: { ...base, filters: { assigneeIds: [USER_2] }, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id)).toEqual([a.id])
	})

	test('unassigned legacy flag matches only null assignees', () => {
		const open = makeTask({ assigneeId: null, statusId: s1.id })
		const taken = makeTask({ assigneeId: USER_1, statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [open, taken],
			statuses,
			view: { ...base, filters: { unassigned: true }, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id)).toEqual([open.id])
	})

	test('unassigned AST predicate composes with other filters', () => {
		const expr = {
			kind: 'and',
			args: [unassignedPredicate(), { kind: 'pred', field: 'priority', op: 'eq', value: 2 }]
		} as never
		const hit = makeTask({ assigneeId: null, priority: 2, statusId: s1.id })
		const wrongPrio = makeTask({ assigneeId: null, priority: 1, statusId: s1.id })
		const assigned = makeTask({ assigneeId: USER_1, priority: 2, statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [hit, wrongPrio, assigned],
			statuses,
			view: { ...base, filters: {}, filterExpr: expr },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id)).toEqual([hit.id])
	})

	test('cycle null legacy predicate selects only cycle-less tasks', () => {
		const inCycle = makeTask({ cycleId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', statusId: s1.id })
		const noCycle = makeTask({ cycleId: null, statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [inCycle, noCycle],
			statuses,
			view: { ...base, filters: { cycleId: null }, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id)).toEqual([noCycle.id])
	})

	test('label arrays match tasks carrying any selected label', () => {
		const labelId = 'eeeeeeee-1111-4eee-8eee-eeeeeeeeeeee'
		const tagged = makeTask({ labelIds: [labelId], statusId: s1.id })
		const untagged = makeTask({ labelIds: [], statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [tagged, untagged],
			statuses,
			view: { ...base, filters: { labelIds: [labelId] }, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id)).toEqual([tagged.id])
	})

	test('compound AND of legacy predicates', () => {
		const hit = makeTask({ assigneeId: USER_1, priority: 2, statusId: s1.id })
		const wrongStatus = makeTask({ assigneeId: USER_1, priority: 2, statusId: s2.id })
		const res = evaluateTaskView({
			tasks: [hit, wrongStatus],
			statuses,
			view: { ...base, filters: { mine: true, priorities: [2], statusIds: [s1.id] }, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id)).toEqual([hit.id])
	})

	test('invalid AST fails closed: empty result flagged invalid, never everything', () => {
		const garbage = { kind: 'pred', field: 'nope', op: 'eq', value: 1 }
		const res = evaluateTaskView({
			tasks: [makeTask({ statusId: s1.id })],
			statuses,
			view: { ...base, filters: {}, filterExpr: garbage as never },
			currentUserId: USER_1,
			now
		})
		expect(res.invalid).toBe(true)
		expect(res.tasks).toEqual([])
	})

	test('pending/snoozed/declined/merged triage rows are excluded unless the AST asks for them', () => {
		const pending = makeTask({ triageStatus: 'pending', statusId: s1.id })
		const declined = makeTask({ triageStatus: 'declined', statusId: s1.id })
		const merged = makeTask({ triageStatus: 'merged', statusId: s1.id })
		const committed = makeTask({ triageStatus: 'none', statusId: s1.id })
		const plain = evaluateTaskView({
			tasks: [pending, declined, merged, committed],
			statuses,
			view: { ...base, filters: {}, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(plain.tasks.map((i) => i.id)).toEqual([committed.id])

		// Explicit triage AST escape hatch: history stays discoverable.
		const declinedExpr = { kind: 'pred', field: 'triage_status', op: 'eq', value: 'declined' } as never
		const history = evaluateTaskView({
			tasks: [pending, declined, merged, committed],
			statuses,
			view: { ...base, filters: {}, filterExpr: declinedExpr },
			currentUserId: USER_1,
			now
		})
		expect(history.tasks.map((i) => i.id)).toEqual([declined.id])

		const triageExpr = { kind: 'pred', field: 'triage_status', op: 'eq', value: 'pending' } as never
		const explicit = evaluateTaskView({
			tasks: [pending, committed],
			statuses,
			view: { ...base, filters: {}, filterExpr: triageExpr },
			currentUserId: USER_1,
			now
		})
		expect(explicit.tasks.map((i) => i.id)).toEqual([pending.id])
	})

	test('deleted rows and project mismatch never appear', () => {
		const deleted = makeTask({ deletedAt: '2026-06-01T00:00:00.000Z', statusId: s1.id, projectId: PROJECT_A })
		const otherProject = makeTask({ projectId: PROJECT_B, statusId: s1.id })
		const inProject = makeTask({ projectId: PROJECT_A, statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [deleted, otherProject, inProject],
			statuses,
			view: { ...base, projectId: PROJECT_A, filters: {}, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id)).toEqual([inProject.id])
	})

	test('search matches title, identifier and description case-insensitively', () => {
		const byTitle = makeTask({ title: 'Rebalance Sync', statusId: s1.id })
		const byDesc = makeTask({ title: 'Other', descriptionText: 'rebalance the queue', statusId: s1.id })
		const miss = makeTask({ title: 'Nothing here', statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [byTitle, byDesc, miss],
			statuses,
			view: { ...base, filters: { search: 'REBALANCE' }, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id).sort()).toEqual([byTitle.id, byDesc.id].sort())
	})

	test('output is stable manual position order', () => {
		const first = makeTask({ position: '000100', statusId: s1.id })
		const second = makeTask({ position: '000050', statusId: s1.id })
		const res = evaluateTaskView({
			tasks: [first, second],
			statuses,
			view: { ...base, filters: {}, filterExpr: null },
			currentUserId: USER_1,
			now
		})
		expect(res.tasks.map((i) => i.id)).toEqual([second.id, first.id])
	})
})
