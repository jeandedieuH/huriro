import { describe, expect, test } from 'bun:test'
import { HuriroSyncCollections } from './collections'

const WS = '0190a0b1-0000-7000-8000-000000000001'
const USER = '0190a0b1-0000-7000-8000-000000000002'
const PROJECT = '0190a0b1-0000-7000-8000-000000000010'
const MODULE = '0190a0b1-0000-7000-8000-000000000080'
const NOW = '2026-12-15T00:00:00Z'

function snapshot() {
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
		projectModules: [
			{
				id: MODULE,
				workspaceId: WS,
				projectId: PROJECT,
				name: 'Offline onboarding',
				description: '',
				status: 'in_progress',
				leadUserId: USER,
				memberIds: [USER],
				startDate: null,
				endDate: null,
				archivedAt: null,
				links: [],
				position: 'F',
				createdBy: USER,
				createdAt: NOW,
				updatedAt: NOW,
				version: 1
			}
		]
	}
}

describe('phase 3 project module collection', () => {
	test('loads modules from snapshot, persists them and versions writes', () => {
		const collections = new HuriroSyncCollections()
		collections.applyFullSnapshot(snapshot() as never)
		expect(collections.projectModules.get(MODULE)?.name).toBe('Offline onboarding')
		const exported = collections.exportState(9)
		expect(exported.projectModules).toHaveLength(1)
		const rehydrated = new HuriroSyncCollections()
		rehydrated.applyFullSnapshot(exported)
		expect(rehydrated.projectModules.get(MODULE)?.memberIds).toEqual([USER])

		// A stale change with an older version must not clobber the newer row.
		collections.applyChanges([
			{
				cursor: 2,
				entity: 'project_module',
				id: MODULE,
				action: 'upsert',
				scope: [`project:${PROJECT}`],
				data: { ...snapshot().projectModules[0], name: 'Newer', version: 2 },
				changedAt: NOW
			}
		])
		collections.applyChanges([
			{
				cursor: 3,
				entity: 'project_module',
				id: MODULE,
				action: 'upsert',
				scope: [`project:${PROJECT}`],
				data: { ...snapshot().projectModules[0], name: 'Stale', version: 1 },
				changedAt: NOW
			}
		])
		expect(collections.projectModules.get(MODULE)?.name).toBe('Newer')
	})

	test('delete and project revoke purge modules', () => {
		const collections = new HuriroSyncCollections()
		collections.applyFullSnapshot(snapshot() as never)
		collections.applyChanges([
			{
				cursor: 2,
				entity: 'project_module',
				id: MODULE,
				action: 'delete',
				scope: [`project:${PROJECT}`],
				data: null,
				changedAt: NOW
			}
		])
		expect(collections.projectModules.get(MODULE)).toBeUndefined()
		collections.applyFullSnapshot(snapshot() as never)
		collections.applyChanges([
			{
				cursor: 3,
				entity: 'project',
				id: PROJECT,
				action: 'revoke',
				scope: [`project:${PROJECT}`],
				data: null,
				changedAt: NOW
			}
		])
		expect(collections.projectModules.get(MODULE)).toBeUndefined()
	})
})
