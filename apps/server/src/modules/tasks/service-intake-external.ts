/**
 * T4.5 External intake forms and SLA targets.
 *
 * Public form tokens are capability links resolved through SECURITY DEFINER
 * functions (no workspace context needed); every submission still runs inside
 * withWorkspace as the form owner and creates a pending triage task with a
 * stable receipt. SLA due/breach math uses pure business-hours rules with
 * pause intervals excluded (snoozing pauses the clock).
 */
import { randomBytes } from 'node:crypto'
import type {
	CreateIntakeFormBody,
	CreateIntakeSlaPolicyBody,
	IntakeFormDto,
	IntakeSlaPolicyDto,
	IntakeSlaStatusDto,
	PublicIntakeFormDto,
	PublicIntakeReceiptDto,
	PublicSubmitIntakeBody,
	PublicSubmitIntakeResponse,
	UpdateIntakeFormBody,
	UpdateIntakeSlaPolicyBody
} from '@huriro/contracts'
import { type Queryable, type Sql, uuid7, withSystem, withWorkspace } from '@huriro/db'
import {
	type ActorContext,
	evaluateIntakeSla,
	normalizeIntakeConfig,
	normalizeWorkingHours,
	validateIntakeFormSubmission,
	validateWorkingHours
} from '@huriro/domain'
import { appendChange } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveActor, resolveResourceAcl } from '../tenancy'
import { authorizeProject } from './policy'
import { getProjectById, getStatusById, getTaskById } from './repo'
import {
	countIntakeSubmissions,
	endIntakePausesRow,
	getIntakeFormRow,
	getIntakeRequestSlaRow,
	getIntakeSlaPolicyRow,
	getSubmissionByKey,
	incrementIntakeFormCount,
	insertIntakeFormRow,
	insertIntakeRequestSlaRow,
	insertIntakeSlaPolicyRow,
	insertIntakeSubmissionRow,
	listIntakeFormRows,
	listIntakePausesForTasks,
	listIntakeSlaPolicyRows,
	listIntakeSlaRowsForTasks,
	listProjectIntakeSlaTasks,
	markIntakeFirstResponseRow,
	markIntakeResolvedRow,
	resolvePublicIntakeFormRow,
	resolvePublicIntakeReceiptRow,
	startIntakePauseRow,
	updateIntakeFormRow,
	updateIntakeSlaPolicyRow
} from './repo-advanced'
import { createTask, requireProjectRead, throwStaleVersion } from './service'

function newToken(prefix: string): string {
	return `${prefix}_${randomBytes(18).toString('base64url')}`
}

