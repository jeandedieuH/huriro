/**
 * Cycle center services (Tasks & Projects v2, T2.6): completion preview and
 * explicit manual completion. Reuses the nightly engine primitives
 * (`transitionCycleStatus` guarded flip + `rolloverCycleTasks`) so a manual
 * completion and a racing worker can never roll the same tasks twice.
 */
import type {
	CycleCompleteBody,
	CycleCompletionPreviewDto,
	CycleCompletionResultDto,
	CycleDto
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { type ActorContext, type CyclePolicy, isDraftCycle, nextCycleWindow } from '@huriro/domain'
import { appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { recordCycleMembershipDelta, recordTaskActivity } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import {
	auditTasksAction,
	countProjectCycles,
	emitTasksEvents,
	getCycleById,
	getLabelMapForTasks,
	getProjectById,
	insertCycleRow,
	listCycleUnfinishedTasks,
	listProjectCyclesAscending,
	lockCycleForCompletion,
	rolloverCycleTasks,
	transitionCycleStatus
} from './repo'
import { getTaskModuleMap } from './repo-collaboration'
import { throwStaleVersion } from './service'

function policyOf(project: {
	readonly cycleDurationDays: number
	readonly cycleCooldownDays: number
	readonly cycleStartWeekday: number
	readonly cycleAutoRolloverMode: CyclePolicy['rolloverMode']
}): CyclePolicy {
	return {
		durationDays: project.cycleDurationDays,
		cooldownDays: project.cycleCooldownDays,
		startWeekday: project.cycleStartWeekday,
		rolloverMode: project.cycleAutoRolloverMode
	}
}

export async function previewCycleCompletion(
	tx: Queryable,
	actor: ActorContext,
	cycleId: string,
	opts?: { readonly rolloverMode?: CyclePolicy['rolloverMode'] | undefined }
): Promise<CycleCompletionPreviewDto> {
	const cycle = await getCycleById(tx, actor.workspaceId, cycleId)
	if (!cycle) throw new HttpError(404, 'not_found', 'Cycle not found')
	const project = await getProjectById(tx, actor.workspaceId, cycle.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)

	if (isDraftCycle(cycle)) {
		throw new HttpError(422, 'validation_failed', 'Draft cycles cannot be completed')
	}
	if (cycle.status !== 'active') {
		throw new HttpError(409, 'conflict', 'Only an active cycle can be completed')
	}
	const mode = opts?.rolloverMode ?? project.cycleAutoRolloverMode
	const tasks = await listCycleUnfinishedTasks(tx, actor.workspaceId, cycle.projectId, cycle.id)
	const mapped = tasks.map((task) => ({
		id: task.id,
		identifier: `${project.key}-${task.number}`,
		title: task.title,
		estimate: task.estimate,
		statusCategory: task.statusCategory
	}))
	let targetCycle: CycleDto | null = null
	let willCreateNextCycle = false
	if (mode === 'next_cycle') {
		const cycles = (await listProjectCyclesAscending(tx, actor.workspaceId, cycle.projectId)).filter(
			(c) => !isDraftCycle(c) && c.id !== cycle.id
		)
		const endsAt = cycle.endsAt
		targetCycle =
			cycles.find(
				(c) => c.status === 'planned' && c.startsAt !== null && endsAt !== null && c.startsAt > endsAt
			) ?? null
		willCreateNextCycle = targetCycle === null
	}
	return {
		cycleId: cycle.id,
		rolloverMode: mode,
		unfinishedCount: mapped.length,
		unfinishedEstimate: mapped.reduce((sum, task) => sum + (task.estimate ?? 0), 0),
		targetCycleId: targetCycle?.id ?? null,
		targetCycleName: targetCycle?.name ?? null,
		willCreateNextCycle,
		tasks: mapped
	}
}

export async function completeCycleManually(
	tx: Queryable,
	actor: ActorContext,
	cycleId: string,
	input: CycleCompleteBody
): Promise<{ readonly data: CycleCompletionResultDto; readonly cursor: number }> {
	const initial = await getCycleById(tx, actor.workspaceId, cycleId)
	if (!initial) throw new HttpError(404, 'not_found', 'Cycle not found')
	const project = await getProjectById(tx, actor.workspaceId, initial.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)

	// Row lock serializes against the nightly worker and concurrent manual clicks.
	const locked = await lockCycleForCompletion(tx, actor.workspaceId, cycleId)
	if (!locked) throw new HttpError(404, 'not_found', 'Cycle not found')
	if (locked.version !== input.version) {
		throwStaleVersion('Cycle', locked.version, input.version, locked as unknown as Record<string, unknown>)
	}
	if (isDraftCycle(locked)) {
		throw new HttpError(422, 'validation_failed', 'Draft cycles cannot be completed')
	}
	if (locked.status !== 'active') {
		throw new HttpError(
			409,
			'conflict',
			locked.status === 'completed' ? 'Cycle is already completed' : 'Only an active cycle can be completed'
		)
	}

	const mode = input.rolloverMode ?? project.cycleAutoRolloverMode
	const cycles = (await listProjectCyclesAscending(tx, actor.workspaceId, locked.projectId)).filter(
		(c) => !isDraftCycle(c)
	)
	const today = new Date().toISOString().slice(0, 10)
	let targetCycle: CycleDto | null = null
	let createdNext: CycleDto | null = null
	if (mode === 'next_cycle') {
		const endsAt = locked.endsAt
		targetCycle =
			cycles.find(
				(c) =>
					c.status === 'planned' &&
					c.id !== locked.id &&
					c.startsAt !== null &&
					endsAt !== null &&
					c.startsAt > endsAt
			) ?? null
		if (!targetCycle) {
			const latestEnd = cycles.reduce<string | null>(
				(acc, c) => (c.endsAt !== null && (acc === null || c.endsAt > acc) ? c.endsAt : acc),
				null
			)
			const window = nextCycleWindow(latestEnd ?? locked.endsAt ?? today, policyOf(project), today)
			const base = await countProjectCycles(tx, actor.workspaceId, locked.projectId)
			createdNext = await insertCycleRow(tx, {
				workspaceId: actor.workspaceId,
				projectId: locked.projectId,
				name: `Cycle ${base + 1}`,
				description: '',
				status: 'planned',
				startsAt: window.startsAt,
				endsAt: window.endsAt,
				isDraft: false
			})
			targetCycle = createdNext
		}
	}

	const completed = await transitionCycleStatus(tx, {
		workspaceId: actor.workspaceId,
		cycleId: locked.id,
		fromStatus: 'active',
		toStatus: 'completed'
	})
	if (!completed) {
		// A racing worker/request flipped the status first — never roll twice.
		throw new HttpError(409, 'conflict', 'Cycle is no longer active')
	}

	let rolledCount = 0
	const rolled =
		mode === 'none'
			? []
			: await rolloverCycleTasks(tx, {
					workspaceId: actor.workspaceId,
					cycleId: locked.id,
					targetCycleId: mode === 'next_cycle' ? (targetCycle?.id ?? null) : null
				})
	const rolledTasks = rolled as unknown as readonly Record<string, unknown>[]
	rolledCount = rolledTasks.length

	const scope = [`project:${locked.projectId}`]
	const events: {
		aggregate: string
		aggregateId: string
		eventType: string
		payload: Record<string, unknown>
	}[] = []
	const changes: ChangeLogEntry[] = []
	if (createdNext) {
		events.push({
			aggregate: 'cycle',
			aggregateId: createdNext.id,
			eventType: TASKS_EVENTS.CycleCreated,
			payload: {
				cycleId: createdNext.id,
				projectId: locked.projectId,
				name: createdNext.name,
				startsAt: createdNext.startsAt,
				endsAt: createdNext.endsAt,
				actorId: actor.principalId
			}
		})
		changes.push({
			entityType: 'cycle',
			entityId: createdNext.id,
			action: 'upsert',
			scope,
			payload: createdNext as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
	}
	events.push({
		aggregate: 'cycle',
		aggregateId: completed.id,
		eventType: TASKS_EVENTS.CycleCompleted,
		payload: {
			cycleId: completed.id,
			projectId: locked.projectId,
			name: completed.name,
			startsAt: completed.startsAt,
			endsAt: completed.endsAt,
			actorId: actor.principalId
		}
	})
	changes.push({
		entityType: 'cycle',
		entityId: completed.id,
		action: 'upsert',
		scope,
		payload: completed as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	if (mode !== 'none') {
		events.push({
			aggregate: 'cycle',
			aggregateId: completed.id,
			eventType: TASKS_EVENTS.CycleRolledOver,
			payload: {
				cycleId: completed.id,
				projectId: locked.projectId,
				taskCount: rolledCount,
				mode,
				...(targetCycle ? { targetCycleId: targetCycle.id } : {}),
				actorId: actor.principalId
			}
		})
		if (rolledCount > 0) {
			const rolledIds = rolledTasks.map((r) => String(r['id']))
			const [labelMap, moduleMap] = await Promise.all([
				getLabelMapForTasks(tx, actor.workspaceId, rolledIds),
				getTaskModuleMap(tx, actor.workspaceId, rolledIds)
			])
			for (const r of rolledTasks) {
				const id = String(r['id'])
				changes.push({
					entityType: 'task',
					entityId: id,
					action: 'upsert',
					scope,
					payload: {
						...r,
						identifier: `${String(r['projectKey'])}-${String(r['number'])}`,
						labelIds: labelMap.get(id) ?? [],
						moduleIds: moduleMap.get(id) ?? []
					},
					actorId: actor.principalId
				})
				const targetCycleId = mode === 'next_cycle' ? (targetCycle?.id ?? null) : null
				await recordCycleMembershipDelta(tx, {
					workspaceId: actor.workspaceId,
					projectId: locked.projectId,
					taskId: id,
					previousCycleId: locked.id,
					nextCycleId: targetCycleId,
					source: 'manual',
					actorId: actor.principalId
				})
				await recordTaskActivity(tx, {
					workspaceId: actor.workspaceId,
					projectId: locked.projectId,
					taskId: id,
					actor,
					kind: 'cycle_rolled_over',
					changes: { cycleId: { from: locked.id, to: targetCycleId } }
				})
			}
		}
	}
	await emitTasksEvents(tx, actor.workspaceId, events)
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'cycle.complete',
		targetType: 'cycle',
		targetId: completed.id,
		metadata: { projectId: locked.projectId, mode, rolledCount, targetCycleId: targetCycle?.id ?? null }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return {
		data: {
			cycle: completed,
			rolledOverCount: rolledCount,
			targetCycleId: mode === 'next_cycle' ? (targetCycle?.id ?? null) : null,
			targetCycleName: mode === 'next_cycle' ? (targetCycle?.name ?? null) : null
		},
		cursor
	}
}
