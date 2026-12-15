/**
 * Idempotent import lookups used by the T4.8 Plane/Asana pipelines. They find
 * or create project workflow states, cycles and modules without emitting
 * per-row change-log noise (the import emits one coarse sync grant at the end).
 */
import type { CycleDto, ProjectModuleDto, ProjectStatusDto, StatusCategory } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { generateKeyBetween, isModuleStatus } from '@huriro/domain'
import { insertCycleRow, insertStatusRow, listCyclesForProjects, listStatusesForProject } from './repo'
import {
	getLastProjectModulePosition,
	insertProjectModuleRow,
	listProjectModuleRows
} from './repo-collaboration'

export async function ensureStatusForImport(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: {
		readonly name: string
		readonly category: StatusCategory
		readonly color?: string | undefined
	}
): Promise<ProjectStatusDto> {
	const existing = await listStatusesForProject(tx, actor.workspaceId, projectId)
	const match = existing.find((s) => s.name.toLowerCase() === input.name.trim().toLowerCase())
	if (match) return match
	const last = existing.at(-1)?.position ?? null
	return insertStatusRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim().slice(0, 120),
		category: input.category,
		color: input.color ?? 'neutral',
		position: generateKeyBetween(last, null),
		isDefault: existing.length === 0
	})
}

export async function ensureCycleForImport(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: {
		readonly name: string
		readonly startsAt: string | null
		readonly endsAt: string | null
		readonly status: 'planned' | 'active' | 'completed'
	}
): Promise<CycleDto> {
	const existing = await listCyclesForProjects(tx, actor.workspaceId, [projectId])
	const match = existing.find((c) => c.name.toLowerCase() === input.name.trim().toLowerCase())
	if (match) return match
	const validWindow = input.startsAt !== null && input.endsAt !== null && input.startsAt <= input.endsAt
	let status: CycleDto['status'] = validWindow ? input.status : 'planned'
	if (status === 'active' && existing.some((c) => c.status === 'active')) status = 'planned'
	if (status === 'active' && !validWindow) status = 'planned'
	return insertCycleRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim().slice(0, 160),
		description: '',
		status,
		startsAt: validWindow ? input.startsAt : null,
		endsAt: validWindow ? input.endsAt : null,
		isDraft: !validWindow
	})
}

export async function ensureModuleForImport(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: {
		readonly name: string
		readonly description: string
		readonly status: string
		readonly leadUserId: string | null
		readonly startDate: string | null
		readonly endDate: string | null
	}
): Promise<ProjectModuleDto> {
	const existing = await listProjectModuleRows(tx, actor.workspaceId, projectId, 'all')
	const match = existing.find((m) => m.name.toLowerCase() === input.name.trim().toLowerCase())
	if (match) return match
	const startDate =
		input.startDate && input.endDate && input.endDate < input.startDate ? null : input.startDate
	const endDate = input.startDate && input.endDate && input.endDate < input.startDate ? null : input.endDate
	const last = await getLastProjectModulePosition(tx, actor.workspaceId, projectId)
	return insertProjectModuleRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim().slice(0, 160),
		description: input.description.slice(0, 10_000),
		status: isModuleStatus(input.status) ? input.status : 'backlog',
		leadUserId: input.leadUserId,
		startDate,
		endDate,
		links: [],
		position: generateKeyBetween(last, null),
		createdBy: actor.userId
	})
}
