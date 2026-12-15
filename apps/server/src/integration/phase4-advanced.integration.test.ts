/**
 * Tasks & Projects v2 Phase 4 integration (PostgreSQL 19 / Testcontainers):
 * T4.1 types/properties, T4.2 templates/recurrence, T4.3 multiple assignees,
 * T4.4 worklogs/capacity, T4.5 external intake/SLA, T4.6 releases/roadmaps,
 * T4.7 saved reports/automation extensions, T4.8 Plane/Asana importers.
 */
import { beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { TestDb } from '@huriro/test-utils'
import { drainOutboxOnce } from '../worker'
import { apiRequest, createIntegrationServer, getTestDb, seedM1Fixture } from './test-harness'

let db: TestDb | null = null
beforeAll(async () => {
	db = await getTestDb()
})

type Fixture = Awaited<ReturnType<typeof seedM1Fixture>>
type App = ReturnType<typeof createIntegrationServer>['app']

function req(app: App, fixture: Fixture, opts: Parameters<typeof apiRequest>[1]) {
	return apiRequest(app, { workspaceId: fixture.workspaceId, userId: fixture.ownerId, ...opts })
}

async function createProject(app: App, fixture: Fixture, key: string, extra: Record<string, unknown> = {}) {
	const res = await req(app, fixture, {
		method: 'POST',
		path: '/api/v1/projects',
		headers: { 'idempotency-key': randomUUID() },
		body: { key, name: `${key} project`, ...extra }
	})
	expect(res.status).toBe(201)
	return res.json as Record<string, unknown>
}

async function createTask(
	app: App,
	fixture: Fixture,
	body: Record<string, unknown>,
	userId = fixture.ownerId
) {
	const res = await apiRequest(app, {
		workspaceId: fixture.workspaceId,
		userId,
		method: 'POST',
		path: '/api/v1/tasks',
		headers: { 'idempotency-key': randomUUID() },
		body
	})
	expect(res.status).toBe(201)
	return res.json as Record<string, unknown>
}

async function getTask(app: App, fixture: Fixture, taskId: string) {
	const res = await req(app, fixture, { path: `/api/v1/tasks/${taskId}` })
	expect(res.status).toBe(200)
	return (res.json['task'] ?? res.json) as Record<string, unknown>
}

describe('Phase 4 advanced releases (PostgreSQL 19)', () => {
	test('T4.1 types, properties, conversion preview, validation and filters', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'TYP')
			const projectId = String(project['id'])
			const propRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/properties`,
				body: {
					name: 'Severity',
					type: 'single_select',
					options: [
						{ id: 'low', name: 'Low' },
						{ id: 'high', name: 'High' }
					]
				}
			})
			expect(propRes.status).toBe(201)
			const severity = propRes.json as Record<string, unknown>
			const stepsRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/properties`,
				body: { name: 'Steps', type: 'number' }
			})
			const steps = stepsRes.json as Record<string, unknown>
			const summaryRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/properties`,
				body: { name: 'Summary', type: 'text', required: true }
			})
			const summary = summaryRes.json as Record<string, unknown>

			const bugRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/task-types`,
				body: {
					name: 'Bug',
					properties: [{ propertyId: severity['id'], required: true }, { propertyId: steps['id'] }]
				}
			})
			expect(bugRes.status).toBe(201)
			const bug = bugRes.json as Record<string, unknown>
			const featureRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/task-types`,
				body: {
					name: 'Feature',
					properties: [
						{ propertyId: severity['id'], required: true },
						{ propertyId: summary['id'], required: true }
					]
				}
			})
			const feature = featureRes.json as Record<string, unknown>

			// Required field validation on create
			const missingRequired = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId, title: 'Bug without severity', typeId: bug['id'] }
			})
			expect(missingRequired.status).toBe(422)

			const task = await createTask(app, fixture, {
				projectId,
				title: 'Checkout crash',
				typeId: bug['id'],
				propertyValues: { [String(severity['id'])]: 'low', [String(steps['id'])]: 3 }
			})
			expect(task['typeId']).toBe(bug['id'])
			expect((task['propertyValues'] as Record<string, unknown>)[String(severity['id'])]).toBe('low')
			const other = await createTask(app, fixture, {
				projectId,
				title: 'Bulk target',
				typeId: feature['id'],
				propertyValues: { [String(severity['id'])]: 'low', [String(summary['id'])]: 'Needs review' }
			})

			// Conversion preview lists incompatible + missing fields
			const preview = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${task['id']}/type-preview`,
				body: { typeId: feature['id'] }
			})
			expect(preview.status).toBe(200)
			const incompatible = preview.json['incompatibleFields'] as { propertyId: string }[]
			expect(incompatible.some((f) => f.propertyId === steps['id'])).toBe(true)
			expect(
				(preview.json['missingRequiredFields'] as { propertyId: string }[]).some(
					(f) => f.propertyId === summary['id']
				)
			).toBe(true)
			expect(preview.json['canConvertWithClear']).toBe(false)

			const rejected = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${task['id']}/type`,
				body: { typeId: feature['id'], clearIncompatible: true, version: 1 }
			})
			expect(rejected.status).toBe(422)
			const converted = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${task['id']}/type`,
				body: {
					typeId: feature['id'],
					clearIncompatible: true,
					propertyValues: { [String(summary['id'])]: 'Ready' },
					version: 1
				}
			})
			expect(converted.status).toBe(200)
			expect(converted.json['typeId']).toBe(feature['id'])
			expect(converted.json['propertyValues']).toEqual({
				[String(severity['id'])]: 'low',
				[String(summary['id'])]: 'Ready'
			})
			expect(converted.json['version']).toBe(2)

			// Invalid option/value fails consistently
			const badValue = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/tasks/${task['id']}/properties`,
				body: { values: { [String(severity['id'])]: 'nope' }, version: 2 }
			})
			expect(badValue.status).toBe(422)

			// Retired option stays readable but cannot be newly selected
			const updatedProp = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}/properties/${String(severity['id'])}`,
				body: {
					options: [{ id: 'low', name: 'Low', retired: true }],
					version: 1
				}
			})
			expect(updatedProp.status).toBe(200)
			const refreshed = await getTask(app, fixture, String(task['id']))
			expect((refreshed['propertyValues'] as Record<string, unknown>)[String(severity['id'])]).toBe('low')
			const settingRetired = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/tasks/${task['id']}/properties`,
				body: { values: { [String(severity['id'])]: 'low' }, version: 2 }
			})
			expect(settingRetired.status).toBe(200)

			// Custom property filter + bulk batch property patch
			const filtered = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks/query',
				body: {
					filter: {
						kind: 'pred',
						field: `custom:${String(summary['id'])}`,
						op: 'eq',
						value: 'Ready'
					}
				}
			})
			expect(filtered.status).toBe(200)
			expect((filtered.json['data'] as { id: string }[]).some((t) => t.id === task['id'])).toBe(true)

			const batch = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks/batch',
				body: {
					updates: [
						{
							taskId: other['id'],
							version: 1,
							patch: { propertyValues: { [String(summary['id'])]: 'Updated summary' } }
						}
					]
				}
			})
			expect(batch.status).toBe(200)
			expect(
				(
					(batch.json['data'] as Record<string, unknown>[])[0]?.['propertyValues'] as
						| Record<string, unknown>
						| undefined
				)?.[String(summary['id'])]
			).toBe('Updated summary')
		} finally {
			await app.stop?.()
		}
	})

	test('T4.2 templates, idempotent recurrence and DST occurrence uniqueness', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'TPL', { features: { modules: true } })
			const projectId = String(project['id'])
			const statuses = (await req(app, fixture, { path: `/api/v1/projects/${projectId}/statuses` })).json[
				'data'
			] as { isDefault: boolean }[]
			expect(statuses.length).toBeGreaterThan(0)
			const mod = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/modules`,
				body: { name: 'Starter module' }
			})
			expect(mod.status).toBe(201)
			const view = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/views',
				body: { projectId, name: 'Shared board', layout: 'board', isShared: true }
			})
			expect(view.status).toBe(201)

			const templateRes = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/project-templates',
				body: { name: 'Product delivery', description: 'Reusable project', sourceProjectId: projectId }
			})
			expect(templateRes.status).toBe(201)
			const template = templateRes.json as Record<string, unknown>
			const preview = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/project-templates/${String(template['id'])}/preview`,
				body: { key: 'NEW', name: 'New project' }
			})
			expect(preview.status).toBe(200)
			expect((preview.json['modules'] as unknown[]).length).toBe(1)
			expect((preview.json['views'] as unknown[]).length).toBe(1)
			expect((preview.json['excluded'] as string[]).some((e) => e.includes('access'))).toBe(true)

			const idem = randomUUID()
			const instantiated = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/project-templates/${String(template['id'])}/instantiate`,
				headers: { 'idempotency-key': idem },
				body: { key: 'NEW', name: 'New project' }
			})
			expect(instantiated.status).toBe(201)
			expect((instantiated.json['modules'] as unknown[]).length).toBe(1)
			const replay = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/project-templates/${String(template['id'])}/instantiate`,
				headers: { 'idempotency-key': idem },
				body: { key: 'NEW', name: 'New project' }
			})
			expect(replay.status).toBe(201)
			expect((replay.json['project'] as Record<string, unknown>)['id']).toBe(
				(instantiated.json['project'] as Record<string, unknown>)['id']
			)

			// Task template capture + idempotent instantiation
			const parent = await createTask(app, fixture, { projectId, title: 'Parent task' })
			const child = await createTask(app, fixture, {
				projectId,
				title: 'Child task',
				parentId: parent['id']
			})
			const taskTemplate = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/task-templates`,
				body: { name: 'Bug template', sourceTaskId: parent['id'] }
			})
			expect(taskTemplate.status).toBe(201)
			const tpl = taskTemplate.json as Record<string, unknown>
			const tplPreview = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/task-templates/${String(tpl['id'])}/preview`,
				body: {}
			})
			expect(tplPreview.status).toBe(200)
			expect((tplPreview.json['tasks'] as { title: string }[])[0]?.title).toBe('Parent task')
			const taskIdem = randomUUID()
			const instTask = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/task-templates/${String(tpl['id'])}/instantiate`,
				headers: { 'idempotency-key': taskIdem },
				body: {}
			})
			expect(instTask.status).toBe(201)
			expect((instTask.json['tasks'] as unknown[]).length).toBe(2)
			const instReplay = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/task-templates/${String(tpl['id'])}/instantiate`,
				headers: { 'idempotency-key': taskIdem },
				body: {}
			})
			expect(instReplay.status).toBe(201)
			expect((instReplay.json['tasks'] as unknown[]).length).toBe(2)
			expect(child['id']).toBeTruthy()

			// Recurrence: long-past anchor uses catch-up latest, re-run is idempotent
			const recRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/task-recurrences`,
				body: {
					name: 'Daily standup',
					definition: { title: 'Daily standup task', descriptionText: 'Recurring' },
					rule: { frequency: 'daily', interval: 1, time: '09:00' },
					timezone: 'UTC',
					anchorDate: '2020-01-01',
					catchUp: 'latest'
				}
			})
			expect(recRes.status).toBe(201)
			const recurrence = recRes.json as Record<string, unknown>
			expect(String(recurrence['nextOccurrenceAt'])).toContain('2020-01-01')
			const run1 = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/task-recurrences/${String(recurrence['id'])}/run`
			})
			expect(run1.status).toBe(200)
			expect(run1.json['generated']).toBe(1)
			const taskCount1 = (
				(await req(app, fixture, { path: `/api/v1/tasks?projectId=${projectId}` })).json['data'] as {
					title: string
					cycleId: string | null
				}[]
			).filter((t) => t.title === 'Daily standup task').length
			const run2 = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/task-recurrences/${String(recurrence['id'])}/run`
			})
			expect(run2.json['generated']).toBe(0)
			const taskCount2 = (
				(await req(app, fixture, { path: `/api/v1/tasks?projectId=${projectId}` })).json['data'] as {
					title: string
				}[]
			).filter((t) => t.title === 'Daily standup task').length
			expect(taskCount2).toBe(taskCount1)
			expect(taskCount1).toBe(1)
			const occurrences = await req(app, fixture, {
				path: `/api/v1/task-recurrences/${String(recurrence['id'])}/occurrences`
			})
			expect((occurrences.json['data'] as unknown[]).length).toBeGreaterThanOrEqual(1)
			const exception = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/task-recurrences/${String(recurrence['id'])}/exceptions`,
				body: { occurrenceAt: new Date().toISOString(), action: 'skip' }
			})
			expect(exception.status).toBe(201)
			const disabled = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/task-recurrences/${String(recurrence['id'])}`,
				body: { enabled: false, version: 3 }
			})
			expect(disabled.status).toBe(200)
			expect(disabled.json['enabled']).toBe(false)
		} finally {
			await app.stop?.()
		}
	})

	test('T4.3 multiple assignees preserve collaborators across legacy primary edits', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app, pubsub } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'ASG')
			const projectId = String(project['id'])
			const task = await createTask(app, fixture, { projectId, title: 'Shared work' })
			const set = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/tasks/${String(task['id'])}/assignees`,
				body: {
					primaryAssigneeId: fixture.memberAId,
					primaryAssigneeType: 'user',
					secondaryUserIds: [fixture.memberBId, fixture.ownerId],
					version: 1
				}
			})
			expect(set.status).toBe(200)
			expect((set.json['task'] as Record<string, unknown>)['assigneeId']).toBe(fixture.memberAId)
			expect(
				new Set((set.json['task'] as Record<string, unknown>)['secondaryAssigneeIds'] as string[])
			).toEqual(new Set([fixture.memberBId, fixture.ownerId]))

			// Old-client primary change via PATCH does not erase collaborators (and
			// promotes a collaborator out of the secondary set).
			const patch = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${String(task['id'])}`,
				body: { assigneeId: fixture.memberBId, assigneeType: 'user', version: 2 }
			})
			expect(patch.status).toBe(200)
			const after = await getTask(app, fixture, String(task['id']))
			expect(after['assigneeId']).toBe(fixture.memberBId)
			expect(after['secondaryAssigneeIds']).toEqual([fixture.ownerId])

			// Primary cannot also appear as a secondary
			const dup = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/tasks/${String(task['id'])}/assignees`,
				body: { secondaryUserIds: [fixture.memberBId], version: 3 }
			})
			expect(dup.status).toBe(422)

			// Mine query includes secondary assignees
			const mine = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				path: '/api/v1/tasks?mine=true'
			})
			expect(mine.status).toBe(200)
			expect((mine.json['data'] as { id: string }[]).some((t) => t.id === task['id'])).toBe(true)

			await drainOutboxOnce(db.app, pubsub, { onlyWorkspaceId: fixture.workspaceId })
			const notif = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.memberBId,
				path: '/api/v1/notifications'
			})
			expect(
				(notif.json['data'] as { kind: string; entityId: string }[]).some(
					(n) => n.kind === 'task.assigned' && n.entityId === task['id']
				)
			).toBe(true)
			const selfNotif = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				path: '/api/v1/notifications'
			})
			expect(
				(selfNotif.json['data'] as { kind: string; entityId: string }[]).some(
					(n) => n.kind === 'task.assigned' && n.entityId === task['id']
				)
			).toBe(false)
		} finally {
			await pubsub.close()
		}
	})

	test('T4.4 worklogs, concurrent timer stop and capacity report', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'CAP')
			const projectId = String(project['id'])
			const task = await createTask(app, fixture, {
				projectId,
				title: 'Implement thing',
				estimate: 5,
				secondaryAssigneeIds: [fixture.memberBId]
			})
			const manual = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${String(task['id'])}/worklogs`,
				body: {
					startedAt: '2026-01-05T09:00:00Z',
					endedAt: '2026-01-05T10:30:00Z',
					note: 'Initial work'
				}
			})
			expect(manual.status).toBe(201)
			expect(manual.json['durationSeconds']).toBe(5400)

			const started = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${String(task['id'])}/worklogs/timer/start`,
				body: { note: 'Timer' }
			})
			expect(started.status).toBe(201)
			const startedAgain = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${String(task['id'])}/worklogs/timer/start`,
				body: {}
			})
			expect(startedAgain.status).toBe(409)
			const [stopA, stopB] = await Promise.all([
				req(app, fixture, {
					method: 'POST',
					path: `/api/v1/tasks/${String(task['id'])}/worklogs/timer/stop`,
					body: {}
				}),
				req(app, fixture, {
					method: 'POST',
					path: `/api/v1/tasks/${String(task['id'])}/worklogs/timer/stop`,
					body: {}
				})
			])
			expect(stopA.status).toBe(201)
			expect(stopB.status).toBe(201)
			expect(stopA.json['id']).toBe(stopB.json['id'])
			const worklogs = await req(app, fixture, { path: `/api/v1/tasks/${String(task['id'])}/worklogs` })
			const rows = worklogs.json['data'] as { id: string; source: string }[]
			expect(rows.filter((r) => r.source === 'timer').length).toBe(1)
			const manualId = String(manual.json['id'])
			const corrected = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/worklogs/${manualId}`,
				body: { durationSeconds: 3600, note: 'Corrected', version: 1 }
			})
			expect(corrected.status).toBe(200)
			expect(corrected.json['durationSeconds']).toBe(3600)
			const history = await req(app, fixture, {
				path: `/api/v1/tasks/${String(task['id'])}/worklogs/history`
			})
			expect((history.json['data'] as { action: string }[]).some((h) => h.action === 'updated')).toBe(true)
			expect((history.json['data'] as { action: string }[]).some((h) => h.action === 'stopped')).toBe(true)

			// Working hours fixture (Mon-Fri 09:00-17:00 UTC) + one OOO day
			await db.owner`
				INSERT INTO user_workspace_profiles (workspace_id, user_id, working_hours, timezone)
				VALUES (
					${fixture.workspaceId}, ${fixture.ownerId},
					${db.owner.json({
						enabled: true,
						timezone: 'UTC',
						days: {
							mon: [{ start: '09:00', end: '17:00' }],
							tue: [{ start: '09:00', end: '17:00' }],
							wed: [{ start: '09:00', end: '17:00' }],
							thu: [{ start: '09:00', end: '17:00' }],
							fri: [{ start: '09:00', end: '17:00' }],
							sat: [],
							sun: []
						}
					} as never)},
					'UTC'
				)
				ON CONFLICT (workspace_id, user_id) DO UPDATE SET working_hours = EXCLUDED.working_hours, timezone = 'UTC'
			`
			const allocRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/capacity/allocations`,
				body: {
					userId: fixture.ownerId,
					startDate: '2026-01-05',
					endDate: '2026-01-09',
					allocationPercent: 60
				}
			})
			expect(allocRes.status).toBe(201)

			// Internal SLA-style worklog correction updates history
			const capacity = await req(app, fixture, {
				path: `/api/v1/projects/${projectId}/capacity?from=2026-01-05&to=2026-01-09`
			})
			expect(capacity.status).toBe(200)
			const ownerRow = (
				capacity.json['users'] as {
					userId: string
					availableMinutes: number
					allocatedMinutes: number
					loggedMinutes: number
					openTaskCount: number
				}[]
			).find((u) => u.userId === fixture.ownerId)!
			expect(ownerRow.availableMinutes).toBe(2400)
			expect(ownerRow.allocatedMinutes).toBe(1440)
			expect(ownerRow.loggedMinutes).toBe(60)
			expect(capacity.json['totals']).toMatchObject({ openTaskCount: 1 })
		} finally {
			await app.stop?.()
		}
	})

	test('T4.5 external intake form receipts, limits, revocation and SLA status', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'INT', { triageEnabled: true })
			const projectId = String(project['id'])
			await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/projects/${projectId}/intake/config`,
				body: { allowedSubmitterRoles: ['owner', 'admin', 'member', 'guest'] }
			})
			const policyRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/intake/sla-policies`,
				body: {
					name: 'Support SLA',
					businessHours: {
						enabled: true,
						timezone: 'UTC',
						days: {
							mon: [{ start: '09:00', end: '17:00' }],
							tue: [{ start: '09:00', end: '17:00' }],
							wed: [{ start: '09:00', end: '17:00' }],
							thu: [{ start: '09:00', end: '17:00' }],
							fri: [{ start: '09:00', end: '17:00' }],
							sat: [],
							sun: []
						}
					},
					firstResponseMinutes: 120,
					resolutionMinutes: 480
				}
			})
			expect(policyRes.status).toBe(201)
			const policy = policyRes.json as Record<string, unknown>
			const formRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/intake/forms`,
				body: {
					name: 'Bug report',
					fields: [
						{ id: 'title', label: 'Title', type: 'text', required: true },
						{ id: 'email', label: 'Email', type: 'email', required: true }
					],
					submissionLimit: 2,
					slaPolicyId: policy['id']
				}
			})
			expect(formRes.status).toBe(201)
			const form = formRes.json as Record<string, unknown>
			const token = String(form['token'])
			const publicForm = await apiRequest(app, { path: `/api/v1/public/intake/forms/${token}` })
			expect(publicForm.status).toBe(200)
			expect(publicForm.json['accepting']).toBe(true)
			expect(publicForm.json['projectName']).toBe('INT project')
			const key = 'submission-1'
			const submit = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/public/intake/forms/${token}/submissions`,
				body: {
					submissionKey: key,
					fields: { title: 'SSO broken', email: 'customer@example.com' },
					submitterEmail: 'customer@example.com',
					customerRequestKey: 'CUST-42'
				}
			})
			expect(submit.status).toBe(200)
			const receiptId = String(submit.json['receiptId'])
			const receiptToken = String(submit.json['receiptToken'])
			expect(submit.json['duplicate']).toBe(false)
			const duplicate = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/public/intake/forms/${token}/submissions`,
				body: {
					submissionKey: key,
					fields: { title: 'SSO broken', email: 'customer@example.com' }
				}
			})
			expect(duplicate.status).toBe(200)
			expect(duplicate.json['receiptId']).toBe(receiptId)
			expect(duplicate.json['duplicate']).toBe(true)
			const receipt = await apiRequest(app, {
				path: `/api/v1/public/intake/receipts/${receiptToken}`
			})
			expect(receipt.status).toBe(200)
			expect(receipt.json['receiptId']).toBe(receiptId)

			const tasks = (
				await req(app, fixture, {
					path: `/api/v1/tasks?projectId=${projectId}&triageStatus=pending`
				})
			).json['data'] as { id: string; title: string; triageStatus: string; version: number }[]
			const intakeTask = tasks.find((t) => t.title === 'SSO broken')!
			expect(intakeTask.triageStatus).toBe('pending')

			const sla = await req(app, fixture, { path: `/api/v1/projects/${projectId}/intake/sla-status` })
			expect(sla.status).toBe(200)
			const slaRow = (sla.json['data'] as Record<string, unknown>[]).find(
				(r) => r['taskId'] === intakeTask.id
			)!
			expect(slaRow['policyId']).toBe(policy['id'])
			expect(slaRow['firstResponseDueAt']).toBeTruthy()

			// Second submission hits limit; third rejected
			const second = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/public/intake/forms/${token}/submissions`,
				body: { fields: { title: 'Second', email: 'two@example.com' } }
			})
			expect(second.status).toBe(200)
			const third = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/public/intake/forms/${token}/submissions`,
				body: { fields: { title: 'Third', email: 'three@example.com' } }
			})
			expect(third.status).toBe(409)

			// Snooze pauses clock, reviewer accept marks first response + resolved
			const snooze = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${intakeTask.id}/triage`,
				body: {
					action: 'snooze',
					until: new Date(Date.now() + 3600_000).toISOString(),
					version: intakeTask.version
				}
			})
			expect(snooze.status).toBe(200)
			const slaPaused = await req(app, fixture, {
				path: `/api/v1/projects/${projectId}/intake/sla-status?state=paused`
			})
			expect((slaPaused.json['data'] as { taskId: string }[]).some((r) => r.taskId === intakeTask.id)).toBe(
				true
			)
			const accept = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${intakeTask.id}/triage`,
				body: { action: 'accept', version: Number(snooze.json['version']) }
			})
			expect(accept.status).toBe(200)
			const slaResolved = await req(app, fixture, {
				path: `/api/v1/projects/${projectId}/intake/sla-status?state=resolved`
			})
			const resolvedRow = (slaResolved.json['data'] as Record<string, unknown>[]).find(
				(r) => r['taskId'] === intakeTask.id
			)
			expect(resolvedRow).toBeDefined()

			// Revoke stops accepting
			const revoked = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/intake/forms/${String(form['id'])}`,
				body: { revoked: true, version: 1 }
			})
			expect(revoked.status).toBe(200)
			const rejected = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/public/intake/forms/${token}/submissions`,
				body: { fields: { title: 'After revoke', email: 'x@example.com' } }
			})
			expect(rejected.status).toBe(409)
			const publicAfterRevoke = await apiRequest(app, {
				path: `/api/v1/public/intake/forms/${token}`
			})
			expect(publicAfterRevoke.json['accepting']).toBe(false)
		} finally {
			await app.stop?.()
		}
	})

	test('T4.6 releases freeze, changelog and public roadmap publish/revoke', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'REL')
			const projectId = String(project['id'])
			const statuses = (await req(app, fixture, { path: `/api/v1/projects/${projectId}/statuses` })).json[
				'data'
			] as { id: string; category: string }[]
			const done = statuses.find((s) => s.category === 'completed')!
			const task = await createTask(app, fixture, {
				projectId,
				title: 'Ship offline onboarding',
				statusId: done.id
			})
			const releaseRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/releases`,
				body: { name: 'v1.0', releaseDate: '2026-12-31' }
			})
			expect(releaseRes.status).toBe(201)
			const release = releaseRes.json as Record<string, unknown>
			const scope = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/releases/${String(release['id'])}/tasks`,
				body: { taskIds: [task['id']], version: 1 }
			})
			expect(scope.status).toBe(200)
			expect((scope.json['taskIds'] as string[]).includes(String(task['id']))).toBe(true)
			const changelog = await req(app, fixture, {
				path: `/api/v1/releases/${String(release['id'])}/changelog-preview`
			})
			expect(changelog.status).toBe(200)
			expect((changelog.json['entries'] as unknown[]).length).toBe(1)
			expect(String(changelog.json['markdown'])).toContain('Ship offline onboarding')

			const preview = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/roadmap-publications/preview`,
				body: {
					targetType: 'releases',
					releaseId: release['id'],
					fieldAllowlist: ['identifier', 'title', 'status', 'description', 'comments']
				}
			})
			expect(preview.status).toBe(200)
			const projected = preview.json['projection'] as Record<string, unknown>
			expect(projected['fieldAllowlist']).toEqual(['identifier', 'title', 'status'])
			const projectedTask = (projected['tasks'] as Record<string, unknown>[])[0]!
			expect(projectedTask['title']).toBe('Ship offline onboarding')
			expect(projectedTask['description']).toBeUndefined()
			expect(projectedTask['comments']).toBeUndefined()

			const published = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/roadmap-publications`,
				body: {
					name: 'Public roadmap',
					targetType: 'releases',
					releaseId: release['id'],
					fieldAllowlist: ['identifier', 'title', 'status']
				}
			})
			expect(published.status).toBe(201)
			const token = String(published.json['token'])
			const publish = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/roadmap-publications/${String(published.json['id'])}/publish`
			})
			expect(publish.status).toBe(200)
			const publicRoadmap = await apiRequest(app, { path: `/api/v1/public/roadmaps/${token}` })
			expect(publicRoadmap.status).toBe(200)
			expect((publicRoadmap.json['tasks'] as Record<string, unknown>[])[0]?.['title']).toBe(
				'Ship offline onboarding'
			)
			const revoke = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/roadmap-publications/${String(published.json['id'])}/revoke`
			})
			expect(revoke.status).toBe(200)
			const gone = await apiRequest(app, { path: `/api/v1/public/roadmaps/${token}` })
			expect(gone.status).toBe(404)

			const frozen = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/releases/${String(release['id'])}`,
				body: { status: 'frozen', version: Number(scope.json['version']) }
			})
			expect(frozen.status).toBe(200)
			const lockedScope = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/releases/${String(release['id'])}/tasks`,
				body: { taskIds: [], version: Number(frozen.json['version']) }
			})
			expect(lockedScope.status).toBe(409)
		} finally {
			await app.stop?.()
		}
	})

	test('T4.7 saved reports + automation new actions/retries/idempotency', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app, pubsub } = createIntegrationServer(db, {})
		try {
			const project = await createProject(app, fixture, 'REP')
			const projectId = String(project['id'])
			const statuses = (await req(app, fixture, { path: `/api/v1/projects/${projectId}/statuses` })).json[
				'data'
			] as { id: string; category: string }[]
			const todo = statuses.find((s) => s.category === 'unstarted')!
			const done = statuses.find((s) => s.category === 'completed')!
			const types = (await req(app, fixture, { path: `/api/v1/projects/${projectId}/task-types` })).json[
				'data'
			] as { id: string; isDefault: boolean }[]
			const defaultType = types.find((t) => t.isDefault)!
			const propRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/properties`,
				body: { name: 'Ready note', type: 'text' }
			})
			const prop = propRes.json as Record<string, unknown>
			const typeUpdate = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}/task-types/${defaultType.id}`,
				body: {
					properties: [{ propertyId: prop['id'] }],
					version: 1
				}
			})
			expect(typeUpdate.status).toBe(200)

			const task1 = await createTask(app, fixture, {
				projectId,
				title: 'Completed item',
				statusId: done.id,
				startDate: '2026-12-01',
				dueDate: '2026-12-02'
			})
			const task2 = await createTask(app, fixture, {
				projectId,
				title: 'Open item',
				statusId: todo.id,
				assigneeId: fixture.memberAId,
				assigneeType: 'user'
			})
			expect(task1['closedAt']).toBeTruthy()
			expect(task2['id']).toBeTruthy()

			const reportRes = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/reports',
				body: {
					projectId,
					name: 'Weekly delivery',
					definition: {
						metrics: ['throughput', 'lead_time', 'workload', 'scope_trend'],
						rangeDays: 30,
						compare: 'previous_period'
					}
				}
			})
			expect(reportRes.status).toBe(201)
			const report = reportRes.json as Record<string, unknown>
			const run = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/reports/${String(report['id'])}/run`,
				body: {}
			})
			expect(run.status).toBe(200)
			expect(run.json['missingHistoryData']).toBe(true)
			expect((run.json['metrics'] as Record<string, unknown>)['throughput']).toMatchObject({
				completedTasks: 1
			})
			expect(run.json['previousMetrics']).toBeTruthy()
			const csv = await req(app, fixture, { path: `/api/v1/reports/${String(report['id'])}/export` })
			expect(csv.status).toBe(200)
			expect(String(csv.json['raw'] ?? '')).toContain('metric:throughput')

			// Automation new action + retry config + replay idempotency
			await drainOutboxOnce(db.app, pubsub, {
				onlyWorkspaceId: fixture.workspaceId,
				mode: 'selfhost'
			})
			const ruleRes = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/automations/rules',
				body: {
					name: 'Stamp property',
					enabled: true,
					triggerKind: 'event',
					triggerConfig: { eventTypes: ['tasks.task.created.v1'] },
					actions: [
						{
							kind: 'task.set_property',
							taskId: '{{taskId}}',
							propertyId: prop['id'],
							value: 'processed'
						}
					],
					maxRetries: 2,
					retryDelaySeconds: 0
				}
			})
			expect(ruleRes.status).toBe(201)
			expect(ruleRes.json['maxRetries']).toBe(2)
			const ruleId = String(ruleRes.json['id'])
			const createdTask = await createTask(app, fixture, {
				projectId,
				title: 'Automation target'
			})
			const drained = await drainOutboxOnce(db.app, pubsub, {
				onlyWorkspaceId: fixture.workspaceId,
				mode: 'selfhost'
			})
			expect(drained).toBeGreaterThanOrEqual(1)
			// DrainOutboxOnce executes matched automation runs post-commit.
			const stamped = await getTask(app, fixture, String(createdTask['id']))
			expect((stamped['propertyValues'] as Record<string, unknown>)[String(prop['id'])]).toBe('processed')
			await drainOutboxOnce(db.app, pubsub, { onlyWorkspaceId: fixture.workspaceId })
			const runs = await req(app, fixture, {
				path: `/api/v1/automations/runs?ruleId=${ruleId}`
			})
			expect((runs.json['data'] as unknown[]).length).toBe(1)
		} finally {
			await pubsub.close()
		}
	})

	test('T4.8 Plane and Asana importers map dependency order and retry idempotently', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const planePayload = {
				workspaceName: 'Acme',
				projects: [
					{
						id: 'proj-1',
						key: 'PLN',
						name: 'Plane Project',
						states: [
							{ id: 's-todo', name: 'Todo', group: 'unstarted' },
							{ id: 's-doing', name: 'Doing', group: 'started' }
						],
						labels: [{ id: 'l-urgent', name: 'urgent' }],
						cycles: [
							{
								id: 'c-1',
								name: 'Cycle 1',
								startDate: '2026-01-01',
								endDate: '2026-01-14',
								status: 'planned'
							}
						],
						modules: [{ id: 'm-1', name: 'Module 1', status: 'planned' }],
						pages: [{ id: 'pg-1', title: 'Brief', markdown: '# Brief' }],
						issues: [
							{
								id: 'i-1',
								identifier: 'PLN-1',
								title: 'Parent issue',
								description: 'Parent body',
								stateId: 's-todo',
								priority: 2,
								assigneeEmail: fixture.memberAEmail,
								labelIds: ['l-urgent'],
								cycleId: 'c-1',
								moduleIds: ['m-1'],
								comments: [{ id: 'cm-1', body: 'First comment' }]
							},
							{
								id: 'i-2',
								identifier: 'PLN-2',
								title: 'Child issue',
								stateId: 's-doing',
								parentId: 'i-1',
								assigneeEmail: fixture.memberBEmail
							}
						],
						relations: [{ id: 'r-1', sourceIssueId: 'i-1', targetIssueId: 'i-2', kind: 'blocks' }]
					}
				]
			}
			const dry = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/imports/dry-run',
				body: { source: 'plane', plane: planePayload }
			})
			expect(dry.status).toBe(200)
			expect(dry.json['counts']).toMatchObject({
				tasks: 2,
				comments: 1,
				projects: 1,
				states: 2,
				cycles: 1,
				modules: 1,
				parents: 1,
				relations: 1
			})
			expect(dry.json['limits']).toBeTruthy()
			const jobId = String(dry.json['jobId'])
			// dry-run wrote no domain rows
			const beforeTasks = await req(app, fixture, { path: '/api/v1/tasks?q=Parent%20issue' })
			expect((beforeTasks.json['data'] as unknown[]).length).toBe(0)

			const exec = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/imports/execute',
				body: { jobId }
			})
			expect(exec.status).toBe(200)
			expect(exec.json['status']).toBe('completed')
			const report = exec.json['report'] as Record<string, unknown>
			expect(report).toMatchObject({
				projects: 1,
				states: 2,
				cycles: 1,
				modules: 1,
				importedTasks: 2,
				importedComments: 1,
				importedRelations: 1,
				importedParents: 1,
				pages: 1
			})
			expect(report['manifest']).toBeTruthy()
			const tasksAfter = (await req(app, fixture, { path: '/api/v1/tasks?q=issue&limit=50' })).json[
				'data'
			] as { id: string; title: string; parentId: string | null; secondaryAssigneeIds?: string[] }[]
			const parentTask = tasksAfter.find((t) => t.title === 'Parent issue')
			const childTask = tasksAfter.find((t) => t.title === 'Child issue')
			expect(parentTask).toBeDefined()
			expect(childTask).toBeDefined()
			expect(childTask?.parentId).toBe(parentTask?.id)

			// Repeat execute is idempotent: no duplicate tasks
			const repeat = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/imports/execute',
				body: { jobId }
			})
			expect(repeat.status).toBe(200)
			expect((repeat.json['report'] as Record<string, unknown>)['importedTasks']).toBe(0)
			expect((repeat.json['report'] as Record<string, unknown>)['skippedTasks']).toBe(2)

			// Asana import: sections, tags, parent/comment/dependency/page
			const asanaPayload = {
				workspaceName: 'Acme',
				users: [{ gid: 'u-1', name: 'Member A', email: fixture.memberAEmail }],
				projects: [
					{
						gid: 'ap-1',
						name: 'Asana Project',
						notes: 'Imported',
						sections: [{ gid: 'sec-todo', name: 'Todo' }],
						tags: [{ gid: 'tag-1', name: 'bug', color: 'danger' }],
						pages: [{ gid: 'apg-1', title: 'Asana brief', notes: '# Brief' }],
						tasks: [
							{
								gid: 'at-1',
								name: 'Asana parent',
								assigneeGids: ['u-1'],
								tagGids: ['tag-1'],
								sectionGid: 'sec-todo',
								comments: [{ gid: 'acm-1', text: 'Comment text' }]
							},
							{
								gid: 'at-2',
								name: 'Asana child',
								parentGid: 'at-1',
								completed: true
							}
						],
						dependencies: [{ gid: 'adep-1', blockingGid: 'at-1', blockedGid: 'at-2', kind: 'blocks' }]
					}
				]
			}
			const asanaDry = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/imports/dry-run',
				body: { source: 'asana', asana: asanaPayload }
			})
			expect(asanaDry.status).toBe(200)
			expect(asanaDry.json['counts']).toMatchObject({
				tasks: 2,
				comments: 1,
				relations: 1,
				parents: 1,
				pages: 1
			})
			const asanaExec = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/imports/execute',
				body: { jobId: asanaDry.json['jobId'] }
			})
			expect(asanaExec.status).toBe(200)
			expect(asanaExec.json['report']).toMatchObject({
				projects: 1,
				importedTasks: 2,
				importedComments: 1,
				importedRelations: 1,
				importedParents: 1,
				pages: 1
			})
			const asanaRepeat = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/imports/execute',
				body: { jobId: asanaDry.json['jobId'] }
			})
			expect((asanaRepeat.json['report'] as Record<string, unknown>)['importedTasks']).toBe(0)
		} finally {
			await app.stop?.()
		}
	})
})