async function requireIntakeManage(tx: Queryable, actor: ActorContext, projectId: string) {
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

function normalizeFormFields(raw: unknown): IntakeFormDto['fields'] {
	if (!Array.isArray(raw) || raw.length === 0) {
		throw new HttpError(422, 'validation_failed', 'Intake form requires at least one field')
	}
	if (raw.length > 50) throw new HttpError(422, 'validation_failed', 'Intake form has too many fields')
	const seen = new Set<string>()
	return raw.map((item) => {
		const rec = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {}
		const id = typeof rec['id'] === 'string' ? rec['id'].trim() : ''
		const label = typeof rec['label'] === 'string' ? rec['label'].trim() : ''
		const type = rec['type']
		if (!id || !label) throw new HttpError(422, 'validation_failed', 'Field id and label are required')
		if (seen.has(id)) throw new HttpError(422, 'validation_failed', `Duplicate field id "${id}"`)
		seen.add(id)
		if (!['text', 'textarea', 'email', 'select'].includes(String(type))) {
			throw new HttpError(422, 'validation_failed', `Unsupported field type for "${id}"`)
		}
		const options = Array.isArray(rec['options'])
			? rec['options'].filter((o): o is string => typeof o === 'string').map((o) => o.slice(0, 120))
			: undefined
		if (type === 'select' && (!options || options.length === 0)) {
			throw new HttpError(422, 'validation_failed', `Select field "${id}" requires options`)
		}
		return {
			id: id.slice(0, 64),
			label: label.slice(0, 160),
			type: type as IntakeFormDto['fields'][number]['type'],
			...(rec['required'] === true ? { required: true } : {}),
			...(options ? { options: [...new Set(options)] } : {}),
			...(typeof rec['maxLength'] === 'number' && rec['maxLength'] > 0
				? { maxLength: Math.min(20_000, Math.floor(rec['maxLength'])) }
				: {})
		}
	})
}

function formFieldsFromJson(raw: unknown): IntakeFormDto['fields'] {
	try {
		return normalizeFormFields(raw)
	} catch {
		return []
	}
}

async function validateFormReferences(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: {
		readonly defaultStatusId?: string | null | undefined
		readonly defaultAssigneeId?: string | null | undefined
		readonly defaultLabelIds?: readonly string[] | undefined
		readonly reviewerUserIds?: readonly string[] | undefined
		readonly slaPolicyId?: string | null | undefined
		readonly mailboxInboxId?: string | null | undefined
	}
): Promise<void> {
	if (input.defaultStatusId) {
		const status = await getStatusById(tx, actor.workspaceId, input.defaultStatusId)
		if (!status || status.projectId !== projectId) {
			throw new HttpError(422, 'validation_failed', 'Default status must belong to this project')
		}
	}
	const userIds = [
		...(input.defaultAssigneeId ? [input.defaultAssigneeId] : []),
		...(input.reviewerUserIds ?? [])
	]
	for (const userId of userIds) {
		const [row] = await tx<{ ok: boolean }[]>`
			SELECT EXISTS (
				SELECT 1 FROM memberships
				WHERE workspace_id = ${actor.workspaceId} AND user_id = ${userId} AND status = 'active'
			) AS ok
		`
		if (!row?.ok)
			throw new HttpError(422, 'validation_failed', 'Intake form users must be active workspace members')
	}
	for (const labelId of input.defaultLabelIds ?? []) {
		const [row] = await tx<{ ok: boolean }[]>`
			SELECT EXISTS (
				SELECT 1 FROM labels WHERE workspace_id = ${actor.workspaceId} AND id = ${labelId}
			) AS ok
		`
		if (!row?.ok) throw new HttpError(422, 'validation_failed', `Unknown label ${labelId}`)
	}
	if (input.slaPolicyId) {
		const policy = await getIntakeSlaPolicyRow(tx, actor.workspaceId, input.slaPolicyId)
		if (!policy || (policy.projectId !== null && policy.projectId !== projectId)) {
			throw new HttpError(422, 'validation_failed', 'SLA policy must belong to this workspace or project')
		}
	}
	if (input.mailboxInboxId) {
		const [row] = await tx<{ ok: boolean }[]>`
			SELECT EXISTS (
				SELECT 1 FROM mail_inboxes WHERE workspace_id = ${actor.workspaceId} AND id = ${input.mailboxInboxId}
			) AS ok
		`
		if (!row?.ok) throw new HttpError(422, 'validation_failed', 'Mailbox does not belong to this workspace')
	}
}

// ---------- SLA policies ----------

export async function listIntakeSlaPolicies(
	tx: Queryable,
	actor: ActorContext,
	projectId?: string
): Promise<IntakeSlaPolicyDto[]> {
	if (projectId) await requireProjectRead(tx, actor, projectId)
	else if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
	return listIntakeSlaPolicyRows(tx, actor.workspaceId, projectId ?? null)
}

export async function createIntakeSlaPolicy(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateIntakeSlaPolicyBody
): Promise<IntakeSlaPolicyDto> {
	await requireIntakeManage(tx, actor, projectId)
	if (input.firstResponseMinutes > input.resolutionMinutes) {
		throw new HttpError(422, 'validation_failed', 'First response target cannot exceed resolution target')
	}
	const rawHours = { ...input.businessHours, enabled: input.businessHours['enabled'] !== false }
	const validation = validateWorkingHours(rawHours, 'UTC')
	if (!validation.ok) {
		throw new HttpError(422, 'validation_failed', 'Invalid business hours', undefined, {
			errors: validation.errors
		})
	}
	if (!validation.normalized.enabled) {
		throw new HttpError(422, 'validation_failed', 'SLA business hours must be enabled')
	}
	const normalizedHours = normalizeWorkingHours(rawHours, 'UTC') as unknown as Record<string, unknown>
	if (input.escalationUserId) {
		const [row] = await tx<{ ok: boolean }[]>`
			SELECT EXISTS (
				SELECT 1 FROM memberships
				WHERE workspace_id = ${actor.workspaceId} AND user_id = ${input.escalationUserId} AND status = 'active'
			) AS ok
		`
		if (!row?.ok) throw new HttpError(422, 'validation_failed', 'Escalation user must be an active member')
	}
	return insertIntakeSlaPolicyRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		businessHours: normalizedHours,
		firstResponseMinutes: input.firstResponseMinutes,
		resolutionMinutes: input.resolutionMinutes,
		pauseOnSnooze: input.pauseOnSnooze !== false,
		escalationUserId: input.escalationUserId ?? null,
		enabled: input.enabled !== false,
		createdBy: actor.userId
	})
}

