/**
 * W3 whiteboard integration tests: per-viewer entity cards, graph lifecycle,
 * sticky conversion deny/undo, board search privacy, and channel board access.
 */
import { beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { TestDb } from '@huriro/test-utils'
import { unzipSync } from 'fflate'
import { drainOutboxOnce } from '../worker'
import { apiRequest, createIntegrationServer, getTestDb, seedM1Fixture } from './test-harness'

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

describe('W3 whiteboard integration (PostgreSQL 19 + FORCE RLS)', () => {
	test('cards collapse denied metadata, entity links reconcile, conversion denies private projects, search and channel boards enforce ACLs', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app, pubsub } = createIntegrationServer(db)

		const publicProject = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/projects',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { key: 'W3PUB', name: 'W3 Public', visibility: 'workspace' }
		})
		const privateProject = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/projects',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { key: 'W3SEC', name: 'W3 Secret', visibility: 'private' }
		})
		expect(publicProject.status).toBe(201)
		expect(privateProject.status).toBe(201)
		const publicProjectId = String(publicProject.json['id'])
		const privateProjectId = String(privateProject.json['id'])

		const createTask = async (projectId: string, title: string) => {
			const res = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/tasks',
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				body: { projectId, title }
			})
			expect(res.status).toBe(201)
			return String(res.json['id'])
		}
		const publicTaskId = await createTask(publicProjectId, 'Public board card task')
		const privateTaskId = await createTask(privateProjectId, 'Secret acquisition task')

		const board = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/docs/whiteboards',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			headers: { 'idempotency-key': randomUUID() },
			body: { title: 'W3 integration board', visibility: 'workspace' }
		})
		expect(board.status).toBe(201)
		const boardId = String(board.json['id'])

		const memberBHandle = fixture.memberBEmail.split('@')[0] ?? fixture.memberBEmail
		const ops = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/ops`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: {
				ops: [
					{
						op: 'create',
						element: {
							id: 'card-public',
							type: 'entity_card',
							entityType: 'task',
							entityId: publicTaskId,
							x: 0,
							y: 0,
							w: 240,
							h: 120
						}
					},
					{
						op: 'create',
						element: {
							id: 'card-private',
							type: 'entity_card',
							entityType: 'task',
							entityId: privateTaskId,
							x: 280,
							y: 0,
							w: 240,
							h: 120
						}
					},
					{
						op: 'create',
						element: { id: 'sticky-1', type: 'sticky', x: 0, y: 180, w: 220, h: 220 },
						text: 'Convert this board sticky'
					},
					{
						op: 'create',
						element: { id: 'sticky-mention', type: 'sticky', x: 260, y: 180, w: 220, h: 220 },
						text: `Follow up @${memberBHandle}`
					}
				]
			}
		})
		expect(ops.status).toBe(200)

		const cardsPath = `/api/v1/docs/pages/${boardId}/board/cards?ids=task:${publicTaskId},task:${privateTaskId}`
		const cardsA = await apiRequest(app, {
			path: cardsPath,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId
		})
		expect(cardsA.status).toBe(200)
		const rowsA = cardsA.json['data'] as Record<string, unknown>[]
		expect(rowsA.find((r) => r['entityId'] === privateTaskId)?.['visible']).toBe(true)

		const cardsB = await apiRequest(app, {
			path: cardsPath,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId
		})
		expect(cardsB.status).toBe(200)
		const rowsB = cardsB.json['data'] as Record<string, unknown>[]
		expect(rowsB.find((r) => r['entityId'] === publicTaskId)?.['visible']).toBe(true)
		const privateRow = rowsB.find((r) => r['entityId'] === privateTaskId)
		expect(privateRow?.['visible']).toBe(false)
		expect(privateRow?.['title']).toBeUndefined()
		expect(privateRow?.['deepLink']).toBeUndefined()

		const linksBefore = await apiRequest(app, {
			path: `/api/v1/graph/links?type=doc_page&id=${boardId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId
		})
		expect(linksBefore.status).toBe(200)
		const beforeTargets = (linksBefore.json['data'] as { targetType: string; targetId: string }[]).map(
			(l) => `${l.targetType}:${l.targetId}`
		)
		expect(beforeTargets).toContain(`task:${publicTaskId}`)
		expect(beforeTargets).toContain(`task:${privateTaskId}`)

		const deletePrivateCard = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/ops`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { ops: [{ op: 'delete', ids: ['card-private'] }] }
		})
		expect(deletePrivateCard.status).toBe(200)
		const linksAfter = await apiRequest(app, {
			path: `/api/v1/graph/links?type=doc_page&id=${boardId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId
		})
		const afterTargets = (linksAfter.json['data'] as { targetType: string; targetId: string }[]).map(
			(l) => `${l.targetType}:${l.targetId}`
		)
		expect(afterTargets).toContain(`task:${publicTaskId}`)
		expect(afterTargets).not.toContain(`task:${privateTaskId}`)

		const deniedConversion = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/convert-stickies`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId,
			headers: { 'idempotency-key': randomUUID() },
			body: { elementIds: ['sticky-1'], projectId: privateProjectId }
		})
		expect(deniedConversion.status).toBe(403)

		const converted = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/convert-stickies`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { elementIds: ['sticky-1'], projectId: publicProjectId }
		})
		expect(converted.status).toBe(200)
		expect((converted.json['converted'] as unknown[]).length).toBe(1)
		const undoToken = String(converted.json['undoToken'])
		const undo = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/undo-sticky-conversion`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { undoToken }
		})
		expect(undo.status).toBe(200)

		const boardComment = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/${boardId}/comments`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			headers: { 'idempotency-key': randomUUID() },
			body: {
				anchorKind: 'board',
				boardElementId: 'card-public',
				boardX: 4,
				boardY: 4,
				bodyText: `Please inspect this card @${memberBHandle}`
			}
		})
		expect(boardComment.status).toBe(201)

		await drainOutboxOnce(db.app, pubsub, { onlyWorkspaceId: fixture.workspaceId })
		const notifRes = await apiRequest(app, {
			path: '/api/v1/notifications',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId
		})
		expect(notifRes.status).toBe(200)
		const boardNotifs = (
			notifRes.json['data'] as {
				kind: string
				entityId: string
				metadata: Record<string, unknown>
			}[]
		).filter((n) => n.kind === 'doc.mentioned' && n.entityId === boardId)
		expect(
			boardNotifs.some((n) => n.metadata['deepLink'] === '/docs/w3-integration-board#el-card-public')
		).toBe(true)
		expect(
			boardNotifs.some((n) => n.metadata['deepLink'] === '/docs/w3-integration-board#el-sticky-mention')
		).toBe(true)

		const boardSearch = await apiRequest(app, {
			path: '/api/v1/search?q=type%3Aboard%20Convert',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId
		})
		expect(boardSearch.status).toBe(200)
		const boardHit = (boardSearch.json['hits'] as { entityId: string; deepLink: string }[]).find(
			(h) => h.entityId === boardId
		)
		expect(boardHit?.deepLink).toMatch(/^\/docs\/w3-integration-board/)

		const privateBoard = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/docs/whiteboards',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			headers: { 'idempotency-key': randomUUID() },
			body: { title: 'secret whiteboard acquisition', visibility: 'private' }
		})
		expect(privateBoard.status).toBe(201)
		await drainOutboxOnce(db.app, pubsub, { onlyWorkspaceId: fixture.workspaceId })
		const privateSearchB = await apiRequest(app, {
			path: '/api/v1/search?q=type%3Aboard%20acquisition',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId
		})
		expect(
			(privateSearchB.json['hits'] as { entityId: string }[]).some(
				(h) => h.entityId === String(privateBoard.json['id'])
			)
		).toBe(false)

		const channel = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/chat/channels',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { kind: 'public', name: `w3-board-${randomUUID().slice(0, 8)}`, topic: 'Board test' }
		})
		expect(channel.status).toBe(201)
		const channelId = String(channel.json['id'])
		const ensured = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/chat/channels/${channelId}/canvas`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { kind: 'whiteboard' }
		})
		expect(ensured.status).toBe(200)
		expect(ensured.json['pageKind']).toBe('whiteboard')

		const channelBoardB = await apiRequest(app, {
			path: `/api/v1/chat/channels/${channelId}/canvas?kind=whiteboard`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId
		})
		expect(channelBoardB.status).toBe(200)
		expect(channelBoardB.json['exists']).toBe(true)

		const outsiderBoard = await apiRequest(app, {
			path: `/api/v1/chat/channels/${channelId}/canvas?kind=whiteboard`,
			workspaceId: fixture.workspaceId,
			userId: fixture.outsiderId,
			email: fixture.outsiderEmail
		})
		expect([403, 404]).toContain(outsiderBoard.status)

		// A workspace member who is not in a private channel must not be able to
		// read its board merely because whiteboards live under the docs ACL.
		const privateChannel = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/chat/channels',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { kind: 'private', name: `w3-secboard-${randomUUID().slice(0, 8)}`, topic: 'Private board test' }
		})
		expect(privateChannel.status).toBe(201)
		const privateChannelId = String(privateChannel.json['id'])
		const privateEnsured = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/chat/channels/${privateChannelId}/canvas`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { kind: 'whiteboard' }
		})
		expect(privateEnsured.status).toBe(200)
		const nonMemberPrivateBoard = await apiRequest(app, {
			path: `/api/v1/chat/channels/${privateChannelId}/canvas?kind=whiteboard`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId
		})
		expect([403, 404]).toContain(nonMemberPrivateBoard.status)
	})

	test('nested whiteboard child supports create, board content guard, duplicate, publish and rich export', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const parentRes = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/docs',
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { title: 'Nested Parent', visibility: 'workspace', markdown: '# Parent\n\nParent body.' }
		})
		expect(parentRes.status).toBe(201)
		const parentId = String(parentRes.json['id'])
		const parentSlug = String(parentRes.json['slug'])

		const boardRes = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/docs/whiteboards',
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { title: 'Nested Board', parentId, background: 'grid' }
		})
		expect(boardRes.status).toBe(201)
		expect(boardRes.json['parentId']).toBe(parentId)
		expect(boardRes.json['pageKind']).toBe('whiteboard')
		expect(boardRes.json['depth']).toBe(1)
		const boardId = String(boardRes.json['id'])
		const boardSlug = String(boardRes.json['slug'])

		const ops = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/ops`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: {
				ops: [
					{
						op: 'create',
						element: { id: 'nested-sticky', type: 'sticky', x: 10, y: 10, w: 200, h: 200 },
						text: 'Nested board note'
					}
				]
			}
		})
		expect(ops.status).toBe(200)

		const appendRes = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/${boardId}/append`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { markdown: 'must not corrupt a board' }
		})
		expect(appendRes.status).toBe(422)

		const dupRes = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/${boardId}/duplicate`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: { title: 'Nested Board Copy' }
		})
		expect(dupRes.status).toBe(201)
		expect(dupRes.json['pageKind']).toBe('whiteboard')
		expect(dupRes.json['parentId']).toBe(parentId)
		const dupId = String(dupRes.json['id'])
		const dupDetail = await apiRequest(app, {
			path: `/api/v1/docs/${dupId}`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		expect(dupDetail.status).toBe(200)
		expect(String(dupDetail.json['plainText'])).toContain('Nested board note')

		const mdRes = await apiRequest(app, {
			path: `/api/v1/docs/${boardId}/export?format=markdown`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		expect(mdRes.status).toBe(200)
		expect(String(mdRes.json['markdown'])).toContain('Nested board note')

		const htmlRes = await apiRequest(app, {
			path: `/api/v1/docs/${boardId}/export?format=html`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId
		})
		expect(htmlRes.status).toBe(200)
		expect(String(htmlRes.json['html'])).toContain('<svg')

		const [wsRow] = await db.owner<{ slug: string }[]>`
			SELECT slug::text AS slug FROM workspaces WHERE id = ${fixture.workspaceId}
		`
		await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/docs/${parentId}/public-share`,
			workspaceId: fixture.workspaceId,
			userId: fixture.ownerId,
			body: { publicSlug: 'nested-parent', includeChildren: true, allowSearchIndexing: false }
		})
		if (!wsRow) throw new Error('Workspace row missing in test fixture')
		const pubRes = await app.handle(
			new Request(`http://localhost/api/v1/public/docs/${wsRow.slug}/nested-parent`)
		)
		expect(pubRes.status).toBe(200)
		const pub = (await pubRes.json()) as {
			children: Array<{ id: string; title: string; pageKind?: string; boardSvg?: string }>
		}
		const boardChild = pub.children.find((child) => child.id === boardId)
		expect(boardChild?.pageKind).toBe('whiteboard')
		expect(boardChild?.boardSvg).toContain('<svg')
		const dupChild = pub.children.find((child) => child.id === dupId)
		expect(dupChild?.pageKind).toBe('whiteboard')

		const zipRes = await app.handle(
			new Request(`http://localhost/api/v1/docs/${parentId}/export?format=zip&includeChildren=true`, {
				headers: {
					'x-huriro-client': 'huriro-test',
					'x-workspace-id': fixture.workspaceId,
					'x-test-user-id': fixture.ownerId
				}
			})
		)
		expect(zipRes.status).toBe(200)
		const entries = Object.keys(unzipSync(new Uint8Array(await zipRes.arrayBuffer())))
		expect(entries).toContain(`${parentSlug}/${boardSlug}.md`)
		expect(entries).toContain(`${parentSlug}/${boardSlug}.svg`)
	})
})
