/**
 * Shared helpers for T3.3 activity, cycle membership history and subscriber
 * fan-out. Every helper participates in the caller's single tenant tx; callers
 * include the returned change-log entries in their final appendChanges() batch.
 */
import type { TaskActivityDto, TaskActivitySource } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import type { ChangeLogEntry } from '../../api/changelog'
import { insertCycleMembershipHistoryRows, insertTaskActivityRow } from './repo-collaboration'

export function activityActor(actor: ActorContext): {
	readonly actorType: 'user' | 'agent' | 'system'
	readonly actorId: string | null
} {
	return { actorType: actor.kind === 'agent' ? 'agent' : 'user', actorId: actor.principalId }
}

export function activitySourceFor(
	actor: ActorContext,
	override?: TaskActivitySource | undefined
): TaskActivitySource {
	if (override) return override
	return actor.kind === 'agent' ? 'agent' : 'manual'
}

function truncateValue(value: unknown): unknown {
	if (typeof value === 'string') return value.length > 240 ? `${value.slice(0, 240)}…` : value
	if (Array.isArray(value)) return value.slice(0, 50)
	if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
	if (value === undefined) return null
	return String(value).slice(0, 240)
}

export type TaskDiffField =
	| 'title'
	| 'statusId'
	| 'triageStatus'
	| 'priority'
	| 'assigneeType'
	| 'assigneeId'
	| 'estimate'
	| 'startDate'
	| 'dueDate'
	| 'labelIds'
	| 'parentId'
	| 'cycleId'
	| 'milestoneId'
	| 'moduleIds'

export function buildTaskDiff(
	before: Partial<Record<TaskDiffField, unknown>>,
	after: Partial<Record<TaskDiffField, unknown>>,
	fields: readonly TaskDiffField[]
): Record<string, { readonly from: unknown; readonly to: unknown }> {
	const changes: Record<string, { readonly from: unknown; readonly to: unknown }> = {}
	for (const field of fields) {
		const a = before[field] ?? null
		const b = after[field] ?? null
		const equal = Array.isArray(a) && Array.isArray(b) ? JSON.stringify(a) === JSON.stringify(b) : a === b
		if (!equal) changes[field] = { from: truncateValue(a), to: truncateValue(b) }
	}
	return changes
}

export async function recordTaskActivity(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly actor: ActorContext
		readonly source?: TaskActivitySource | undefined
		readonly kind: string
		readonly entityType?: string | null
		readonly entityId?: string | null
		readonly changes?: Record<string, unknown>
	}
): Promise<{ readonly row: TaskActivityDto; readonly change: ChangeLogEntry }> {
	const actorInfo = activityActor(args.actor)
	const row = await insertTaskActivityRow(tx, {
		workspaceId: args.workspaceId,
		projectId: args.projectId,
		taskId: args.taskId,
		actorType: actorInfo.actorType,
		actorId: actorInfo.actorId,
		source: activitySourceFor(args.actor, args.source),
		kind: args.kind,
		entityType: args.entityType ?? null,
		entityId: args.entityId ?? null,
		changes: args.changes ?? {}
	})
	return { row, change: activityChangeLogEntry(row, args.actor.principalId) }
}

export function activityChangeLogEntry(row: TaskActivityDto, actorId: string | null): ChangeLogEntry {
	return {
		entityType: 'task_activity',
		entityId: row.id,
		action: 'upsert',
		scope: [`project:${row.projectId}`],
		payload: row as unknown as Record<string, unknown>,
		actorId
	}
}

export async function recordCycleMembershipDelta(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly previousCycleId: string | null
		readonly nextCycleId: string | null
		readonly source: string
		readonly actorId: string | null
	}
): Promise<void> {
	if (args.previousCycleId === args.nextCycleId) return
	if (args.previousCycleId !== null) {
		await insertCycleMembershipHistoryRows(tx, {
			workspaceId: args.workspaceId,
			projectId: args.projectId,
			cycleId: args.previousCycleId,
			taskId: args.taskId,
			action: 'removed',
			source: args.source,
			actorId: args.actorId
		})
	}
	if (args.nextCycleId !== null) {
		await insertCycleMembershipHistoryRows(tx, {
			workspaceId: args.workspaceId,
			projectId: args.projectId,
			cycleId: args.nextCycleId,
			taskId: args.taskId,
			action: 'added',
			source: args.source,
			actorId: args.actorId
		})
	}
}
