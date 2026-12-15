import { describe, expect, test } from 'bun:test'
import { HuriroSyncCollections } from './collections'

const WS = '0190a0b1-0000-7000-8000-000000000001'
const USER = '0190a0b1-0000-7000-8000-000000000002'
const PROJECT = '0190a0b1-0000-7000-8000-000000000010'
const PAGE = '0190a0b1-0000-7000-8000-000000000020'
const FAV = '0190a0b1-0000-7000-8000-000000000030'
const LINK = '0190a0b1-0000-7000-8000-000000000040'
const VIEW = '0190a0b1-0000-7000-8000-000000000050'
const VIEW_FAV = '0190a0b1-0000-7000-8000-000000000060'
const NOW = '2026-12-15T00:00:00Z'

function baseSnapshot() {
	return {
		cursor: 1,
		serverTime: NOW,
		projects: [],
		projectStatuses: [],
		labels: [],
		cycles: [],
		tasks: [],
		savedViews: [],
		notifications: [],
		docPages: [],
		projectFavorites: [{ id: FAV, workspaceId: WS, projectId: PROJECT, userId: USER, createdAt: NOW }],
		savedViewFavorites: [{ id: VIEW_FAV, workspaceId: WS, viewId: VIEW, userId: USER, createdAt: NOW }],
		projectLabelLinks: [],
		projectPageLinks: [
			{
				id: LINK,
				workspaceId: WS,
				projectId: PROJECT,
				pageId: PAGE,
				pinned: false,
				position: 'V',
				createdBy: USER,
				createdAt: NOW
			}
		]
	}
}

describe('project-first beta collections', () => {
	test('snapshot loads favorites and project page links and round-trips through persisted state', () => {
		const collections = new HuriroSyncCollections()
		collections.applyFullSnapshot(baseSnapshot() as never)
		expect(collections.projectFavorites.get(FAV)?.projectId).toBe(PROJECT)
		expect(collections.savedViewFavorites.get(VIEW_FAV)?.viewId).toBe(VIEW)
		expect(collections.projectPageLinks.get(LINK)?.pageId).toBe(PAGE)

		const exported = collections.exportState(7)
		expect(exported.cursor).toBe(7)
		expect(exported.projectFavorites).toHaveLength(1)
		expect(exported.savedViewFavorites).toHaveLength(1)
		expect(exported.projectPageLinks).toHaveLength(1)

		const rehydrated = new HuriroSyncCollections()
		rehydrated.applyFullSnapshot(exported)
		expect(rehydrated.projectFavorites.get(FAV)?.projectId).toBe(PROJECT)
	})

	test('change feed upserts and deletes favorites, label links and page links', () => {
		const collections = new HuriroSyncCollections()
		collections.applyFullSnapshot(baseSnapshot() as never)
		const labelLinkId = '0190a0b1-0000-7000-8000-000000000041'
		collections.applyChanges([
			{
				cursor: 2,
				entity: 'project_label_link',
				id: labelLinkId,
				action: 'upsert',
				scope: [`project:${PROJECT}`],
				data: {
					id: labelLinkId,
					workspaceId: WS,
					projectId: PROJECT,
					labelId: '0190a0b1-0000-7000-8000-000000000099',
					createdAt: NOW
				},
				changedAt: NOW
			},
			{
				cursor: 3,
				entity: 'project_favorite',
				id: FAV,
				action: 'delete',
				scope: [`user:${USER}`],
				data: null,
				changedAt: NOW
			}
		])
		expect(collections.projectLabelLinks.get(labelLinkId)?.projectId).toBe(PROJECT)
		expect(collections.projectFavorites.get(FAV)).toBeUndefined()
	})

	test('revoking doc access purges the project association for that reader', () => {
		const collections = new HuriroSyncCollections()
		const snap = baseSnapshot() as unknown as {
			docPages: Record<string, unknown>[]
			[key: string]: unknown
		}
		snap.docPages = [
			{
				id: PAGE,
				workspaceId: WS,
				parentId: null,
				path: PAGE,
				depth: 0,
				slug: 'brief',
				title: 'Brief',
				archivedAt: null
			}
		]
		collections.applyFullSnapshot(snap as never)
		collections.applyChanges([
			{
				cursor: 2,
				entity: 'doc_page',
				id: PAGE,
				action: 'revoke',
				scope: [`doc_page:${PAGE}`],
				data: null,
				changedAt: NOW
			}
		])
		expect(collections.docPages.get(PAGE)).toBeUndefined()
		expect(collections.projectPageLinks.get(LINK)).toBeUndefined()
	})

	test('revoking project access purges project-scoped favorites, label links and page links', () => {
		const collections = new HuriroSyncCollections()
		collections.applyFullSnapshot(baseSnapshot() as never)
		collections.applyChanges([
			{
				cursor: 2,
				entity: 'project',
				id: PROJECT,
				action: 'revoke',
				scope: [`project:${PROJECT}`],
				data: null,
				changedAt: NOW
			}
		])
		expect(collections.projectFavorites.get(FAV)).toBeUndefined()
		expect(collections.projectPageLinks.get(LINK)).toBeUndefined()
	})
})
