import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type {
	CycleDto,
	ProjectDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectStatusDto,
	ProjectUpdateDto,
	TaskDto
} from '@huriro/contracts'
import {
	computeProjectSummary,
	createMobilePreviewSnapshot,
	filterTasksByScope,
	formatTaskActivitySummary,
	MOBILE_PREVIEW_MODULE_OFFLINE_ID,
	MOBILE_PREVIEW_PROJ_ID,
	MOBILE_PREVIEW_USER_ID,
	normalizeProjectKey,
	resolveProjectLabels
} from '@huriro/sync-client'
import defineAppConfig from '../../app.config'
import { HuriroMobileApiClient } from '../lib/api-client'

const MOBILE_ROOT = resolve(import.meta.dirname, '../..')

describe('App Store & Play Store release configuration', () => {
	test('defineAppConfig enforces non-localhost universal links, Apple Sign-In, privacy manifest, and version parity', () => {
		const pkg = JSON.parse(readFileSync(resolve(MOBILE_ROOT, 'package.json'), 'utf8')) as { version: string }
		const prev = process.env['EXPO_PUBLIC_API_URL']
		process.env['EXPO_PUBLIC_API_URL'] = 'http://localhost:3001'
		try {
			const cfg = defineAppConfig({})
			expect(cfg.version).toBe(pkg.version)
			expect(cfg.ios.usesAppleSignIn).toBe(true)
			expect(cfg.ios.associatedDomains).toEqual(['applinks:app.huriro.xyz'])
			expect(cfg.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false)
			expect(cfg.ios.infoPlist.NSFaceIDUsageDescription.length).toBeGreaterThan(10)
			expect(cfg.ios.privacyManifests.NSPrivacyAccessedAPITypes.length).toBeGreaterThanOrEqual(4)
			expect(cfg.android.adaptiveIcon.foregroundImage).toBe('./assets/images/adaptive-icon.png')
			expect(cfg.android.intentFilters.some((f) => f.data.some((d) => d.pathPrefix === '/projects'))).toBe(
				true
			)
		} finally {
			if (prev === undefined) delete process.env['EXPO_PUBLIC_API_URL']
			else process.env['EXPO_PUBLIC_API_URL'] = prev
		}
	})

	test('eas.json uses EXPO_PUBLIC_API_URL and icon.png is opaque 1024x1024 RGB', () => {
		const eas = JSON.parse(readFileSync(resolve(MOBILE_ROOT, 'eas.json'), 'utf8')) as {
			build: Record<string, { env?: Record<string, string> }>
			submit: { production: { android?: { track?: string } } }
		}
		for (const profile of ['development', 'preview', 'production']) {
			expect(eas.build[profile]?.env?.['EXPO_PUBLIC_API_URL']).toBe('https://app.huriro.xyz')
			expect(eas.build[profile]?.env?.['EXPO_PUBLIC_SERVER_URL']).toBeUndefined()
		}
		expect(eas.submit.production.android?.track).toBe('internal')

		const icon = readFileSync(resolve(MOBILE_ROOT, 'assets/images/icon.png'))
		expect(icon.readUInt32BE(16)).toBe(1024)
		expect(icon.readUInt32BE(20)).toBe(1024)
		expect(icon[25]).toBe(2)
	})
})

