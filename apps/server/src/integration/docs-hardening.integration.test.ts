/**
 * Integration coverage for the docs hardening batch: content replacement
 * endpoint, locked-page delete/move rejection, private-child export
 * filtering, llms.txt indexing gating, and public unlock rate limiting.
 */
import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { TestDb } from '@huriro/test-utils'
import { unzipSync } from 'fflate'
import { createCollabRuntime, startRealtime } from '../realtime'
import { InProcessPubSub } from '../realtime/pubsub'
import { apiRequest, createIntegrationServer, getTestDb, seedM1Fixture } from './test-harness'

setDefaultTimeout(25_000)

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

async function createDoc(
	app: unknown,
	fixture: { workspaceId: string; ownerId: string },
	body: Record<string, unknown>
): Promise<{ status: number; json: Record<string, unknown> }> {
	return apiRequest(app as never, {
		method: 'POST',
		path: '/api/v1/docs',
		workspaceId: fixture.workspaceId,
		userId: fixture.ownerId,
		body
	}) as never
}

describe('Docs hardening batch (PostgreSQL 19 + FORCE RLS)', () => {
	test('PUT /docs/:id/content replaces markdown content and validates input', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const created = await createDoc(app, fixture, {
			title: 'Content Replace Target',
			visibility: 'workspace',
			markdown: 'Original body text.'
		})
		expect(created.status).toBe(201)
		const pageId = String(created.json['id'])

		const replaced = await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${pageId}/content`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { markdown: '# Replacement\n\nNew body content.', origin: 'test:replace' }
		})
		expect(replaced.status).toBe(200)

		const detail = await apiRequest(app, {
			path: `/api/v1/docs/${pageId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		expect(detail.status).toBe(200)
		expect(String(detail.json['plainText'])).toContain('New body content.')
		expect(String(detail.json['plainText'])).not.toContain('Original body text.')

		// Neither markdown nor prosemirrorJson -> 422 validation_failed
		const empty = await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${pageId}/content`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { origin: 'test:empty' }
		})
		expect(empty.status).toBe(422)

		// javascript: URLs inside prosemirrorJson are sanitized away
		const dirty = await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${pageId}/content`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: {
				prosemirrorJson: {
					type: 'doc',
					content: [
						{
							type: 'paragraph',
							content: [
								{
									type: 'text',
									text: 'clickme',
									marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]
								}
							]
						}
					]
				}
			}
		})
		expect(dirty.status).toBe(200)
		const afterDirty = await apiRequest(app, {
			path: `/api/v1/docs/${pageId}/export?format=markdown`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		expect(String(afterDirty.json['markdown'] ?? '')).not.toContain('javascript:')
	})

	test('locked pages reject content replace, move, and delete with 409 doc_locked', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const created = await createDoc(app, fixture, {
			title: 'Locked Target',
			visibility: 'workspace',
			markdown: 'Lock me.'
		})
		expect(created.status).toBe(201)
		const pageId = String(created.json['id'])

		const lock = await apiRequest(app, {
			method: 'PATCH',
			path: `/api/v1/docs/${pageId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { isLocked: true, version: 1 }
		})
		expect(lock.status).toBe(200)

		const replaceLocked = await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${pageId}/content`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { markdown: 'nope' }
		})
		expect(replaceLocked.status).toBe(409)

		const moveLocked = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/${pageId}/move`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { parentId: null, version: 2 }
		})
		expect(moveLocked.status).toBe(409)

		const deleteLocked = await apiRequest(app, {
			method: 'DELETE',
			path: `/api/v1/docs/${pageId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() }
		})
		expect(deleteLocked.status).toBe(409)
	})

	test('delete of a subtree containing a locked descendant is rejected', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const parent = await createDoc(app, fixture, { title: 'Parent Tree', visibility: 'workspace' })
		expect(parent.status).toBe(201)
		const parentId = String(parent.json['id'])
		const child = await createDoc(app, fixture, {
			title: 'Locked Child',
			parentId,
			visibility: 'workspace'
		})
		expect(child.status).toBe(201)
		const childId = String(child.json['id'])

		await apiRequest(app, {
			method: 'PATCH',
			path: `/api/v1/docs/${childId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { isLocked: true, version: 1 }
		})

		const deleteParent = await apiRequest(app, {
			method: 'DELETE',
			path: `/api/v1/docs/${parentId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() }
		})
		expect(deleteParent.status).toBe(409)
	})

	test('rich zip export excludes private children the actor cannot access', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const parent = await createDoc(app, fixture, {
			title: 'Export Parent',
			visibility: 'workspace',
			markdown: 'parent body'
		})
		const parentId = String(parent.json['id'])
		await createDoc(app, fixture, {
			title: 'Visible Child',
			parentId,
			visibility: 'workspace',
			markdown: 'visible child body'
		})
		await createDoc(app, fixture, {
			title: 'Private Child',
			parentId,
			visibility: 'private',
			markdown: 'secret child body'
		})

		// memberB has no ACL on the private child: export must not leak it
		const zipRes = await app.handle(
			new Request(`http://localhost/api/v1/docs/${parentId}/export?format=zip&includeChildren=true`, {
				headers: {
					'x-huriro-client': 'huriro-test',
					'x-workspace-id': fixture.workspaceId,
					'x-test-user-id': fixture.memberBId
				}
			})
		)
		expect(zipRes.status).toBe(200)
		const entries = Object.keys(unzipSync(new Uint8Array(await zipRes.arrayBuffer())))
		const joined = entries.join('\n')
		expect(joined).toContain('visible')
		expect(joined).not.toContain('private')
	})

	test('llms.txt only lists pages with allowSearchIndexing enabled', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const doc = await createDoc(app, fixture, {
			title: 'Indexing Gated Guide',
			visibility: 'workspace',
			markdown: 'gated body'
		})
		expect(doc.status).toBe(201)
		const docId = String(doc.json['id'])

		const [wsRow] = await db.owner<{ slug: string }[]>`
			SELECT slug::text AS slug FROM workspaces WHERE id = ${fixture.workspaceId}
		`
		const wsSlug = wsRow!.slug

		// Indexable from the start -> present in llms.txt
		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { publicSlug: 'gated-guide', allowSearchIndexing: true }
		})
		const indexableRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/llms.txt`)
		)
		expect(indexableRes.status).toBe(200)
		expect(await indexableRes.text()).toContain('Indexing Gated Guide')

		// Flip indexing off -> either absent from the listing or the whole feed
		// 404s when no indexable shares remain (both honor the contract).
		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { allowSearchIndexing: false }
		})
		const gatedRes = await app.handle(new Request(`http://localhost/api/v1/public/docs/${wsSlug}/llms.txt`))
		if (gatedRes.status === 200) {
			expect(await gatedRes.text()).not.toContain('Indexing Gated Guide')
		} else {
			expect(gatedRes.status).toBe(404)
		}
	})

	test('public doc unlock endpoint rate-limits brute-force attempts', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const doc = await createDoc(app, fixture, {
			title: 'Rate Limited Doc',
			visibility: 'workspace',
			markdown: 'protected body'
		})
		const docId = String(doc.json['id'])
		const [wsRow] = await db.owner<{ slug: string }[]>`
			SELECT slug::text AS slug FROM workspaces WHERE id = ${fixture.workspaceId}
		`
		const wsSlug = wsRow!.slug

		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { publicSlug: 'rate-limited-doc', password: 'correct-horse' }
		})

		let lastStatus = 0
		for (let i = 0; i < 11; i++) {
			const res = await app.handle(
				new Request(`http://localhost/api/v1/public/docs/${wsSlug}/rate-limited-doc/unlock`, {
					method: 'POST',
					headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.99' },
					body: JSON.stringify({ password: 'wrong' })
				})
			)
			lastStatus = res.status
		}
		// 10/min budget: the 11th brute-force attempt must be rejected with 429.
		expect(lastStatus).toBe(429)
	})

	test('PATCH with a nonexistent coverFileId returns 404 instead of crashing', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const created = await createDoc(app, fixture, { title: 'Cover Target', visibility: 'workspace' })
		expect(created.status).toBe(201)
		const pageId = String(created.json['id'])

		// Regression: the lookup used to reference files.deleted_at, a column
		// that does not exist — every cover update 500'd with a SQL error.
		const res = await apiRequest(app, {
			method: 'PATCH',
			path: `/api/v1/docs/${pageId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { coverFileId: randomUUID(), version: 1 }
		})
		expect(res.status).toBe(404)
		expect(String(res.json['code'] ?? '')).toBe('not_found')
	})

	test('reordering a root page inside a teamspace preserves its teamspaceId', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const tsRes = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/teamspaces',
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { name: 'Reorder Space', visibility: 'open' }
		})
		expect(tsRes.status).toBe(201)
		const teamspaceId = String(tsRes.json['id'])

		const pageA = await createDoc(app, fixture, {
			title: 'Teamspace Page A',
			visibility: 'workspace',
			teamspaceId
		})
		expect(pageA.status).toBe(201)
		const pageAId = String(pageA.json['id'])
		expect(String(pageA.json['teamspaceId'] ?? '')).toBe(teamspaceId)

		// Regression: a root-level reorder used to compute nextTeamspaceId=null
		// and silently eject the page (and its subtree) from the teamspace.
		const move = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/${pageAId}/move`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { parentId: null, version: 1 }
		})
		expect(move.status).toBe(200)
		expect(String((move.json['page'] as Record<string, unknown>)['teamspaceId'] ?? '')).toBe(teamspaceId)

		const detail = await apiRequest(app, {
			path: `/api/v1/docs/${pageAId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		expect(String((detail.json['page'] as Record<string, unknown>)['teamspaceId'] ?? '')).toBe(teamspaceId)
	})

	test('PATCH synced-block markdown with a live collab bridge commits without self-deadlock', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const secret = 'hardening-synced-secret'
		const pubsub = new InProcessPubSub()
		const collab = createCollabRuntime({
			sql: db.app,
			pubsub,
			ticketSecret: secret,
			debounceMs: 120,
			maxDebounceMs: 250
		})
		const { app, auth } = createIntegrationServer(db, {
			collabBridge: collab.bridge,
			collabTicketSecret: secret,
			pubsub
		})
		const rt = startRealtime({ port: 0, sql: db.app, auth, pubsub, collab })

		try {
			const createRes = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/docs/synced-blocks',
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				body: { title: 'Bridge Block', markdown: 'before bridge update' }
			})
			expect(createRes.status).toBe(201)
			const blockId = String(createRes.json['id'])
			const version = Number(createRes.json['version'])

			// Regression: applying the markdown replacement through the bridge
			// inside the metadata transaction self-deadlocked on the
			// doc_synced_blocks row lock — the request never completed.
			const patch = await apiRequest(app, {
				method: 'PATCH',
				path: `/api/v1/docs/synced-blocks/${blockId}`,
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				headers: { 'idempotency-key': randomUUID() },
				body: { markdown: 'after bridge update', version }
			})
			expect(patch.status).toBe(200)

			// The bridge writes asynchronously post-commit: wait for persistence.
			const deadline = Date.now() + 5000
			let plainText = ''
			while (Date.now() < deadline) {
				const fetched = await apiRequest(app, {
					path: `/api/v1/docs/synced-blocks/${blockId}`,
					workspaceId: fixture.workspaceId,
					userId: fixture.ownerId
				})
				expect(fetched.status).toBe(200)
				plainText = String(fetched.json['plainText'] ?? '')
				if (plainText.includes('after bridge update')) break
				await new Promise((r) => setTimeout(r, 100))
			}
			expect(plainText).toContain('after bridge update')
			expect(plainText).not.toContain('before bridge update')
		} finally {
			await rt.stop().catch(() => {})
			await pubsub.close()
		}
	})

	test('public slug can be reused after revoke and auto-revokes on workspace->private transition', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		const [wsRow] = await db.owner<{ slug: string }[]>`
			SELECT slug::text AS slug FROM workspaces WHERE id = ${fixture.workspaceId}
		`
		const wsSlug = wsRow!.slug

		const docA = await createDoc(app, fixture, { title: 'Doc A', visibility: 'workspace' })
		const docB = await createDoc(app, fixture, { title: 'Doc B', visibility: 'workspace' })
		const docAId = String(docA.json['id'])
		const docBId = String(docB.json['id'])

		const pubA = await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docAId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { publicSlug: 'reusable-slug' }
		})
		expect(pubA.status).toBe(200)

		// Switching Doc A to private auto-revokes its public share and releases the slug.
		const privA = await apiRequest(app, {
			method: 'PATCH',
			path: `/api/v1/docs/${docAId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { visibility: 'private', version: 1 }
		})
		expect(privA.status).toBe(200)

		const afterPrivate = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/reusable-slug`)
		)
		expect(afterPrivate.status).toBe(404)

		// Doc B can now reuse `reusable-slug`.
		const pubB = await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docBId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { publicSlug: 'reusable-slug' }
		})
		expect(pubB.status).toBe(200)
	})

	test('signed unlock cookie persists access and invalidates on password rotation', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		const [wsRow] = await db.owner<{ slug: string }[]>`
			SELECT slug::text AS slug FROM workspaces WHERE id = ${fixture.workspaceId}
		`
		const wsSlug = wsRow!.slug

		const doc = await createDoc(app, fixture, {
			title: 'Cookie Protected Doc',
			visibility: 'workspace',
			markdown: 'Top secret body'
		})
		const docId = String(doc.json['id'])

		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { publicSlug: 'cookie-doc', password: 'initial-password-123' }
		})

		const unlockRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/cookie-doc/unlock`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.10' },
				body: JSON.stringify({ password: 'initial-password-123' })
			})
		)
		expect(unlockRes.status).toBe(200)
		const setCookie = unlockRes.headers.get('set-cookie') ?? ''
		expect(setCookie).toContain('huriro_pub_doc=')
		expect(setCookie).toContain('HttpOnly')
		const cookiePair = setCookie.split(';')[0] ?? ''

		const persistedRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/cookie-doc`, {
				headers: { cookie: cookiePair }
			})
		)
		expect(persistedRes.status).toBe(200)
		const persistedBody = (await persistedRes.json()) as { passwordRequired: boolean; html: string }
		expect(persistedBody.passwordRequired).toBe(false)
		expect(persistedBody.html).toContain('Top secret body')

		// Rotating the password bumps share version and invalidates old cookie.
		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { password: 'rotated-password-456' }
		})
		const staleRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/cookie-doc`, {
				headers: { cookie: cookiePair }
			})
		)
		expect(staleRes.status).toBe(200)
		const staleBody = (await staleRes.json()) as { passwordRequired: boolean }
		expect(staleBody.passwordRequired).toBe(true)
	})

	test('public asset route enforces reference + scan safety and raster-only inline disposition', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { MemoryBlobStorage } = await import('../modules/files')
		const storage = new MemoryBlobStorage()
		const { app } = createIntegrationServer(db, { blobStorage: storage })
		const [wsRow] = await db.owner<{ slug: string }[]>`
			SELECT slug::text AS slug FROM workspaces WHERE id = ${fixture.workspaceId}
		`
		const wsSlug = wsRow!.slug

		const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
		const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')

		const insertFile = async (
			filename: string,
			contentType: string,
			bytes: Uint8Array,
			scanStatus: string
		) => {
			const id = randomUUID()
			const quarantineKey = `quarantine/${fixture.workspaceId}/${id}`
			const storageKey = `files/${fixture.workspaceId}/${id}`
			await storage.putQuarantine(quarantineKey, bytes)
			await storage.promoteToFiles(quarantineKey, storageKey, bytes)
			await db!.owner`
				INSERT INTO files (id, workspace_id, uploaded_by, storage_key, filename, content_type, byte_size, checksum, scan_status)
				VALUES (${id}, ${fixture.workspaceId}, ${fixture.ownerId}, ${storageKey}, ${filename}, ${contentType}, ${bytes.byteLength}, 'abc', ${scanStatus})
			`
			return id
		}

		const cleanPngId = await insertFile('photo.png', 'image/png', pngBytes, 'clean')
		const cleanSvgId = await insertFile('diagram.svg', 'image/svg+xml', svgBytes, 'clean')
		const unrefFileId = await insertFile('other.png', 'image/png', pngBytes, 'clean')
		const infectedFileId = await insertFile('bad.png', 'image/png', pngBytes, 'infected')

		const doc = await createDoc(app, fixture, { title: 'Asset Doc', visibility: 'workspace' })
		const docId = String(doc.json['id'])
		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docId}/content`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: {
				prosemirrorJson: {
					type: 'doc',
					content: [
						{ type: 'embed', attrs: { url: '', fileId: cleanPngId, kind: 'image', title: 'Photo' } },
						{ type: 'embed', attrs: { url: '', fileId: cleanSvgId, kind: 'file', title: 'Diagram' } },
						{ type: 'embed', attrs: { url: '', fileId: infectedFileId, kind: 'image', title: 'Bad' } }
					]
				}
			}
		})
		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${docId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { publicSlug: 'asset-doc' }
		})

		const pngRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/asset-doc/assets/${cleanPngId}`)
		)
		expect(pngRes.status).toBe(200)
		expect(pngRes.headers.get('content-disposition')).toContain('inline;')

		const svgRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/asset-doc/assets/${cleanSvgId}`)
		)
		expect(svgRes.status).toBe(200)
		expect(svgRes.headers.get('content-disposition')).toContain('attachment;')
		expect(svgRes.headers.get('content-security-policy')).toContain('sandbox')

		const unrefRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/asset-doc/assets/${unrefFileId}`)
		)
		expect(unrefRes.status).toBe(404)

		const badRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsSlug}/asset-doc/assets/${infectedFileId}`)
		)
		expect(badRes.status).toBe(403)
	})

	test('DOCX export and hierarchical ZIP export with bundled assets work end-to-end', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { MemoryBlobStorage } = await import('../modules/files')
		const storage = new MemoryBlobStorage()
		const { app } = createIntegrationServer(db, { blobStorage: storage })

		const fileId = randomUUID()
		const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
		const quarantineKey = `quarantine/${fixture.workspaceId}/${fileId}`
		const storageKey = `files/${fixture.workspaceId}/${fileId}`
		await storage.putQuarantine(quarantineKey, bytes)
		await storage.promoteToFiles(quarantineKey, storageKey, bytes)
		await db.owner`
			INSERT INTO files (id, workspace_id, uploaded_by, storage_key, filename, content_type, byte_size, checksum, scan_status)
			VALUES (${fileId}, ${fixture.workspaceId}, ${fixture.ownerId}, ${storageKey}, 'logo.png', 'image/png', ${bytes.byteLength}, 'abc', 'clean')
		`

		const root = await createDoc(app, fixture, {
			title: 'Root Guide',
			slug: 'root-guide',
			visibility: 'workspace'
		})
		const rootId = String(root.json['id'])
		const child = await createDoc(app, fixture, {
			title: 'Child Guide',
			slug: 'child-guide',
			parentId: rootId,
			visibility: 'workspace'
		})
		const childId = String(child.json['id'])
		await createDoc(app, fixture, {
			title: 'Grandchild',
			slug: 'grandchild',
			parentId: childId,
			visibility: 'workspace',
			markdown: 'Deep content'
		})
		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${rootId}/content`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: {
				prosemirrorJson: {
					type: 'doc',
					content: [{ type: 'embed', attrs: { url: '', fileId, kind: 'image', title: 'Logo' } }]
				}
			}
		})

		const docxRes = await app.handle(
			new Request(`http://localhost/api/v1/docs/${rootId}/export?format=docx`, {
				headers: {
					'x-huriro-client': 'huriro-test',
					'x-workspace-id': fixture.workspaceId,
					'x-test-user-id': fixture.ownerId
				}
			})
		)
		expect(docxRes.status).toBe(200)
		expect(docxRes.headers.get('content-type')).toContain(
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
		)
		const docxEntries = Object.keys(unzipSync(new Uint8Array(await docxRes.arrayBuffer())))
		expect(docxEntries).toContain('word/document.xml')

		const zipRes = await app.handle(
			new Request(
				`http://localhost/api/v1/docs/${rootId}/export?format=zip&includeChildren=true&includeAssets=true`,
				{
					headers: {
						'x-huriro-client': 'huriro-test',
						'x-workspace-id': fixture.workspaceId,
						'x-test-user-id': fixture.ownerId
					}
				}
			)
		)
		expect(zipRes.status).toBe(200)
		const zipEntries = Object.keys(unzipSync(new Uint8Array(await zipRes.arrayBuffer())))
		expect(zipEntries).toContain('export-manifest.json')
		expect(zipEntries).toContain('root-guide/child-guide/grandchild.md')
		expect(zipEntries.some((name) => name.startsWith('assets/') && name.endsWith('-logo.png'))).toBe(true)
	})

	test('ACL upsert-by-principal, PATCH /acl/:id, and last-manager guard on private docs', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const priv = await createDoc(app, fixture, { title: 'Private Doc', visibility: 'private' })
		const docId = String(priv.json['id'])

		// Re-granting the same principal updates in place instead of duplicating.
		const first = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/acl',
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: {
				resourceType: 'doc_page',
				resourceId: docId,
				principalType: 'user',
				principalId: fixture.memberBId,
				permission: 'read'
			}
		})
		expect(first.status).toBe(200)
		const aclId = String(first.json['id'])

		const second = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/acl',
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: {
				resourceType: 'doc_page',
				resourceId: docId,
				principalType: 'user',
				principalId: fixture.memberBId,
				permission: 'write'
			}
		})
		expect(second.status).toBe(200)
		expect(String(second.json['id'])).toBe(aclId)
		expect(String(second.json['permission'])).toBe('write')

		const patched = await apiRequest(app, {
			method: 'PATCH',
			path: `/api/v1/acl/${aclId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { permission: 'comment' }
		})
		expect(patched.status).toBe(200)
		expect(String(patched.json['permission'])).toBe('comment')

		// Removing the owner's sole manage ACL on a private doc must be blocked with 409.
		const listRes = await apiRequest(app, {
			path: `/api/v1/acl?resourceType=doc_page&resourceId=${docId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		const rows =
			(listRes.json['data'] as Array<{ id: string; principalId: string; permission: string }>) ?? []
		const ownerManage = rows.find((r) => r.principalId === fixture.ownerId && r.permission === 'manage')
		expect(ownerManage).toBeDefined()
		const delLast = await apiRequest(app, {
			method: 'DELETE',
			path: `/api/v1/acl/${ownerManage!.id}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		expect(delLast.status).toBe(409)
	})
})
