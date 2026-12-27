import type {
	CycleDto,
	LabelDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectTaskTypeDto,
	TaskDto
} from '@huriro/contracts'
import { localDateYmd } from './task-scope'

/**
 * Shared lookup maps used by task cards and rows on web and mobile so both
 * surfaces resolve the same labels, modules, task type, cycle, milestone and
 * blocked state.
 */
export interface TaskMetaData {
	readonly labelsById: ReadonlyMap<string, LabelDto>
	readonly typesById: ReadonlyMap<string, ProjectTaskTypeDto>
	readonly defaultTypeByProjectId: ReadonlyMap<string, ProjectTaskTypeDto>
	readonly cyclesById: ReadonlyMap<string, CycleDto>
	readonly milestonesById: ReadonlyMap<string, ProjectMilestoneDto>
	readonly modulesById: ReadonlyMap<string, ProjectModuleDto>
	readonly blockedTaskIds: ReadonlySet<string>
	readonly todayYmd: string
}

export interface TaskMetaDataInput {
	readonly labels?: readonly LabelDto[] | undefined
	readonly taskTypes?: readonly ProjectTaskTypeDto[] | undefined
	readonly cycles?: readonly CycleDto[] | undefined
	readonly milestones?: readonly ProjectMilestoneDto[] | undefined
	readonly modules?: readonly ProjectModuleDto[] | undefined
	readonly blockedTaskIds?: ReadonlySet<string> | undefined
	readonly todayYmd?: string | undefined
}

export function createTaskMetaData(input: TaskMetaDataInput = {}): TaskMetaData {
	const taskTypes = input.taskTypes ?? []
	const defaultTypeByProjectId = new Map<string, ProjectTaskTypeDto>()
	// Prefer an active default type, then any active type as fallback.
	for (const type of taskTypes) {
		if (type.archivedAt !== null || !type.isDefault) continue
		if (!defaultTypeByProjectId.has(type.projectId)) defaultTypeByProjectId.set(type.projectId, type)
	}
	for (const type of taskTypes) {
		if (type.archivedAt !== null) continue
		if (!defaultTypeByProjectId.has(type.projectId)) defaultTypeByProjectId.set(type.projectId, type)
	}
	return {
		labelsById: new Map((input.labels ?? []).map((label) => [label.id, label])),
		typesById: new Map(taskTypes.map((type) => [type.id, type])),
		defaultTypeByProjectId,
		cyclesById: new Map((input.cycles ?? []).map((cycle) => [cycle.id, cycle])),
		milestonesById: new Map((input.milestones ?? []).map((milestone) => [milestone.id, milestone])),
		modulesById: new Map((input.modules ?? []).map((module) => [module.id, module])),
		blockedTaskIds: input.blockedTaskIds ?? new Set(),
		todayYmd: input.todayYmd ?? localDateYmd(new Date())
	}
}

export const EMPTY_TASK_META_DATA: TaskMetaData = createTaskMetaData()

let taskDateFormatter: Intl.DateTimeFormat | null = null
let taskDateWithYearFormatter: Intl.DateTimeFormat | null = null

function getTaskDateFormatter(includeYear: boolean): Intl.DateTimeFormat {
	if (includeYear) {
		taskDateWithYearFormatter ??= new Intl.DateTimeFormat(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		})
		return taskDateWithYearFormatter
	}
	taskDateFormatter ??= new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
	return taskDateFormatter
}

/** Short date label (`Nov 20`, plus the year when it is not the current one). */
export function formatTaskDate(ymd: string): string {
	const [year, month, day] = ymd.slice(0, 10).split('-').map(Number)
	if (!year || !month || !day) return ymd
	const date = new Date(year, month - 1, day)
	return getTaskDateFormatter(year !== new Date().getFullYear()).format(date)
}

export function resolveTaskType(
	task: TaskDto,
	lookups: Pick<TaskMetaData, 'typesById' | 'defaultTypeByProjectId'>
): ProjectTaskTypeDto | undefined {
	return (
		(task.typeId ? lookups.typesById.get(task.typeId) : undefined) ??
		lookups.defaultTypeByProjectId.get(task.projectId)
	)
}

export function resolveTaskLabels(task: TaskDto, lookups: Pick<TaskMetaData, 'labelsById'>): LabelDto[] {
	return task.labelIds
		.map((id) => lookups.labelsById.get(id))
		.filter((label): label is LabelDto => label !== undefined)
}

export function resolveTaskModules(
	task: TaskDto,
	lookups: Pick<TaskMetaData, 'modulesById'>
): ProjectModuleDto[] {
	return (task.moduleIds ?? [])
		.map((id) => lookups.modulesById.get(id))
		.filter((module): module is ProjectModuleDto => module !== undefined)
}
