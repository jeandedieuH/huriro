/**
 * T4.1 Project-defined task types and typed properties.
 * Configuration writes require project.manage; task property/type writes require
 * task.write. Values are validated with the same pure domain rules on every
 * client-facing operation; retired options stay readable but fail new writes.
 */
import type {
	CreateProjectPropertyBody,
	CreateProjectTaskTypeBody,
	PreviewTaskTypeBody,
	ProjectPropertyDto,
	ProjectTaskTypeDto,
	PropertyOptionDto,
	SetTaskPropertiesBody,
	SetTaskTypeBody,
	TaskDto,
	TaskTypeConversionPreviewDto,
	UpdateProjectPropertyBody,
	UpdateProjectTaskTypeBody
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import {
	type ActorContext,
	generateKeyBetween,
	previewTypeConversion,
	validatePropertyValue,
	validatePropertyValues
} from '@huriro/domain'
import { appendChange, appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { recordTaskActivity } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import { auditTasksAction, emitTasksEvent, getProjectById, getTaskById } from './repo'
import {
	bumpTaskVersionRow,
	clearDefaultTaskType,
	deleteTaskPropertyValues,
	ensureDefaultTaskTypeRow,
	getLastPropertyPosition,
	getLastTaskTypePosition,
	getProjectPropertyRow,
	getProjectTaskTypeRow,
	insertProjectPropertyRow,
	insertProjectTaskTypeRow,
	listProjectPropertyRows,
	listProjectTaskTypeRows,
	loadProjectTaskConfig,
	replaceProjectTypePropertiesRows,
	setTaskTypeWithVersionRow,
	updateProjectPropertyRow,
	updateProjectTaskTypeRow,
	upsertTaskPropertyValues
} from './repo-advanced'
import { requireProjectRead, throwStaleVersion } from './service'

export function effectiveRequiredPropertyIds(
	type: ProjectTaskTypeDto,
	properties: readonly ProjectPropertyDto[]
): string[] {
	const byId = new Map(properties.map((p) => [p.id, p]))
	const out = new Set<string>()
	for (const propertyId of type.propertyIds) {
		const prop = byId.get(propertyId)
		if (!prop || prop.archivedAt !== null) continue
		if (prop.required || type.requiredPropertyIds.includes(propertyId)) out.add(propertyId)
	}
	return [...out]
}

function normalizePropertyOptions(
	type: ProjectPropertyDto['type'],
	input: readonly PropertyOptionDto[] | undefined,
	existing: readonly PropertyOptionDto[]
): PropertyOptionDto[] {
	if (input === undefined) return existing.length > 0 ? [...existing] : []
	if (type !== 'single_select' && type !== 'multi_select') return []
	const seen = new Set<string>()
	const incoming: PropertyOptionDto[] = []
	for (const option of input) {
		const id = option.id.trim()
		const name = option.name.trim()
		if (!id || !name) throw new HttpError(422, 'validation_failed', 'Option id and name are required')
		if (seen.has(id)) throw new HttpError(422, 'validation_failed', `Duplicate option id "${id}"`)
		seen.add(id)
		incoming.push({
			id,
			name,
			...(option.color ? { color: option.color } : {}),
			...(option.retired ? { retired: true } : {})
		})
	}
	const existingById = new Map(existing.map((o) => [o.id, o]))
	const result = incoming.map((option) => {
		const prev = existingById.get(option.id)
		return prev?.retired ? { ...option, retired: true } : option
	})
	for (const prev of existing) {
		if (seen.has(prev.id)) continue
		result.push({ ...prev, retired: true })
	}
	return result
}

async function requireProjectConfigWrite(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	action: 'project.read' | 'project.manage' | 'project.write' | 'task.write' = 'project.manage'
) {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	if (action === 'project.read') {
		await requireProjectRead(tx, actor, project.id)
		return project
	}
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, action, project, acl)
	return project
}

async function requireTaskWriteVersion(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	expectedVersion?: number
) {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await requireProjectConfigWrite(tx, actor, task.projectId, 'task.write')
	if (expectedVersion !== undefined && task.version !== expectedVersion) {
		throwStaleVersion(
			`Task ${task.identifier}`,
			task.version,
			expectedVersion,
			task as unknown as Record<string, unknown>
		)
	}
	return { task, project }
}

// ---------- Types ----------

export async function listProjectTaskTypes(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectTaskTypeDto[]> {
	await requireProjectConfigWrite(tx, actor, projectId, 'project.read')
	await ensureDefaultTaskTypeRow(tx, actor.workspaceId, projectId, actor.userId)
	return listProjectTaskTypeRows(tx, actor.workspaceId, [projectId], true)
}

export async function createProjectTaskType(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateProjectTaskTypeBody
): Promise<{ readonly data: ProjectTaskTypeDto; readonly cursor: number }> {
	const project = await requireProjectConfigWrite(tx, actor, projectId, 'project.manage')
	const existing = await listProjectTaskTypeRows(tx, actor.workspaceId, [projectId], true)
	if (existing.some((t) => t.name.toLowerCase() === input.name.trim().toLowerCase())) {
		throw new HttpError(409, 'conflict', 'A task type with this name already exists')
	}
	const properties = await listProjectPropertyRows(tx, actor.workspaceId, [projectId], true)
	const linkedIds = new Set(properties.map((p) => p.id))
	const links = (input.properties ?? []).map((link) => {
		if (!linkedIds.has(link.propertyId)) {
			throw new HttpError(422, 'validation_failed', 'Property does not belong to this project')
		}
		return { propertyId: link.propertyId, required: link.required === true }
	})
	const makeDefault = input.isDefault === true || existing.length === 0
	if (makeDefault) await clearDefaultTaskType(tx, actor.workspaceId, projectId)
	const lastPos = await getLastTaskTypePosition(tx, actor.workspaceId, projectId)
	const created = await insertProjectTaskTypeRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		description: input.description ?? '',
		icon: input.icon ?? null,
		color: input.color ?? 'neutral',
		isDefault: makeDefault,
		position: input.position ?? generateKeyBetween(lastPos, null),
		createdBy: actor.userId
	})
	if (links.length > 0) {
		await replaceProjectTypePropertiesRows(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			typeId: created.id,
			properties: links
		})
	}
	const data = (await getProjectTaskTypeRow(tx, actor.workspaceId, projectId, created.id)) ?? created
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_task_type',
		aggregateId: data.id,
		eventType: 'tasks.project_task_type.created.v1',
		payload: { typeId: data.id, projectId, name: data.name }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'project_task_type',
		entityId: data.id,
		action: 'upsert',
		scope: [`project:${project.id}`],
		payload: data as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data, cursor }
}

