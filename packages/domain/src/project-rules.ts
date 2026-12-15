/**
 * Project-first beta rules (§Tasks & Projects v2, T2.1–T2.6). Pure helpers
 * shared by server services, sync-client selectors and the platform UI so the
 * overview counts, drill-downs and pickers cannot disagree.
 */

export const PROJECT_FEATURE_KEYS = [
	'overview',
	'tasks',
	'views',
	'pages',
	'cycles',
	'modules',
	'milestones',
	'intake',
	'updates'
] as const

export type ProjectFeatureKey = (typeof PROJECT_FEATURE_KEYS)[number]
export type ProjectFeatures = Record<ProjectFeatureKey, boolean>
export type ProjectFeaturePatch = Partial<ProjectFeatures>

/** Features that are always on for every project (the core destination). */
export const CORE_PROJECT_FEATURE_KEYS: readonly ProjectFeatureKey[] = ['overview', 'tasks']

export interface ProjectFeatureDefaultsInput {
	readonly existing: boolean
	readonly triageEnabled?: boolean | undefined
	readonly cycleEnabled?: boolean | undefined
	readonly hasMilestones?: boolean | undefined
	readonly hasUpdates?: boolean | undefined
}

/**
 * Defaults from the plan: new projects enable Overview, Tasks, Views and Pages;
 * Cycles, Modules, Milestones, Intake and Updates are opt-in. Existing projects
 * retain their current triage/cycle choices and access to existing planning
 * data (milestones/updates that already have rows).
 */
export function defaultProjectFeatures(input: ProjectFeatureDefaultsInput): ProjectFeatures {
	if (!input.existing) {
		return {
			overview: true,
			tasks: true,
			views: true,
			pages: true,
			cycles: input.cycleEnabled === true,
			modules: false,
			milestones: false,
			intake: input.triageEnabled === true,
			updates: false
		}
	}
	return {
		overview: true,
		tasks: true,
		views: true,
		pages: true,
		cycles: input.cycleEnabled === true,
		modules: false,
		milestones: input.hasMilestones === true,
		intake: input.triageEnabled === true,
		updates: input.hasUpdates === true
	}
}

/** Merge a partial stored/patch object over defaults; unknown keys are dropped, core keys stay on. */
export function normalizeProjectFeatures(raw: unknown, fallback: ProjectFeatures): ProjectFeatures {
	const out: ProjectFeatures = { ...fallback }
	if (raw && typeof raw === 'object') {
		const record = raw as Record<string, unknown>
		for (const key of PROJECT_FEATURE_KEYS) {
			const value = record[key]
			if (typeof value === 'boolean') out[key] = value
		}
	}
	for (const key of CORE_PROJECT_FEATURE_KEYS) out[key] = true
	return out
}

// ---------- Estimates ----------

export const ESTIMATE_PRESETS = ['none', 'numeric', 'points'] as const
export type EstimatePreset = (typeof ESTIMATE_PRESETS)[number]

/** Numeric points preset (Fibonacci-like scale). */
export const ESTIMATE_POINTS: readonly number[] = [1, 2, 3, 5, 8, 13, 21]

export function isEstimatePreset(value: unknown): value is EstimatePreset {
	return typeof value === 'string' && (ESTIMATE_PRESETS as readonly string[]).includes(value)
}

/** True when `value` is a legal estimate for the project's preset. */
export function isValidEstimateForPreset(preset: EstimatePreset, value: number | null): boolean {
	if (value === null) return true
	if (!Number.isFinite(value) || value < 0 || value > 9999) return false
	if (preset === 'none') return false
	if (preset === 'numeric') return true
	return ESTIMATE_POINTS.includes(value)
}

/**
 * Validate an incoming estimate without breaking legacy values: leaving the
 * estimate unchanged always passes, even when the project preset changed.
 */
export function canKeepOrSetEstimate(
	preset: EstimatePreset,
	nextValue: number | null,
	currentValue: number | null
): boolean {
	if (nextValue === currentValue) return true
	return isValidEstimateForPreset(preset, nextValue)
}

// ---------- Status categories & progress ----------

export type TaskStatusCategory = 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled'

