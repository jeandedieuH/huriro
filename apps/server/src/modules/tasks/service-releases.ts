/**
 * T4.6 Releases and public roadmaps: versioned release scope, freeze/release
 * states, changelog previews and explicit public roadmap/view publications with
 * a field allowlist, preview, publish and revocation. A publication snapshot is
 * the only data served publicly and is cleared on revoke.
 */
import { randomBytes } from 'node:crypto'
import type {
	CreateProjectReleaseBody,
	CreateRoadmapPublicationBody,
	ProjectReleaseDto,
	PublicRoadmapResponseDto,
	ReleaseChangelogPreviewDto,
	RoadmapPublicationDto,
	RoadmapPublicationPreviewBody,
	RoadmapPublicationPreviewDto,
	RoadmapTargetType,
	SetReleaseTasksBody,
	UpdateProjectReleaseBody
} from '@huriro/contracts'
import { type Queryable, type Sql, withSystem } from '@huriro/db'
import {
	type ActorContext,
	buildReleaseChangelog,
	isValidIsoCalendarDate,
	normalizeRoadmapFieldAllowlist,
	PUBLIC_ROADMAP_FIELDS,
	type PublicRoadmapTaskInput,
	projectPublicRoadmap
} from '@huriro/domain'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { buildTaskFilterSql } from './filter-sql'
import { authorizeProject } from './policy'
import { getProjectById, getSavedViewById, queryTasksExpr, type TaskFilterFragment } from './repo'
import {
	getRoadmapPublicationRow,
	insertProjectReleaseRow,
	insertRoadmapPublicationRow,
	listProjectReleaseRows,
	listReleaseScopeTaskRows,
	listRoadmapPublicationRows,
	publishRoadmapPublicationRow,
	replaceReleaseTasksRows,
	resolvePublicRoadmapRow,
	revokeRoadmapPublicationRow,
	updateProjectReleaseRow
} from './repo-advanced'
import { requireProjectRead, throwStaleVersion } from './service'

function newPublicToken(): string {
	return `rmp_${randomBytes(18).toString('base64url')}`
}

async function requireReleaseRead(tx: Queryable, actor: ActorContext, releaseId: string) {
	const { getProjectReleaseRow } = await import('./repo-advanced')
	const release = await getProjectReleaseRow(tx, actor.workspaceId, releaseId)
	if (!release) throw new HttpError(404, 'not_found', 'Release not found')
	await requireProjectRead(tx, actor, release.projectId)
	return release
}

