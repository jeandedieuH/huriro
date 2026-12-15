/**
 * T4.2 Project templates, task templates and timezone-aware recurring tasks.
 *
 * Templates capture optional tools, states, views, page structure, starter
 * modules and labels while excluding grants, credentials, members and history.
 * Recurrence generation is idempotent per (recurrence, occurrence) row; the
 * documented catch-up rule lives in packages/domain/src/task-advanced.ts.
 */
import type {
	CreateProjectTemplateBody,
	CreateTaskRecurrenceBody,
	CreateTaskRecurrenceExceptionBody,
	CreateTaskTemplateBody,
	InstantiateTaskTemplateBody,
	ProjectTemplateDto,
	ProjectTemplateInstantiateBody,
	ProjectTemplateInstantiateResultDto,
	ProjectTemplatePreviewDto,
	RecurrenceRuleDto,
	TaskRecurrenceDto,
	TaskRecurrenceExceptionDto,
	TaskRecurrenceOccurrenceDto,
	TaskRecurrenceRunResultDto,
	TaskTemplateDto,
	TaskTemplateInstantiateResultDto,
	TaskTemplatePreviewDto,
	UpdateProjectTemplateBody,
	UpdateTaskRecurrenceBody,
	UpdateTaskTemplateBody
} from '@huriro/contracts'
import { type Queryable, type Sql, withSystem, withWorkspace } from '@huriro/db'
import {
	type ActorContext,
	defaultProjectFeatures,
	generateKeyBetween,
	generateNKeysBetween,
	isModuleStatus,
	isValidIanaTimezone,
	isValidIsoCalendarDate,
	nextRecurrenceOccurrence,
	normalizeProjectFeatures,
	normalizeRecurrenceRule,
	planRecurrenceSweep,
	type RecurrenceRule,
	validateFilter
} from '@huriro/domain'
import { appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { log } from '../../api/observability'
import { createDocPage } from '../docs'
import { resolveActor, resolveResourceAcl } from '../tenancy'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import {
	emitTasksEvent,
	getLastProjectPosition,
	getProjectById,
	getProjectByKey,
	getTaskById,
	insertProject,
	insertSavedViewRow,
	insertStatusRow,
	listTasksFiltered
} from './repo'
import {
	deleteProjectTemplateRow,
	deleteRecurrenceExceptionRow,
	ensureDefaultTaskTypeRow,
	ensureRecurrenceSkippedOccurrence,
	getTaskRecurrenceRow,
	getTaskTemplateRow,
	insertRecurrenceOccurrenceIfAbsent,
	insertTaskRecurrenceRow,
	insertTaskTemplateRow,
	listDueRecurrenceRefs,
	listProjectPropertyRows,
	listProjectTaskTypeRows,
	listRecurrenceExceptions,
	listRecurrenceOccurrences,
	listTaskRecurrenceRows,
	listTaskTemplateRows,
	lockTaskRecurrenceRow,
	setOccurrenceTaskId,
	updateProjectTemplateRow,
	updateRecurrenceScheduleRow,
	updateTaskRecurrenceRow,
	updateTaskTemplateRow,
	upsertRecurrenceExceptionRow
} from './repo-advanced'
import { insertProjectModuleRow, listProjectModuleRows } from './repo-collaboration'
import { listProjectLabelLinks, listProjectPageSummaries } from './repo-project-beta'
import { createTask, ensureLabelForImport, requireProjectRead, throwStaleVersion } from './service'
import { linkProjectPage } from './service-project-beta'

const DEFAULT_STATES = [
	{ name: 'Backlog', category: 'backlog' as const, color: 'neutral', isDefault: false },
	{ name: 'Todo', category: 'unstarted' as const, color: 'info', isDefault: true },
	{ name: 'In Progress', category: 'started' as const, color: 'warning', isDefault: false },
	{ name: 'Done', category: 'completed' as const, color: 'success', isDefault: false },
	{ name: 'Canceled', category: 'cancelled' as const, color: 'danger', isDefault: false }
]

const TEMPLATE_EXCLUDED = [
	'access grants',
	'members and leads',
	'credentials',
	'cycles and milestones',
	'issue history and comments'
]

type TemplateState = {
	readonly key: string
	readonly originalId?: string | undefined
	readonly name: string
	readonly category: 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled'
	readonly color: string
	readonly isDefault: boolean
}

type TemplateView = {
	readonly key: string
	readonly name: string
	readonly layout: 'list' | 'board' | 'timeline' | 'calendar' | 'table'
	readonly filters: Record<string, unknown>
	readonly filterExpr: unknown | null
	readonly displayOptions: Record<string, unknown>
	readonly sort: Record<string, unknown>
}

type TemplatePage = {
	readonly key: string
	readonly title: string
	readonly parentKey?: string | null | undefined
}

type TemplateModule = {
	readonly key: string
	readonly name: string
	readonly description: string
	readonly status: string
	readonly startDate?: string | null | undefined
	readonly endDate?: string | null | undefined
}

type TemplateLabel = {
	readonly key: string
	readonly originalId?: string | undefined
	readonly name: string
	readonly color: string
}

interface ProjectTemplateDefinition {
	readonly version: 1
	readonly features: Record<string, unknown>
	readonly states: TemplateState[]
	readonly views: TemplateView[]
	readonly pages: TemplatePage[]
	readonly modules: TemplateModule[]
	readonly labels: TemplateLabel[]
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {}
}

function asArray(value: unknown): unknown[] {
	return Array.isArray(value) ? value : []
}

function normalizeTemplateDefinition(raw: unknown): ProjectTemplateDefinition {
	const rec = asRecord(raw)
	const featuresRaw = asRecord(rec['features'])
	const defaults = defaultProjectFeatures({ existing: false })
	const features = normalizeProjectFeatures(featuresRaw, defaults) as unknown as Record<string, unknown>
	const states = asArray(rec['states'])
		.map((item, index): TemplateState | null => {
			const r = asRecord(item)
			const name = typeof r['name'] === 'string' ? r['name'].trim().slice(0, 120) : ''
			if (!name) return null
			const category = ['backlog', 'unstarted', 'started', 'completed', 'cancelled'].includes(
				String(r['category'])
			)
				? (r['category'] as TemplateState['category'])
				: 'unstarted'
			return {
				key: typeof r['key'] === 'string' && r['key'] ? r['key'] : `state-${index + 1}`,
				...(typeof r['originalId'] === 'string' ? { originalId: r['originalId'] } : {}),
				name,
				category,
				color: typeof r['color'] === 'string' ? r['color'] : 'neutral',
				isDefault: r['isDefault'] === true
			}
		})
		.filter((v): v is TemplateState => v !== null)
	if (states.length > 0 && !states.some((s) => s.isDefault)) {
		states[0] = { ...states[0]!, isDefault: true }
	}
	const views = asArray(rec['views'])
		.map((item, index): TemplateView | null => {
			const r = asRecord(item)
			const name = typeof r['name'] === 'string' ? r['name'].trim().slice(0, 160) : ''
			if (!name) return null
			const layout = ['list', 'board', 'timeline', 'calendar', 'table'].includes(String(r['layout']))
				? (r['layout'] as TemplateView['layout'])
				: 'list'
			return {
				key: typeof r['key'] === 'string' && r['key'] ? r['key'] : `view-${index + 1}`,
				name,
				layout,
				filters: asRecord(r['filters']),
				filterExpr: r['filterExpr'] ?? null,
				displayOptions: asRecord(r['displayOptions']),
				sort: asRecord(r['sort'])
			}
		})
		.filter((v): v is TemplateView => v !== null)
	const pages = asArray(rec['pages'])
		.map((item, index): TemplatePage | null => {
			const r = asRecord(item)
			const title = typeof r['title'] === 'string' ? r['title'].trim().slice(0, 200) : ''
			if (!title) return null
			return {
				key: typeof r['key'] === 'string' && r['key'] ? r['key'] : `page-${index + 1}`,
				title,
				...(typeof r['parentKey'] === 'string' ? { parentKey: r['parentKey'] } : {})
			}
		})
		.filter((v): v is TemplatePage => v !== null)
	const modules = asArray(rec['modules'])
		.map((item, index): TemplateModule | null => {
			const r = asRecord(item)
			const name = typeof r['name'] === 'string' ? r['name'].trim().slice(0, 160) : ''
			if (!name) return null
			const status = isModuleStatus(r['status']) ? r['status'] : 'backlog'
			return {
				key: typeof r['key'] === 'string' && r['key'] ? r['key'] : `module-${index + 1}`,
				name,
				description: typeof r['description'] === 'string' ? r['description'] : '',
				status,
				...(typeof r['startDate'] === 'string' && isValidIsoCalendarDate(r['startDate'])
					? { startDate: r['startDate'] }
					: {}),
				...(typeof r['endDate'] === 'string' && isValidIsoCalendarDate(r['endDate'])
					? { endDate: r['endDate'] }
					: {})
			}
		})
		.filter((v): v is TemplateModule => v !== null)
	const labels = asArray(rec['labels'])
		.map((item, index): TemplateLabel | null => {
			const r = asRecord(item)
			const name = typeof r['name'] === 'string' ? r['name'].trim().slice(0, 120) : ''
			if (!name) return null
			return {
				key: typeof r['key'] === 'string' && r['key'] ? r['key'] : `label-${index + 1}`,
				...(typeof r['originalId'] === 'string' ? { originalId: r['originalId'] } : {}),
				name,
				color: typeof r['color'] === 'string' ? r['color'] : 'neutral'
			}
		})
		.filter((v): v is TemplateLabel => v !== null)
	return { version: 1, features, states, views, pages, modules, labels }
}

async function requireWorkspaceTemplateWrite(_tx: Queryable, actor: ActorContext) {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
}

// ---------- Project templates ----------

export async function listProjectTemplates(
	tx: Queryable,
	actor: ActorContext
): Promise<ProjectTemplateDto[]> {
	await requireWorkspaceTemplateWrite(tx, actor)
	const { listProjectTemplateRows } = await import('./repo-advanced')
	return listProjectTemplateRows(tx, actor.workspaceId)
}

export async function createProjectTemplate(
	tx: Queryable,
	actor: ActorContext,
	input: CreateProjectTemplateBody
): Promise<ProjectTemplateDto> {
	await requireWorkspaceTemplateWrite(tx, actor)
	let definition: ProjectTemplateDefinition
	if (input.sourceProjectId) {
		const project = await getProjectById(tx, actor.workspaceId, input.sourceProjectId)
		if (!project) throw new HttpError(404, 'not_found', 'Source project not found')
		const acl = await resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: project.id,
			userId: actor.userId
		})
		await authorizeProject(tx, actor, 'project.manage', project, acl)
		const include = input.include ?? {}
		const states =
			include.states === false
				? []
				: await tx<
						{
							id: string
							name: string
							category: TemplateState['category']
							color: string
							isDefault: boolean
						}[]
					>`
						SELECT id, name, category, color, is_default AS "isDefault"
						FROM project_statuses
						WHERE workspace_id = ${actor.workspaceId} AND project_id = ${project.id}
						ORDER BY position COLLATE "C" ASC
					`
		const viewRows =
			include.views === false
				? []
				: await tx<
						{
							id: string
							name: string
							layout: TemplateView['layout']
							filters: Record<string, unknown>
							filterExpr: unknown
							displayOptions: Record<string, unknown>
							sort: Record<string, unknown>
						}[]
					>`
						SELECT id, name, layout, filters, filter_expr AS "filterExpr",
							display_options AS "displayOptions", sort
						FROM saved_views
						WHERE workspace_id = ${actor.workspaceId} AND project_id = ${project.id} AND is_shared
						ORDER BY position COLLATE "C" ASC, id ASC
					`
		const pageSummaries =
			include.pages === false ? [] : await listProjectPageSummaries(tx, actor.workspaceId, project.id)
		const moduleRows =
			include.modules === false
				? []
				: await listProjectModuleRows(tx, actor.workspaceId, project.id, 'active')
		const labelLinks =
			include.labels === true ? await listProjectLabelLinks(tx, actor.workspaceId, [project.id]) : []
		const labelRows =
			include.labels === true
				? labelLinks.length === 0
					? await tx<{ id: string; name: string; color: string }[]>`
							SELECT id, name, color FROM labels WHERE workspace_id = ${actor.workspaceId}
							ORDER BY name COLLATE "C" ASC
						`
					: await tx<{ id: string; name: string; color: string }[]>`
							SELECT id, name, color FROM labels
							WHERE workspace_id = ${actor.workspaceId}
								AND id = ANY(${labelLinks.map((l) => l.labelId)}::uuid[])
							ORDER BY name COLLATE "C" ASC
						`
				: []
		definition = {
			version: 1,
			features: include.tools === false ? {} : (project.features as unknown as Record<string, unknown>),
			states:
				include.states === false
					? []
					: states.map((s, index) => ({
							key: `state-${index + 1}`,
							originalId: s.id,
							name: s.name,
							category: s.category,
							color: s.color,
							isDefault: s.isDefault
						})),
			views:
				include.views === false
					? []
					: viewRows.map((v, index) => ({
							key: `view-${index + 1}`,
							name: v.name,
							layout: v.layout,
							filters: asRecord(v.filters),
							filterExpr: v.filterExpr,
							displayOptions: asRecord(v.displayOptions),
							sort: asRecord(v.sort)
						})),
			pages:
				include.pages === false
					? []
					: pageSummaries.map((p, index) => ({
							key: `page-${index + 1}`,
							title: p.title
						})),
			modules: moduleRows.map((m, index) => ({
				key: `module-${index + 1}`,
				name: m.name,
				description: m.description,
				status: m.status
			})),
			labels: labelRows.map((l, index) => ({
				key: `label-${index + 1}`,
				originalId: l.id,
				name: l.name,
				color: l.color
			}))
		}
	} else {
		definition = normalizeTemplateDefinition(input.definition ?? {})
	}
	const { insertProjectTemplateRow } = await import('./repo-advanced')
	return insertProjectTemplateRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		name: input.name.trim(),
		description: input.description ?? '',
		definition: definition as unknown as Record<string, unknown>,
		createdBy: actor.userId
	})
}