describe('Shared Tasks & Projects v2 helpers', () => {
	test('preview snapshot includes two projects, modules, milestones, updates, and secondary assignees', () => {
		const snap = createMobilePreviewSnapshot()
		const projects = snap.projects as unknown as ProjectDto[]
		const tasks = snap.tasks as unknown as TaskDto[]
		const statuses = snap.projectStatuses as unknown as ProjectStatusDto[]
		const cycles = snap.cycles as unknown as CycleDto[]
		const modules = (snap.projectModules ?? []) as unknown as ProjectModuleDto[]
		const milestones = (snap.projectMilestones ?? []) as unknown as ProjectMilestoneDto[]
		const updates = (snap.projectUpdates ?? []) as unknown as ProjectUpdateDto[]

		expect(projects.length).toBe(2)
		expect(projects[0]?.cycleAutoRolloverMode).toBe('next_cycle')
		expect(modules.length).toBe(2)
		expect(milestones.length).toBe(2)
		expect(updates.length).toBe(1)

		const engProject = projects.find((p) => p.id === MOBILE_PREVIEW_PROJ_ID)
		expect(engProject).toBeDefined()
		if (!engProject) return

		const summary = computeProjectSummary({
			project: engProject,
			tasks,
			statuses,
			cycles,
			modules,
			milestones,
			updates
		})
		expect(summary.total).toBe(2)
		expect(summary.open).toBe(2)
		expect(summary.moduleCount).toBe(2)

		const moduleTasks = filterTasksByScope(
			tasks,
			statuses,
			{ kind: 'module', id: MOBILE_PREVIEW_MODULE_OFFLINE_ID },
			MOBILE_PREVIEW_USER_ID
		)
		expect(moduleTasks.map((t) => t.identifier)).toEqual(['ENG-1'])

		const myWork = filterTasksByScope(tasks, statuses, { kind: 'my-work' }, MOBILE_PREVIEW_USER_ID)
		// Includes OPS-1 where MOBILE_PREVIEW_USER_ID is a secondary assignee.
		expect(myWork.some((t) => t.identifier === 'OPS-1')).toBe(true)
	})

	test('resolveProjectLabels honors labelsRestricted and normalizeProjectKey validates shape', () => {
		const labels = [
			{ id: 'l1', workspaceId: 'w1', name: 'A', color: 'teal', createdAt: '', updatedAt: '', version: 1 },
			{ id: 'l2', workspaceId: 'w1', name: 'B', color: 'pink', createdAt: '', updatedAt: '', version: 1 }
		]
		const restricted = { id: 'p1', labelsRestricted: true }
		const unrestricted = { id: 'p1', labelsRestricted: false }
		const links = [{ id: 'k1', workspaceId: 'w1', projectId: 'p1', labelId: 'l2', createdAt: '' }]

		expect(resolveProjectLabels(unrestricted, labels, links).map((l) => l.id)).toEqual(['l1', 'l2'])
		expect(resolveProjectLabels(restricted, labels, links).map((l) => l.id)).toEqual(['l2'])
		expect(normalizeProjectKey('Product Launch v2')).toBe('PLV')
		expect(normalizeProjectKey('99 bottles')).toBe('P9B')
		expect(formatTaskActivitySummary({ kind: 'task.status_changed', changes: {} })).toBe('Changed status')
		expect(formatTaskActivitySummary({ kind: 'task.updated', changes: { title: {}, priority: {} } })).toBe(
			'Updated title, priority'
		)
	})
})

describe('HuriroMobileApiClient Projects v2 & Account Erasure endpoints', () => {
	test('routes Projects v2, Trash, Collaboration, and GDPR erasure calls to exact API paths', async () => {
		const calls: { method: string; url: string }[] = []
		const api = new HuriroMobileApiClient({
			serverUrl: 'https://app.huriro.xyz',
			workspaceId: '0190a0b1-0000-7000-8000-000000000001',
			getToken: () => 'tok',
			httpAdapter: async (config) => {
				calls.push({ method: (config.method ?? 'get').toUpperCase(), url: config.url ?? '' })
				return {
					data: { data: [], erased: true, userId: 'u1', revokedWorkspaceIds: [] },
					status: 200,
					statusText: 'OK',
					headers: {},
					config
				}
			}
		})

		await api.listArchivedProjects()
		await api.toggleProjectFavorite('p1', true)
		await api.toggleProjectFavorite('p1', false)
		await api.getProjectOverview('p1')
		await api.listModules('p1', 'active')
		await api.listProjectPages('p1')
		await api.listTrashedTasks('p1')
		await api.restoreTask('t1', 2)
		await api.listTaskActivity('t1')
		await api.listTaskLinks('t1')
		await api.listTaskWorklogs('t1')
		await api.eraseMyAccount('user@example.com')

		expect(calls).toEqual([
			{ method: 'GET', url: '/api/v1/projects/archived' },
			{ method: 'POST', url: '/api/v1/projects/p1/favorite' },
			{ method: 'DELETE', url: '/api/v1/projects/p1/favorite' },
			{ method: 'GET', url: '/api/v1/projects/p1/overview' },
			{ method: 'GET', url: '/api/v1/projects/p1/modules?archived=active' },
			{ method: 'GET', url: '/api/v1/projects/p1/pages' },
			{ method: 'GET', url: '/api/v1/tasks/trash?projectId=p1' },
			{ method: 'POST', url: '/api/v1/tasks/t1/restore' },
			{ method: 'GET', url: '/api/v1/tasks/t1/activity' },
			{ method: 'GET', url: '/api/v1/tasks/t1/links' },
			{ method: 'GET', url: '/api/v1/tasks/t1/worklogs' },
			{ method: 'POST', url: '/api/v1/governance/erase-me' }
		])
	})
})