async function requireReleaseWrite(tx: Queryable, actor: ActorContext, release: ProjectReleaseDto) {
	const project = await getProjectById(tx, actor.workspaceId, release.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	return project
}

async function requireProjectManage(tx: Queryable, actor: ActorContext, projectId: string) {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.manage', project, acl)
	return project
}

function validateReleaseDates(startDate: string | null, releaseDate: string | null): void {
	if (startDate !== null && !isValidIsoCalendarDate(startDate)) {
		throw new HttpError(422, 'validation_failed', 'startDate must be YYYY-MM-DD')
	}
	if (releaseDate !== null && !isValidIsoCalendarDate(releaseDate)) {
		throw new HttpError(422, 'validation_failed', 'releaseDate must be YYYY-MM-DD')
	}
	if (startDate !== null && releaseDate !== null && releaseDate < startDate) {
		throw new HttpError(422, 'validation_failed', 'Release date must be on or after start date')
	}
}

async function validateReleaseOwner(
	tx: Queryable,
	workspaceId: string,
	ownerUserId: string | null
): Promise<void> {
	if (!ownerUserId) return
	const [row] = await tx<{ ok: boolean }[]>`
		SELECT EXISTS (
			SELECT 1 FROM memberships
			WHERE workspace_id = ${workspaceId} AND user_id = ${ownerUserId} AND status = 'active'
		) AS ok
	`
	if (!row?.ok)
		throw new HttpError(422, 'validation_failed', 'Release owner must be an active workspace member')
}

async function buildChangelog(
	tx: Queryable,
	release: ProjectReleaseDto
): Promise<ReleaseChangelogPreviewDto> {
	const rows = await listReleaseScopeTaskRows(tx, release.workspaceId, release.projectId, release.id)
	const entries = rows
		.filter((r) => r.category === 'completed')
		.map((r) => ({
			taskId: r.taskId,
			identifier: r.identifier,
			title: r.title,
			typeName: r.typeName,
			completedAt: r.closedAt
		}))
	const openCount = rows.filter((r) => r.category !== 'completed' && r.category !== 'cancelled').length
	const changelog = buildReleaseChangelog(
		entries.map((e) => ({ ...e, completedAt: e.completedAt })),
		openCount
	)
	return {
		releaseId: release.id,
		entries,
		excludedOpen: changelog.excludedOpen,
		markdown: changelog.markdown,
		generatedAt: new Date().toISOString()
	}
}

export async function listProjectReleases(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectReleaseDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listProjectReleaseRows(tx, actor.workspaceId, projectId)
}

export async function createProjectRelease(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateProjectReleaseBody
): Promise<ProjectReleaseDto> {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	const startDate = input.startDate ?? null
	const releaseDate = input.releaseDate ?? null
	validateReleaseDates(startDate, releaseDate)
	await validateReleaseOwner(tx, actor.workspaceId, input.ownerUserId ?? null)
	const status = input.status ?? 'planned'
	const nowIso = new Date().toISOString()
	return insertProjectReleaseRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		description: input.description ?? '',
		status,
		ownerUserId: input.ownerUserId ?? null,
		startDate,
		releaseDate,
		createdBy: actor.userId
	}).then(async (created) => {
		if (status === 'frozen' || status === 'released') {
			const [row] = await tx<{ id: string }[]>`
				UPDATE project_releases
				SET frozen_at = ${status === 'frozen' ? nowIso : null}::timestamptz,
					released_at = ${status === 'released' ? nowIso : null}::timestamptz
				WHERE workspace_id = ${actor.workspaceId} AND id = ${created.id}
				RETURNING id
			`
			void row
			const { getProjectReleaseRow } = await import('./repo-advanced')
			return (await getProjectReleaseRow(tx, actor.workspaceId, created.id)) ?? created
		}
		return created
	})
}

