import type { ProjectStatusDto, SavedViewDto, StatusCategory, TaskDto } from '@huriro/contracts'
import { evaluateFilter, type FilterExpr, validateFilter } from '@huriro/domain'
import { isTier2Task } from './collections'

/**
 * The domain AST is deeply readonly while the TypeBox wire schema is mutable;
 * the runtime shapes are identical, so crossing the boundary is a type-level
 * relaxation — never a data conversion.
 */
export function filterExprToWire(expr: FilterExpr): SavedViewDto['filterExpr'] {
	return expr as SavedViewDto['filterExpr']
}

// ---------------------------------------------------------------------------
// Task scope primitives (Tasks & Projects v2)
//
// One shared, pure definition of "which tasks are visible" and "which statuses
// a board column really targets" so web, native and Docs cannot disagree. All
// functions are pure: the clock and the viewer identity are injected.
// ---------------------------------------------------------------------------

function comparePos(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Committed work — aligned with the server's ordinary list semantics
 * (`triage_status NOT IN (pending, snoozed, declined, merged)`): declined and
 * merged requests are closed INTO history, never active work — they stay
 * discoverable through explicit triage filters, direct links and search.
 */
export function isCommittedTask(task: Pick<TaskDto, 'deletedAt' | 'triageStatus'>): boolean {
	return task.deletedAt === null && (task.triageStatus === 'none' || task.triageStatus === 'accepted')
}

/** Concrete statuses of one project inside one category, position-ordered. */
export function statusChoices(
	statuses: readonly ProjectStatusDto[],
	projectId: string,
	category: ProjectStatusDto['category']
): ProjectStatusDto[] {
	return statuses
		.filter((s) => s.projectId === projectId && s.category === category)
		.sort((a, b) => comparePos(a.position, b.position))
}

export const STATUS_CATEGORY_ORDER: readonly StatusCategory[] = [
	'backlog',
	'unstarted',
	'started',
	'completed',
	'cancelled'
]

/**
 * One board column. For exact project workflows `id` is the concrete status
 * id. For cross-project workspace boards `id` is the synthetic
 * `category:<category>` projection — a display grouping ONLY: it must never
 * be written into a mutation. `statuses` lists every concrete status the
 * column captures (one per project in workspace scope), so drops resolve
 * against the dragged task's own project.
 */
export interface TaskBoardColumn {
	readonly id: string
	readonly category: StatusCategory
	readonly position: string
	/** Concrete statuses backing this column, position-ordered. */
	readonly statuses: readonly ProjectStatusDto[]
}

export function isSyntheticColumnId(columnId: string): boolean {
	return columnId.startsWith('category:')
}

/**
 * Builds the board column projection.
 *
 * - Project scope: the project's exact workflow states, position-ordered.
 * - Workspace scope (`projectId === null`): one representative column per
 *   status category present, ordered backlog → cancelled. When the input
 *   statuses belong to exactly one project, the exact workflow is preserved
 *   instead — a one-project workspace must not collapse into categories.
 *
 * Callers in workspace scope pass the statuses of the PARTICIPATING projects
 * (the ones tasks on the board can belong to), not every project in the
 * workspace, so columns only cover real drop targets.
 */
export function boardColumns(
	statuses: readonly ProjectStatusDto[],
	projectId: string | null
): TaskBoardColumn[] {
	if (projectId !== null) {
		return statuses
			.filter((s) => s.projectId === projectId)
			.sort((a, b) => comparePos(a.position, b.position))
			.map((s) => ({ id: s.id, category: s.category, position: s.position, statuses: [s] }))
	}
	const participating = new Set(statuses.map((s) => s.projectId))
	if (participating.size === 1) {
		const only = statuses[0]?.projectId ?? null
		if (only !== null) return boardColumns(statuses, only)
	}
	const columns: TaskBoardColumn[] = []
	for (const category of STATUS_CATEGORY_ORDER) {
		const members = statuses
			.filter((s) => s.category === category)
			.sort((a, b) => comparePos(a.position, b.position))
		if (members.length === 0) continue
		columns.push({
			id: `category:${category}`,
			category,
			position: members[0]?.position ?? '',
			statuses: members
		})
	}
	return columns
}

/** The category a synthetic column id encodes, or null for concrete status ids. */
export function categoryOfColumnId(columnId: string): StatusCategory | null {
	if (!isSyntheticColumnId(columnId)) return null
	const category = columnId.slice('category:'.length)
	return (STATUS_CATEGORY_ORDER as readonly string[]).includes(category) ? (category as StatusCategory) : null
}

export type CategoryTargetResolution =
	| { readonly kind: 'single'; readonly status: ProjectStatusDto }
	| { readonly kind: 'ambiguous'; readonly choices: readonly ProjectStatusDto[] }
	| { readonly kind: 'unavailable' }

/**
 * Resolves a category-level drop target to a concrete workflow state inside
 * the task's OWN project. Never crosses project boundaries: a foreign project
 * has no valid target and resolves to `unavailable`.
 */
export function resolveCategoryTarget(
	statuses: readonly ProjectStatusDto[],
	projectId: string,
	category: StatusCategory
): CategoryTargetResolution {
	const choices = statusChoices(statuses, projectId, category)
	const first = choices[0]
	if (choices.length === 1 && first) return { kind: 'single', status: first }
	if (choices.length === 0) return { kind: 'unavailable' }
	return { kind: 'ambiguous', choices }
}

/**
 * Validates a concrete move target: the status must exist and belong to the
 * task's project. Synthetic category ids are never valid mutation targets.
 */
export function isValidMoveTarget(
	statuses: readonly ProjectStatusDto[],
	task: Pick<TaskDto, 'projectId'>,
	statusId: string
): boolean {
	if (isSyntheticColumnId(statusId)) return false
	const target = statuses.find((s) => s.id === statusId)
	return target !== undefined && target.projectId === task.projectId
}

/** Local calendar date `YYYY-MM-DD` — date-only fields compare in local time, never parsed as UTC. */
export function localDateYmd(date: Date): string {
	const y = date.getFullYear()
	const m = String(date.getMonth() + 1).padStart(2, '0')
	const d = String(date.getDate()).padStart(2, '0')
	return `${y}-${m}-${d}`
}

/** Adds whole days to a local `YYYY-MM-DD` date string, staying in local time. */
export function addDaysToYmd(ymd: string, days: number): string {
	const [y, m, d] = ymd.split('-').map(Number)
	const date = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
	date.setDate(date.getDate() + days)
	return localDateYmd(date)
}

/** `assignee_id is_null` — the canonical "Unassigned" predicate for saved views. */
export function unassignedPredicate(): FilterExpr {
	return { kind: 'pred', field: 'assignee_id', op: 'is_null' }
}

function exprReferencesField(expr: FilterExpr, field: string): boolean {
	if (expr.kind === 'pred') return expr.field === field
	if (expr.kind === 'not') return exprReferencesField(expr.arg, field)
	return expr.args.some((arg) => exprReferencesField(arg, field))
}

export interface EvaluateTaskViewInput {
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly view: Pick<SavedViewDto, 'projectId' | 'filters' | 'filterExpr' | 'displayOptions' | 'sort'>
	readonly currentUserId: string
	readonly now: Date
}

export interface EvaluateTaskViewResult {
	readonly tasks: readonly TaskDto[]
	/** True when the stored definition is malformed — callers show repair/reset, never a silent everything. */
	readonly invalid: boolean
}

/**
 * Shared saved-view evaluator : one membership definition for web,
 * native and Docs embeds.
 *
 * Rules:
 * - A non-null `filterExpr` AST wins over the legacy flat `filters` — but only
 *   when it validates. An invalid AST yields an empty, `invalid` result
 *   (fail-closed) instead of silently returning everything.
 * - Deleted rows and tier-2 history never belong to a view. Pending/snoozed
 *   triage rows are excluded unless the AST explicitly queries triage status.
 * - Legacy filters AND together: arrays are membership tests, `cycleId: null`
 *   means "no cycle", `mine` is viewer-relative, `unassigned` is the null
 *   assignee, and `search` matches title/identifier/description case-insensitively.
 * - Output order is the stable manual `position` ordering.
 */
export function evaluateTaskView(input: EvaluateTaskViewInput): EvaluateTaskViewResult {
	const { tasks, statuses, view, currentUserId, now } = input
	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const nowMs = now.getTime()

	const expr = view.filterExpr as FilterExpr | null
	if (expr !== null && expr !== undefined) {
		const validation = validateFilter(expr)
		if (!validation.ok) return { tasks: [], invalid: true }
	}

	const includesTriageFilter = expr != null && exprReferencesField(expr, 'triage_status')

	const eligible = tasks.filter((task) => {
		if (view.projectId !== null && view.projectId !== undefined && task.projectId !== view.projectId)
			return false
		if (task.deletedAt !== null) return false
		if (!includesTriageFilter && task.triageStatus !== 'none' && task.triageStatus !== 'accepted')
			return false
		if (isTier2Task(task, nowMs)) return false
		return true
	})

	let matched: TaskDto[]
	if (expr != null) {
		const ctx = { now, statusCategoryOf: (statusId: string) => statusById.get(statusId)?.category }
		matched = eligible.filter((task) => {
			try {
				return evaluateFilter(expr, task as never, ctx)
			} catch {
				return false
			}
		})
	} else {
		matched = eligible.filter((task) => matchesLegacyFilters(task, view.filters, currentUserId))
	}

	// Stable ordering honors the view's display sort; manual position is the
	// default. Original index breaks ties so output never shuffles.
	const sortBy = view.displayOptions?.sortBy ?? 'manual'
	const dir = view.displayOptions?.sortDirection === 'desc' ? -1 : 1
	const keyOf = (task: TaskDto): string | number => {
		switch (sortBy) {
			case 'priority':
				return task.priority
			case 'dueDate':
				return task.dueDate ?? '9999-12-31'
			case 'createdAt':
				return task.createdAt
			case 'updatedAt':
				return task.updatedAt
			case 'title':
				return task.title.toLowerCase()
			default:
				return task.position
		}
	}
	const indexed = matched.map((task, index) => ({ task, index }))
	indexed.sort((a, b) => {
		const av = keyOf(a.task)
		const bv = keyOf(b.task)
		if (av < bv) return -1 * dir
		if (av > bv) return 1 * dir
		return a.index - b.index
	})
	return { tasks: indexed.map((x) => x.task), invalid: false }
}

/**
 * Shared triage-intake selector : the ONE pending-queue definition used
 * by the web inbox rows, the sidebar badge and the native scope. `projectId`
 * null is the consolidated queue across the enabled+active project set.
 */
export function triageQueueTasks(
	tasks: readonly TaskDto[],
	triageProjectIds: ReadonlySet<string>,
	projectId: string | null
): { readonly pending: readonly TaskDto[]; readonly snoozed: readonly TaskDto[] } {
	const rows = tasks.filter((task) => {
		if (task.deletedAt !== null) return false
		if (task.triageStatus !== 'pending' && task.triageStatus !== 'snoozed') return false
		if (projectId !== null) return task.projectId === projectId
		return triageProjectIds.has(task.projectId)
	})
	const byCreated = (a: TaskDto, b: TaskDto) =>
		a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
	return {
		pending: rows.filter((t) => t.triageStatus === 'pending').sort(byCreated),
		snoozed: rows.filter((t) => t.triageStatus === 'snoozed').sort(byCreated)
	}
}

/** Projects that collect intake: triage-enabled and not archived. */
export function triageEnabledProjectIds(
	projects: readonly Pick<ProjectDtoLite, 'id' | 'archivedAt' | 'triageEnabled'>[]
): Set<string> {
	return new Set(projects.filter((p) => p.archivedAt === null && p.triageEnabled).map((p) => p.id))
}

interface ProjectDtoLite {
	readonly id: string
	readonly archivedAt: string | null
	readonly triageEnabled: boolean
}

function matchesLegacyFilters(
	task: TaskDto,
	filters: EvaluateTaskViewInput['view']['filters'] | undefined,
	currentUserId: string
): boolean {
	if (!filters) return true
	if (filters.statusIds && filters.statusIds.length > 0 && !filters.statusIds.includes(task.statusId))
		return false
	if (filters.priorities && filters.priorities.length > 0 && !filters.priorities.includes(task.priority))
		return false
	if (filters.assigneeIds && filters.assigneeIds.length > 0) {
		if (task.assigneeId === null || !filters.assigneeIds.includes(task.assigneeId)) return false
	}
	if (filters.labelIds && filters.labelIds.length > 0) {
		if (!filters.labelIds.some((id) => task.labelIds.includes(id))) return false
	}
	if (filters.cycleId !== undefined) {
		if (filters.cycleId === null) {
			if (task.cycleId !== null) return false
		} else if (task.cycleId !== filters.cycleId) {
			return false
		}
	}
	if (filters.mine === true && task.assigneeId !== currentUserId) return false
	if ((filters as { unassigned?: boolean }).unassigned === true && task.assigneeId !== null) return false
	const search = filters.search?.trim().toLowerCase()
	if (search) {
		const hit =
			task.title.toLowerCase().includes(search) ||
			task.identifier.toLowerCase().includes(search) ||
			task.descriptionText.toLowerCase().includes(search)
		if (!hit) return false
	}
	return true
}