export async function updateProjectTemplate(
	tx: Queryable,
	actor: ActorContext,
	templateId: string,
	input: UpdateProjectTemplateBody
): Promise<ProjectTemplateDto> {
	await requireWorkspaceTemplateWrite(tx, actor)
	const { getProjectTemplateRow } = await import('./repo-advanced')
	const current = await getProjectTemplateRow(tx, actor.workspaceId, templateId)
	if (!current) throw new HttpError(404, 'not_found', 'Project template not found')
	if (current.version !== input.version) {
		throwStaleVersion(
			'Project template',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const definition =
		input.definition === undefined
			? normalizeTemplateDefinition(current.definition)
			: normalizeTemplateDefinition(input.definition)
	const updated = await updateProjectTemplateRow(tx, {
		workspaceId: actor.workspaceId,
		templateId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		definition: definition as unknown as Record<string, unknown>
	})
	if (!updated) {
		throwStaleVersion(
			'Project template',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	return updated
}

export async function deleteProjectTemplate(
	tx: Queryable,
	actor: ActorContext,
	templateId: string
): Promise<void> {
	await requireWorkspaceTemplateWrite(tx, actor)
	const ok = await deleteProjectTemplateRow(tx, actor.workspaceId, templateId)
	if (!ok) throw new HttpError(404, 'not_found', 'Project template not found')
}

export async function previewProjectTemplate(
	tx: Queryable,
	actor: ActorContext,
	templateId: string,
	input: ProjectTemplateInstantiateBody
): Promise<ProjectTemplatePreviewDto> {
	await requireWorkspaceTemplateWrite(tx, actor)
	const { getProjectTemplateRow } = await import('./repo-advanced')
	const template = await getProjectTemplateRow(tx, actor.workspaceId, templateId)
	if (!template) throw new HttpError(404, 'not_found', 'Project template not found')
	const definition = normalizeTemplateDefinition(template.definition)
	return {
		templateId,
		name: template.name,
		projectName: input.name,
		key: input.key,
		features: definition.features as never,
		states: definition.states.map((s) => ({
			key: s.key,
			name: s.name,
			category: s.category,
			color: s.color,
			isDefault: s.isDefault
		})),
		views: definition.views.map((v) => ({ key: v.key, name: v.name, layout: v.layout })),
		pages: definition.pages.map((p) => ({ key: p.key, title: p.title })),
		modules: definition.modules.map((m) => ({ key: m.key, name: m.name, status: m.status })),
		labels: definition.labels.map((l) => ({ key: l.key, name: l.name, color: l.color })),
		excluded: [...TEMPLATE_EXCLUDED]
	}
}

function remapIds(value: unknown, map: ReadonlyMap<string, string>): unknown {
	if (typeof value === 'string') return map.get(value) ?? value
	if (Array.isArray(value)) return value.map((v) => remapIds(v, map))
	if (typeof value === 'object' && value !== null) {
		const out: Record<string, unknown> = {}
		for (const [k, v] of Object.entries(value)) out[k] = remapIds(v, map)
		return out
	}
	return value
}

export async function instantiateProjectTemplate(
	tx: Queryable,
	actor: ActorContext,
	templateId: string,
	input: ProjectTemplateInstantiateBody
): Promise<{ readonly data: ProjectTemplateInstantiateResultDto; readonly cursor: number }> {
	await requireWorkspaceTemplateWrite(tx, actor)
	const { getProjectTemplateRow } = await import('./repo-advanced')
	const template = await getProjectTemplateRow(tx, actor.workspaceId, templateId)
	if (!template) throw new HttpError(404, 'not_found', 'Project template not found')
	const existing = await getProjectByKey(tx, actor.workspaceId, input.key)
	if (existing) throw new HttpError(409, 'conflict', `Project key "${input.key}" already exists`)
	const definition = normalizeTemplateDefinition(template.definition)
	const defaults = defaultProjectFeatures({ existing: false })
	const features = normalizeProjectFeatures(
		Object.keys(definition.features).length > 0 ? definition.features : defaults,
		defaults
	)
	const lastPos = await getLastProjectPosition(tx, actor.workspaceId)
	const project = await insertProject(tx, {
		workspaceId: actor.workspaceId,
		key: input.key,
		name: input.name.trim(),
		description: input.description ?? template.description,
		visibility: 'workspace',
		position: generateKeyBetween(lastPos, null),
		createdBy: actor.userId,
		triageEnabled: features.intake,
		cycleEnabled: features.cycles,
		leadUserId: input.leadUserId ?? null,
		icon: input.icon ?? null,
		cover: input.cover ?? null,
		goal: template.description ?? '',
		features
	})
	const statesInput = definition.states.length > 0 ? definition.states : DEFAULT_STATES
	const statusKeys = generateNKeysBetween(null, null, statesInput.length)
	const projectStatuses = []
	const idMap = new Map<string, string>()
	for (let i = 0; i < statesInput.length; i++) {
		const st = statesInput[i]!
		const created = await insertStatusRow(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			name: st.name,
			category: st.category,
			color: st.color,
			position: statusKeys[i]!,
			isDefault: i === 0 ? statesInput.every((s) => !s.isDefault) || st.isDefault : st.isDefault
		})
		projectStatuses.push(created)
		if ('originalId' in st && st.originalId) idMap.set(st.originalId, created.id)
	}
	const defaultType = await ensureDefaultTaskTypeRow(tx, actor.workspaceId, project.id, actor.userId)

	const labels = []
	for (const label of definition.labels) {
		const ensured = await ensureLabelForImport(tx, actor, label.name)
		labels.push(ensured)
		if (label.originalId) idMap.set(label.originalId, ensured.id)
	}
	const modules = []
	let lastModulePos: string | null = null
	for (const mod of definition.modules) {
		const created = await insertProjectModuleRow(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			name: mod.name,
			description: mod.description,
			status: isModuleStatus(mod.status) ? mod.status : 'backlog',
			leadUserId: null,
			startDate: mod.startDate ?? null,
			endDate: mod.endDate ?? null,
			links: [],
			position: generateKeyBetween(lastModulePos, null),
			createdBy: actor.userId
		})
		lastModulePos = created.position
		modules.push(created)
	}
	const views = []
	let lastViewPos: string | null = null
	for (const view of definition.views) {
		const remappedFilters = remapIds(view.filters, idMap) as Record<string, unknown>
		let filterExpr = view.filterExpr === null ? null : remapIds(view.filterExpr, idMap)
		if (filterExpr !== null && !validateFilter(filterExpr).ok) filterExpr = null
		const created = await insertSavedViewRow(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			ownerUserId: actor.userId,
			name: view.name,
			layout: view.layout,
			filters: remappedFilters,
			filterExpr,
			displayOptions: view.displayOptions,
			sort: view.sort,
			isShared: true,
			position: generateKeyBetween(lastViewPos, null)
		})
		lastViewPos = created.position
		views.push(created)
	}
	const pageIds: string[] = []
	let latestCursor = 0
	const pageIdByKey = new Map<string, string>()
	for (const page of definition.pages) {
		const parentId = page.parentKey ? (pageIdByKey.get(page.parentKey) ?? null) : null
		const created = await createDocPage(tx, actor, { parentId, title: page.title })
		pageIdByKey.set(page.key, created.data.id)
		pageIds.push(created.data.id)
		latestCursor = Math.max(latestCursor, created.cursor)
		const linked = await linkProjectPage(tx, actor, project.id, { pageId: created.data.id })
		latestCursor = Math.max(latestCursor, linked.cursor)
	}

	const scope = [`project:${project.id}`]
	const changes: ChangeLogEntry[] = [
		{
			entityType: 'project',
			entityId: project.id,
			action: 'upsert',
			scope,
			payload: project as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		...projectStatuses.map(
			(s): ChangeLogEntry => ({
				entityType: 'project_status',
				entityId: s.id,
				action: 'upsert',
				scope,
				payload: s as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		),
		{
			entityType: 'project_task_type',
			entityId: defaultType.id,
			action: 'upsert',
			scope,
			payload: defaultType as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		...modules.map(
			(m): ChangeLogEntry => ({
				entityType: 'project_module',
				entityId: m.id,
				action: 'upsert',
				scope,
				payload: m as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		),
		...views.map(
			(v): ChangeLogEntry => ({
				entityType: 'saved_view',
				entityId: v.id,
				action: 'upsert',
				scope: [`project:${project.id}`, `user:${actor.userId}`],
				payload: v as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		)
	]
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project',
		aggregateId: project.id,
		eventType: TASKS_EVENTS.ProjectCreated,
		payload: {
			projectId: project.id,
			key: project.key,
			name: project.name,
			visibility: project.visibility,
			templateId,
			actorId: actor.principalId
		}
	})
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return {
		data: { project, projectStatuses, modules, views, pageIds, labels },
		cursor: Math.max(cursor, latestCursor)
	}
}

// ---------- Task templates ----------

interface TaskTemplateNode {
	readonly title: string
	readonly descriptionText: string
	readonly priority: number
	readonly typeId: string | null
	readonly propertyValues: Record<string, unknown>
	readonly subtasks: TaskTemplateNode[]
}

function normalizeTaskTemplateNode(raw: unknown, depth = 0): TaskTemplateNode {
	if (depth > 6) throw new HttpError(422, 'validation_failed', 'Task template subtasks are too deep')
	const rec = asRecord(raw)
	const title = typeof rec['title'] === 'string' ? rec['title'].trim().slice(0, 500) : ''
	if (!title) throw new HttpError(422, 'validation_failed', 'Task template title is required')
	const priorityRaw = rec['priority']
	const priority =
		typeof priorityRaw === 'number' && Number.isInteger(priorityRaw) && priorityRaw >= 0 && priorityRaw <= 4
			? priorityRaw
			: 0
	const typeId = typeof rec['typeId'] === 'string' && rec['typeId'] ? rec['typeId'] : null
	const propertyValues =
		typeof rec['propertyValues'] === 'object' &&
		rec['propertyValues'] !== null &&
		!Array.isArray(rec['propertyValues'])
			? (rec['propertyValues'] as Record<string, unknown>)
			: {}
	const subtasksRaw = asArray(rec['subtasks']).slice(0, 50)
	const subtasks = subtasksRaw.map((s) => normalizeTaskTemplateNode(s, depth + 1))
	if (subtasks.length > 50)
		throw new HttpError(422, 'validation_failed', 'Task template has too many subtasks')
	return {
		title,
		descriptionText: typeof rec['descriptionText'] === 'string' ? rec['descriptionText'] : '',
		priority,
		typeId,
		propertyValues,
		subtasks
	}
}

async function captureTaskNode(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	depth = 0,
	budget = { count: 0 }
): Promise<TaskTemplateNode> {
	if (depth > 6) throw new HttpError(422, 'validation_failed', 'Task hierarchy is too deep for a template')
	budget.count += 1
	if (budget.count > 50) throw new HttpError(422, 'validation_failed', 'Task template exceeds 50 tasks')
	const task = await getTaskById(tx, workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Source task not found')
	const children = await listTasksFiltered(tx, {
		workspaceId,
		visibleProjectIds: [task.projectId],
		parentId: task.id,
		limit: 50
	})
	const subtasks: TaskTemplateNode[] = []
	for (const child of children.items) {
		subtasks.push(await captureTaskNode(tx, workspaceId, child.id, depth + 1, budget))
	}
	return {
		title: task.title,
		descriptionText: task.descriptionText,
		priority: task.priority,
		typeId: task.typeId ?? null,
		propertyValues: { ...(task.propertyValues ?? {}) },
		subtasks
	}
}

export async function listTaskTemplates(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<TaskTemplateDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listTaskTemplateRows(tx, actor.workspaceId, [projectId])
}

export async function createTaskTemplate(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateTaskTemplateBody
): Promise<TaskTemplateDto> {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	let definition: Record<string, unknown>
	if (input.sourceTaskId) {
		const source = await getTaskById(tx, actor.workspaceId, input.sourceTaskId)
		if (!source || source.projectId !== project.id) {
			throw new HttpError(422, 'validation_failed', 'Source task must belong to this project')
		}
		definition = (await captureTaskNode(tx, actor.workspaceId, source.id)) as unknown as Record<
			string,
			unknown
		>
	} else {
		const node = normalizeTaskTemplateNode(input.definition ?? {})
		definition = node as unknown as Record<string, unknown>
	}
	return insertTaskTemplateRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		description: input.description ?? '',
		definition,
		createdBy: actor.userId
	})
}

export async function updateTaskTemplate(
	tx: Queryable,
	actor: ActorContext,
	templateId: string,
	input: UpdateTaskTemplateBody
): Promise<TaskTemplateDto> {
	const current = await getTaskTemplateRow(tx, actor.workspaceId, templateId)
	if (!current) throw new HttpError(404, 'not_found', 'Task template not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	if (current.version !== input.version) {
		throwStaleVersion(
			'Task template',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const definition =
		input.definition === undefined
			? current.definition
			: (normalizeTaskTemplateNode(input.definition) as unknown as Record<string, unknown>)
	const archivedAt =
		input.archived === undefined
			? current.archivedAt
			: input.archived
				? (current.archivedAt ?? new Date().toISOString())
				: null
	const updated = await updateTaskTemplateRow(tx, {
		workspaceId: actor.workspaceId,
		templateId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		definition,
		archivedAt
	})
	if (!updated) {
		throwStaleVersion(
			'Task template',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	return updated
}

async function adaptTaskNodeForProject(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	node: TaskTemplateNode
): Promise<TaskTemplateNode> {
	const types = await listProjectTaskTypeRows(tx, workspaceId, [projectId], true)
	const properties = await listProjectPropertyRows(tx, workspaceId, [projectId], true)
	const type = node.typeId ? types.find((t) => t.id === node.typeId && t.archivedAt === null) : null
	const propertyIds = new Set(properties.map((p) => p.id))
	const propertyValues: Record<string, unknown> = {}
	if (type) {
		for (const [propertyId, value] of Object.entries(node.propertyValues)) {
			if (type.propertyIds.includes(propertyId) && propertyIds.has(propertyId)) {
				propertyValues[propertyId] = value
			}
		}
	}
	const subtasks: TaskTemplateNode[] = []
	for (const child of node.subtasks) {
		subtasks.push(await adaptTaskNodeForProject(tx, workspaceId, projectId, child))
	}
	return {
		title: node.title,
		descriptionText: node.descriptionText,
		priority: node.priority,
		typeId: type?.id ?? null,
		propertyValues,
		subtasks
	}
}

export async function previewTaskTemplateInstantiate(
	tx: Queryable,
	actor: ActorContext,
	templateId: string,
	input: InstantiateTaskTemplateBody
): Promise<TaskTemplatePreviewDto> {
	const template = await getTaskTemplateRow(tx, actor.workspaceId, templateId)
	if (!template) throw new HttpError(404, 'not_found', 'Task template not found')
	const projectId = input.projectId ?? template.projectId
	await requireProjectRead(tx, actor, projectId)
	const base = normalizeTaskTemplateNode(template.definition)
	const adapted = await adaptTaskNodeForProject(tx, actor.workspaceId, projectId, base)
	const withOverride = (node: TaskTemplateNode, isRoot: boolean): TaskTemplateNode => ({
		...node,
		title: isRoot && input.title ? input.title.trim() : node.title,
		subtasks: node.subtasks.map((s) => withOverride(s, false))
	})
	const root = withOverride(adapted, true)
	return {
		templateId,
		projectId,
		tasks: [
			{
				title: root.title,
				descriptionText: root.descriptionText,
				priority: root.priority,
				typeId: root.typeId,
				propertyValues: root.propertyValues,
				subtasks: root.subtasks as unknown as Record<string, unknown>[]
			}
		]
	}
}

async function instantiateNode(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	node: TaskTemplateNode,
	parentId: string | null,
	rootTitle?: string | undefined,
	source: 'manual' | 'import' | 'worker' = 'manual'
): Promise<{ readonly tasks: import('@huriro/contracts').TaskDto[]; readonly cursor: number }> {
	const created = await createTask(
		tx,
		actor,
		{
			projectId,
			parentId,
			title: rootTitle ?? node.title,
			descriptionText: node.descriptionText,
			priority: node.priority,
			...(node.typeId ? { typeId: node.typeId } : {}),
			...(Object.keys(node.propertyValues).length > 0 ? { propertyValues: node.propertyValues } : {})
		},
		{ source }
	)
	const tasks = [created.data]
	let cursor = created.cursor
	for (const child of node.subtasks) {
		const sub = await instantiateNode(tx, actor, projectId, child, created.data.id, undefined, source)
		tasks.push(...sub.tasks)
		cursor = Math.max(cursor, sub.cursor)
	}
	return { tasks, cursor }
}

export async function instantiateTaskTemplate(
	tx: Queryable,
	actor: ActorContext,
	templateId: string,
	input: InstantiateTaskTemplateBody
): Promise<{ readonly data: TaskTemplateInstantiateResultDto; readonly cursor: number }> {
	const template = await getTaskTemplateRow(tx, actor.workspaceId, templateId)
	if (!template) throw new HttpError(404, 'not_found', 'Task template not found')
	if (template.archivedAt !== null) throw new HttpError(422, 'validation_failed', 'Task template is archived')
	const projectId = input.projectId ?? template.projectId
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)
	if (input.parentId) {
		const parent = await getTaskById(tx, actor.workspaceId, input.parentId)
		if (!parent || parent.projectId !== project.id) {
			throw new HttpError(422, 'validation_failed', 'Parent task must belong to the target project')
		}
	}
	const base = normalizeTaskTemplateNode(template.definition)
	const adapted = await adaptTaskNodeForProject(tx, actor.workspaceId, projectId, base)
	const result = await instantiateNode(tx, actor, projectId, adapted, input.parentId ?? null, input.title)
	return { data: { tasks: result.tasks }, cursor: result.cursor }
}

// ---------- Recurrences ----------

function recurrenceRuleFromDto(rule: RecurrenceRuleDto): RecurrenceRule {
	try {
		return normalizeRecurrenceRule(rule)
	} catch (error) {
		throw new HttpError(
			422,
			'validation_failed',
			error instanceof Error ? error.message : 'Invalid recurrence rule'
		)
	}
}

function toRecurrenceRuleDto(rule: RecurrenceRule): RecurrenceRuleDto {
	return {
		frequency: rule.frequency,
		interval: rule.interval,
		time: rule.time,
		...(rule.weekdays ? { weekdays: [...rule.weekdays] } : {}),
		...(rule.dayOfMonth !== undefined ? { dayOfMonth: rule.dayOfMonth } : {})
	}
}

function computeNextOccurrence(
	rule: RecurrenceRule,
	timezone: string,
	anchorDate: string,
	afterMs?: number,
	endsAtMs?: number | null
): number | null {
	// AnchorDate is the local date; subtract two days so the anchor local date at
	// the rule wall time is always considered even across extreme UTC offsets.
	const baseAfter = afterMs ?? Date.parse(`${anchorDate}T00:00:00.000Z`) - 2 * 86_400_000
	return nextRecurrenceOccurrence({
		rule,
		timeZone: timezone,
		anchorYmd: anchorDate,
		afterMs: baseAfter,
		endsAtMs: endsAtMs ?? null
	})
}

export async function listTaskRecurrences(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<TaskRecurrenceDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listTaskRecurrenceRows(tx, actor.workspaceId, [projectId])
}

export async function createTaskRecurrence(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateTaskRecurrenceBody
): Promise<TaskRecurrenceDto> {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	if (!isValidIanaTimezone(input.timezone))
		throw new HttpError(422, 'validation_failed', 'Invalid IANA timezone')
	if (!isValidIsoCalendarDate(input.anchorDate))
		throw new HttpError(422, 'validation_failed', 'Invalid anchorDate')
	const rule = recurrenceRuleFromDto(input.rule)
	if (input.templateId) {
		const template = await getTaskTemplateRow(tx, actor.workspaceId, input.templateId)
		if (!template || template.projectId !== projectId || template.archivedAt !== null) {
			throw new HttpError(
				422,
				'validation_failed',
				'Recurrence template must be an active template in this project'
			)
		}
	}
	const definition = input.templateId
		? {}
		: (normalizeTaskTemplateNode(input.definition ?? {}) as unknown as Record<string, unknown>)
	const endsAtMs = input.endsAt ? Date.parse(input.endsAt) : null
	if (input.endsAt && !Number.isFinite(endsAtMs)) {
		throw new HttpError(422, 'validation_failed', 'Invalid endsAt timestamp')
	}
	const nextMs = computeNextOccurrence(rule, input.timezone, input.anchorDate, undefined, endsAtMs)
	const nextIso = nextMs !== null ? new Date(nextMs).toISOString() : null
	return insertTaskRecurrenceRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		templateId: input.templateId ?? null,
		definition,
		rule: toRecurrenceRuleDto(rule),
		timezone: input.timezone,
		anchorDate: input.anchorDate,
		startsAt: nextIso ?? new Date(`${input.anchorDate}T00:00:00.000Z`).toISOString(),
		endsAt: input.endsAt ? new Date(input.endsAt).toISOString() : null,
		enabled: input.enabled !== false,
		catchUp: input.catchUp ?? 'latest',
		nextOccurrenceAt: nextIso,
		createdBy: actor.userId
	})
}

export async function updateTaskRecurrence(
	tx: Queryable,
	actor: ActorContext,
	recurrenceId: string,
	input: UpdateTaskRecurrenceBody
): Promise<TaskRecurrenceDto> {
	const current = await getTaskRecurrenceRow(tx, actor.workspaceId, recurrenceId)
	if (!current) throw new HttpError(404, 'not_found', 'Recurrence not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	if (current.version !== input.version) {
		throwStaleVersion(
			'Recurrence',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const timezone = input.timezone ?? current.timezone
	if (!isValidIanaTimezone(timezone)) throw new HttpError(422, 'validation_failed', 'Invalid IANA timezone')
	const anchorDate = input.anchorDate ?? current.anchorDate
	if (!isValidIsoCalendarDate(anchorDate)) throw new HttpError(422, 'validation_failed', 'Invalid anchorDate')
	const rule = input.rule ? recurrenceRuleFromDto(input.rule) : recurrenceRuleFromDto(current.rule)
	const templateId = input.templateId === undefined ? current.templateId : input.templateId
	if (templateId) {
		const template = await getTaskTemplateRow(tx, actor.workspaceId, templateId)
		if (!template || template.projectId !== current.projectId || template.archivedAt !== null) {
			throw new HttpError(422, 'validation_failed', 'Recurrence template must be active in this project')
		}
	}
	const definition =
		input.definition === undefined
			? current.definition
			: (normalizeTaskTemplateNode(input.definition) as unknown as Record<string, unknown>)
	const endsAt = input.endsAt === undefined ? current.endsAt : input.endsAt
	const endsAtMs = endsAt ? Date.parse(endsAt) : null
	const scheduleChanged =
		input.rule !== undefined ||
		input.timezone !== undefined ||
		input.anchorDate !== undefined ||
		input.endsAt !== undefined ||
		(input.enabled === true && !current.enabled)
	let nextOccurrenceAt = current.nextOccurrenceAt
	if (scheduleChanged) {
		// Editing future: future occurrences use the new rule; already generated
		// tasks remain untouched and are never regenerated.
		const afterMs = Date.now()
		const nextMs = computeNextOccurrence(rule, timezone, anchorDate, afterMs, endsAtMs)
		nextOccurrenceAt = nextMs !== null ? new Date(nextMs).toISOString() : null
	}
	const updated = await updateTaskRecurrenceRow(tx, {
		workspaceId: actor.workspaceId,
		recurrenceId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		templateId,
		definition,
		rule: toRecurrenceRuleDto(rule),
		timezone,
		anchorDate,
		endsAt,
		enabled: input.enabled ?? current.enabled,
		catchUp: input.catchUp ?? current.catchUp,
		nextOccurrenceAt,
		lastGeneratedAt: current.lastGeneratedAt
	})
	if (!updated) {
		throwStaleVersion(
			'Recurrence',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	return updated
}

export async function listTaskRecurrenceExceptions(
	tx: Queryable,
	actor: ActorContext,
	recurrenceId: string
): Promise<TaskRecurrenceExceptionDto[]> {
	const recurrence = await getTaskRecurrenceRow(tx, actor.workspaceId, recurrenceId)
	if (!recurrence) throw new HttpError(404, 'not_found', 'Recurrence not found')
	await requireProjectRead(tx, actor, recurrence.projectId)
	return listRecurrenceExceptions(tx, actor.workspaceId, recurrenceId)
}

export async function createTaskRecurrenceException(
	tx: Queryable,
	actor: ActorContext,
	recurrenceId: string,
	input: CreateTaskRecurrenceExceptionBody
): Promise<TaskRecurrenceExceptionDto> {
	const recurrence = await getTaskRecurrenceRow(tx, actor.workspaceId, recurrenceId)
	if (!recurrence) throw new HttpError(404, 'not_found', 'Recurrence not found')
	const project = await getProjectById(tx, actor.workspaceId, recurrence.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	const occurrenceMs = Date.parse(input.occurrenceAt)
	if (!Number.isFinite(occurrenceMs)) throw new HttpError(422, 'validation_failed', 'Invalid occurrenceAt')
	let rescheduleTo: string | null = null
	if (input.action === 'reschedule') {
		if (!input.rescheduleTo || !Number.isFinite(Date.parse(input.rescheduleTo))) {
			throw new HttpError(422, 'validation_failed', 'rescheduleTo is required for reschedule exceptions')
		}
		rescheduleTo = new Date(input.rescheduleTo).toISOString()
	}
	return upsertRecurrenceExceptionRow(tx, {
		workspaceId: actor.workspaceId,
		projectId: recurrence.projectId,
		recurrenceId,
		occurrenceAt: new Date(occurrenceMs).toISOString(),
		action: input.action,
		rescheduleTo,
		createdBy: actor.userId
	})
}

export async function deleteTaskRecurrenceException(
	tx: Queryable,
	actor: ActorContext,
	recurrenceId: string,
	occurrenceAt: string
): Promise<void> {
	const recurrence = await getTaskRecurrenceRow(tx, actor.workspaceId, recurrenceId)
	if (!recurrence) throw new HttpError(404, 'not_found', 'Recurrence not found')
	const project = await getProjectById(tx, actor.workspaceId, recurrence.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	const ok = await deleteRecurrenceExceptionRow(tx, actor.workspaceId, recurrenceId, occurrenceAt)
	if (!ok) throw new HttpError(404, 'not_found', 'Recurrence exception not found')
}

export async function listTaskRecurrenceOccurrences(
	tx: Queryable,
	actor: ActorContext,
	recurrenceId: string
): Promise<TaskRecurrenceOccurrenceDto[]> {
	const recurrence = await getTaskRecurrenceRow(tx, actor.workspaceId, recurrenceId)
	if (!recurrence) throw new HttpError(404, 'not_found', 'Recurrence not found')
	await requireProjectRead(tx, actor, recurrence.projectId)
	return listRecurrenceOccurrences(tx, actor.workspaceId, recurrenceId)
}

async function resolveRecurrenceActor(
	tx: Queryable,
	workspaceId: string,
	recurrence: TaskRecurrenceDto
): Promise<ActorContext> {
	const project = await getProjectById(tx, workspaceId, recurrence.projectId)
	const candidateUserIds = [recurrence.createdBy, project?.createdBy, project?.leadUserId].filter(
		(id): id is string => typeof id === 'string' && id.length > 0
	)
	for (const userId of candidateUserIds) {
		const actor = await resolveActor(tx, { workspaceId, userId })
		if (actor.membership === 'active') return actor
	}
	throw new HttpError(422, 'validation_failed', 'Recurrence has no active owner to generate tasks as')
}

async function processRecurrence(
	tx: Queryable,
	workspaceId: string,
	recurrenceId: string,
	nowMs: number
): Promise<TaskRecurrenceRunResultDto> {
	await lockTaskRecurrenceRow(tx, workspaceId, recurrenceId)
	const recurrence = await getTaskRecurrenceRow(tx, workspaceId, recurrenceId)
	if (!recurrence) throw new HttpError(404, 'not_found', 'Recurrence not found')
	const rule = recurrenceRuleFromDto(recurrence.rule)
	const endsAtMs = recurrence.endsAt ? Date.parse(recurrence.endsAt) : null
	const exceptions = await listRecurrenceExceptions(tx, workspaceId, recurrenceId)
	const plan = planRecurrenceSweep({
		rule,
		timeZone: recurrence.timezone,
		anchorYmd: recurrence.anchorDate,
		nextOccurrenceAt: recurrence.nextOccurrenceAt,
		nowMs,
		enabled: recurrence.enabled,
		catchUp: recurrence.catchUp,
		endsAtMs,
		exceptions
	})
	let generated = 0
	let skipped = 0
	let actor: ActorContext | null = null
	for (const instant of plan.skippedAt) {
		await ensureRecurrenceSkippedOccurrence(tx, {
			workspaceId,
			projectId: recurrence.projectId,
			recurrenceId,
			occurrenceAt: new Date(instant).toISOString()
		})
		skipped += 1
	}
	for (const instant of plan.generateAt) {
		const occurrenceAt = new Date(instant).toISOString()
		const inserted = await insertRecurrenceOccurrenceIfAbsent(tx, {
			workspaceId,
			projectId: recurrence.projectId,
			recurrenceId,
			occurrenceAt
		})
		if (!inserted) {
			skipped += 1
			continue
		}
		actor = actor ?? (await resolveRecurrenceActor(tx, workspaceId, recurrence))
		const rawDefinition = recurrence.templateId
			? ((await getTaskTemplateRow(tx, workspaceId, recurrence.templateId))?.definition ?? {})
			: recurrence.definition
		const node = normalizeTaskTemplateNode(rawDefinition)
		const adapted = await adaptTaskNodeForProject(tx, workspaceId, recurrence.projectId, node)
		const created = await instantiateNode(tx, actor, recurrence.projectId, adapted, null, undefined, 'worker')
		if (created.tasks[0]) {
			await setOccurrenceTaskId(tx, workspaceId, inserted.id, created.tasks[0].id)
		}
		generated += 1
	}
	const scheduleChanged =
		plan.nextOccurrenceAt !== recurrence.nextOccurrenceAt || generated > 0 || skipped > 0
	if (scheduleChanged) {
		await updateRecurrenceScheduleRow(tx, {
			workspaceId,
			recurrenceId,
			expectedVersion: recurrence.version,
			nextOccurrenceAt: plan.nextOccurrenceAt,
			lastGeneratedAt:
				generated > 0 || skipped > 0 ? new Date(nowMs).toISOString() : recurrence.lastGeneratedAt
		})
	}
	return { recurrenceId, generated, skipped, nextOccurrenceAt: plan.nextOccurrenceAt }
}

export async function runTaskRecurrenceNow(
	tx: Queryable,
	actor: ActorContext,
	recurrenceId: string
): Promise<TaskRecurrenceRunResultDto> {
	const recurrence = await getTaskRecurrenceRow(tx, actor.workspaceId, recurrenceId)
	if (!recurrence) throw new HttpError(404, 'not_found', 'Recurrence not found')
	const project = await getProjectById(tx, actor.workspaceId, recurrence.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	return processRecurrence(tx, actor.workspaceId, recurrenceId, Date.now())
}

/** Worker sweep: idempotent generation across due recurrences. */
export async function runTaskRecurrenceOnce(
	app: Sql,
	now: Date = new Date()
): Promise<{ readonly due: number; readonly generated: number; readonly skipped: number }> {
	const refs = await withSystem(app, (tx) => listDueRecurrenceRefs(tx, now.toISOString(), 200))
	let generated = 0
	let skipped = 0
	for (const ref of refs) {
		try {
			const result = await withWorkspace(app, { workspaceId: ref.workspaceId }, (tx) =>
				processRecurrence(tx, ref.workspaceId, ref.recurrenceId, now.getTime())
			)
			generated += result.generated
			skipped += result.skipped
		} catch (error) {
			log.warn({ err: error, recurrenceId: ref.recurrenceId }, 'task recurrence generation failed')
		}
	}
	return { due: refs.length, generated, skipped }
}