export async function updateProjectRelease(
	tx: Queryable,
	actor: ActorContext,
	releaseId: string,
	input: UpdateProjectReleaseBody
): Promise<ProjectReleaseDto> {
	const current = await requireReleaseRead(tx, actor, releaseId)
	await requireReleaseWrite(tx, actor, current)
	if (current.version !== input.version) {
		throwStaleVersion(
			'Release',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const startDate = input.startDate === undefined ? current.startDate : input.startDate
	const releaseDate = input.releaseDate === undefined ? current.releaseDate : input.releaseDate
	validateReleaseDates(startDate, releaseDate)
	if (input.ownerUserId !== undefined) {
		await validateReleaseOwner(tx, actor.workspaceId, input.ownerUserId)
	}
	const nextStatus = input.status ?? current.status
	const nowIso = new Date().toISOString()
	const frozenAt = nextStatus === 'frozen' && current.frozenAt === null ? nowIso : current.frozenAt
	const releasedAt = nextStatus === 'released' && current.releasedAt === null ? nowIso : current.releasedAt
	let changelog = current.changelog
	if (nextStatus === 'released' && current.status !== 'released') {
		changelog = (await buildChangelog(tx, current)).markdown
	}
	const updated = await updateProjectReleaseRow(tx, {
		workspaceId: actor.workspaceId,
		releaseId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		status: nextStatus,
		ownerUserId: input.ownerUserId === undefined ? current.ownerUserId : input.ownerUserId,
		startDate,
		releaseDate,
		frozenAt,
		releasedAt,
		changelog
	})
	if (!updated) {
		throwStaleVersion(
			'Release',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	return updated
}

export async function setReleaseTasks(
	tx: Queryable,
	actor: ActorContext,
	releaseId: string,
	input: SetReleaseTasksBody
): Promise<ProjectReleaseDto> {
	const current = await requireReleaseRead(tx, actor, releaseId)
	await requireReleaseWrite(tx, actor, current)
	if (current.status === 'frozen' || current.status === 'released' || current.status === 'cancelled') {
		throw new HttpError(409, 'conflict', `Release scope is locked while status is ${current.status}`)
	}
	if (current.version !== input.version) {
		throwStaleVersion(
			'Release',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const wanted = [...new Set(input.taskIds)]
	if (wanted.length > 0) {
		const rows = await tx<{ id: string }[]>`
			SELECT id FROM tasks
			WHERE workspace_id = ${actor.workspaceId}
				AND project_id = ${current.projectId}
				AND deleted_at IS NULL
				AND id = ANY(${[...wanted]}::uuid[])
		`
		if (rows.length !== wanted.length) {
			throw new HttpError(422, 'validation_failed', 'All release tasks must belong to the same project')
		}
	}
	const diff = await replaceReleaseTasksRows(tx, {
		workspaceId: actor.workspaceId,
		projectId: current.projectId,
		releaseId,
		taskIds: wanted,
		addedBy: actor.userId
	})
	// Version bump via the release update path (fields preserved).
	const updated = await updateProjectReleaseRow(tx, {
		workspaceId: actor.workspaceId,
		releaseId,
		expectedVersion: input.version,
		name: current.name,
		description: current.description,
		status: current.status,
		ownerUserId: current.ownerUserId,
		startDate: current.startDate,
		releaseDate: current.releaseDate,
		frozenAt: current.frozenAt,
		releasedAt: current.releasedAt,
		changelog: current.changelog
	})
	if (!updated) {
		throwStaleVersion(
			'Release',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	void diff
	return updated
}

export async function addTaskToRelease(
	tx: Queryable,
	actor: ActorContext,
	releaseId: string,
	taskId: string
): Promise<ProjectReleaseDto> {
	const current = await requireReleaseRead(tx, actor, releaseId)
	await requireReleaseWrite(tx, actor, current)
	if (current.status === 'frozen' || current.status === 'released' || current.status === 'cancelled') {
		throw new HttpError(409, 'conflict', `Release scope is locked while status is ${current.status}`)
	}
	return setReleaseTasks(tx, actor, releaseId, {
		taskIds: [...new Set([...current.taskIds, taskId])],
		version: current.version
	})
}

export async function getReleaseChangelogPreview(
	tx: Queryable,
	actor: ActorContext,
	releaseId: string
): Promise<ReleaseChangelogPreviewDto> {
	const release = await requireReleaseRead(tx, actor, releaseId)
	return buildChangelog(tx, release)
}

// ---------- Roadmap publications ----------

async function buildPublicProjection(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	targetType: RoadmapTargetType,
	releaseId: string | null,
	viewId: string | null,
	fieldAllowlistRaw: readonly string[]
): Promise<{
	readonly projectId: string
	readonly projectName: string
	readonly normalizedAllowlist: string[]
	readonly ignoredFields: string[]
	readonly projection: Record<string, unknown>
}> {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	await requireProjectRead(tx, actor, projectId)
	const normalizedAllowlist = normalizeRoadmapFieldAllowlist(fieldAllowlistRaw)
	const ignoredFields = fieldAllowlistRaw.filter(
		(f) => typeof f === 'string' && !(PUBLIC_ROADMAP_FIELDS as readonly string[]).includes(f)
	)
	if (normalizedAllowlist.length === 0) {
		throw new HttpError(422, 'validation_failed', 'Select at least one allowed public roadmap field')
	}
	if (targetType === 'releases') {
		const releases = await listProjectReleaseRows(tx, actor.workspaceId, projectId)
		const selected = releaseId ? releases.filter((r) => r.id === releaseId) : releases
		if (releaseId && selected.length === 0) {
			throw new HttpError(422, 'validation_failed', 'Release does not belong to this project')
		}
		const tasks: (PublicRoadmapTaskInput & { releaseId: string })[] = []
		for (const release of selected) {
			const rows = await listReleaseScopeTaskRows(tx, actor.workspaceId, projectId, release.id)
			for (const row of rows) {
				tasks.push({
					id: row.taskId,
					identifier: row.identifier,
					title: row.title,
					status: row.statusName,
					category: row.category,
					type: row.typeName,
					priority: row.priority,
					estimate: row.estimate,
					startDate: row.startDate,
					dueDate: row.dueDate,
					completedAt: row.closedAt,
					releaseId: release.id
				})
			}
		}
		const projection = projectPublicRoadmap({
			projectName: project.name,
			fieldAllowlist: normalizedAllowlist,
			releases: selected.map((r) => ({
				id: r.id,
				name: r.name,
				status: r.status,
				startDate: r.startDate,
				releaseDate: r.releaseDate
			})),
			tasks
		})
		return {
			projectId,
			projectName: project.name,
			normalizedAllowlist,
			ignoredFields,
			projection
		}
	}
	// view target
	if (!viewId) throw new HttpError(422, 'validation_failed', 'viewId is required for view publications')
	const view = await getSavedViewById(tx, actor.workspaceId, viewId)
	if (!view) throw new HttpError(404, 'not_found', 'Saved view not found')
	if (view.projectId !== projectId) {
		throw new HttpError(422, 'validation_failed', 'Saved view must belong to this project')
	}
	const isOwner = view.ownerUserId === actor.principalId
	if (!view.isShared && !isOwner) {
		throw new HttpError(403, 'insufficient_role', 'Private views cannot be published by another user')
	}
	if (!view.isShared) {
		throw new HttpError(
			422,
			'validation_failed',
			'Share the view with the team before publishing it publicly'
		)
	}
	let filter: TaskFilterFragment | undefined
	if (view.filterExpr) {
		const validation = buildTaskFilterSql(tx, view.filterExpr as never, { now: new Date() })
		filter = { where: validation.where, needsStatusJoin: validation.needsStatusJoin }
	}
	const result = await queryTasksExpr(tx, {
		workspaceId: actor.workspaceId,
		visibleProjectIds: [projectId],
		filter,
		sortBy: 'position',
		sortDir: 'asc',
		limit: 500
	})
	const statuses = await tx<{ id: string; name: string; category: string }[]>`
		SELECT id, name, category FROM project_statuses
		WHERE workspace_id = ${actor.workspaceId} AND project_id = ${projectId}
	`
	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const typeNames = await tx<{ id: string; name: string }[]>`
		SELECT id, name FROM project_task_types
		WHERE workspace_id = ${actor.workspaceId} AND project_id = ${projectId}
	`
	const typeNameById = new Map(typeNames.map((t) => [t.id, t.name]))
	const tasks: PublicRoadmapTaskInput[] = result.items.map((task) => ({
		id: task.id,
		identifier: task.identifier,
		title: task.title,
		status: statusById.get(task.statusId)?.name ?? null,
		category: statusById.get(task.statusId)?.category ?? null,
		type: task.typeId ? (typeNameById.get(task.typeId) ?? null) : null,
		priority: task.priority,
		estimate: task.estimate,
		startDate: task.startDate,
		dueDate: task.dueDate,
		completedAt: task.closedAt
	}))
	const projection = projectPublicRoadmap({
		projectName: project.name,
		fieldAllowlist: normalizedAllowlist,
		releases: [],
		tasks
	})
	return {
		projectId,
		projectName: project.name,
		normalizedAllowlist,
		ignoredFields,
		projection
	}
}

export async function listRoadmapPublications(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<RoadmapPublicationDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listRoadmapPublicationRows(tx, actor.workspaceId, projectId)
}

export async function previewRoadmapPublication(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: RoadmapPublicationPreviewBody
): Promise<RoadmapPublicationPreviewDto> {
	await requireProjectRead(tx, actor, projectId)
	const out = await buildPublicProjection(
		tx,
		actor,
		projectId,
		input.targetType,
		input.releaseId ?? null,
		input.viewId ?? null,
		input.fieldAllowlist
	)
	return {
		projectId,
		projectName: out.projectName,
		targetType: input.targetType,
		fieldAllowlist: out.normalizedAllowlist,
		projection: out.projection,
		ignoredFields: out.ignoredFields
	}
}

export async function createRoadmapPublication(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateRoadmapPublicationBody
): Promise<RoadmapPublicationDto> {
	await requireProjectManage(tx, actor, projectId)
	const out = await buildPublicProjection(
		tx,
		actor,
		projectId,
		input.targetType,
		input.releaseId ?? null,
		input.viewId ?? null,
		input.fieldAllowlist
	)
	return insertRoadmapPublicationRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		targetType: input.targetType,
		releaseId: input.targetType === 'releases' ? (input.releaseId ?? null) : null,
		viewId: input.targetType === 'view' ? (input.viewId ?? null) : null,
		token: newPublicToken(),
		fieldAllowlist: out.normalizedAllowlist,
		createdBy: actor.userId
	})
}

export async function publishRoadmapPublication(
	tx: Queryable,
	actor: ActorContext,
	publicationId: string
): Promise<RoadmapPublicationDto> {
	const current = await getRoadmapPublicationRow(tx, actor.workspaceId, publicationId)
	if (!current) throw new HttpError(404, 'not_found', 'Roadmap publication not found')
	await requireProjectManage(tx, actor, current.projectId)
	if (current.status === 'revoked') {
		throw new HttpError(409, 'conflict', 'Revoked publications cannot be republished')
	}
	const out = await buildPublicProjection(
		tx,
		actor,
		current.projectId,
		current.targetType,
		current.releaseId,
		current.viewId,
		current.fieldAllowlist
	)
	const updated = await publishRoadmapPublicationRow(tx, {
		workspaceId: actor.workspaceId,
		publicationId,
		expectedVersion: current.version,
		snapshot: out.projection,
		fieldAllowlist: out.normalizedAllowlist
	})
	if (!updated) {
		throwStaleVersion(
			'Roadmap publication',
			current.version + 1,
			current.version,
			current as unknown as Record<string, unknown>
		)
	}
	return updated
}

export async function revokeRoadmapPublication(
	tx: Queryable,
	actor: ActorContext,
	publicationId: string
): Promise<RoadmapPublicationDto> {
	const current = await getRoadmapPublicationRow(tx, actor.workspaceId, publicationId)
	if (!current) throw new HttpError(404, 'not_found', 'Roadmap publication not found')
	await requireProjectManage(tx, actor, current.projectId)
	const revoked = await revokeRoadmapPublicationRow(tx, actor.workspaceId, publicationId)
	if (!revoked) throw new HttpError(404, 'not_found', 'Roadmap publication not found')
	return revoked
}

export async function getPublicRoadmap(sql: Sql, token: string): Promise<PublicRoadmapResponseDto> {
	const row = await withSystem(sql, (tx) => resolvePublicRoadmapRow(tx, token))
	if (row?.status !== 'published' || row.revokedAt !== null || !row.snapshot) {
		throw new HttpError(404, 'not_found', 'Public roadmap not found')
	}
	const snapshot = row.snapshot as Record<string, unknown>
	return {
		projectName: typeof snapshot['projectName'] === 'string' ? snapshot['projectName'] : '',
		fieldAllowlist: Array.isArray(snapshot['fieldAllowlist']) ? (snapshot['fieldAllowlist'] as string[]) : [],
		releases: Array.isArray(snapshot['releases']) ? (snapshot['releases'] as Record<string, unknown>[]) : [],
		tasks: Array.isArray(snapshot['tasks']) ? (snapshot['tasks'] as Record<string, unknown>[]) : []
	}
}
