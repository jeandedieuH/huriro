import { describe, expect, test } from 'bun:test'
import type {
	CycleDto,
	LabelDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectTaskTypeDto,
	TaskDto
} from '@huriro/contracts'
import { getPriorityMeta } from './client-helpers'
import {
	createTaskMetaData,
	formatTaskDate,
	resolveTaskLabels,
	resolveTaskModules,
	resolveTaskType
} from './task-meta'

const WORKSPACE_ID = '0190a0b1-0000-7000-8000-000000000001'
const PROJECT_ID = '0190a0b1-0000-7000-8000-000000000010'

function makeType(overrides: Partial<ProjectTaskTypeDto>): ProjectTaskTypeDto {
	return {
		id: 'type-1',
		workspaceId: WORKSPACE_ID,
		projectId: PROJECT_ID,
		name: 'Task',
		description: '',
		icon: null,
		color: 'default',
		isDefault: false,
		propertyIds: [],
		requiredPropertyIds: [],
		position: 'A',
		archivedAt: null,
		createdBy: null,
		createdAt: '2026-12-01T00:00:00Z',
		updatedAt: '2026-12-01T00:00:00Z',
		version: 1,
		...overrides
	}
}

describe('shared task metadata lookups', () => {
	test('resolves default task type preferring active defaults and falling back to active types', () => {
		const activeDefault = makeType({ id: 'type-default', name: 'Task', isDefault: true })
		const archivedDefault = makeType({
			id: 'type-archived-default',
			name: 'Old default',
			isDefault: true,
			archivedAt: '2026-12-02T00:00:00Z'
		})
		const fallback = makeType({ id: 'type-fallback', name: 'Bug', position: 'B' })
		const otherProject = makeType({
			id: 'type-other',
			projectId: 'project-2',
			name: 'Story',
			isDefault: false
		})
		const lookups = createTaskMetaData({
			taskTypes: [archivedDefault, activeDefault, fallback, otherProject]
		})
		const task = { id: 'task-1', projectId: PROJECT_ID, typeId: null } as unknown as TaskDto

		expect(resolveTaskType(task, lookups)?.id).toBe('type-default')
		expect(resolveTaskType({ ...task, typeId: 'type-fallback' } as TaskDto, lookups)?.id).toBe(
			'type-fallback'
		)

		const fallbackOnly = createTaskMetaData({ taskTypes: [archivedDefault, fallback] })
		expect(resolveTaskType(task, fallbackOnly)?.id).toBe('type-fallback')
	})

	test('filters labels and modules by id and carries cycles, milestones and blocked ids', () => {
		const labelA = { id: 'label-a', name: 'Urgent-ish' } as unknown as LabelDto
		const labelB = { id: 'label-b', name: 'Design' } as unknown as LabelDto
		const moduleA = { id: 'module-a', name: 'Onboarding' } as unknown as ProjectModuleDto
		const cycle = { id: 'cycle-a', name: 'Sprint 1' } as unknown as CycleDto
		const milestone = { id: 'milestone-a', name: 'Beta' } as unknown as ProjectMilestoneDto
		const data = createTaskMetaData({
			labels: [labelA, labelB],
			modules: [moduleA],
			cycles: [cycle],
			milestones: [milestone],
			blockedTaskIds: new Set(['task-1']),
			todayYmd: '2026-12-24'
		})
		const task = {
			id: 'task-1',
			labelIds: ['label-b', 'missing'],
			moduleIds: ['module-a', 'missing']
		} as unknown as TaskDto

		expect(resolveTaskLabels(task, data).map((label) => label.id)).toEqual(['label-b'])
		expect(resolveTaskModules(task, data).map((module) => module.id)).toEqual(['module-a'])
		expect(data.cyclesById.get('cycle-a')?.name).toBe('Sprint 1')
		expect(data.milestonesById.get('milestone-a')?.name).toBe('Beta')
		expect(data.blockedTaskIds.has('task-1')).toBe(true)
		expect(data.todayYmd).toBe('2026-12-24')
	})

	test('formatTaskDate renders short dates, keeps the year when different, and passes through invalid input', () => {
		const currentYear = new Date().getFullYear()
		const current = formatTaskDate(`${currentYear}-11-20`)
		expect(current).toContain('Nov')
		expect(current).toContain('20')
		expect(current).not.toContain(String(currentYear))

		const priorYear = currentYear - 1
		const prior = formatTaskDate(`${priorYear}-11-20`)
		expect(prior).toContain('Nov')
		expect(prior).toContain(String(priorYear))
		expect(formatTaskDate('not-a-date')).toBe('not-a-date')
	})

	test('priority labels align with web/server priority values', () => {
		expect(getPriorityMeta(0).label).toBe('No priority')
		expect(getPriorityMeta(1).label).toBe('Low')
		expect(getPriorityMeta(2).label).toBe('Medium')
		expect(getPriorityMeta(3).label).toBe('High')
		expect(getPriorityMeta(4).label).toBe('Urgent')
	})
})
