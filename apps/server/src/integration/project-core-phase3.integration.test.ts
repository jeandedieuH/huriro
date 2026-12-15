/**
 * Tasks & Projects v2 Phase 3 integration (PostgreSQL 19 / Testcontainers):
 * modules + same-project edges + archive + cross-project move clears,
 * collaboration (comments/replies/reactions/activity/links/pages/subscriptions/
 * duplicate), intake config + guest submission + decisions, analytics counts
 * and atomic spreadsheet batch updates.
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

describe('core project management phase 3 (PostgreSQL 19)', () => {
	test('modules: same-project guard, archive, detail progress, cross-project move clears refs', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'MOD', { features: { modules: true } })
			const projectId = String(project['id'])
			const other = await createProject(app, fixture, 'OTH')
			const otherId = String(other['id'])
			const moduleRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/modules`,
				body: {
					name: 'Offline onboarding',
					status: 'in_progress',
					memberIds: [fixture.memberAId],
					leadUserId: fixture.memberAId,
					links: [{ title: 'Spec', url: 'https://example.com/spec' }]
				}
			})
			expect(moduleRes.status).toBe(201)
			const module = moduleRes.json as Record<string, unknown>
			expect(module['memberIds']).toEqual([fixture.memberAId])

			const otherModuleRes = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${otherId}/modules`,
				body: { name: 'Other module' }
			})
			const otherModule = otherModuleRes.json as Record<string, unknown>

			const task = await createTask(app, fixture, { projectId, title: 'Task one' })
			const taskId = String(task['id'])
			const foreign = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/tasks/${taskId}/modules`,
				body: { moduleIds: [String(otherModule['id'])], version: 1 }
			})
			expect(foreign.status).toBe(422)

			const linked = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/tasks/${taskId}/modules`,
				body: { moduleIds: [String(module['id'])], version: 1 }
			})
			expect(linked.status).toBe(200)
			expect((linked.json['task'] as Record<string, unknown>)['moduleIds']).toEqual([String(module['id'])])

			const detail = await req(app, fixture, {
				path: `/api/v1/projects/${projectId}/modules/${String(module['id'])}`
			})
			expect(detail.status).toBe(200)
			expect(detail.json['progress']).toMatchObject({ total: 1, open: 1, completed: 0 })
			expect((detail.json['tasks'] as { id: string }[]).some((t) => t.id === taskId)).toBe(true)

			// Archive prevents NEW task links.
			const archived = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}/modules/${String(module['id'])}`,
				body: { archived: true, version: Number(module['version']) }
			})
			expect(archived.status).toBe(200)
			const task2 = await createTask(app, fixture, { projectId, title: 'Task two' })
			const archivedLink = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/tasks/${String(task2['id'])}/modules`,
				body: { moduleIds: [String(module['id'])], version: 1 }
			})
			expect(archivedLink.status).toBe(422)

			// Unarchive, attach cycle + parent + module then preview a cross-project move.
			await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/projects/${projectId}/modules/${String(module['id'])}`,
				body: { archived: false, version: Number(archived.json['version']) }
			})
			const cycle = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/cycles',
				body: { projectId, name: 'Sprint', startsAt: '2026-01-01', endsAt: '2026-01-14', isDraft: false }
			})
			const cycleId = String(cycle.json['id'])
			const parent = await createTask(app, fixture, { projectId, title: 'Parent' })
			const taskBeforeMove = (await req(app, fixture, { path: `/api/v1/tasks/${taskId}` })).json as {
				task: { version: number }
			}
			const moved = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${taskId}`,
				body: {
					parentId: parent['id'],
					cycleId,
					version: taskBeforeMove.task.version
				}
			})
			expect(moved.status).toBe(200)
			const preview = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/move-preview`,
				body: { projectId: otherId }
			})
			expect(preview.status).toBe(200)
			const clears = preview.json['clears'] as Record<string, unknown>
			expect(clears['cycleId']).toBe(true)
			expect(clears['parentId']).toBe(true)
			expect(clears['moduleIds']).toEqual([String(module['id'])])

			const taskAfterLink = (await req(app, fixture, { path: `/api/v1/tasks/${taskId}` })).json as {
				task: { version: number }
			}
			const movedRes = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${taskId}`,
				body: {
					projectId: otherId,
					version: taskAfterLink.task.version
				}
			})
			expect(movedRes.status).toBe(200)
			expect(movedRes.json['projectId']).toBe(otherId)
			expect(movedRes.json['parentId']).toBeNull()
			expect(movedRes.json['cycleId']).toBeNull()
			expect(movedRes.json['moduleIds']).toEqual([])
		} finally {
			await app.stop()
		}
	})

	test('collaboration: replies, reactions, activity, links/pages/subscription and duplicate isolation', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'COL')
			const projectId = String(project['id'])
			const task = await createTask(app, fixture, { projectId, title: 'Discuss me' })
			const taskId = String(task['id'])

			const root = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/comments`,
				headers: { 'idempotency-key': randomUUID() },
				body: { bodyText: 'Root comment' }
			})
			expect(root.status).toBe(201)
			const rootId = String(root.json['id'])
			const reply = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/comments`,
				headers: { 'idempotency-key': randomUUID() },
				body: { bodyText: 'Reply', parentCommentId: rootId }
			})
			expect(reply.status).toBe(201)
			expect(reply.json['parentCommentId']).toBe(rootId)

			const reaction = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/comments/${rootId}/reactions`,
				body: { emoji: '👍' }
			})
			expect(reaction.status).toBe(200)
			expect((reaction.json['reactions'] as { emoji: string; userIds: string[] }[])[0]?.userIds).toContain(
				fixture.ownerId
			)
			const removedReaction = await req(app, fixture, {
				method: 'DELETE',
				path: `/api/v1/tasks/${taskId}/comments/${rootId}/reactions/${encodeURIComponent('👍')}`
			})
			expect(removedReaction.status).toBe(200)
			expect((removedReaction.json['reactions'] as unknown[]).length).toBe(0)

			const updatedComment = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${taskId}/comments/${rootId}`,
				body: { bodyText: 'Root edited', version: Number(root.json['version']) }
			})
			expect(updatedComment.status).toBe(200)
			expect(updatedComment.json['bodyText']).toBe('Root edited')

			const link = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/links`,
				body: { url: 'https://example.com/design', title: 'Design doc' }
			})
			expect(link.status).toBe(201)
			expect((await req(app, fixture, { path: `/api/v1/tasks/${taskId}/links` })).json['data']).toHaveLength(
				1
			)
			await req(app, fixture, {
				method: 'DELETE',
				path: `/api/v1/tasks/${taskId}/links/${String(link.json['id'])}` // prettier-ignore
			})

			const doc = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/docs',
				headers: { 'idempotency-key': randomUUID() },
				body: { title: 'Acceptance brief', markdown: 'Body' }
			})
			const pageId = String(doc.json['id'])
			const linkedPage = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/pages`,
				body: { pageId }
			})
			expect(linkedPage.status).toBe(201)
			const pages = await req(app, fixture, { path: `/api/v1/tasks/${taskId}/pages` })
			expect((pages.json['data'] as { pageId: string }[])[0]?.pageId).toBe(pageId)

			const sub = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/tasks/${taskId}/subscription`,
				body: { subscribed: true, muted: true }
			})
			expect(sub.status).toBe(200)
			expect(sub.json).toMatchObject({ subscribed: true, muted: true })
			expect((await req(app, fixture, { path: `/api/v1/tasks/${taskId}/subscription` })).json['muted']).toBe(
				true
			)

			const patched = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${taskId}`,
				body: { priority: 3, version: 1 }
			})
			expect(patched.status).toBe(200)
			const activity = await req(app, fixture, { path: `/api/v1/tasks/${taskId}/activity` })
			expect(activity.status).toBe(200)
			const kinds = (activity.json['data'] as { kind: string }[]).map((a) => a.kind)
			expect(kinds).toContain('created')
			expect(kinds).toContain('updated')

			const duplicate = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/duplicate`,
				headers: { 'idempotency-key': randomUUID() },
				body: { include: { priority: true, description: false, assignee: false } }
			})
			expect(duplicate.status).toBe(201)
			expect(duplicate.json['id']).not.toBe(taskId)
			expect(duplicate.json['priority']).toBe(3)
			const dupId = String(duplicate.json['id'])
			const dupActivity = await req(app, fixture, { path: `/api/v1/tasks/${dupId}/activity` })
			expect((dupActivity.json['data'] as { kind: string }[]).map((a) => a.kind)).toContain('duplicated')
			const dupSub = // a duplicated task must not silently inherit original subscribers
				await req(app, fixture, { path: `/api/v1/tasks/${dupId}/subscription` })
			expect(dupSub.json['subscribed']).toBe(true) // creator auto-subscribe only
		} finally {
			await app.stop()
		}
	})

	test('intake config, guest submission without backlog visibility, decisions and analytics', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'INT', {
				features: { intake: true, modules: true },
				visibility: 'workspace'
			})
			const projectId = String(project['id'])
			const statuses = (await req(app, fixture, { path: `/api/v1/projects/${projectId}/statuses` })).json[
				'data'
			] as { id: string; isDefault: boolean; category: string }[]
			const defaultStatus = statuses.find((s) => s.isDefault)!
			const doneStatus = statuses.find((s) => s.category === 'completed')!

			const cfgRes = await req(app, fixture, {
				method: 'PUT',
				path: `/api/v1/projects/${projectId}/intake/config`,
				body: {
					allowedSubmitterRoles: ['owner', 'admin', 'member', 'guest'],
					reviewerUserIds: [fixture.memberAId],
					defaultStatusId: defaultStatus.id,
					defaultLabelIds: []
				}
			})
			expect(cfgRes.status).toBe(200)
			expect(cfgRes.json['allowedSubmitterRoles'] as string[]).toContain('guest')

			// Guest submits without project read/task write: submission creates a pending request.
			const guestSubmit = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.guestId,
				method: 'POST',
				path: `/api/v1/projects/${projectId}/intake/requests`,
				headers: { 'idempotency-key': randomUUID() },
				body: { title: 'Guest request', descriptionText: 'Please add dark mode' }
			})
			expect(guestSubmit.status).toBe(201)
			expect(guestSubmit.json['state']).toBe('pending')
			const guestTaskId = String(guestSubmit.json['id'])
			// Guest cannot read the backlog list.
			const guestList = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.guestId,
				path: `/api/v1/tasks?projectId=${projectId}`
			})
			expect([403, 200]).toContain(guestList.status)
			if (guestList.status === 200) {
				expect((guestList.json['data'] as { id: string }[]).some((t) => t.id === guestTaskId)).toBe(false)
			}

			// Replaying the same Idempotency-Key returns the same request.
			const key = randomUUID()
			const submitBody = { title: 'Replay-safe request' }
			const first = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/intake/requests`,
				headers: { 'idempotency-key': key },
				body: submitBody
			})
			const second = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/intake/requests`,
				headers: { 'idempotency-key': key },
				body: submitBody
			})
			expect(first.status).toBe(201)
			expect(second.json['id']).toBe(first.json['id'])

			const pending = await req(app, fixture, {
				path: `/api/v1/projects/${projectId}/intake?state=pending`
			})
			expect(pending.status).toBe(200)
			expect(pending.json as unknown as unknown[]).toHaveLength(2)

			const module = (
				await req(app, fixture, {
					method: 'POST',
					path: `/api/v1/projects/${projectId}/modules`,
					body: { name: 'Intake module' }
				})
			).json as Record<string, unknown>
			// Request info keeps request pending and records the note.
			const info = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${guestTaskId}/triage`,
				body: { action: 'request_info', note: 'Which screens?', version: 1 }
			})
			expect(info.status).toBe(200)
			expect(info.json['triageStatus']).toBe('pending')
			const pendingAfterInfo = await req(app, fixture, {
				path: `/api/v1/projects/${projectId}/intake?state=pending`
			})
			const guestRequest = (
				pendingAfterInfo.json as unknown as {
					task: { id: string }
					outcome: { infoRequestNote: string | null }
				}[]
			).find((r) => r.task.id === guestTaskId)!
			expect(guestRequest.outcome.infoRequestNote).toBe('Which screens?')

			// Accept into chosen state + module; second decision is rejected.
			const accept = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${guestTaskId}/triage`,
				body: {
					action: 'accept',
					statusId: defaultStatus.id,
					assigneeId: fixture.memberAId,
					moduleIds: [String(module['id'])],
					version: Number(info.json['version'])
				}
			})
			expect(accept.status).toBe(200)
			expect(accept.json['triageStatus']).toBe('accepted')
			expect(accept.json['moduleIds']).toEqual([String(module['id'])])
			const secondAccept = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${guestTaskId}/triage`,
				body: { action: 'accept', version: Number(accept.json['version']) }
			})
			expect(secondAccept.status).toBe(409)

			// Complete the accepted task; analytics exclude cancelled from denominator,
			// count workload once, and return null percentages when there is no scope.
			await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${guestTaskId}`,
				body: { statusId: doneStatus.id, estimate: 5, version: Number(accept.json['version']) }
			})
			const analytics = await req(app, fixture, { path: `/api/v1/projects/${projectId}/analytics` })
			expect(analytics.status).toBe(200)
			expect(analytics.json['scope']).toMatchObject({
				total: 1,
				completed: 1,
				open: 0,
				cancelled: 0,
				denominator: 1,
				percentCompleted: 100,
				totalEstimate: 5
			})
			expect(analytics.json['workload']).toHaveLength(1)
			expect((analytics.json['deliveryTrend'] as unknown[]).length).toBeGreaterThan(0)

			// Declined/merged history is discoverable under resolved.
			const third = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/projects/${projectId}/intake/requests`,
				body: { title: 'Decline me' }
			})
			const thirdTaskId = String(third.json['id'])
			await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${thirdTaskId}/triage`,
				body: { action: 'decline', reason: 'Not in scope', version: 1 }
			})
			const resolved = await req(app, fixture, {
				path: `/api/v1/projects/${projectId}/intake?state=resolved`
			})
			const declined = (
				resolved.json as unknown as { task: { id: string }; outcome: { state: string; reason: string } }[]
			).find((r) => r.task.id === thirdTaskId)
			expect(declined?.outcome.state).toBe('declined')
			expect(declined?.outcome.reason).toBe('Not in scope')
		} finally {
			await app.stop()
		}
	})

	test('spreadsheet batch updates are atomic: one stale row rolls back the whole batch', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const project = await createProject(app, fixture, 'TBL')
			const projectId = String(project['id'])
			const t1 = await createTask(app, fixture, { projectId, title: 'Row one' })
			const t2 = await createTask(app, fixture, { projectId, title: 'Row two' })
			const bad = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks/batch',
				body: {
					updates: [
						{ taskId: t1['id'], version: 1, patch: { title: 'Changed one' } },
						{ taskId: t2['id'], version: 99, patch: { title: 'Changed two' } }
					]
				}
			})
			expect(bad.status).toBe(409)
			const afterBad = (await req(app, fixture, { path: `/api/v1/tasks/${String(t1['id'])}` })).json as {
				task: { title: string }
			}
			expect(afterBad.task.title).toBe('Row one')
			const ok = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks/batch',
				body: {
					updates: [
						{ taskId: t1['id'], version: 1, patch: { title: 'Changed one', priority: 2 } },
						{ taskId: t2['id'], version: 1, patch: { title: 'Changed two' } }
					]
				}
			})
			expect(ok.status).toBe(200)
			expect((ok.json['data'] as { title: string }[]).map((t) => t.title)).toEqual([
				'Changed one',
				'Changed two'
			])
		} finally {
			await app.stop()
		}
	})
})
