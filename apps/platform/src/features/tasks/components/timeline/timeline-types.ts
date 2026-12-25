import type { CycleDto, ProjectDto, ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { isValidIsoDate, type TimelineSafeBarGeometry } from '@huriro/domain'
import { t } from '@huriro/i18n'
import type { TasksDisplayOptions } from '@/stores/ui-store'
import type { TaskMetaLookups } from '../task-meta'

export const TIMELINE_ROW_HEIGHT = 44
export const TIMELINE_BAR_HALF_HEIGHT = 16
export const TIMELINE_GROUP_HEADER_HEIGHT = 34
export const TIMELINE_LEFT_COL_WIDTH = 256
export const TIMELINE_TRACK_MIN_WIDTH = 760
export const TIMELINE_TASK_DRAG_MIME = 'application/x-huriro-timeline-task-id'

export interface TimelineTaskSpan {
	readonly startDate: string
	readonly dueDate: string
	readonly isStartOnly: boolean
	readonly isDueOnly: boolean
}

export interface TimelineRenderRow {
	readonly task: TaskDto
	readonly span: TimelineTaskSpan
	readonly geometry: TimelineSafeBarGeometry
	readonly status: ProjectStatusDto | undefined
	readonly project: ProjectDto | undefined
	readonly groupKey: string
	readonly groupLabel: string
	/** Vertical center Y coordinate in pixels relative to the body rows container. */
	readonly centerY: number
}

export interface TimelineGroupBlock {
	readonly key: string
	readonly label: string
	readonly rows: readonly TimelineRenderRow[]
	readonly collapsed: boolean
	readonly topY: number
}

export interface TimelineDragPreview {
	readonly taskId: string
	readonly mode: 'move' | 'start' | 'end'
	readonly deltaDays: number
	readonly startDate: string
	readonly dueDate: string
	readonly isStartOnly: boolean
	readonly isDueOnly: boolean
}

export function compareTimelinePos(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Reorder timeline entries so subtasks appear directly under their parent while preserving
 * relative sibling order. Guards against circular parentId chains so no entry is dropped.
 */
export function orderTimelineEntriesHierarchically<T extends { readonly task: TaskDto }>(
	entries: readonly T[]
): T[] {
	if (entries.length <= 1) return [...entries]

	const entryById = new Map<string, T>()
	for (const entry of entries) {
		entryById.set(entry.task.id, entry)
	}

	const childrenByParentId = new Map<string, T[]>()
	const roots: T[] = []

	for (const entry of entries) {
		const parentId = entry.task.parentId
		if (parentId && parentId !== entry.task.id && entryById.has(parentId)) {
			const children = childrenByParentId.get(parentId)
			if (children) children.push(entry)
			else childrenByParentId.set(parentId, [entry])
		} else {
			roots.push(entry)
		}
	}

	const ordered: T[] = []
	const visited = new Set<string>()

	function visit(entry: T) {
		if (visited.has(entry.task.id)) return
		visited.add(entry.task.id)
		ordered.push(entry)
		const children = childrenByParentId.get(entry.task.id)
		if (!children) return
		for (const child of children) {
			visit(child)
		}
	}

	for (const root of roots) {
		visit(root)
	}

	// Append any entries trapped in a parentId cycle so they remain visible.
	for (const entry of entries) {
		visit(entry)
	}

	return ordered
}

/** Extract normalized visual span metadata from a task, preserving single-dated flags. */
export function getTaskTimelineSpan(task: TaskDto): TimelineTaskSpan | null {
	const rawStart = task.startDate && isValidIsoDate(task.startDate) ? task.startDate : null
	const rawDue = task.dueDate && isValidIsoDate(task.dueDate) ? task.dueDate : null
	if (!rawStart && !rawDue) return null
	return {
		startDate: rawStart ?? rawDue ?? '',
		dueDate: rawDue ?? rawStart ?? '',
		isStartOnly: rawStart !== null && rawDue === null,
		isDueOnly: rawStart === null && rawDue !== null
	}
}

export function parseUtcIso(iso: string): Date {
	const [y, m, d] = iso.split('-').map(Number)
	return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1))
}

