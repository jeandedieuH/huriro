import { describe, expect, test } from 'bun:test'
import type {
	CycleDto,
	InitiativeDto,
	ProjectStatusDto,
	TaskDto,
	UserAvailabilityDto
} from '@huriro/contracts'
import { resolveAssigneeWarning } from '../components/availability/availability-helpers'
import { formatConflictFieldValue } from '../components/sync/sync-helpers'
import {
	buildWeekDays,
	buildWeekDaysFromIso,
	computeCycleBurnup,
	filterTasksByScope,
	groupMyWorkTasks
} from '../components/tasks/task-helpers'
import { HuriroMobileApiClient } from '../lib/api-client'
import { useMobileUiStore } from '../stores/mobile-ui-store'

const WS_ID = '0190a0b1-0000-7000-8000-000000000001'
const USER_1 = '0190a0b1-0000-7000-8000-000000000002'
const USER_2 = '0190a0b1-0000-7000-8000-000000000003'
const PROJ_1 = '0190a0b1-0000-7000-8000-000000000010'
const CYCLE_1 = '0190a0b1-0000-7000-8000-000000000150'

const STATUSES: ProjectStatusDto[] = [
	{
		id: 'st-triage',
		workspaceId: WS_ID,
		projectId: PROJ_1,
		name: 'Triage',
		category: 'backlog',
		color: 'warning',
		position: 'A',
		isDefault: false,
		createdAt: '2026-12-01T00:00:00Z',
		updatedAt: '2026-12-01T00:00:00Z',
		version: 1
	},
	{
		id: 'st-progress',
		workspaceId: WS_ID,
		projectId: PROJ_1,
		name: 'In Progress',
		category: 'started',
		color: 'accent',
		position: 'B',
		isDefault: false,
		createdAt: '2026-12-01T00:00:00Z',
		updatedAt: '2026-12-01T00:00:00Z',
		version: 1
	},
	{
		id: 'st-done',
		workspaceId: WS_ID,
		projectId: PROJ_1,
		name: 'Done',
		category: 'completed',
		color: 'success',
		position: 'C',
		isDefault: false,
		createdAt: '2026-12-01T00:00:00Z',
		updatedAt: '2026-12-01T00:00:00Z',
		version: 1
	}
]

function makeTask(
	overrides: Partial<TaskDto> & { readonly id: string; readonly identifier: string }
): TaskDto {
	return {
		workspaceId: WS_ID,
		projectId: PROJ_1,
		projectKey: 'ENG',
		number: 1,
		parentId: null,
		cycleId: null,
		title: 'Sample task',
		description: null,
		descriptionText: '',
		statusId: 'st-progress',
		priority: 2,
		assigneeType: 'user',
		assigneeId: USER_1,
		creatorId: USER_1,
		position: 'F',
		startDate: null,
		dueDate: null,
		estimate: 2,
		triageStatus: 'accepted',
		triageSnoozedUntil: null,
		triageDeclinedReason: null,
		sourceKind: 'manual',
		closedAt: null,
		labelIds: [],
		createdAt: '2026-12-01T00:00:00Z',
		updatedAt: '2026-12-01T00:00:00Z',
		deletedAt: null,
		version: 1,
		...overrides
	}
}

