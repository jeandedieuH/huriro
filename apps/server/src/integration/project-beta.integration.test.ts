/**
 * Project-first beta integration (Tasks & Projects v2, T2.1–T2.7):
 * metadata/features/archive/favorites, overview counts, estimate and label
 * validation, state retirement with remap, saved-view sharing, cycle drafts and
 * manual completion race safety, project pages access, and the last-manager guard.
 */
import { beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { TestDb } from '@huriro/test-utils'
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

async function createProject(
	app: App,
	fixture: Fixture,
	body: Record<string, unknown>
): Promise<Record<string, unknown>> {
	const res = await req(app, fixture, {
		method: 'POST',
		path: '/api/v1/projects',
		headers: { 'idempotency-key': randomUUID() },
		body
	})
	expect(res.status).toBe(201)
	return res.json
}

async function createTask(
	app: App,
	fixture: Fixture,
	body: Record<string, unknown>,
	userId = fixture.ownerId
): Promise<Record<string, unknown>> {
	const res = await apiRequest(app, {
		workspaceId: fixture.workspaceId,
		userId,
		method: 'POST',
		path: '/api/v1/tasks',
		headers: { 'idempotency-key': randomUUID() },
		body
	})
	expect(res.status).toBe(201)
	return res.json
}

describe('project-first beta (PostgreSQL 19)', () => {
	test('defaults, metadata, favorites, archive/restore and overview counts', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const created = await createProject(app, fixture, { key: 'BET', name: 'Beta Project' })
			const projectId = String(created['id'])
			const features = created['features'] as Record<string, boolean>
			expect(features['overview']).toBe(true)
			expect(features['tasks']).toBe(true)
			expect(features['views']).toBe(true)
			expect(features['pages']).toBe(true)
			expect(features['cycles']).toBe(false)
			expect(features['milestones']).toBe(false)
			expect(features['updates']).toBe(false)
			expect(features['intake']).toBe(false)
			expect(created['estimatePreset']).toBe('numeric')

			// Update metadata + features; invalid lead rejected.
			const badLead = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}`,
				body: { leadUserId: fixture.outsiderId, version: 1 }
			})
			expect(badLead.status).toBe(422)

			const patch = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}`,
				body: {
					goal: 'Ship project-first beta',
					icon: '🚀',
					cover: 'ocean',
					timezone: 'UTC',
					leadUserId: fixture.memberAId,
					features: { cycles: true, updates: true },
					version: 1
				}
			})
			expect(patch.status).toBe(200)
			expect(patch.json['leadUserId']).toBe(fixture.memberAId)
			expect(patch.json['goal']).toBe('Ship project-first beta')
			expect((patch.json['features'] as Record<string, boolean>)['cycles']).toBe(true)
			expect(Number(patch.json['featuresVersion'])).toBeGreaterThan(1)
			// Legacy cycle switch mirrors the feature flag.
			expect(patch.json['cycleEnabled']).toBe(true)

			// Favorite → snapshot carries it for the owner only.
			const fav = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/favorite`
			})
			expect(fav.status).toBe(200)
			const snap = await req(app, fixture, { path: '/api/v1/sync/snapshot' })
			expect(snap.status).toBe(200)
			const favorites = snap.json['projectFavorites'] as { projectId: string }[]
			expect(favorites.some((f) => f.projectId === projectId)).toBe(true)
			const memberSnap = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				path: '/api/v1/sync/snapshot'
			})
			expect(
				(memberSnap.json['projectFavorites'] as { projectId: string }[]).some(
					(f) => f.projectId === projectId
				)
			).toBe(false)

			// Archive excludes from active directory and exposes in archive index; restore reverses it.
			const archived = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}`,
				body: { archived: true, version: Number(patch.json['version']) }
			})
			expect(archived.status).toBe(200)
			expect(archived.json['archivedAt']).not.toBeNull()
			const activeList = await req(app, fixture, { path: '/api/v1/projects' })
			expect((activeList.json['data'] as { id: string }[]).some((p) => p.id === projectId)).toBe(false)
			const archivedList = await req(app, fixture, { path: '/api/v1/projects/archived' })
			expect((archivedList.json['data'] as { id: string }[]).some((p) => p.id === projectId)).toBe(true)
			const restored = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}`,
				body: { archived: false, version: Number(archived.json['version']) }
			})
			expect(restored.status).toBe(200)
			expect(restored.json['archivedAt']).toBeNull()

			// Overview counts: open + overdue + blocked + completed; cancelled excluded from denominator.
			const statusesRes = await req(app, fixture, { path: `/api/v1/projects/${projectId}/statuses` })
			const statuses = statusesRes.json['data'] as { id: string; category: string; isDefault: boolean }[]
			const done = statuses.find((s) => s.category === 'completed')!
			const blockedTarget = await createTask(app, fixture, {
				projectId,
				title: 'Blocked task',
				dueDate: '2020-01-01'
			})
			const blocker = await createTask(app, fixture, { projectId, title: 'Blocker task' })
			const rel = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${String(blocker['id'])}/relations`,
				headers: { 'idempotency-key': randomUUID() },
				body: { targetTaskId: blockedTarget['id'], kind: 'blocks' }
			})
			expect(rel.status).toBe(201)
			const completedTask = await createTask(app, fixture, {
				projectId,
				title: 'Completed task',
				statusId: done.id,
				estimate: 5
			})
			expect(completedTask['closedAt']).not.toBeNull()

			const overview = await req(app, fixture, { path: `/api/v1/projects/${projectId}/overview` })
			expect(overview.status).toBe(200)
			const counts = overview.json['counts'] as Record<string, number>
			expect(counts['total']).toBe(3)
			expect(counts['completed']).toBe(1)
			expect(counts['open']).toBe(2)
			expect(counts['overdue']).toBe(1)
			expect(counts['blocked']).toBe(1)
			expect(overview.json['zeroScope']).toBe(false)
			expect((overview.json['progress'] as Record<string, unknown>)['percentCompleted']).toBe(33)
			expect(overview.json['health']).toBeNull()
		} finally {
			await app.stop()
		}
	})

	test('estimate presets preserve old values; project label availability restricts new assignments; state retirement remaps', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, {
				key: 'WFL',
				name: 'Workflow',
				estimatePreset: 'points'
			})
			const projectId = String(project['id'])
			const statusesRes = await req(app, fixture, { path: `/api/v1/projects/${projectId}/statuses` })
			const statuses = statusesRes.json['data'] as { id: string; name: string; category: string }[]
			const done = statuses.find((s) => s.category === 'completed')!

			const invalidEstimate = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId, title: 'Bad estimate', estimate: 4 }
			})
			expect(invalidEstimate.status).toBe(422)
			const task = await createTask(app, fixture, {
				projectId,
				title: 'Point estimate',
				estimate: 5
			})

			// Switch to "none": existing estimate stays, changing it is rejected.
			const nonePreset = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}`,
				body: { estimatePreset: 'none', version: Number(project['version']) }
			})
			expect(nonePreset.status).toBe(200)
			const keep = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${String(task['id'])}`,
				body: { title: 'Renamed', version: Number(task['version']) }
			})
			expect(keep.status).toBe(200)
			expect(keep.json['estimate']).toBe(5)
			const change = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${String(task['id'])}`,
				body: { estimate: 3, version: Number(keep.json['version']) }
			})
			expect(change.status).toBe(422)

			// Labels: restrict to L1; task created before restriction with L2 keeps it.
			const l1Res = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/labels',
				body: { name: 'alpha' }
			})
			const l2Res = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/labels',
				body: { name: 'beta' }
			})
			expect(l1Res.status).toBe(201)
			const l1 = String(l1Res.json['id'])
			const l2 = String(l2Res.json['id'])
			const beforeRestrict = await createTask(app, fixture, {
				projectId,
				title: 'Legacy label',
				labelIds: [l2]
			})
			const projectNow = await req(app, fixture, { path: `/api/v1/projects/${projectId}/labels` })
			expect(projectNow.status).toBe(200)
			const setLabels = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/projects/${projectId}/labels`,
				body: { labelIds: [l1], restricted: true }
			})
			expect(setLabels.status).toBe(200)
			const disallowed = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId, title: 'New with hidden label', labelIds: [l2] }
			})
			expect(disallowed.status).toBe(422)
			const allowed = await createTask(app, fixture, {
				projectId,
				title: 'New with available label',
				labelIds: [l1]
			})
			expect(allowed['labelIds']).toEqual([l1])
			const legacyKeep = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${String(beforeRestrict['id'])}`,
				body: { title: 'Legacy renamed', version: Number(beforeRestrict['version']) }
			})
			expect(legacyKeep.status).toBe(200)
			expect(legacyKeep.json['labelIds']).toEqual([l2])

			// Custom state retirement requires remap while in use, then remaps tasks.
			const custom = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/statuses`,
				body: { name: 'Review', category: 'started' }
			})
			expect(custom.status).toBe(201)
			const customId = String(custom.json['id'])
			const inReview = await createTask(app, fixture, {
				projectId,
				title: 'In review',
				statusId: customId
			})
			const noRemap = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/statuses/${customId}/retire`,
				body: { version: Number(custom.json['version']) }
			})
			expect(noRemap.status).toBe(422)
			const retired = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/statuses/${customId}/retire`,
				body: { remapToStatusId: done.id, version: Number(custom.json['version']) }
			})
			expect(retired.status).toBe(200)
			expect(retired.json['remappedTaskCount']).toBe(1)
			const remapped = await req(app, fixture, { path: `/api/v1/tasks/${String(inReview['id'])}` })
			expect((remapped.json['task'] as Record<string, unknown>)['statusId']).toBe(done.id)
		} finally {
			await app.stop()
		}
	})

	test('saved views are private by default, share/unshare cleanly, and favorites are per-user', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, { key: 'VWS', name: 'Views' })
			const created = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/views',
				body: { name: 'My private view', projectId: project['id'], layout: 'board' }
			})
			expect(created.status).toBe(201)
			expect(created.json['isShared']).toBe(false)
			const viewId = String(created.json['id'])

			const asMember = () =>
				apiRequest(app, {
					workspaceId: fixture.workspaceId,
					userId: fixture.memberAId,
					path: '/api/v1/views'
				})
			expect((await asMember()).json['data']).toHaveLength(0)

			const shared = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/views/${viewId}`,
				body: { isShared: true, version: Number(created.json['version']) }
			})
			expect(shared.status).toBe(200)
			const memberViews = await asMember()
			expect((memberViews.json['data'] as { id: string }[]).some((v) => v.id === viewId)).toBe(true)

			// Non-owner cannot edit or unshare the view, but can favorite it.
			const memberEdit = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				method: 'PATCH',
				path: `/api/v1/views/${viewId}`,
				body: { name: 'Hijack', version: Number(shared.json['version']) }
			})
			expect(memberEdit.status).toBe(403)
			const fav = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				method: 'POST',
				path: `/api/v1/views/${viewId}/favorite`
			})
			expect(fav.status).toBe(200)

			const unshared = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/views/${viewId}`,
				body: { isShared: false, version: Number(shared.json['version']) }
			})
			expect(unshared.status).toBe(200)
			expect((await asMember()).json['data']).toHaveLength(0)
		} finally {
			await app.stop()
		}
	})

	test('cycle drafts, scheduling, completion preview, and single-effect manual completion', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, {
				key: 'CYC',
				name: 'Cycles',
				cycleEnabled: true
			})
			const projectId = String(project['id'])

			const draft = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/cycles',
				body: { projectId, name: 'Unscheduled draft' }
			})
			expect(draft.status).toBe(201)
			expect(draft.json['isDraft']).toBe(true)
			expect(draft.json['startsAt']).toBeNull()
			expect(draft.json['status']).toBe('planned')

			const badSchedule = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/cycles/${String(draft.json['id'])}`,
				body: { isDraft: false, version: Number(draft.json['version']) }
			})
			expect(badSchedule.status).toBe(422)

			const scheduled = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/cycles/${String(draft.json['id'])}`,
				body: {
					startsAt: '2026-01-05',
					endsAt: '2026-01-18',
					isDraft: false,
					status: 'active',
					version: Number(draft.json['version'])
				}
			})
			expect(scheduled.status).toBe(200)
			expect(scheduled.json['status']).toBe('active')

			// Only one active cycle per project.
			const secondActive = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/cycles',
				body: {
					projectId,
					name: 'Another active',
					status: 'active',
					startsAt: '2026-02-01',
					endsAt: '2026-02-14'
				}
			})
			expect(secondActive.status).toBe(409)

			const cycleId = String(scheduled.json['id'])
			const task = await createTask(app, fixture, {
				projectId,
				title: 'Carry me over',
				cycleId,
				estimate: 3
			})
			const doneTask = await createTask(app, fixture, {
				projectId,
				title: 'Finished in cycle',
				cycleId,
				estimate: 2
			})
			const statuses = (await req(app, fixture, { path: `/api/v1/projects/${projectId}/statuses` })).json[
				'data'
			] as { id: string; category: string }[]
			const doneStatus = statuses.find((s) => s.category === 'completed')!
			await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${String(doneTask['id'])}`,
				body: { statusId: doneStatus.id, version: Number(doneTask['version']) }
			})

			const preview = await req(app, fixture, {
				path: `/api/v1/cycles/${cycleId}/completion-preview?rolloverMode=next_cycle`
			})
			expect(preview.status).toBe(200)
			expect(preview.json['unfinishedCount']).toBe(1)
			expect(preview.json['unfinishedEstimate']).toBe(3)
			expect(preview.json['willCreateNextCycle']).toBe(true)

			const complete = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/cycles/${cycleId}/complete`,
				body: { version: Number(scheduled.json['version']), rolloverMode: 'next_cycle' }
			})
			expect(complete.status).toBe(200)
			expect(complete.json['rolledOverCount']).toBe(1)
			expect((complete.json['cycle'] as Record<string, unknown>)['status']).toBe('completed')
			const targetCycleId = String(complete.json['targetCycleId'])

			// A racing/duplicate manual completion fails instead of rolling twice.
			const duplicate = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/cycles/${cycleId}/complete`,
				body: {
					version: Number((complete.json['cycle'] as Record<string, unknown>)['version']),
					rolloverMode: 'next_cycle'
				}
			})
			expect(duplicate.status).toBe(409)

			// Unfinished task moved to the created successor; completed stays in the closed cycle.
			const moved = await req(app, fixture, { path: `/api/v1/tasks/${String(task['id'])}` })
			expect((moved.json['task'] as Record<string, unknown>)['cycleId']).toBe(targetCycleId)
			const stayed = await req(app, fixture, { path: `/api/v1/tasks/${String(doneTask['id'])}` })
			expect((stayed.json['task'] as Record<string, unknown>)['cycleId']).toBe(cycleId)
		} finally {
			await app.stop()
		}
	})

	test('project pages link existing docs without granting access; last manager guard', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, { key: 'PGS', name: 'Pages' })
			const projectId = String(project['id'])
			const doc = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/docs',
				headers: { 'idempotency-key': randomUUID() },
				body: { title: 'Acceptance brief', markdown: 'Brief body' }
			})
			expect(doc.status).toBe(201)
			const pageId = String(doc.json['id'])

			const linked = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/pages`,
				body: { pageId, pinned: true }
			})
			expect(linked.status).toBe(201)
			const pages = await req(app, fixture, { path: `/api/v1/projects/${projectId}/pages` })
			expect((pages.json['data'] as { pageId: string }[]).some((p) => p.pageId === pageId)).toBe(true)

			const overview = await req(app, fixture, { path: `/api/v1/projects/${projectId}/overview` })
			expect((overview.json['pages'] as { pageId: string }[]).some((p) => p.pageId === pageId)).toBe(true)

			const unlinked = await req(app, fixture, {
				method: 'DELETE',
				path: `/api/v1/projects/${projectId}/pages/${pageId}`
			})
			expect(unlinked.status).toBe(200)
			// Unlinking preserves the original document.
			const docStill = await req(app, fixture, { path: `/api/v1/docs/${pageId}` })
			expect(docStill.status).toBe(200)

			// Private project manager guard: member creates a private project (gets manage),
			// grants manager to another member, then the last remaining manager cannot be revoked.
			const privateRes = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'PRV', name: 'Private', visibility: 'private' }
			})
			expect(privateRes.status).toBe(201)
			const privateId = String(privateRes.json['id'])
			const acls = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				path: `/api/v1/acl?resourceType=project&resourceId=${privateId}`
			})
			expect(acls.status).toBe(200)
			const aclRows = acls.json['data'] as { id: string; permission: string; principalId: string }[]
			expect(aclRows.some((a) => a.permission === 'manage' && a.principalId === fixture.memberAId)).toBe(true)

			const grantB = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/acl',
				body: {
					resourceType: 'project',
					resourceId: privateId,
					principalType: 'user',
					principalId: fixture.memberBId,
					permission: 'manage'
				}
			})
			expect(grantB.status).toBe(200)
			const aclIds = (grantB.json as { id: string }).id
			const ownerRow = aclRows.find((a) => a.principalId === fixture.memberAId)!
			// Removing A's manage is allowed while B is a manager.
			const revokeA = await req(app, fixture, {
				method: 'DELETE',
				path: `/api/v1/acl/${ownerRow.id}`
			})
			expect(revokeA.status).toBe(200)
			// Now B is the last valid manager; removing it conflicts.
			const revokeB = await req(app, fixture, {
				method: 'DELETE',
				path: `/api/v1/acl/${aclIds}`
			})
			expect(revokeB.status).toBe(409)
		} finally {
			await app.stop()
		}
	})
})