export function isClosedCategory(category: TaskStatusCategory | null | undefined): boolean {
	return category === 'completed' || category === 'cancelled'
}

export interface ProgressInput {
	/** Distinct eligible tasks; cancelled are reported separately and excluded from the denominator. */
	readonly total: number
	readonly completed: number
	readonly cancelled: number
	readonly totalEstimate: number
	readonly completedEstimate: number
	readonly unestimated: number
}

export interface ProgressSummary {
	readonly denominator: number
	readonly open: number
	readonly percentCompleted: number | null
	readonly estimatePercent: number | null
	readonly hasEstimate: boolean
}

/**
 * Completion rules: cancelled work is separate and excluded from the
 * denominator; an empty denominator yields `null` (never 0% or 100%).
 */
export function computeProgress(input: ProgressInput): ProgressSummary {
	const denominator = Math.max(0, input.total - input.cancelled)
	const open = Math.max(0, denominator - input.completed)
	const percentCompleted = denominator === 0 ? null : Math.round((input.completed / denominator) * 100)
	const estimatedTotal = input.totalEstimate
	const estimatePercent =
		estimatedTotal <= 0 ? null : Math.round((input.completedEstimate / estimatedTotal) * 100)
	return {
		denominator,
		open,
		percentCompleted,
		estimatePercent,
		hasEstimate: estimatedTotal > 0
	}
}

/** Due before the project's local today and still open (closedAt null). */
export function isTaskOverdue(
	task: { readonly dueDate: string | null; readonly closedAt: string | null },
	todayYmd: string
): boolean {
	if (task.closedAt !== null || task.dueDate === null) return false
	return task.dueDate.slice(0, 10) < todayYmd
}

export interface BlockedRelationLike {
	readonly sourceTaskId: string
	readonly targetTaskId: string
	readonly kind: 'blocks' | 'relates_to' | 'duplicates'
}

/**
 * Blocked = open task that is the target of a `blocks` relation whose source
 * task is itself still open (not completed/cancelled and not deleted).
 */
export function computeBlockedTaskIds(
	tasks: readonly {
		readonly id: string
		readonly statusId: string
		readonly deletedAt: string | null
	}[],
	statusCategoryById: ReadonlyMap<string, TaskStatusCategory>,
	relations: readonly BlockedRelationLike[]
): Set<string> {
	const openTaskIds = new Set<string>()
	for (const task of tasks) {
		if (task.deletedAt !== null) continue
		const category = statusCategoryById.get(task.statusId)
		if (category === undefined || isClosedCategory(category)) continue
		openTaskIds.add(task.id)
	}
	const blocked = new Set<string>()
	for (const relation of relations) {
		if (relation.kind !== 'blocks') continue
		if (openTaskIds.has(relation.sourceTaskId) && openTaskIds.has(relation.targetTaskId)) {
			blocked.add(relation.targetTaskId)
		}
	}
	return blocked
}

// ---------- Cycle drafts ----------

export function canScheduleCycle(cycle: {
	readonly startsAt: string | null
	readonly endsAt: string | null
}): boolean {
	if (cycle.startsAt === null || cycle.endsAt === null) return false
	if (!/^\d{4}-\d{2}-\d{2}$/.test(cycle.startsAt) || !/^\d{4}-\d{2}-\d{2}$/.test(cycle.endsAt)) {
		return false
	}
	return cycle.endsAt >= cycle.startsAt
}

/** Draft cycles are never activated/completed by the nightly worker. */
export function isDraftCycle(cycle: {
	readonly isDraft?: boolean | undefined
	readonly startsAt: string | null
	readonly endsAt: string | null
}): boolean {
	return cycle.isDraft === true || cycle.startsAt === null || cycle.endsAt === null
}

// ---------- Project label availability ----------

/**
 * Labels permitted on a project's tasks. Unrestricted projects (legacy
 * default) allow every workspace label; restricted projects only the linked
 * subset.
 */
export function availableProjectLabelIds(
	project: { readonly labelsRestricted: boolean },
	linkedLabelIds: readonly string[],
	allLabelIds: readonly string[]
): Set<string> {
	if (!project.labelsRestricted) return new Set(allLabelIds)
	return new Set(linkedLabelIds)
}
