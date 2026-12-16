import type {
	CycleDto,
	LabelDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectTaskTypeDto,
	TaskDto
} from '@huriro/contracts'
import { isTaskOverdue } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { localDateYmd } from '@huriro/sync-client'
import { Ban, Bot, CalendarClock, CalendarDays, Flag, Gauge, Layers, RefreshCw, Users } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { ColorSwatch } from '@/components/ui/color-picker'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { cn } from '@/lib/utils'

/**
 * Everything a task row/card needs to render its metadata without prop
 * drilling individual maps. Built once per view and shared across rows.
 */
export interface TaskMetaLookups {
	readonly membersById: ReadonlyMap<string, WorkspaceMemberSummary>
	readonly labelsById: ReadonlyMap<string, LabelDto>
	readonly typesById: ReadonlyMap<string, ProjectTaskTypeDto>
	readonly defaultTypeByProjectId: ReadonlyMap<string, ProjectTaskTypeDto>
	readonly cyclesById: ReadonlyMap<string, CycleDto>
	readonly milestonesById: ReadonlyMap<string, ProjectMilestoneDto>
	readonly modulesById: ReadonlyMap<string, ProjectModuleDto>
	readonly blockedTaskIds: ReadonlySet<string>
	readonly todayYmd: string
}

export interface TaskMetaLookupInput {
	readonly members?: readonly WorkspaceMemberSummary[]
	readonly membersById?: ReadonlyMap<string, WorkspaceMemberSummary>
	readonly labels?: readonly LabelDto[]
	readonly taskTypes?: readonly ProjectTaskTypeDto[]
	readonly cycles?: readonly CycleDto[]
	readonly milestones?: readonly ProjectMilestoneDto[]
	readonly modules?: readonly ProjectModuleDto[]
	readonly blockedTaskIds?: ReadonlySet<string>
	readonly todayYmd?: string
}

export function createTaskMetaLookups(input: TaskMetaLookupInput = {}): TaskMetaLookups {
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
		membersById: input.membersById ?? new Map((input.members ?? []).map((m) => [m.userId, m])),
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

/** Short date label (`Nov 20`, plus the year when it is not the current one). */
export function formatTaskDate(ymd: string): string {
	const [year, month, day] = ymd.slice(0, 10).split('-').map(Number)
	if (!year || !month || !day) return ymd
	const date = new Date(year, month - 1, day)
	return new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		...(year !== new Date().getFullYear() ? { year: 'numeric' } : {})
	}).format(date)
}

function initialsOf(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
	return parts.map((part) => part[0]?.toUpperCase() ?? '').join('') || '?'
}

export function resolveTaskType(task: TaskDto, lookups: TaskMetaLookups): ProjectTaskTypeDto | undefined {
	return (
		(task.typeId ? lookups.typesById.get(task.typeId) : undefined) ??
		lookups.defaultTypeByProjectId.get(task.projectId)
	)
}

export function resolveTaskLabels(task: TaskDto, lookups: TaskMetaLookups): LabelDto[] {
	return task.labelIds
		.map((id) => lookups.labelsById.get(id))
		.filter((label): label is LabelDto => label !== undefined)
}

export function resolveTaskModules(task: TaskDto, lookups: TaskMetaLookups): ProjectModuleDto[] {
	return (task.moduleIds ?? [])
		.map((id) => lookups.modulesById.get(id))
		.filter((module): module is ProjectModuleDto => module !== undefined)
}

export function resolveTaskAssigneeLabel(task: TaskDto, lookups: TaskMetaLookups): string | null {
	if (task.assigneeType === 'agent') return t('tasks.board.card.agent')
	if (!task.assigneeId) return null
	const assignee = lookups.membersById.get(task.assigneeId)
	return assignee ? assignee.displayName || assignee.email : task.assigneeId.slice(0, 8)
}

export function TaskTypeChip({
	taskType,
	className
}: {
	readonly taskType: ProjectTaskTypeDto
	readonly className?: string
}) {
	return (
		<span
			className={cn(
				'inline-flex min-w-0 items-center gap-1 rounded-md border border-border/70 bg-surface-2/70 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground',
				className
			)}
		>
			{taskType.icon ? (
				<span aria-hidden className="leading-none">
					{taskType.icon}
				</span>
			) : (
				<ColorSwatch value={taskType.color} className="size-2 border-0 shadow-none" />
			)}
			<span className="max-w-24 truncate">{taskType.name}</span>
			<span className="sr-only"> ({t('tasks.detail.type')})</span>
		</span>
	)
}

