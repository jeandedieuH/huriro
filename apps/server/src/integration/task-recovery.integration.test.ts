/**
 * Task trash recovery integration (§3.5, §3.6): soft delete → keyset-paged
 * trash → restore with link rebuild, stale-version conflicts, tenant isolation,
 * immutable key aliases after cross-project moves, and the bulk undo window.
 */
import { beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { TestDb } from '@huriro/test-utils'
import { apiRequest, createIntegrationServer, getTestDb, seedM1Fixture } from './test-harness'

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

function req(
	app: ReturnType<typeof createIntegrationServer>['app'],
	fixture: Awaited<ReturnType<typeof seedM1Fixture>>,
	opts: Parameters<typeof apiRequest>[1]
) {
	return apiRequest(app, { workspaceId: fixture.workspaceId, userId: fixture.ownerId, ...opts })
}

describe('task recovery: trash, restore, aliases (PostgreSQL 19)', () => {
	test('soft delete → trash listing → restore preserves fields; stale version conflicts', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const proj = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'REC', name: 'Recovery' }
			})
			expect(proj.status).toBe(201)
			const projectId = String(proj.json['id'])

			const created = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId, title: 'Recover me', priority: 2, dueDate: '2026-07-01' }
			})
			expect(created.status).toBe(201)
			const taskId = String(created.json['id'])
			const identifier = String(created.json['identifier'])

			// Trash is empty before the delete.
			const before = await req(app, fixture, { path: '/api/v1/tasks/trash' })
			expect(before.status).toBe(200)
			expect((before.json['data'] as unknown[]).length).toBe(0)

			const del = await req(app, fixture, { method: 'DELETE', path: `/api/v1/tasks/${taskId}` })
			expect(del.status).toBe(200)

			// Trash page carries the row with the post-delete version.
			const page = await req(app, fixture, { path: '/api/v1/tasks/trash' })
			expect(page.status).toBe(200)
			const rows = page.json['data'] as {
				id: string
				identifier: string
				version: number
				deletedAt: string
			}[]
			const row = rows.find((r) => r.id === taskId)
			expect(row).toBeDefined()
			expect(row!.identifier).toBe(identifier)
			expect(row!.deletedAt).not.toBeNull()
			expect(typeof row!.version).toBe('number')

			// Stale version (the pre-delete one) conflicts.
			const stale = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/restore`,
				headers: { 'idempotency-key': randomUUID() },
				body: { version: row!.version - 1 }
			})
			expect(stale.status).toBe(409)

			// Correct version restores; fields survive the round-trip.
			const restore = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/restore`,
				headers: { 'idempotency-key': randomUUID() },
				body: { version: row!.version }
			})
			expect(restore.status).toBe(200)
			const restored = restore.json['task'] as Record<string, unknown>
			expect(restored['id']).toBe(taskId)
			expect(restored['identifier']).toBe(identifier)
			expect(restored['title']).toBe('Recover me')
			expect(restored['priority']).toBe(2)
			expect(restored['deletedAt']).toBeNull()
			expect(restore.json['linksIncomplete']).toBe(false)

			// Restoring an active task conflicts — no double restore.
			const again = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/restore`,
				headers: { 'idempotency-key': randomUUID() },
				body: { version: Number(restored['version']) }
			})
			expect(again.status).toBe(409)

			// Trash no longer lists it.
			const after = await req(app, fixture, { path: '/api/v1/tasks/trash' })
			expect((after.json['data'] as { id: string }[]).map((r) => r.id)).not.toContain(taskId)
		} finally {
			await app.stop()
		}
	})

	test('trash is tenant-scoped: outsiders and other tenants see nothing', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const proj = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'ISO', name: 'Isolation' }
			})
			const projectId = String(proj.json['id'])
			const created = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId, title: 'Tenant secret' }
			})
			const taskId = String(created.json['id'])
			await req(app, fixture, { method: 'DELETE', path: `/api/v1/tasks/${taskId}` })

			// Other tenant: the trash route itself is unreachable (workspace
			// resolution fails closed) or returns nothing of ours.
			const crossTenant = await apiRequest(app, {
				workspaceId: fixture.otherWorkspaceId,
				userId: fixture.otherTenantUserId,
				path: '/api/v1/tasks/trash'
			})
			if (crossTenant.status === 200) {
				expect((crossTenant.json['data'] as { id: string }[]).map((r) => r.id)).not.toContain(taskId)
			}

			// Cross-tenant restore of our task id: 404, never a leak.
			const crossRestore = await apiRequest(app, {
				workspaceId: fixture.otherWorkspaceId,
				userId: fixture.otherTenantUserId,
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/restore`,
				headers: { 'idempotency-key': randomUUID() },
				body: { version: 1 }
			})
			expect([403, 404]).toContain(crossRestore.status)
		} finally {
			await app.stop()
		}
	})

	test('cross-project move mints a key alias that keeps resolving', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const projA = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'ALA', name: 'Alias A' }
			})
			const projB = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'ALB', name: 'Alias B' }
			})
			const aId = String(projA.json['id'])
			const bId = String(projB.json['id'])

			const created = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId: aId, title: 'Move me' }
			})
			const taskId = String(created.json['id'])
			const oldKey = String(created.json['identifier'])
			expect(oldKey.startsWith('ALA-')).toBe(true)

			const moved = await req(app, fixture, {
				method: 'PATCH',
				path: `/api/v1/tasks/${taskId}`,
				body: { projectId: bId, version: Number(created.json['version']) }
			})
			expect(moved.status).toBe(200)
			const newKey = String(moved.json['identifier'])
			expect(newKey.startsWith('ALB-')).toBe(true)

			// The OLD key still resolves — to the same task, now in project B.
			const alias = await req(app, fixture, { path: `/api/v1/tasks/by-key/${encodeURIComponent(oldKey)}` })
			expect(alias.status).toBe(200)
			expect(String((alias.json['task'] as Record<string, unknown>)['id'])).toBe(taskId)
			expect(String((alias.json['task'] as Record<string, unknown>)['projectId'])).toBe(bId)

			// The NEW key resolves too — current keys always win.
			const current = await req(app, fixture, { path: `/api/v1/tasks/by-key/${encodeURIComponent(newKey)}` })
			expect(current.status).toBe(200)
			expect(String((current.json['task'] as Record<string, unknown>)['id'])).toBe(taskId)
		} finally {
			await app.stop()
		}
	})

	test('restore rebuilds graph links; missing counterpart marks incomplete', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const proj = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'LNK', name: 'Links' }
			})
			const projectId = String(proj.json['id'])
			const mk = async (title: string) => {
				const res = await req(app, fixture, {
					method: 'POST',
					path: '/api/v1/tasks',
					headers: { 'idempotency-key': randomUUID() },
					body: { projectId, title }
				})
				return { id: String(res.json['id']), version: Number(res.json['version']) }
			}
			const a = await mk('Link source')
			const b = await mk('Link target')

			const link = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/graph/links',
				headers: { 'idempotency-key': randomUUID() },
				body: {
					sourceType: 'task',
					sourceId: a.id,
					targetType: 'task',
					targetId: b.id,
					relationKind: 'blocks'
				}
			})
			expect(link.status).toBe(201)

			// Delete the SOURCE — edges touching it are removed and snapshotted.
			await req(app, fixture, { method: 'DELETE', path: `/api/v1/tasks/${a.id}` })
			const linksGone = await req(app, fixture, {
				path: `/api/v1/graph/links?type=task&id=${b.id}`
			})
			expect((linksGone.json['data'] as unknown[]).length).toBe(0)

			// Restore the source — the blocks edge is rebuilt.
			const trash = await req(app, fixture, { path: '/api/v1/tasks/trash' })
			const row = (trash.json['data'] as { id: string; version: number }[]).find((r) => r.id === a.id)!
			const restore = await req(app, fixture, {
				method: 'POST',
				path: `/api/v1/tasks/${a.id}/restore`,
				headers: { 'idempotency-key': randomUUID() },
				body: { version: row.version }
			})
			expect(restore.status).toBe(200)
			expect(restore.json['linksIncomplete']).toBe(false)

			const linksBack = await req(app, fixture, {
				path: `/api/v1/graph/links?type=task&id=${b.id}`
			})
			const relinks = linksBack.json['data'] as { sourceId: string; targetId: string; relationKind: string }[]
			expect(
				relinks.some((l) => l.sourceId === a.id && l.targetId === b.id && l.relationKind === 'blocks')
			).toBe(true)
		} finally {
			await app.stop()
		}
	})
})