export async function updateIntakeSlaPolicy(
	tx: Queryable,
	actor: ActorContext,
	policyId: string,
	input: UpdateIntakeSlaPolicyBody
): Promise<IntakeSlaPolicyDto> {
	const current = await getIntakeSlaPolicyRow(tx, actor.workspaceId, policyId)
	if (!current) throw new HttpError(404, 'not_found', 'SLA policy not found')
	if (current.projectId) await requireIntakeManage(tx, actor, current.projectId)
	else if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
	if (current.version !== input.version) {
		throwStaleVersion(
			'SLA policy',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const firstResponseMinutes = input.firstResponseMinutes ?? current.firstResponseMinutes
	const resolutionMinutes = input.resolutionMinutes ?? current.resolutionMinutes
	if (firstResponseMinutes > resolutionMinutes) {
		throw new HttpError(422, 'validation_failed', 'First response target cannot exceed resolution target')
	}
	let businessHours = current.businessHours
	if (input.businessHours !== undefined) {
		const rawHours = { ...input.businessHours, enabled: input.businessHours['enabled'] !== false }
		const validation = validateWorkingHours(rawHours, 'UTC')
		if (!validation.ok) {
			throw new HttpError(422, 'validation_failed', 'Invalid business hours', undefined, {
				errors: validation.errors
			})
		}
		businessHours = normalizeWorkingHours(rawHours, 'UTC') as unknown as Record<string, unknown>
	}
	if (input.escalationUserId) {
		const [row] = await tx<{ ok: boolean }[]>`
			SELECT EXISTS (
				SELECT 1 FROM memberships
				WHERE workspace_id = ${actor.workspaceId} AND user_id = ${input.escalationUserId} AND status = 'active'
			) AS ok
		`
		if (!row?.ok) throw new HttpError(422, 'validation_failed', 'Escalation user must be an active member')
	}
	const updated = await updateIntakeSlaPolicyRow(tx, {
		workspaceId: actor.workspaceId,
		policyId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		businessHours,
		firstResponseMinutes,
		resolutionMinutes,
		pauseOnSnooze: input.pauseOnSnooze ?? current.pauseOnSnooze,
		escalationUserId:
			input.escalationUserId === undefined ? current.escalationUserId : input.escalationUserId,
		enabled: input.enabled ?? current.enabled
	})
	if (!updated) {
		throwStaleVersion(
			'SLA policy',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	return updated
}

// ---------- Intake forms ----------

export async function listIntakeForms(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<IntakeFormDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listIntakeFormRows(tx, actor.workspaceId, projectId)
}

export async function createIntakeForm(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateIntakeFormBody
): Promise<{ readonly data: IntakeFormDto; readonly cursor: number }> {
	const project = await requireIntakeManage(tx, actor, projectId)
	if (!project.triageEnabled || !project.features.intake) {
		throw new HttpError(422, 'validation_failed', 'Enable project intake before creating external forms')
	}
	const fields = normalizeFormFields(input.fields)
	await validateFormReferences(tx, actor, projectId, input)
	if (input.expiresAt !== undefined && input.expiresAt !== null) {
		if (!Number.isFinite(Date.parse(input.expiresAt))) {
			throw new HttpError(422, 'validation_failed', 'expiresAt must be an ISO timestamp')
		}
	}
	const created = await insertIntakeFormRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		description: input.description ?? '',
		fields: fields as unknown as Record<string, unknown>[],
		token: newToken('hif'),
		enabled: input.enabled !== false,
		expiresAt: input.expiresAt ?? null,
		submissionLimit: input.submissionLimit ?? null,
		defaultStatusId: input.defaultStatusId ?? null,
		defaultAssigneeId: input.defaultAssigneeId ?? null,
		defaultLabelIds: [...new Set(input.defaultLabelIds ?? [])],
		reviewerUserIds: [...new Set(input.reviewerUserIds ?? [])],
		slaPolicyId: input.slaPolicyId ?? null,
		mailboxInboxId: input.mailboxInboxId ?? null,
		createdBy: actor.userId
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'intake_form',
		entityId: created.id,
		action: 'upsert',
		scope: [`project:${projectId}`],
		payload: created as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: created, cursor }
}

export async function updateIntakeForm(
	tx: Queryable,
	actor: ActorContext,
	formId: string,
	input: UpdateIntakeFormBody
): Promise<{ readonly data: IntakeFormDto; readonly cursor: number }> {
	const current = await getIntakeFormRow(tx, actor.workspaceId, formId)
	if (!current) throw new HttpError(404, 'not_found', 'Intake form not found')
	const project = await requireIntakeManage(tx, actor, current.projectId)
	if (current.version !== input.version) {
		throwStaleVersion(
			'Intake form',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const fields = input.fields === undefined ? current.fields : normalizeFormFields(input.fields)
	await validateFormReferences(tx, actor, current.projectId, {
		defaultStatusId: input.defaultStatusId === undefined ? current.defaultStatusId : input.defaultStatusId,
		defaultAssigneeId:
			input.defaultAssigneeId === undefined ? current.defaultAssigneeId : input.defaultAssigneeId,
		defaultLabelIds: input.defaultLabelIds ?? current.defaultLabelIds,
		reviewerUserIds: input.reviewerUserIds ?? current.reviewerUserIds,
		slaPolicyId: input.slaPolicyId === undefined ? current.slaPolicyId : input.slaPolicyId,
		mailboxInboxId: input.mailboxInboxId === undefined ? current.mailboxInboxId : input.mailboxInboxId
	})
	if (
		input.expiresAt !== undefined &&
		input.expiresAt !== null &&
		!Number.isFinite(Date.parse(input.expiresAt))
	) {
		throw new HttpError(422, 'validation_failed', 'expiresAt must be an ISO timestamp')
	}
	const revokedAt =
		input.revoked === undefined
			? current.revokedAt
			: input.revoked
				? (current.revokedAt ?? new Date().toISOString())
				: null
	const updated = await updateIntakeFormRow(tx, {
		workspaceId: actor.workspaceId,
		formId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		fields: fields as unknown as Record<string, unknown>[],
		enabled: input.enabled ?? current.enabled,
		expiresAt: input.expiresAt === undefined ? current.expiresAt : input.expiresAt,
		revokedAt,
		submissionLimit: input.submissionLimit === undefined ? current.submissionLimit : input.submissionLimit,
		defaultStatusId: input.defaultStatusId === undefined ? current.defaultStatusId : input.defaultStatusId,
		defaultAssigneeId:
			input.defaultAssigneeId === undefined ? current.defaultAssigneeId : input.defaultAssigneeId,
		defaultLabelIds: [...new Set(input.defaultLabelIds ?? current.defaultLabelIds)],
		reviewerUserIds: [...new Set(input.reviewerUserIds ?? current.reviewerUserIds)],
		slaPolicyId: input.slaPolicyId === undefined ? current.slaPolicyId : input.slaPolicyId,
		mailboxInboxId: input.mailboxInboxId === undefined ? current.mailboxInboxId : input.mailboxInboxId
	})
	if (!updated) {
		throwStaleVersion(
			'Intake form',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'intake_form',
		entityId: updated.id,
		action: 'upsert',
		scope: [`project:${project.id}`],
		payload: updated as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: updated, cursor }
}

function formAccepting(
	form: {
		enabled: boolean
		revokedAt: string | null
		expiresAt: string | null
		submissionLimit: number | null
		submissionsCount: number
	},
	nowMs: number
): boolean {
	if (!form.enabled || form.revokedAt !== null) return false
	if (form.expiresAt && Date.parse(form.expiresAt) <= nowMs) return false
	if (form.submissionLimit !== null && form.submissionsCount >= form.submissionLimit) return false
	return true
}

export async function getPublicIntakeForm(sql: Sql, token: string): Promise<PublicIntakeFormDto> {
	const row = await withSystem(sql, (tx) => resolvePublicIntakeFormRow(tx, token))
	if (!row) throw new HttpError(404, 'not_found', 'Intake form not found')
	const accepting = formAccepting(row, Date.now())
	return {
		name: row.name,
		description: row.description,
		projectName: row.projectName,
		fields: formFieldsFromJson(row.fields),
		expiresAt: row.expiresAt,
		accepting
	}
}

export async function submitPublicIntakeRequest(
	sql: Sql,
	token: string,
	input: PublicSubmitIntakeBody
): Promise<PublicSubmitIntakeResponse> {
	const lookup = await withSystem(sql, (tx) => resolvePublicIntakeFormRow(tx, token))
	if (!lookup) throw new HttpError(404, 'not_found', 'Intake form not found')
	return withWorkspace(sql, { workspaceId: lookup.workspaceId }, (tx) =>
		submitPublicIntakeInWorkspace(tx, lookup.workspaceId, token, input)
	)
}

async function submitPublicIntakeInWorkspace(
	tx: Queryable,
	workspaceId: string,
	token: string,
	input: PublicSubmitIntakeBody
): Promise<PublicSubmitIntakeResponse> {
	const form = await resolvePublicIntakeFormRow(tx, token)
	if (!form || form.workspaceId !== workspaceId)
		throw new HttpError(404, 'not_found', 'Intake form not found')
	const nowMs = Date.now()
	const project = await getProjectById(tx, workspaceId, form.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Intake form not found')
	const config = normalizeIntakeConfig(project.intakeConfig)
	if (!project.triageEnabled || !project.features.intake) {
		throw new HttpError(409, 'conflict', 'Intake is disabled for this project')
	}
	if (
		!formAccepting(
			{ ...form, submissionsCount: await countIntakeSubmissions(tx, workspaceId, form.formId) },
			nowMs
		)
	) {
		throw new HttpError(409, 'conflict', 'Intake form is not accepting submissions')
	}
	if (input.submissionKey) {
		const existing = await getSubmissionByKey(tx, workspaceId, form.formId, input.submissionKey)
		if (existing) {
			return {
				receiptId: existing.id,
				receiptToken: existing.receiptToken,
				submittedAt: existing.submittedAt,
				duplicate: true
			}
		}
	}
	const fields = formFieldsFromJson(form.fields)
	const validation = validateIntakeFormSubmission(fields, input.fields, { requireTitle: true })
	if (!validation.ok) {
		throw new HttpError(422, 'validation_failed', 'Submission failed validation', undefined, {
			errors: validation.errors
		})
	}
	const counted = await incrementIntakeFormCount(tx, workspaceId, form.formId, form.submissionLimit)
	if (!counted) throw new HttpError(409, 'conflict', 'Intake form submission limit reached')

	const candidates = [form.createdBy, project.createdBy, project.leadUserId].filter(
		(id): id is string => typeof id === 'string' && id.length > 0
	)
	let actor: ActorContext | null = null
	for (const userId of candidates) {
		const candidate = await resolveActor(tx, { workspaceId, userId })
		if (candidate.membership === 'active') {
			actor = candidate
			break
		}
	}
	if (!actor) throw new HttpError(409, 'conflict', 'Intake form owner is unavailable')

	const titleFieldId = fields.find((f) => validation.values[f.id])?.id ?? fields[0]?.id
	const title = (titleFieldId ? validation.values[titleFieldId] : 'Intake submission') ?? 'Intake submission'
	const lines = fields
		.filter((f) => validation.values[f.id] !== undefined)
		.map((f) => `${f.label}: ${validation.values[f.id]}`)
	if (input.submitterName) lines.push(`Submitter: ${input.submitterName}`)
	if (input.submitterEmail) lines.push(`Email: ${input.submitterEmail}`)
	if (input.customerRequestKey) lines.push(`Customer request: ${input.customerRequestKey}`)
	const descriptionText = lines.join('\n').slice(0, 50_000)
	const defaultLabelIds = [
		...new Set([
			...((Array.isArray(form.defaultLabelIds) ? form.defaultLabelIds : []) as string[]),
			...config.defaultLabelIds
		])
	].filter((id): id is string => typeof id === 'string')
	const defaultAssigneeId = form.defaultAssigneeId ?? config.defaultAssigneeId
	const created = await createTask(
		tx,
		actor,
		{
			projectId: form.projectId,
			title: title.slice(0, 500),
			descriptionText,
			...((form.defaultStatusId ?? config.defaultStatusId)
				? { statusId: (form.defaultStatusId ?? config.defaultStatusId) as string }
				: {}),
			...(defaultAssigneeId ? { assigneeId: defaultAssigneeId, assigneeType: 'user' as const } : {}),
			labelIds: defaultLabelIds,
			sourceKind: 'form',
			triage: true
		},
		{ source: 'api' }
	)
	const policyId = form.slaPolicyId ?? config.slaPolicyId
	if (policyId) {
		const policy = await getIntakeSlaPolicyRow(tx, workspaceId, policyId)
		if (policy?.enabled) {
			await insertIntakeRequestSlaRow(tx, {
				workspaceId,
				projectId: form.projectId,
				taskId: created.data.id,
				policyId: policy.id,
				submittedAt: new Date(nowMs).toISOString()
			})
		}
	}
	const receiptToken = newToken('rcpt')
	let submission: { readonly id: string; readonly submittedAt: string }
	try {
		submission = await insertIntakeSubmissionRow(tx, {
			workspaceId,
			projectId: form.projectId,
			formId: form.formId,
			taskId: created.data.id,
			submissionKey: input.submissionKey ?? null,
			receiptToken,
			fields: validation.values,
			submitterEmail: input.submitterEmail ?? null,
			submitterName: input.submitterName ?? null,
			customerRequestKey: input.customerRequestKey ?? null,
			sourceDetail: `form:${form.formId}`
		})
	} catch (error) {
		if ((error as { code?: string }).code === '23505' && input.submissionKey) {
			const existing = await getSubmissionByKey(tx, workspaceId, form.formId, input.submissionKey)
			if (existing) {
				return {
					receiptId: existing.id,
					receiptToken: existing.receiptToken,
					submittedAt: existing.submittedAt,
					duplicate: true
				}
			}
		}
		throw error
	}
	return {
		receiptId: submission.id,
		receiptToken,
		submittedAt: submission.submittedAt,
		duplicate: false
	}
}

export async function getPublicIntakeReceipt(
	sql: Sql,
	receiptToken: string
): Promise<PublicIntakeReceiptDto> {
	const row = await withSystem(sql, (tx) => resolvePublicIntakeReceiptRow(tx, receiptToken))
	if (!row) throw new HttpError(404, 'not_found', 'Receipt not found')
	return {
		receiptId: row.submissionId,
		projectName: row.projectName,
		submittedAt: row.submittedAt,
		state: row.triageStatus
	}
}

// ---------- SLA status + hooks ----------

export async function getProjectIntakeSlaStatuses(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	query?: { readonly state?: string | undefined }
): Promise<IntakeSlaStatusDto[]> {
	await requireProjectRead(tx, actor, projectId)
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const tasks = await listProjectIntakeSlaTasks(tx, actor.workspaceId, projectId)
	if (tasks.length === 0) return []
	const taskIds = tasks.map((t) => t.taskId)
	const [slaRows, pauses, policies] = await Promise.all([
		listIntakeSlaRowsForTasks(tx, actor.workspaceId, taskIds),
		listIntakePausesForTasks(tx, actor.workspaceId, taskIds),
		listIntakeSlaPolicyRows(tx, actor.workspaceId, projectId)
	])
	const policyById = new Map(policies.map((p) => [p.id, p]))
	const slaByTask = new Map(slaRows.map((r) => [r.taskId, r]))
	const pausesByTask = new Map<string, { startedAt: string; endedAt: string | null }[]>()
	for (const p of pauses) {
		const list = pausesByTask.get(p.taskId)
		if (list) list.push({ startedAt: p.startedAt, endedAt: p.endedAt })
		else pausesByTask.set(p.taskId, [{ startedAt: p.startedAt, endedAt: p.endedAt }])
	}
	const nowMs = Date.now()
	const out: IntakeSlaStatusDto[] = []
	for (const task of tasks) {
		const sla = slaByTask.get(task.taskId)
		if (!sla) continue
		const policy = sla.policyId ? policyById.get(sla.policyId) : undefined
		const taskPauses = pausesByTask.get(task.taskId) ?? []
		const evalPolicy = policy
			? {
					businessHours: policy.businessHours,
					fallbackTimezone: project.timezone ?? 'UTC',
					firstResponseMinutes: policy.firstResponseMinutes,
					resolutionMinutes: policy.resolutionMinutes,
					pauseOnSnooze: policy.pauseOnSnooze
				}
			: {
					businessHours: normalizeWorkingHours({ enabled: true, timezone: 'UTC', days: {} }, 'UTC'),
					fallbackTimezone: 'UTC',
					firstResponseMinutes: 1,
					resolutionMinutes: 1
				}
		const evaluated = evaluateIntakeSla({
			submittedAt: sla.submittedAt,
			firstResponseAt: sla.firstResponseAt,
			resolvedAt: sla.resolvedAt,
			policy: evalPolicy,
			pauses: taskPauses,
			nowMs
		})
		const hasOpenPause = taskPauses.some((p) => p.endedAt === null)
		let state: IntakeSlaStatusDto['state'] = 'open'
		if (sla.resolvedAt !== null) state = 'resolved'
		else if (hasOpenPause || task.triageStatus === 'snoozed') state = 'paused'
		else if (evaluated.firstResponseBreached || evaluated.resolutionBreached) state = 'breached'
		if (query?.state && state !== query.state) continue
		out.push({
			taskId: task.taskId,
			projectId,
			identifier: task.identifier,
			title: task.title,
			triageStatus: task.triageStatus as IntakeSlaStatusDto['triageStatus'],
			policyId: sla.policyId,
			policyName: policy?.name ?? null,
			submittedAt: sla.submittedAt,
			firstResponseAt: sla.firstResponseAt,
			resolvedAt: sla.resolvedAt,
			firstResponseDueAt: evaluated.firstResponseDueAt,
			resolutionDueAt: evaluated.resolutionDueAt,
			pausedSeconds: evaluated.pausedSeconds,
			consumedFirstResponseMinutes: evaluated.consumedFirstResponseMinutes,
			consumedResolutionMinutes: evaluated.consumedResolutionMinutes,
			firstResponseMet: evaluated.firstResponseMet,
			resolutionMet: evaluated.resolutionMet,
			firstResponseBreached: evaluated.firstResponseBreached,
			resolutionBreached: evaluated.resolutionBreached,
			state
		})
	}
	return out
}

export async function recordIntakeSlaFirstResponse(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<void> {
	const row = await getIntakeRequestSlaRow(tx, workspaceId, taskId)
	if (!row || row.firstResponseAt !== null) return
	await markIntakeFirstResponseRow(tx, workspaceId, taskId, new Date().toISOString())
}

export async function recordIntakeSlaResolved(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<void> {
	const row = await getIntakeRequestSlaRow(tx, workspaceId, taskId)
	if (!row || row.resolvedAt !== null) return
	await markIntakeResolvedRow(tx, workspaceId, taskId, new Date().toISOString())
	await endIntakePausesRow(tx, workspaceId, taskId)
}

export async function pauseIntakeSlaOnSnooze(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
	}
): Promise<void> {
	const row = await getIntakeRequestSlaRow(tx, args.workspaceId, args.taskId)
	if (!row) return
	if (row.policyId) {
		const policy = await getIntakeSlaPolicyRow(tx, args.workspaceId, row.policyId)
		if (!policy?.pauseOnSnooze) return
	}
	await startIntakePauseRow(tx, {
		workspaceId: args.workspaceId,
		projectId: args.projectId,
		taskId: args.taskId
	})
}

export async function resumeIntakeSlaOnWake(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<void> {
	await endIntakePausesRow(tx, workspaceId, taskId)
}

export async function listTaskIntakeSlaPauses(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<{ readonly startedAt: string; readonly endedAt: string | null }[]> {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	await requireProjectRead(tx, actor, task.projectId)
	const rows = await listIntakePausesForTasks(tx, actor.workspaceId, [taskId])
	return rows.map((r) => ({ startedAt: r.startedAt, endedAt: r.endedAt }))
}

export function generatedTaskId(): string {
	return uuid7()
}