export function formatShortAxisDate(iso: string): string {
	return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
		parseUtcIso(iso)
	)
}

export function formatMonthYearHeading(year: number, monthIndex: number): string {
	return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
		new Date(Date.UTC(year, monthIndex, 1))
	)
}

export function formatMonthShort(year: number, monthIndex: number): string {
	return new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(
		new Date(Date.UTC(year, monthIndex, 1))
	)
}

export function formatWeekdayInitial(iso: string): string {
	return new Intl.DateTimeFormat(undefined, { weekday: 'narrow', timeZone: 'UTC' }).format(parseUtcIso(iso))
}

export function formatRangeLabel(startDate: string, endDate: string): string {
	const start = parseUtcIso(startDate)
	const end = parseUtcIso(endDate)
	const sameYear = start.getUTCFullYear() === end.getUTCFullYear()
	const startFmt = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		...(sameYear ? {} : { year: 'numeric' }),
		timeZone: 'UTC'
	}).format(start)
	const endFmt = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(end)
	return `${startFmt} — ${endFmt}`
}

export function resolveTimelineGroup(
	task: TaskDto,
	groupBy: TasksDisplayOptions['groupBy'] | undefined,
	projectsById: ReadonlyMap<string, ProjectDto>,
	status: ProjectStatusDto | undefined,
	cyclesById: ReadonlyMap<string, CycleDto>,
	lookups?: TaskMetaLookups
): { readonly key: string; readonly label: string } {
	switch (groupBy) {
		case 'status_category': {
			const category = status?.category ?? 'backlog'
			return { key: `cat:${category}`, label: t(`tasks.category.${category}` as never) }
		}
		case 'priority':
			return { key: `prio:${task.priority}`, label: t(`tasks.priority.${task.priority}` as never) }
		case 'assignee_id': {
			if (!task.assigneeId) return { key: 'assignee:none', label: t('tasks.detail.unassigned') }
			const member = lookups?.membersById.get(task.assigneeId)
			return {
				key: `assignee:${task.assigneeId}`,
				label: member ? member.displayName || member.email : task.assigneeId.slice(0, 8)
			}
		}
		case 'project_id': {
			const project = projectsById.get(task.projectId)
			return { key: `proj:${task.projectId}`, label: project?.name ?? task.projectKey }
		}
		case 'cycle_id': {
			if (!task.cycleId) return { key: 'cycle:none', label: t('tasks.timeline.ungrouped') }
			return { key: `cycle:${task.cycleId}`, label: cyclesById.get(task.cycleId)?.name ?? task.cycleId }
		}
		default:
			return { key: '__all', label: '' }
	}
}

export function barToneClasses(opts: {
	readonly category: ProjectStatusDto['category'] | undefined
	readonly isInvalidRange: boolean
	readonly isOverdue: boolean
	readonly isSingleDayOnly: boolean
}): string {
	if (opts.isInvalidRange) {
		return 'border-destructive bg-destructive/15 text-destructive'
	}
	if (opts.category === 'completed') {
		return cnJoin(
			'border-(--success)/45 bg-(--success)/18 text-foreground',
			opts.isOverdue && 'ring-1 ring-destructive/40'
		)
	}
	if (opts.category === 'cancelled') {
		return 'border-dashed border-muted-foreground/45 bg-muted/70 text-muted-foreground line-through'
	}
	if (opts.category === 'started') {
		return cnJoin(
			'border-primary/40 bg-primary text-primary-foreground',
			opts.isOverdue && 'ring-2 ring-destructive/60'
		)
	}
	if (opts.category === 'unstarted') {
		return cnJoin(
			'border-(--info)/40 bg-(--info)/18 text-foreground',
			opts.isOverdue && 'border-destructive/65 ring-1 ring-destructive/40'
		)
	}
	return cnJoin(
		opts.isSingleDayOnly
			? 'border-border bg-card text-foreground'
			: 'border-border bg-secondary text-foreground',
		opts.isOverdue && 'border-destructive/65 ring-1 ring-destructive/40'
	)
}

function cnJoin(...parts: Array<string | false | undefined>): string {
	return parts.filter(Boolean).join(' ')
}

export function initialsOfName(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
	return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '?'
}
