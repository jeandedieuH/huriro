import type {
	AiScopedLinkedReference,
	AiScopedRequest,
	AiScopedResultDto,
	AiScopedTaskListScope,
	AiScopedTaskScope
} from '@huriro/contracts'
import { type FilterExpr, normalizeFilter, validateFilter } from '@huriro/domain'
import { normalizeScopedAiReferences, type ScopedAiBuildRequestInput } from '@/features/ai-assistant/scoped'

export type TaskDetailScopedAction = 'tasks.summarize' | 'tasks.break_down'
export type TaskListScopedAction = 'tasks.nl_filter' | 'tasks.find_blockers'

export const MAX_TASK_LIST_SCOPE = 100

export interface FrozenTaskListScope {
	readonly taskIds: readonly string[]
	readonly includedCount: number
	readonly visibleCount: number
	readonly truncated: boolean
}

/**
 * Deterministic task-list scope capture: de-duplicate visible ids, sort them
 * so sorting/filtering the same set never changes the scope, then take a
 * bounded stable subset and report the truncation state explicitly.
 */
export function freezeTaskListScope(visibleTasks: readonly { readonly id: string }[]): FrozenTaskListScope {
	const uniqueSorted = [...new Set(visibleTasks.map((task) => task.id))].sort((a, b) => a.localeCompare(b))
	const taskIds = uniqueSorted.slice(0, MAX_TASK_LIST_SCOPE)
	return {
		taskIds,
		includedCount: taskIds.length,
		visibleCount: uniqueSorted.length,
		truncated: uniqueSorted.length > taskIds.length
	}
}

/** Request factories stay tiny and pure so session keys, wire scope, and tests cannot drift apart. */
export function buildTaskDetailScopedRequest(
	action: TaskDetailScopedAction,
	scope: AiScopedTaskScope,
	references: readonly AiScopedLinkedReference[],
	input: ScopedAiBuildRequestInput
): AiScopedRequest {
	const fields = {
		...(input.input !== undefined ? { input: input.input } : {}),
		...(input.instruction !== undefined ? { instruction: input.instruction } : {}),
		followUps: [...input.followUps],
		references: normalizeScopedAiReferences(references)
	}
	return action === 'tasks.summarize' ? { action, scope, ...fields } : { action, scope, ...fields }
}

export function buildTaskListScopedRequest(
	action: TaskListScopedAction,
	scope: AiScopedTaskListScope,
	references: readonly AiScopedLinkedReference[],
	input: ScopedAiBuildRequestInput
): AiScopedRequest {
	const fields = {
		...(input.input !== undefined ? { input: input.input } : {}),
		...(input.instruction !== undefined ? { instruction: input.instruction } : {}),
		followUps: [...input.followUps],
		references: normalizeScopedAiReferences(references)
	}
	return action === 'tasks.nl_filter' ? { action, scope, ...fields } : { action, scope, ...fields }
}

/**
 * Adds a reviewed natural-language filter to the constraints already visible in
 * the filter builder. Returns null if either side is invalid — replacing or
 * dropping user constraints silently is not allowed.
 */
export function combineTaskFilterWithExisting(
	existing: FilterExpr | null,
	proposed: FilterExpr
): FilterExpr | null {
	const proposedValidation = validateFilter(proposed)
	if (!proposedValidation.ok) return null
	if (!existing) return normalizeFilter(proposedValidation.expr)
	const existingValidation = validateFilter(existing)
	if (!existingValidation.ok) return null
	return normalizeFilter({ kind: 'and', args: [existingValidation.expr, proposedValidation.expr] })
}

/** Compact text transcript used only for same-scope refinement turns; it is never persisted. */
export function summarizeScopedTaskResult(result: AiScopedResultDto): string {
	switch (result.type) {
		case 'text':
		case 'draft':
			return result.text
		case 'subtasks':
			return result.items.map((item) => `• ${item.title}\n${item.description}`).join('\n\n')
		case 'filter':
			return result.explanation
		case 'blockers':
			return result.items.map((item) => `${item.identifier}: ${item.reason}`).join('\n')
		default:
			return `Result: ${result.type}`
	}
}

export function isScopedPermissionError(code: string | null, message: string | null): boolean {
	if (code === 'insufficient_role' || code === 'forbidden' || code === 'permission_denied') return true
	return Boolean(message?.toLowerCase().includes('missing ai.use'))
}
