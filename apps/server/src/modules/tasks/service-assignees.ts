/**
 * T4.3 Multiple assignees: retain the single primary accountable owner in the
 * legacy tasks.assignee_type/assignee_id columns and store secondary assignees
 * in task_assignees. Legacy clients updating the primary never touch the
 * secondary rows; explicit primary changes preserve collaborators.
 */
import type { SetTaskAssigneesBody, TaskAssigneesResultDto, TaskDto } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { recordTaskActivity } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import { auditTasksAction, emitTasksEvent, getProjectById, getTaskById } from './repo'
import {
	listTaskSecondaryAssigneeIds,
	replaceTaskSecondaryAssigneesRows,
	updateTaskPrimaryAssigneeRow
} from './repo-advanced'
import { autoSubscribeTaskUserRow } from './repo-collaboration'
import { throwStaleVersion } from './service'

export async function setTaskAssignees(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: SetTaskAssigneesBody
): Promise<{ readonly data: TaskAssigneesResultDto; readonly cursor: number }> {
	const current = await getTaskById(tx, actor.workspaceId, taskId)
	if (!current) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)
	if (current.version !== input.version) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	const hasPrimaryChange = input.primaryAssigneeId !== undefined || input.primaryAssigneeType !== undefined
	let nextAssigneeId = current.assigneeId
	let nextAssigneeType = current.assigneeType
	if (hasPrimaryChange) {
		nextAssigneeId = input.primaryAssigneeId !== undefined ? input.primaryAssigneeId : current.assigneeId
		if (nextAssigneeId === null) {
			nextAssigneeType = null
		} else if (input.primaryAssigneeType !== undefined) {
			nextAssigneeType = input.primaryAssigneeType
		} else if (input.primaryAssigneeId !== undefined) {
			nextAssigneeType = current.assigneeType ?? 'user'
		}
		if (nextAssigneeType === null) nextAssigneeType = 'user'
	}
	if ((nextAssigneeId === null) !== (nextAssigneeType === null)) {
		throw new HttpError(422, 'validation_failed', 'assigneeId and assigneeType must be paired')
	}
	if (
		input.primaryAssigneeType !== undefined &&
		input.primaryAssigneeId === undefined &&
		current.assigneeId === null
	) {
		throw new HttpError(422, 'validation_failed', 'assigneeId is required when assigneeType is set')
	}

	const currentSecondary = await listTaskSecondaryAssigneeIds(tx, actor.workspaceId, taskId)
	const nextSecondary = [
		...new Set(input.secondaryUserIds !== undefined ? input.secondaryUserIds : currentSecondary)
	]
	if (nextAssigneeType === 'user' && nextAssigneeId && nextSecondary.includes(nextAssigneeId)) {
		throw new HttpError(422, 'validation_failed', 'Primary assignee cannot also be a secondary assignee')
	}

	const primaryChanged = nextAssigneeId !== current.assigneeId || nextAssigneeType !== current.assigneeType
	const bumped = await updateTaskPrimaryAssigneeRow(
		tx,
		actor.workspaceId,
		taskId,
		input.version,
		hasPrimaryChange ? nextAssigneeType : current.assigneeType,
		hasPrimaryChange ? nextAssigneeId : current.assigneeId
	)
	if (!bumped) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const { added, removed } = await replaceTaskSecondaryAssigneesRows(tx, {
		workspaceId: actor.workspaceId,
		projectId: current.projectId,
		taskId,
		userIds: nextSecondary,
		createdBy: actor.userId
	})
	for (const userId of added) {
		await autoSubscribeTaskUserRow(tx, actor.workspaceId, taskId, userId)
	}
	const updated = (await getTaskById(tx, actor.workspaceId, taskId)) as TaskDto

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: taskId,
		eventType: TASKS_EVENTS.TaskUpdated,
		payload: { taskId, projectId: project.id, actorId: actor.principalId }
	})
	if (primaryChanged && updated.assigneeType === 'user' && updated.assigneeId) {
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: taskId,
			eventType: TASKS_EVENTS.TaskAssigned,
			payload: {
				taskId,
				projectId: project.id,
				identifier: updated.identifier,
				title: updated.title,
				assigneeUserId: updated.assigneeId,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}
	for (const userId of added) {
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: taskId,
			eventType: TASKS_EVENTS.TaskAssigned,
			payload: {
				taskId,
				projectId: project.id,
				identifier: updated.identifier,
				title: updated.title,
				assigneeUserId: userId,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}
	if (primaryChanged) {
		await auditTasksAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'task.assign',
			targetType: 'task',
			targetId: taskId,
			metadata: {
				from: { type: current.assigneeType, id: current.assigneeId },
				to: { type: updated.assigneeType, id: updated.assigneeId },
				addedSecondary: added,
				removedSecondary: removed
			}
		})
	}
	const changes: Record<string, unknown> = {}
	if (primaryChanged) {
		changes['primary'] = {
			from: { type: current.assigneeType, id: current.assigneeId },
			to: { type: updated.assigneeType, id: updated.assigneeId }
		}
	}
	if (added.length > 0 || removed.length > 0) {
		changes['secondaryAssigneeIds'] = {
			from: currentSecondary,
			to: updated.secondaryAssigneeIds ?? []
		}
	}
	const { change: activityChange } = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: project.id,
		taskId,
		actor,
		kind: 'assignees_changed',
		changes
	})
	const entries: ChangeLogEntry[] = [
		{
			entityType: 'task',
			entityId: taskId,
			action: 'upsert',
			scope: [`project:${project.id}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		activityChange
	]
	const cursor = await appendChanges(tx, actor.workspaceId, entries)
	return {
		data: { task: updated, secondaryAssigneeIds: updated.secondaryAssigneeIds ?? [] },
		cursor
	}
}
