/**
 * Task trash recovery (§3.5): keyset-paged trash listing and restore.
 *
 * Restore keeps the row identity (same id, version discipline) and rebuilds
 * graph edges from the write-only `recovery_links` snapshot taken at soft-delete
 * time. The graph write itself is INJECTED — tasks never imports graph.
 */
import { decodeCursor, encodeCursor, type RestoredTaskDto, type TaskTrashPage } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { appendChange } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import {
	auditTasksAction,
	emitTasksEvent,
	getProjectById,
	getStatusById,
	getTaskById,
	getTaskRecoveryLinks,
	listTaskTrashPage,
	lockTasksByIds,
	restoreTaskRow
} from './repo'
import { listAccessibleProjects } from './service'

export interface RestoreEntityLinkInput {
	readonly sourceType: string
	readonly sourceId: string
	readonly targetType: string
	readonly targetId: string
	readonly relationKind: string
}

export type RestoreEntityLinkFn = (
	tx: Queryable,
	actor: ActorContext,
	input: RestoreEntityLinkInput
) => Promise<'restored' | 'skipped'>

export async function listTaskTrash(
	tx: Queryable,
	actor: ActorContext,
	query: { readonly cursor?: string | undefined; readonly limit?: number | undefined }
): Promise<TaskTrashPage> {
	const projects = await listAccessibleProjects(tx, actor)
	// Per-project ACL: trash rows are only visible where the actor could delete.
	const visibleIds: string[] = []
	for (const project of projects) {
		const acl = await resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: project.id,
			userId: actor.userId
		})
		try {
			await authorizeProject(tx, actor, 'task.delete', project, acl)
			visibleIds.push(project.id)
		} catch {
			// No delete grant → the project's trash is invisible to this actor.
		}
	}

	let cursor: { deletedAt: string; id: string } | undefined
	if (query.cursor) {
		const decoded = decodeCursor<{ deletedAt: string; id: string }>(query.cursor)
		if (!decoded || typeof decoded.deletedAt !== 'string' || typeof decoded.id !== 'string') {
			throw new HttpError(422, 'validation_failed', 'Malformed trash cursor')
		}
		cursor = decoded
	}

	const limit = query.limit ?? 50
	const res = await listTaskTrashPage(tx, {
		workspaceId: actor.workspaceId,
		visibleProjectIds: visibleIds,
		...(cursor ? { cursor } : {}),
		limit
	})
	const last = res.items.at(-1)
	return {
		data: res.items.map((row) => ({ ...row })),
		nextCursor: res.hasMore && last ? encodeCursor({ deletedAt: last.deletedAt, id: last.id }) : null,
		hasMore: res.hasMore
	}
}

export async function restoreTask(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	expectedVersion: number,
	restoreEntityLink: RestoreEntityLinkFn | undefined
): Promise<{ readonly data: RestoredTaskDto; readonly cursor: number }> {
	const locked = await lockTasksByIds(tx, {
		workspaceId: actor.workspaceId,
		taskIds: [taskId],
		includeDeleted: true
	})
	const row = locked[0]
	if (!row) throw new HttpError(404, 'not_found', 'Task not found')

	const project = await getProjectById(tx, actor.workspaceId, row.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	// Restoring IS a delete-undo plus a write — both grants are required.
	await authorizeProject(tx, actor, 'task.delete', project, acl)
	await authorizeProject(tx, actor, 'task.write', project, acl)

	if (row.deletedAt === null) {
		throw new HttpError(409, 'task_not_deleted', 'Task is not in the trash')
	}
	if (row.version !== expectedVersion) {
		throw new HttpError(409, 'stale_version', 'Task changed since the trash listing', undefined, {
			currentVersion: row.version
		})
	}

	// Archived project or missing/invalid status reject the restore — the row
	// would come back into a project or workflow state that cannot hold it.
	if (project.archivedAt !== null) {
		throw new HttpError(422, 'validation_failed', 'Project is archived — unarchive it before restoring')
	}
	const status = await getStatusById(tx, actor.workspaceId, row.statusId)
	if (!status || status.projectId !== project.id) {
		throw new HttpError(422, 'validation_failed', 'The task status no longer exists in its project')
	}

	// Read the link snapshot BEFORE the restore write — restoring clears the
	// write-only column so a restore can never be replayed into double edges.
	const snapshot = restoreEntityLink ? await getTaskRecoveryLinks(tx, actor.workspaceId, taskId) : []

	const restored = await restoreTaskRow(tx, actor.workspaceId, taskId, expectedVersion)
	if (!restored) {
		throw new HttpError(409, 'stale_version', 'Task changed since the trash listing')
	}

	// Missing parent (itself still deleted or purged) detaches with a warning
	// flag instead of failing the whole restore.
	let parentDetached = false
	if (row.parentId) {
		const parent = await getTaskById(tx, actor.workspaceId, row.parentId)
		if (!parent) {
			parentDetached = true
			await tx`
				UPDATE tasks SET parent_id = NULL
				WHERE workspace_id = ${actor.workspaceId} AND id = ${taskId}
			`
		}
	}

	// Rebuild graph edges from the snapshot. Expected skips — forbidden,
	// missing or unsupported counterparts — count as incomplete, never fail.
	let linksIncomplete = false
	if (restoreEntityLink) {
		for (const link of snapshot) {
			const outcome = await restoreEntityLink(tx, actor, link)
			if (outcome === 'skipped') linksIncomplete = true
		}
	}

	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(500, 'internal', 'Restore failed to read back the task')

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: taskId,
		eventType: TASKS_EVENTS.TaskUpdated,
		payload: {
			taskId,
			projectId: project.id,
			identifier: task.identifier,
			title: task.title,
			descriptionText: task.descriptionText,
			restored: true,
			actorId: actor.principalId
		}
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'task.restore',
		targetType: 'task',
		targetId: taskId,
		metadata: { identifier: task.identifier, linksIncomplete, parentDetached }
	})

	// Project-scoped upsert LAST, cursor allocated after it.
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'task',
		entityId: taskId,
		action: 'upsert',
		scope: [`project:${project.id}`],
		payload: task as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})

	return { data: { task, linksIncomplete, parentDetached }, cursor }
}