export function TaskLabelChips({
	task,
	lookups
}: {
	readonly task: TaskDto
	readonly lookups: TaskMetaLookups
}) {
	const labels = resolveTaskLabels(task, lookups)
	if (labels.length === 0) return null
	return (
		<>
			{labels.map((label) => (
				<span
					key={label.id}
					className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/70 bg-surface-2/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground/80"
				>
					<ColorSwatch value={label.color} className="size-2 border-0 shadow-none" />
					<span className="max-w-40 truncate">{label.name}</span>
				</span>
			))}
		</>
	)
}

export function TaskModuleChips({
	task,
	lookups
}: {
	readonly task: TaskDto
	readonly lookups: TaskMetaLookups
}) {
	const modules = resolveTaskModules(task, lookups)
	if (modules.length === 0) return null
	return (
		<>
			{modules.map((module) => (
				<span
					key={module.id}
					className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
				>
					<Layers className="size-2.5 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.detail.modules')}: </span>
					<span className="max-w-40 truncate">{module.name}</span>
				</span>
			))}
		</>
	)
}

/**
 * Metadata items shared by board cards and list rows: assignee, secondary
 * assignees, dates, estimate, cycle, milestone and blocked state. Labels,
 * modules and priority are rendered separately by each surface for layout.
 */
export function TaskMetaItems({
	task,
	lookups
}: {
	readonly task: TaskDto
	readonly lookups: TaskMetaLookups
}) {
	const assigneeLabel = resolveTaskAssigneeLabel(task, lookups)
	const secondaryCount = (task.secondaryAssigneeIds ?? []).length
	const cycle = task.cycleId ? lookups.cyclesById.get(task.cycleId) : undefined
	const milestone = task.milestoneId ? lookups.milestonesById.get(task.milestoneId) : undefined
	const overdue = isTaskOverdue(task, lookups.todayYmd)
	const isBlocked = lookups.blockedTaskIds.has(task.id)

	return (
		<>
			{assigneeLabel ? (
				<span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
					<span className="sr-only">{t('tasks.detail.assignee')}: </span>
					{task.assigneeType === 'agent' ? (
						<span
							aria-hidden
							className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
						>
							<Bot className="size-3" />
						</span>
					) : (
						<Avatar className="size-5" aria-hidden>
							<AvatarFallback className="text-[10px]">{initialsOf(assigneeLabel)}</AvatarFallback>
						</Avatar>
					)}
					<span className="max-w-32 truncate">{assigneeLabel}</span>
				</span>
			) : null}
			{secondaryCount > 0 ? (
				<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
					<Users className="size-3 shrink-0" aria-hidden />
					<span className="tnum">+{secondaryCount}</span>
					<span className="sr-only">{t('tasks.board.card.more-assignees', { count: secondaryCount })}</span>
				</span>
			) : null}
			{task.startDate ? (
				<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
					<CalendarClock className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.start-date')}: </span>
					<time dateTime={task.startDate.slice(0, 10)}>{formatTaskDate(task.startDate)}</time>
				</span>
			) : null}
			{task.dueDate ? (
				<span
					className={cn(
						'inline-flex items-center gap-1 text-xs',
						overdue ? 'font-medium text-destructive' : 'text-muted-foreground'
					)}
				>
					<CalendarDays className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.due-date')}: </span>
					<time dateTime={task.dueDate.slice(0, 10)}>{formatTaskDate(task.dueDate)}</time>
					{overdue ? <span>· {t('tasks.board.card.overdue')}</span> : null}
				</span>
			) : null}
			{task.estimate !== null ? (
				<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
					<Gauge className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.estimate')}: </span>
					<span className="tnum">{t('tasks.board.card.points', { count: Number(task.estimate) })}</span>
				</span>
			) : null}
			{cycle ? (
				<span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
					<RefreshCw className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.cycle-label')}: </span>
					<span className="max-w-32 truncate">{cycle.name}</span>
				</span>
			) : null}
			{milestone ? (
				<span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
					<Flag className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.milestone-label')}: </span>
					<span className="max-w-32 truncate">{milestone.name}</span>
				</span>
			) : null}
			{isBlocked ? (
				<Badge tone="danger" className="gap-1 px-1.5 py-0 text-[11px]">
					<Ban className="size-3" aria-hidden />
					{t('tasks.board.card.blocked')}
				</Badge>
			) : null}
		</>
	)
}