export async function updateProjectTaskType(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	typeId: string,
	input: UpdateProjectTaskTypeBody
): Promise<{ readonly data: ProjectTaskTypeDto; readonly cursor: number }> {
	await requireProjectConfigWrite(tx, actor, projectId, 'project.manage')
	const current = await getProjectTaskTypeRow(tx, actor.workspaceId, projectId, typeId)
	if (!current) throw new HttpError(404, 'not_found', 'Task type not found')
	if (current.version !== input.version) {
		throwStaleVersion(
			'Task type',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const existing = await listProjectTaskTypeRows(tx, actor.workspaceId, [projectId], true)
	if (
		input.name !== undefined &&
		existing.some((t) => t.id !== typeId && t.name.toLowerCase() === input.name!.trim().toLowerCase())
	) {
		throw new HttpError(409, 'conflict', 'A task type with this name already exists')
	}
	const makingDefault = input.isDefault === true && !current.isDefault
	if (makingDefault) await clearDefaultTaskType(tx, actor.workspaceId, projectId, typeId)
	const nextIsDefault = makingDefault ? true : (input.isDefault ?? current.isDefault)
	const nextArchivedAt =
		input.archived === undefined
			? current.archivedAt
			: input.archived
				? (current.archivedAt ?? new Date().toISOString())
				: null
	if (current.isDefault && (!nextIsDefault || nextArchivedAt !== null)) {
		const anotherDefault = existing.some((t) => t.id !== typeId && t.isDefault && t.archivedAt === null)
		if (!anotherDefault && !makingDefault) {
			throw new HttpError(
				422,
				'validation_failed',
				'Set another default type before archiving or clearing the default type'
			)
		}
	}
	if (input.properties !== undefined) {
		const properties = await listProjectPropertyRows(tx, actor.workspaceId, [projectId], true)
		const ids = new Set(properties.map((p) => p.id))
		for (const link of input.properties) {
			if (!ids.has(link.propertyId)) {
				throw new HttpError(422, 'validation_failed', 'Property does not belong to this project')
			}
		}
	}
	const updated = await updateProjectTaskTypeRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		typeId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		icon: input.icon === undefined ? current.icon : input.icon,
		color: input.color ?? current.color,
		isDefault: nextIsDefault,
		position: input.position ?? current.position,
		archivedAt: nextArchivedAt
	})
	if (!updated) {
		throwStaleVersion(
			'Task type',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	if (input.properties !== undefined) {
		await replaceProjectTypePropertiesRows(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			typeId,
			properties: input.properties.map((l) => ({
				propertyId: l.propertyId,
				required: l.required === true
			}))
		})
	}
	const data = (await getProjectTaskTypeRow(tx, actor.workspaceId, projectId, typeId)) ?? updated
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_task_type',
		aggregateId: data.id,
		eventType: 'tasks.project_task_type.updated.v1',
		payload: { typeId: data.id, projectId }
	})
	const changes: ChangeLogEntry[] = []
	if (makingDefault) {
		const others = await listProjectTaskTypeRows(tx, actor.workspaceId, [projectId], true)
		for (const other of others) {
			if (other.id === typeId || !other.isDefault) continue
			changes.push({
				entityType: 'project_task_type',
				entityId: other.id,
				action: 'upsert',
				scope: [`project:${projectId}`],
				payload: { ...other, isDefault: false } as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		}
	}
	changes.push({
		entityType: 'project_task_type',
		entityId: data.id,
		action: 'upsert',
		scope: [`project:${projectId}`],
		payload: data as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return { data, cursor }
}

// ---------- Properties ----------

export async function listProjectProperties(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectPropertyDto[]> {
	await requireProjectConfigWrite(tx, actor, projectId, 'project.read')
	return listProjectPropertyRows(tx, actor.workspaceId, [projectId], true)
}

export async function createProjectProperty(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateProjectPropertyBody
): Promise<{ readonly data: ProjectPropertyDto; readonly cursor: number }> {
	const project = await requireProjectConfigWrite(tx, actor, projectId, 'project.manage')
	const existing = await listProjectPropertyRows(tx, actor.workspaceId, [projectId], true)
	if (existing.some((p) => p.name.toLowerCase() === input.name.trim().toLowerCase())) {
		throw new HttpError(409, 'conflict', 'A property with this name already exists')
	}
	const options = normalizePropertyOptions(input.type, input.options, [])
	const lastPos = await getLastPropertyPosition(tx, actor.workspaceId, projectId)
	const created = await insertProjectPropertyRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		description: input.description ?? '',
		type: input.type,
		options,
		required: input.required === true,
		position: input.position ?? generateKeyBetween(lastPos, null),
		createdBy: actor.userId
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_property',
		aggregateId: created.id,
		eventType: 'tasks.project_property.created.v1',
		payload: { propertyId: created.id, projectId, name: created.name, type: created.type }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'project_property',
		entityId: created.id,
		action: 'upsert',
		scope: [`project:${project.id}`],
		payload: created as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: created, cursor }
}

export async function updateProjectProperty(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	propertyId: string,
	input: UpdateProjectPropertyBody
): Promise<{ readonly data: ProjectPropertyDto; readonly cursor: number }> {
	await requireProjectConfigWrite(tx, actor, projectId, 'project.manage')
	const current = await getProjectPropertyRow(tx, actor.workspaceId, projectId, propertyId)
	if (!current) throw new HttpError(404, 'not_found', 'Property not found')
	if (current.version !== input.version) {
		throwStaleVersion(
			'Property',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const existing = await listProjectPropertyRows(tx, actor.workspaceId, [projectId], true)
	if (
		input.name !== undefined &&
		existing.some((p) => p.id !== propertyId && p.name.toLowerCase() === input.name!.trim().toLowerCase())
	) {
		throw new HttpError(409, 'conflict', 'A property with this name already exists')
	}
	const options = normalizePropertyOptions(current.type, input.options, current.options)
	if (current.type === 'single_select' || current.type === 'multi_select') {
		for (const option of current.options) {
			if (option.retired) continue
			const next = options.find((o) => o.id === option.id)
			const retiring = !next || next.retired === true
			if (retiring) {
				const [used] = await tx<{ count: number }[]>`
					SELECT count(*)::int AS count FROM task_property_values
					WHERE workspace_id = ${actor.workspaceId} AND project_id = ${projectId}
						AND property_id = ${propertyId}
						AND (
							value = to_jsonb(${option.id}::text)
							OR (jsonb_typeof(value) = 'array' AND value @> to_jsonb(ARRAY[${option.id}::text]))
						)
				`
				if ((used?.count ?? 0) > 0) {
					// Retained as retired for readability; no force-clearing of existing data.
				}
			}
		}
	}
	const nextArchivedAt =
		input.archived === undefined
			? current.archivedAt
			: input.archived
				? (current.archivedAt ?? new Date().toISOString())
				: null
	const updated = await updateProjectPropertyRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		propertyId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		options,
		required: input.required ?? current.required,
		archivedAt: nextArchivedAt,
		position: input.position ?? current.position
	})
	if (!updated) {
		throwStaleVersion(
			'Property',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_property',
		aggregateId: updated.id,
		eventType: 'tasks.project_property.updated.v1',
		payload: { propertyId: updated.id, projectId }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'project_property',
		entityId: updated.id,
		action: 'upsert',
		scope: [`project:${projectId}`],
		payload: updated as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: updated, cursor }
}

// ---------- Task property values + type conversion ----------

export async function previewTaskTypeConversionForTask(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: PreviewTaskTypeBody
): Promise<TaskTypeConversionPreviewDto> {
	const { task } = await requireTaskWriteVersion(tx, actor, taskId)
	const config = await loadProjectTaskConfig(tx, actor.workspaceId, task.projectId)
	const target = config.types.find((t) => t.id === input.typeId)
	if (!target) throw new HttpError(404, 'not_found', 'Task type not found in this project')
	if (target.archivedAt !== null) throw new HttpError(422, 'validation_failed', 'Task type is archived')
	const fromType =
		config.types.find((t) => t.id === task.typeId && !t.archivedAt) ??
		config.types.find((t) => t.isDefault) ??
		null
	const withRequired = (t: ProjectTaskTypeDto) => ({
		...t,
		requiredPropertyIds: effectiveRequiredPropertyIds(t, config.properties)
	})
	const preview = previewTypeConversion({
		fromType: fromType ? withRequired(fromType) : null,
		toType: withRequired(target),
		properties: config.properties,
		values: task.propertyValues ?? {},
		incomingValues: input.propertyValues
	})
	return {
		taskId,
		fromTypeId: preview.fromTypeId,
		toTypeId: preview.toTypeId,
		keepPropertyIds: [...preview.keepPropertyIds],
		incompatibleFields: preview.incompatibleFields.map((f) => ({ ...f })),
		missingRequiredFields: preview.missingRequiredFields.map((f) => ({ ...f })),
		canConvertWithClear: preview.canConvertWithClear,
		canConvertAsIs: preview.canConvertAsIs
	}
}

export async function setTaskType(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: SetTaskTypeBody
): Promise<{ readonly data: TaskDto; readonly cursor: number }> {
	const { task, project } = await requireTaskWriteVersion(tx, actor, taskId, input.version)
	const config = await loadProjectTaskConfig(tx, actor.workspaceId, task.projectId)
	const target = config.types.find((t) => t.id === input.typeId)
	if (!target) throw new HttpError(404, 'not_found', 'Task type not found in this project')
	if (target.archivedAt !== null) throw new HttpError(422, 'validation_failed', 'Task type is archived')
	const fromType =
		config.types.find((t) => t.id === task.typeId && !t.archivedAt) ??
		config.types.find((t) => t.isDefault) ??
		null
	const withRequired = (t: ProjectTaskTypeDto) => ({
		...t,
		requiredPropertyIds: effectiveRequiredPropertyIds(t, config.properties)
	})
	const preview = previewTypeConversion({
		fromType: fromType ? withRequired(fromType) : null,
		toType: withRequired(target),
		properties: config.properties,
		values: task.propertyValues ?? {},
		incomingValues: input.propertyValues
	})
	if (preview.missingRequiredFields.length > 0) {
		throw new HttpError(
			422,
			'validation_failed',
			'Required fields are missing for the target type',
			undefined,
			{
				missingRequiredFields: preview.missingRequiredFields
			}
		)
	}
	if (preview.incompatibleFields.length > 0 && input.clearIncompatible !== true) {
		throw new HttpError(
			422,
			'validation_failed',
			'Task has incompatible fields for the target type',
			undefined,
			{
				incompatibleFields: preview.incompatibleFields,
				canConvertWithClear: preview.canConvertWithClear
			}
		)
	}
	const targetPropertyIds = new Set(target.propertyIds)
	const combinedValues = { ...(task.propertyValues ?? {}), ...(input.propertyValues ?? {}) }
	const valuesForTarget: Record<string, unknown> = {}
	const clearIds: string[] = []
	for (const [propertyId, raw] of Object.entries(combinedValues)) {
		if (!targetPropertyIds.has(propertyId)) {
			if (task.propertyValues && propertyId in task.propertyValues) clearIds.push(propertyId)
			continue
		}
		// Keep unchanged retired option values; reject new invalid values.
		valuesForTarget[propertyId] = raw
	}
	const validation = validatePropertyValues({
		definitions: config.properties,
		values: valuesForTarget,
		requiredPropertyIds: effectiveRequiredPropertyIds(target, config.properties),
		previousValues: task.propertyValues ?? {}
	})
	if (!validation.ok) {
		throw new HttpError(422, 'validation_failed', 'Invalid property values for the target type', undefined, {
			errors: validation.errors
		})
	}
	const updatedType = await setTaskTypeWithVersionRow(tx, actor.workspaceId, taskId, target.id, input.version)
	if (!updatedType) {
		throwStaleVersion(
			`Task ${task.identifier}`,
			task.version + 1,
			input.version,
			task as unknown as Record<string, unknown>
		)
	}
	if (clearIds.length > 0) {
		await deleteTaskPropertyValues(tx, actor.workspaceId, taskId, clearIds)
	}
	const changes: Record<string, unknown> = {}
	for (const propertyId of target.propertyIds) {
		const raw = input.propertyValues?.[propertyId]
		if (raw === undefined) continue
		const normalized = validation.normalized[propertyId] ?? null
		await upsertTaskPropertyValues(tx, {
			workspaceId: actor.workspaceId,
			projectId: task.projectId,
			taskId,
			values: { [propertyId]: normalized },
			updatedBy: actor.userId
		})
		changes[propertyId] = { from: task.propertyValues?.[propertyId] ?? null, to: normalized }
	}
	// Clear incompatible values that were not explicitly re-set.
	for (const propertyId of clearIds) {
		if (input.propertyValues?.[propertyId] !== undefined) continue
		changes[propertyId] = { from: task.propertyValues?.[propertyId] ?? null, to: null }
	}
	const updated = (await getTaskById(tx, actor.workspaceId, taskId))!
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: taskId,
		eventType: TASKS_EVENTS.TaskUpdated,
		payload: { taskId, projectId: project.id, actorId: actor.principalId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'task.type_change',
		targetType: 'task',
		targetId: taskId,
		metadata: { fromTypeId: task.typeId ?? null, toTypeId: target.id }
	})
	const { change: activityChange } = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'type_changed',
		changes: {
			typeId: { from: task.typeId ?? null, to: target.id },
			properties: changes
		}
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task',
			entityId: taskId,
			action: 'upsert',
			scope: [`project:${task.projectId}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		activityChange
	])
	return { data: updated, cursor }
}

export async function setTaskProperties(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: SetTaskPropertiesBody
): Promise<{ readonly data: TaskDto; readonly cursor: number }> {
	const { task, project } = await requireTaskWriteVersion(tx, actor, taskId, input.version)
	const config = await loadProjectTaskConfig(tx, actor.workspaceId, task.projectId)
	const currentType =
		config.types.find((t) => t.id === task.typeId && !t.archivedAt) ??
		config.types.find((t) => t.isDefault) ??
		null
	if (!currentType) {
		throw new HttpError(422, 'validation_failed', 'Project has no task type configured')
	}
	const allowed = new Set(currentType.propertyIds)
	for (const propertyId of Object.keys(input.values)) {
		if (!allowed.has(propertyId)) {
			throw new HttpError(422, 'validation_failed', `Property ${propertyId} is not on this task type`)
		}
		const def = config.properties.find((p) => p.id === propertyId)
		if (!def) throw new HttpError(422, 'validation_failed', `Unknown property ${propertyId}`)
		if (def.archivedAt !== null) {
			throw new HttpError(422, 'validation_failed', `Property "${def.name}" is archived`)
		}
		const previous = task.propertyValues?.[propertyId]
		const unchanged = JSON.stringify(previous) === JSON.stringify(input.values[propertyId])
		const result = validatePropertyValue(def, input.values[propertyId], { allowRetiredOptions: unchanged })
		if (!result.ok) {
			const detail = (result.errors ?? []).join('; ')
			throw new HttpError(422, 'validation_failed', `Invalid value for "${def.name}": ${detail}`, undefined, {
				errors: { [propertyId]: detail }
			})
		}
	}
	const merged = { ...(task.propertyValues ?? {}), ...input.values }
	const validation = validatePropertyValues({
		definitions: config.properties,
		values: merged,
		requiredPropertyIds: effectiveRequiredPropertyIds(currentType, config.properties),
		previousValues: task.propertyValues ?? {}
	})
	if (!validation.ok) {
		throw new HttpError(422, 'validation_failed', 'Property validation failed', undefined, {
			errors: validation.errors
		})
	}
	const bumped = await bumpTaskVersionRow(tx, actor.workspaceId, taskId, input.version)
	if (!bumped) {
		throwStaleVersion(
			`Task ${task.identifier}`,
			task.version + 1,
			input.version,
			task as unknown as Record<string, unknown>
		)
	}
	const changes: Record<string, unknown> = {}
	for (const [propertyId, raw] of Object.entries(input.values)) {
		const nextValue = raw === null || raw === undefined ? null : (validation.normalized[propertyId] ?? null)
		await upsertTaskPropertyValues(tx, {
			workspaceId: actor.workspaceId,
			projectId: task.projectId,
			taskId,
			values: { [propertyId]: nextValue },
			updatedBy: actor.userId
		})
		changes[propertyId] = { from: task.propertyValues?.[propertyId] ?? null, to: nextValue }
	}
	const updated = (await getTaskById(tx, actor.workspaceId, taskId))!
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: taskId,
		eventType: TASKS_EVENTS.TaskUpdated,
		payload: { taskId, projectId: project.id, actorId: actor.principalId }
	})
	const { change: activityChange } = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'properties_changed',
		changes
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task',
			entityId: taskId,
			action: 'upsert',
			scope: [`project:${task.projectId}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		activityChange
	])
	return { data: updated, cursor }
}