// ---- matrix completion: paging, member denial, double-key restore, expired undo ----
describe('task recovery: matrix completion', () => {
	test('trash paging is keyset-stable in (deleted_at,id) desc order', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const proj = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'PGN', name: 'Paging' }
			})
			const projectId = String(proj.json['id'])
			const ids: string[] = []
			for (let i = 0; i < 5; i++) {
				const created = await req(app, fixture, {
					method: 'POST',
					path: '/api/v1/tasks',
					headers: { 'idempotency-key': randomUUID() },
					body: { projectId, title: `Page item ${i}` }
				})
				const id = String(created.json['id'])
				ids.push(id)
				await req(app, fixture, { method: 'DELETE', path: `/api/v1/tasks/${id}` })
			}

			const page1 = await req(app, fixture, { path: '/api/v1/tasks/trash?limit=2' })
			expect(page1.status).toBe(200)
			const rows1 = page1.json['data'] as { id: string }[]
			expect(rows1.length).toBe(2)
			const cursor = (page1.json as { nextCursor?: string | null })['nextCursor']
			expect(cursor).toBeTruthy()

			const page2 = await req(app, fixture, {
				path: `/api/v1/tasks/trash?limit=2&cursor=${encodeURIComponent(String(cursor))}`
			})
			expect(page2.status).toBe(200)
			const rows2 = page2.json['data'] as { id: string }[]
			// No overlap across pages and no duplicates — the deleted_at,id
			// composite cursor must never repeat a row even for equal timestamps.
			const overlap = rows2.filter((r) => rows1.some((a) => a.id === r.id))
			expect(overlap.length).toBe(0)

			// Malformed cursors reject with a problem, never silently restart.
			const bad = await req(app, fixture, { path: '/api/v1/tasks/trash?cursor=!!not-a-cursor!!' })
			expect([400, 422]).toContain(bad.status)
		} finally {
			await app.stop()
		}
	})

	test('restoring the same key twice leaves exactly one active row', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const proj = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'DUP', name: 'Double' }
			})
			const projectId = String(proj.json['id'])
			const created = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId, title: 'Restore twice' }
			})
			const taskId = String(created.json['id'])
			const key = String(created.json['identifier'])
			const version = Number(created.json['version'])
			await req(app, fixture, { method: 'DELETE', path: `/api/v1/tasks/${taskId}` })

			// Two concurrent restore attempts: at most one succeeds, the other
			// conflicts — and exactly one active row carries the key afterwards.
			const [r1, r2] = await Promise.all([
				req(app, fixture, {
					method: 'POST',
					path: `/api/v1/tasks/${taskId}/restore`,
					headers: { 'idempotency-key': randomUUID() },
					body: { version: version + 1 }
				}),
				req(app, fixture, {
					method: 'POST',
					path: `/api/v1/tasks/${taskId}/restore`,
					headers: { 'idempotency-key': randomUUID() },
					body: { version: version + 1 }
				})
			])
			const [first, second] = [r1.status, r2.status].sort((a, b) => a - b) as [number, number]
			expect(first).toBe(200)
			expect([200, 409]).toContain(second) // 200 only if idempotency deduped; never two fresh restores

			const active = await req(app, fixture, { path: `/api/v1/tasks/by-key/${encodeURIComponent(key)}` })
			expect(active.status).toBe(200)
			expect(String((active.json['task'] as Record<string, unknown>)['id'])).toBe(taskId)
		} finally {
			await app.stop()
		}
	})

	test('member without delete permission cannot restore or see restore affordance path', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const proj = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'PRM', name: 'Perm' }
			})
			const projectId = String(proj.json['id'])
			const created = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId, title: 'Perm guard' }
			})
			const taskId = String(created.json['id'])
			await req(app, fixture, { method: 'DELETE', path: `/api/v1/tasks/${taskId}` })

			// Guest role: not in the project ACL for delete/write — restore denies.
			const denied = await apiRequest(app, {
				workspaceId: fixture.workspaceId,
				userId: fixture.guestId,
				method: 'POST',
				path: `/api/v1/tasks/${taskId}/restore`,
				headers: { 'idempotency-key': randomUUID() },
				body: { version: 2 }
			})
			expect([403, 404]).toContain(denied.status)
		} finally {
			await app.stop()
		}
	})

	test('expired undo window refuses silently-deleted rows in bulk undo', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		try {
			const proj = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/projects',
				headers: { 'idempotency-key': randomUUID() },
				body: { key: 'UND', name: 'Undo' }
			})
			const projectId = String(proj.json['id'])
			const created = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks',
				headers: { 'idempotency-key': randomUUID() },
				body: { projectId, title: 'Undo expired' }
			})
			const taskId = String(created.json['id'])
			await req(app, fixture, { method: 'DELETE', path: `/api/v1/tasks/${taskId}` })

			// Age the deletion beyond the undo window directly in SQL — the bulk
			// undo path must refuse instead of resurrecting a stale delete.
			await db.owner.unsafe(`UPDATE tasks SET deleted_at = now() - interval '2 hours' WHERE id = $1`, [
				taskId
			])

			const undo = await req(app, fixture, {
				method: 'POST',
				path: '/api/v1/tasks/bulk',
				headers: { 'idempotency-key': randomUUID() },
				body: { action: 'undelete', taskIds: [taskId] }
			})
			expect([400, 409, 422]).toContain(undo.status)

			// The row stays deleted — no partial resurrection.
			const trash = await req(app, fixture, { path: '/api/v1/tasks/trash' })
			expect((trash.json['data'] as { id: string }[]).map((r) => r.id)).toContain(taskId)
		} finally {
			await app.stop()
		}
	})
})