describe('Huriro Mobile Phase 1 Core Daily Loop', () => {
	test('task-helpers filters scopes, groups My Work, computes cycle burnup, and builds week buckets', () => {
		const tasks: TaskDto[] = [
			makeTask({
				id: 'i1',
				identifier: 'ENG-1',
				statusId: 'st-progress',
				cycleId: CYCLE_1,
				dueDate: '2026-12-01'
			}),
			makeTask({
				id: 'i2',
				identifier: 'ENG-2',
				statusId: 'st-done',
				cycleId: CYCLE_1,
				dueDate: '2026-12-02'
			}),
			makeTask({
				id: 'i3',
				identifier: 'ENG-3',
				statusId: 'st-triage',
				triageStatus: 'pending',
				assigneeId: USER_2
			})
		]
		const cycle: CycleDto = {
			id: CYCLE_1,
			workspaceId: WS_ID,
			projectId: PROJ_1,
			name: 'Cycle 14',
			description: '',
			status: 'active',
			isDraft: false,
			startsAt: '2026-12-01',
			endsAt: '2026-12-14',
			createdAt: '2026-12-01T00:00:00Z',
			updatedAt: '2026-12-01T00:00:00Z',
			version: 1
		}
		const initiatives: InitiativeDto[] = [
			{
				id: 'init-1',
				workspaceId: WS_ID,
				name: 'Mobile v2',
				description: null,
				descriptionText: '',
				health: 'on_track',
				ownerId: USER_1,
				targetDate: null,
				position: 'F',
				projectIds: [PROJ_1],
				createdAt: '2026-12-01T00:00:00Z',
				updatedAt: '2026-12-01T00:00:00Z',
				version: 1
			}
		]

		// Triage membership is the enabled+unarchived project set — a scope
		// without intake-enabled projects is empty, never a silent everything.
		const triageProject = {
			id: PROJ_1,
			archivedAt: null,
			triageEnabled: true
		}
		expect(
			filterTasksByScope(tasks, STATUSES, { kind: 'triage' }, USER_1, [], [], [triageProject]).map(
				(i) => i.id
			)
		).toEqual(['i3'])
		expect(filterTasksByScope(tasks, STATUSES, { kind: 'triage' }, USER_1)).toEqual([])
		expect(
			filterTasksByScope(tasks, STATUSES, { kind: 'cycle', id: CYCLE_1 }, USER_1).map((i) => i.id)
		).toEqual(['i1', 'i2'])
		// Pending intake is not active work: it never counts toward an
		// initiative until accepted (server list semantics, aligned in T1.1).
		expect(
			filterTasksByScope(tasks, STATUSES, { kind: 'initiative', id: 'init-1' }, USER_1, initiatives)
		).toHaveLength(2)

		const groups = groupMyWorkTasks(tasks, STATUSES, USER_1, '2026-12-01')
		expect(groups.map((g) => g.key)).toEqual(['in_progress', 'triage', 'assigned'])

		expect(computeCycleBurnup(cycle, tasks, STATUSES)).toEqual({
			total: 2,
			completed: 1,
			inProgress: 1,
			percent: 50
		})

		const week = buildWeekDays(new Date('2026-12-02T12:00:00Z'), tasks)
		expect(week).toHaveLength(7)
		expect(week.find((d) => d.isoDate === '2026-12-01')?.dueCount).toBe(1)
		expect(week.find((d) => d.isoDate === '2026-12-02')?.dueCount).toBe(1)

		const isoWeek = buildWeekDaysFromIso(
			'2026-12-02',
			[
				...tasks,
				{
					...tasks[0]!,
					id: 'start-only',
					startDate: '2026-12-03',
					dueDate: null
				}
			],
			{
				todayIso: '2026-12-02',
				weekStartsOn: 1,
				milestones: [
					{
						id: 'ms-1',
						workspaceId: 'ws-1',
						projectId: PROJ_1,
						name: 'Beta',
						description: '',
						targetDate: '2026-12-04',
						status: 'planned',
						position: 'a',
						createdAt: '2026-12-01T00:00:00Z',
						updatedAt: '2026-12-01T00:00:00Z',
						version: 1
					}
				]
			}
		)
		expect(isoWeek.find((d) => d.isoDate === '2026-12-02')?.isToday).toBe(true)
		expect(isoWeek.find((d) => d.isoDate === '2026-12-03')?.dueCount).toBe(1)
		expect(isoWeek.find((d) => d.isoDate === '2026-12-04')?.milestoneCount).toBe(1)
	})

	test('resolveAssigneeWarning detects OOO window and delegate recommendation', () => {
		const profile: UserAvailabilityDto = {
			id: USER_2,
			userId: USER_2,
			displayName: 'Sam Rivera',
			handle: 'sam',
			avatarUrl: null,
			manualState: 'auto',
			manualStateExpiresAt: null,
			effectiveState: 'ooo',
			statusEmoji: '✈️',
			statusText: 'Offsite',
			statusExpiresAt: null,
			dndUntil: null,
			workingHours: {
				enabled: false,
				timezone: 'UTC',
				days: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
			},
			timezone: 'UTC',
			suppressNotificationsOffHours: false,
			allowUrgentOverride: false,
			withinWorkingHours: true,
			isRoutable: false,
			isAcceptingNotifications: false,
			nextAvailableAt: '2026-12-10T00:00:00Z',
			localTimeLabel: '10:00',
			delegateUserId: USER_1,
			lastSeenAt: null,
			version: 1,
			windows: [
				{
					id: 'win-1',
					userId: USER_2,
					kind: 'ooo',
					title: 'Offsite',
					message: '',
					startsAt: '2026-12-01T00:00:00Z',
					endsAt: '2026-12-10T00:00:00Z',
					delegateUserId: USER_1,
					autoDeclineRouting: true,
					suppressNotifications: true,
					version: 1,
					createdAt: '2026-12-01T00:00:00Z',
					updatedAt: '2026-12-01T00:00:00Z'
				}
			],
			updatedAt: '2026-12-01T00:00:00Z'
		}

		const warning = resolveAssigneeWarning(profile, 'offline', '2026-12-02T12:00:00Z', () => 'Owner')
		expect(warning).not.toBeNull()
		expect(warning?.delegateUserId).toBe(USER_1)
		expect(warning?.delegateLabel).toBe('Owner')
		expect(warning?.message).toContain('Sam Rivera is OOO')
	})

	test('formatConflictFieldValue formats primitives and arrays cleanly', () => {
		expect(formatConflictFieldValue(null)).toBe('Empty')
		expect(formatConflictFieldValue(true)).toBe('Yes')
		expect(formatConflictFieldValue(['bug', 'mobile'])).toBe('bug, mobile')
		expect(formatConflictFieldValue('Fix auth race')).toBe('Fix auth race')
	})

	test('useMobileUiStore tracks teammate peek target', () => {
		const store = useMobileUiStore.getState()
		expect(store.peekUserId).toBeNull()
		store.openTeammatePeek(USER_2)
		expect(useMobileUiStore.getState().peekUserId).toBe(USER_2)
		store.closeTeammatePeek()
		expect(useMobileUiStore.getState().peekUserId).toBeNull()
	})

	test('HuriroMobileApiClient supports Phase 1 approvals, notifications, and chat v2 endpoints', async () => {
		const seen: Array<{ method: string; url: string }> = []
		const api = new HuriroMobileApiClient({
			serverUrl: 'https://api.huriro.example',
			workspaceId: WS_ID,
			platform: 'ios',
			getToken: () => 'tok-phase1',
			httpAdapter: async (config) => {
				const url = config.url ?? ''
				const method = (config.method ?? 'GET').toUpperCase()
				seen.push({ method, url })

				let data: unknown = {}
				if (url.startsWith('/api/v1/approvals?')) data = { data: [{ id: 'app-1', status: 'pending' }] }
				else if (url === '/api/v1/approvals/app-1') data = { data: { id: 'app-1', status: 'pending' } }
				else if (url.endsWith('/decide'))
					data = { data: { status: 'executed', executionResult: { ok: true } } }
				else if (url === '/api/v1/notifications/read-all') data = { updatedCount: 3 }
				else if (url.endsWith('/thread')) data = { parent: { id: 'm1' }, replies: [{ id: 'm2' }] }
				else if (
					url === '/api/v1/chat/threads' ||
					url === '/api/v1/chat/drafts' ||
					url === '/api/v1/chat/scheduled' ||
					url === '/api/v1/chat/emojis' ||
					url === '/api/v1/chat/sidebar/sections'
				) {
					data = { data: [] }
				} else if (url.includes('/reactions')) {
					data = { id: 'm1', reactions: [{ emoji: '👍', count: 1, reactedByMe: true, userIds: [USER_1] }] }
				}

				return { data, status: 200, statusText: 'OK', headers: {}, config }
			}
		})

		expect(await api.listApprovals('pending')).toHaveLength(1)
		expect((await api.getApproval('app-1')).id).toBe('app-1')
		expect((await api.decideApproval('app-1', { decision: 'approve' })).status).toBe('executed')
		await api.archiveNotification('n-1')
		expect((await api.markAllNotificationsRead()).updatedCount).toBe(3)
		await api.createChannel({ name: 'mobile-eng', kind: 'public' })
		await api.createDm({ memberIds: [USER_2] })
		expect((await api.listThread('m1')).replies).toHaveLength(1)
		expect(await api.listThreads()).toEqual([])
		expect((await api.addReaction('m1', { emoji: '👍' })).reactions).toHaveLength(1)
		await api.removeReaction('m1', '👍')
		expect(await api.listWorkspaceEmojis()).toEqual([])
		expect(await api.listDrafts()).toEqual([])
		await api.upsertDraft('ch-1', { bodyText: 'draft' })
		await api.deleteDraft('d-1')
		expect(await api.listScheduledMessages()).toEqual([])
		await api.scheduleMessage('ch-1', { bodyText: 'hi', scheduledFor: '2026-12-02T09:00:00Z' })
		await api.cancelScheduledMessage('s-1', 1)
		await api.markChannelRead('ch-1', 5)
		expect(await api.listSidebarSections()).toEqual([])
		expect(seen.length).toBeGreaterThanOrEqual(18)
	})
})
