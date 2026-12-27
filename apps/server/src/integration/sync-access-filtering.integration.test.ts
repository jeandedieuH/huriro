/**
 * Security regression for the sync change-feed access filter (§6c): private
 * pages, private-teamspace pages, archived pages, templates, and anchored
 * comments must be filtered byte-identically when the feed implementation is
 * optimized to load id-only access sets. Covers owner/member/guest recipients.
 */
import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { TestDb } from '@huriro/test-utils'
import { apiRequest, createIntegrationServer, getTestDb, seedM1Fixture } from './test-harness'

setDefaultTimeout(25_000)

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

interface ChangeRow {
	readonly entity: string
	readonly id: string
	readonly action: string
	readonly scope: readonly string[]
}

async function pullChanges(
	app: ReturnType<typeof createIntegrationServer>['app'],
	workspaceId: string,
	userId: string
): Promise<ChangeRow[]> {
	const res = await apiRequest(app, {
		path: '/api/v1/sync/changes?since=0&limit=500',
		workspaceId,
		userId
	})
	expect(res.status).toBe(200)
	return res.json['changes'] as ChangeRow[]
}

describe('sync change-feed document access filtering (PostgreSQL 19 + FORCE RLS)', () => {
	test('owner, member, and guest receive identical visibility filtering for private/teamspace/archived/template docs and comments', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app, pubsub } = createIntegrationServer(db)
		try {
			const privateTeamspace = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/teamspaces',
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				body: { name: 'Sync Filter Private TS', visibility: 'private' }
			})
			expect(privateTeamspace.status).toBe(201)
			const privateTeamspaceId = String(privateTeamspace.json['id'])

			async function createPage(title: string, body: Record<string, unknown> = {}): Promise<string> {
				const res = await apiRequest(app, {
					method: 'POST',
					path: '/api/v1/docs',
					workspaceId: fixture.workspaceId,
					userId: fixture.ownerId,
					body: { title, ...body }
				})
				expect(res.status).toBe(201)
				return String(res.json['id'])
			}

			const privatePageId = await createPage('Sync Filter Private Page', { visibility: 'private' })
			const privateTeamspacePageId = await createPage('Sync Filter Private Teamspace Page', {
				visibility: 'workspace',
				teamspaceId: privateTeamspaceId
			})
			const templatePageId = await createPage('Sync Filter Template', { visibility: 'workspace' })
			const archivedPageId = await createPage('Sync Filter Archived', { visibility: 'workspace' })

			// The sync reader opts into templates; make this otherwise ordinary page a
			// template after its change rows exist so filtering is exercised against
			// current row state rather than insert-time shape.
			await db.owner`
				UPDATE doc_pages SET is_template = true
				WHERE workspace_id = ${fixture.workspaceId} AND id = ${templatePageId}
			`

			for (const pageId of [privatePageId, privateTeamspacePageId, templatePageId, archivedPageId]) {
				const comment = await apiRequest(app, {
					method: 'POST',
					path: `/api/v1/docs/${pageId}/comments`,
					workspaceId: fixture.workspaceId,
					userId: fixture.ownerId,
					body: { bodyText: `filter probe ${pageId}` }
				})
				expect(comment.status).toBe(201)
			}

			// Give the guest durable read access before archiving so the archived-page
			// branch (not merely the non-guest workspace-delete branch) is covered.
			const guestGrant = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/acl',
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				body: {
					resourceType: 'doc_page',
					resourceId: archivedPageId,
					principalType: 'user',
					principalId: fixture.guestId,
					permission: 'read'
				}
			})
			expect(guestGrant.status).toBe(200)

			const archive = await apiRequest(app, {
				method: 'DELETE',
				path: `/api/v1/docs/${archivedPageId}`,
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId
			})
			expect(archive.status).toBe(200)

			async function visibilityFor(userId: string) {
				const changes = await pullChanges(app, fixture.workspaceId, userId)
				const has = (entity: string, id: string, action?: string) =>
					changes.some(
						(c) => c.entity === entity && c.id === id && (action === undefined || c.action === action)
					)
				const hasCommentFor = (pageId: string) =>
					changes.some((c) => c.entity === 'doc_comment' && c.scope.includes(`doc_page:${pageId}`))
				return {
					privatePage: has('doc_page', privatePageId),
					privatePageComment: hasCommentFor(privatePageId),
					privateTeamspacePage: has('doc_page', privateTeamspacePageId),
					privateTeamspacePageComment: hasCommentFor(privateTeamspacePageId),
					templatePage: has('doc_page', templatePageId),
					templatePageComment: hasCommentFor(templatePageId),
					archivedPageDelete: has('doc_page', archivedPageId, 'delete'),
					archivedPageComment: hasCommentFor(archivedPageId)
				}
			}

			expect(await visibilityFor(fixture.ownerId)).toEqual({
				privatePage: true,
				privatePageComment: true,
				privateTeamspacePage: true,
				privateTeamspacePageComment: true,
				templatePage: true,
				templatePageComment: true,
				archivedPageDelete: true,
				archivedPageComment: false
			})

			expect(await visibilityFor(fixture.memberAId)).toEqual({
				privatePage: false,
				privatePageComment: false,
				privateTeamspacePage: false,
				privateTeamspacePageComment: false,
				templatePage: true,
				templatePageComment: true,
				archivedPageDelete: true,
				archivedPageComment: false
			})

			expect(await visibilityFor(fixture.guestId)).toEqual({
				privatePage: false,
				privatePageComment: false,
				privateTeamspacePage: false,
				privateTeamspacePageComment: false,
				templatePage: false,
				templatePageComment: false,
				archivedPageDelete: true,
				archivedPageComment: false
			})
		} finally {
			await pubsub.close()
		}
	})
})
