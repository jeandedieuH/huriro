import './crypto-polyfill'
import type { SyncSnapshotResponse } from '@huriro/contracts'
import {
	HttpSyncTransport,
	HuriroSyncEngine,
	type ReplicaStorage,
	type SqliteDatabaseLike
} from '@huriro/sync-client'
import type { AxiosRequestConfig } from 'axios'
import { useMobileAvailabilityStore } from '../stores/availability-store'
import { HuriroMobileApiClient } from './api-client'
import type { MobileAuthSession } from './auth-store'
import { deriveWsUrl } from './env'
import { createMobileReplicaStorage } from './sqlite-adapter'

export const MOBILE_PREVIEW_WS_ID = '0190a0b1-0000-7000-8000-000000000001'
export const MOBILE_PREVIEW_USER_ID = '0190a0b1-0000-7000-8000-000000000002'
export const MOBILE_PREVIEW_PROJ_ID = '0190a0b1-0000-7000-8000-000000000010'
export const MOBILE_PREVIEW_STATUS_TRIAGE_ID = '0190a0b1-0000-7000-8000-000000000101'
export const MOBILE_PREVIEW_STATUS_TODO_ID = '0190a0b1-0000-7000-8000-000000000102'
export const MOBILE_PREVIEW_STATUS_PROGRESS_ID = '0190a0b1-0000-7000-8000-000000000103'
export const MOBILE_PREVIEW_STATUS_DONE_ID = '0190a0b1-0000-7000-8000-000000000104'
export const MOBILE_PREVIEW_CYCLE_ID = '0190a0b1-0000-7000-8000-000000000150'
export const MOBILE_PREVIEW_INITIATIVE_ID = '0190a0b1-0000-7000-8000-000000000160'
export const MOBILE_PREVIEW_TEAMMATE_ID = '0190a0b1-0000-7000-8000-000000000003'
export const MOBILE_PREVIEW_TEAMSPACE_ID = '0190a0b1-0000-7000-8000-000000000501'
export const MOBILE_PREVIEW_DOC_ROOT_ID = '0190a0b1-0000-7000-8000-000000000301'
export const MOBILE_PREVIEW_DOC_CHILD_ID = '0190a0b1-0000-7000-8000-000000000302'
export const MOBILE_PREVIEW_DB_ID = '0190a0b1-0000-7000-8000-000000000601'
export const MOBILE_PREVIEW_DB_PROP_TITLE = '0190a0b1-0000-7000-8000-000000000611'
export const MOBILE_PREVIEW_DB_PROP_STATUS = '0190a0b1-0000-7000-8000-000000000612'
export const MOBILE_PREVIEW_DB_PROP_PRIORITY = '0190a0b1-0000-7000-8000-000000000613'
export const MOBILE_PREVIEW_DB_PROP_POINTS = '0190a0b1-0000-7000-8000-000000000614'
export const MOBILE_PREVIEW_DB_PROP_DUE = '0190a0b1-0000-7000-8000-000000000615'
export const MOBILE_PREVIEW_DB_PROP_DONE = '0190a0b1-0000-7000-8000-000000000616'
export const MOBILE_PREVIEW_DB_PROP_FORMULA = '0190a0b1-0000-7000-8000-000000000617'

export interface MobileRuntime {
	readonly engine: HuriroSyncEngine
	readonly api: HuriroMobileApiClient
	readonly storage: ReplicaStorage
	readonly isPreview: boolean
	readonly dispose: () => void
}

export function createMobilePreviewSnapshot(): SyncSnapshotResponse {
	const now = '2026-12-01T09:00:00Z'
	const todayDate = new Date().toISOString().slice(0, 10)
	const cycleStart = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10)
	const cycleEnd = new Date(Date.now() + 11 * 86_400_000).toISOString().slice(0, 10)
	return {
		cursor: 1,
		serverTime: now,
		projects: [
			{
				id: MOBILE_PREVIEW_PROJ_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				key: 'ENG',
				name: 'Engineering',
				description: 'Huriro mobile & offline sync',
				visibility: 'workspace',
				position: 'F',
				archivedAt: null,
				triageEnabled: true,
				cycleEnabled: true,
				cycleDurationDays: 14,
				cycleCooldownDays: 0,
				cycleAutoRolloverMode: 'manual',
				cycleStartWeekday: 1,
				createdBy: MOBILE_PREVIEW_USER_ID,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		],
		projectStatuses: [
			{
				id: MOBILE_PREVIEW_STATUS_TRIAGE_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				name: 'Triage',
				category: 'backlog',
				color: 'warning',
				position: 'D',
				isDefault: false,
				createdAt: now,
				updatedAt: now,
				version: 1
			},
			{
				id: MOBILE_PREVIEW_STATUS_TODO_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				name: 'Todo',
				category: 'unstarted',
				color: 'info',
				position: 'F',
				isDefault: true,
				createdAt: now,
				updatedAt: now,
				version: 1
			},
			{
				id: MOBILE_PREVIEW_STATUS_PROGRESS_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				name: 'In Progress',
				category: 'started',
				color: 'accent',
				position: 'H',
				isDefault: false,
				createdAt: now,
				updatedAt: now,
				version: 1
			},
			{
				id: MOBILE_PREVIEW_STATUS_DONE_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				name: 'Done',
				category: 'completed',
				color: 'success',
				position: 'J',
				isDefault: false,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		],
		labels: [
			{
				id: '0190a0b1-0000-7000-8000-000000000180',
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				name: 'mobile',
				color: 'accent',
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		],
		cycles: [
			{
				id: MOBILE_PREVIEW_CYCLE_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				name: 'Cycle 14 · Mobile v2',
				description: 'Core daily loop on phones and tablets',
				status: 'active',
				startsAt: cycleStart,
				endsAt: cycleEnd,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		],
		initiatives: [
			{
				id: MOBILE_PREVIEW_INITIATIVE_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				name: 'Offline-First Mobile Craft',
				description: null,
				descriptionText: 'Zero-latency daily loop backed by SQLite.',
				health: 'on_track',
				ownerId: MOBILE_PREVIEW_USER_ID,
				targetDate: cycleEnd,
				position: 'F',
				projectIds: [MOBILE_PREVIEW_PROJ_ID],
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		],
		issues: [
			{
				id: '0190a0b1-0000-7000-8000-000000000201',
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				projectKey: 'ENG',
				number: 1,
				identifier: 'ENG-1',
				parentId: null,
				cycleId: MOBILE_PREVIEW_CYCLE_ID,
				title: 'Verify Expo SQLite offline outbox queue',
				description: null,
				descriptionText: 'Create a task offline and flush once back online.',
				statusId: MOBILE_PREVIEW_STATUS_TODO_ID,
				priority: 2,
				assigneeType: 'user',
				assigneeId: MOBILE_PREVIEW_USER_ID,
				creatorId: MOBILE_PREVIEW_USER_ID,
				position: 'F',
				startDate: null,
				dueDate: todayDate,
				estimate: 2,
				triageStatus: 'accepted',
				triageSnoozedUntil: null,
				triageDeclinedReason: null,
				sourceKind: 'manual',
				closedAt: null,
				labelIds: ['0190a0b1-0000-7000-8000-000000000180'],
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
				version: 1
			},
			{
				id: '0190a0b1-0000-7000-8000-000000000202',
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				projectKey: 'ENG',
				number: 2,
				identifier: 'ENG-2',
				parentId: null,
				cycleId: MOBILE_PREVIEW_CYCLE_ID,
				title: 'Polish Triage Deck swipe gestures and button bar',
				description: null,
				descriptionText: 'Ensure every pan gesture has an accessible 1-tap equivalent.',
				statusId: MOBILE_PREVIEW_STATUS_PROGRESS_ID,
				priority: 1,
				assigneeType: 'user',
				assigneeId: MOBILE_PREVIEW_USER_ID,
				creatorId: MOBILE_PREVIEW_USER_ID,
				position: 'H',
				startDate: null,
				dueDate: todayDate,
				estimate: 3,
				triageStatus: 'accepted',
				triageSnoozedUntil: null,
				triageDeclinedReason: null,
				sourceKind: 'manual',
				closedAt: null,
				labelIds: ['0190a0b1-0000-7000-8000-000000000180'],
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
				version: 1
			},
			{
				id: '0190a0b1-0000-7000-8000-000000000203',
				workspaceId: MOBILE_PREVIEW_WS_ID,
				projectId: MOBILE_PREVIEW_PROJ_ID,
				projectKey: 'ENG',
				number: 3,
				identifier: 'ENG-3',
				parentId: null,
				cycleId: null,
				title: 'Investigate OOO delegate banner on iOS picker',
				description: null,
				descriptionText: 'Check triage intake queue item reported from field testing.',
				statusId: MOBILE_PREVIEW_STATUS_TRIAGE_ID,
				priority: 3,
				assigneeType: 'user',
				assigneeId: MOBILE_PREVIEW_TEAMMATE_ID,
				creatorId: MOBILE_PREVIEW_TEAMMATE_ID,
				position: 'J',
				startDate: null,
				dueDate: null,
				estimate: 1,
				triageStatus: 'pending',
				triageSnoozedUntil: null,
				triageDeclinedReason: null,
				sourceKind: 'manual',
				closedAt: null,
				labelIds: [],
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
				version: 1
			}
		],
		savedViews: [],
		notifications: [
			{
				id: '0190a0b1-0000-7000-8000-000000000401',
				workspaceId: MOBILE_PREVIEW_WS_ID,
				recipientUserId: MOBILE_PREVIEW_USER_ID,
				actorType: 'user',
				actorId: MOBILE_PREVIEW_TEAMMATE_ID,
				kind: 'issue.assigned',
				entityType: 'issue',
				entityId: '0190a0b1-0000-7000-8000-000000000201',
				title: 'Assigned ENG-1',
				body: 'Verify Expo SQLite offline outbox queue',
				metadata: {},
				readAt: null,
				archivedAt: null,
				createdAt: now
			},
			{
				id: '0190a0b1-0000-7000-8000-000000000402',
				workspaceId: MOBILE_PREVIEW_WS_ID,
				recipientUserId: MOBILE_PREVIEW_USER_ID,
				actorType: 'user',
				actorId: MOBILE_PREVIEW_TEAMMATE_ID,
				kind: 'issue.mentioned',
				entityType: 'issue',
				entityId: '0190a0b1-0000-7000-8000-000000000202',
				title: '@sam mentioned you on ENG-2',
				body: 'Can we validate the Triage Deck accessible action bar today?',
				metadata: {},
				readAt: null,
				archivedAt: null,
				createdAt: now
			}
		],
		userAvailability: [
			{
				id: MOBILE_PREVIEW_USER_ID,
				userId: MOBILE_PREVIEW_USER_ID,
				displayName: 'Owner',
				handle: 'owner',
				avatarUrl: null,
				manualState: 'available',
				manualStateExpiresAt: null,
				effectiveState: 'available',
				statusEmoji: '📱',
				statusText: 'Shipping Mobile v2',
				statusExpiresAt: null,
				dndUntil: null,
				workingHours: {
					enabled: false,
					timezone: 'UTC',
					days: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
				},
				timezone: 'UTC',
				suppressNotificationsOffHours: false,
				allowUrgentOverride: true,
				withinWorkingHours: true,
				isRoutable: true,
				isAcceptingNotifications: true,
				nextAvailableAt: null,
				localTimeLabel: '09:00',
				delegateUserId: null,
				lastSeenAt: now,
				version: 1,
				windows: [],
				updatedAt: now
			},
			{
				id: MOBILE_PREVIEW_TEAMMATE_ID,
				userId: MOBILE_PREVIEW_TEAMMATE_ID,
				displayName: 'Sam Rivera',
				handle: 'sam',
				avatarUrl: null,
				manualState: 'ooo',
				manualStateExpiresAt: null,
				effectiveState: 'ooo',
				statusEmoji: '✈️',
				statusText: 'Out for offsite',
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
				nextAvailableAt: cycleEnd,
				localTimeLabel: '09:00',
				delegateUserId: MOBILE_PREVIEW_USER_ID,
				lastSeenAt: now,
				version: 1,
				windows: [
					{
						id: '0190a0b1-0000-7000-8000-000000000450',
						userId: MOBILE_PREVIEW_TEAMMATE_ID,
						kind: 'ooo',
						title: 'Engineering offsite',
						message: 'Back next week — urgent items go to Owner.',
						startsAt: `${cycleStart}T00:00:00Z`,
						endsAt: `${cycleEnd}T23:59:59Z`,
						delegateUserId: MOBILE_PREVIEW_USER_ID,
						autoDeclineRouting: true,
						suppressNotifications: true,
						version: 1,
						createdAt: now,
						updatedAt: now
					}
				],
				updatedAt: now
			}
		],
		teamspaces: [
			{
				id: MOBILE_PREVIEW_TEAMSPACE_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				name: 'Engineering',
				slug: 'engineering',
				icon: '🛠️',
				description: 'Core architecture, mobile specs, and runbooks',
				visibility: 'open',
				defaultAcl: [],
				position: 'F',
				archivedAt: null,
				createdBy: MOBILE_PREVIEW_USER_ID,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		],
		docPages: [
			{
				id: MOBILE_PREVIEW_DOC_ROOT_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				parentId: null,
				teamspaceId: MOBILE_PREVIEW_TEAMSPACE_ID,
				path: '0190a0b1000070008000000000000301',
				depth: 0,
				slug: 'engineering-handbook',
				title: 'Engineering Handbook',
				icon: '📘',
				coverGradient: 'ocean',
				verificationStatus: 'verified',
				verificationExpiresAt: cycleEnd,
				visibility: 'workspace',
				position: 'F',
				isTemplate: false,
				isFavorite: true,
				byteSize: 256,
				createdBy: MOBILE_PREVIEW_USER_ID,
				archivedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1
			},
			{
				id: MOBILE_PREVIEW_DOC_CHILD_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				parentId: MOBILE_PREVIEW_DOC_ROOT_ID,
				teamspaceId: MOBILE_PREVIEW_TEAMSPACE_ID,
				path: '0190a0b1000070008000000000000301/0190a0b1000070008000000000000302',
				depth: 1,
				slug: 'mobile-offline-architecture',
				title: 'Mobile Offline Architecture',
				icon: '📱',
				verificationStatus: 'stale',
				verificationExpiresAt: null,
				visibility: 'workspace',
				position: 'H',
				isTemplate: false,
				isFavorite: false,
				byteSize: 412,
				createdBy: MOBILE_PREVIEW_USER_ID,
				archivedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		]
	}
}

export function createMobilePreviewDatabaseRows(): readonly unknown[] {
	const now = '2026-12-01T09:00:00Z'
	const tomorrow = new Date(Date.now() + 86_400_000).toISOString()
	const nextWeek = new Date(Date.now() + 5 * 86_400_000).toISOString()
	const cell = (patch: Partial<Record<'text' | 'number' | 'boolean' | 'dateStart', unknown>>) => ({
		text: null,
		number: null,
		boolean: null,
		dateStart: null,
		dateEnd: null,
		json: null,
		...patch
	})
	const prop = (
		id: string,
		name: string,
		propType: string,
		position: string,
		config: Record<string, unknown> = {}
	) => ({
		entity: 'doc_database_property',
		data: {
			id,
			workspaceId: MOBILE_PREVIEW_WS_ID,
			databaseId: MOBILE_PREVIEW_DB_ID,
			name,
			propType,
			config,
			position,
			createdAt: now,
			updatedAt: now,
			version: 1
		}
	})
	const row = (
		id: string,
		title: string,
		position: string,
		pageId: string | null,
		cells: Record<string, unknown>
	) => ({
		entity: 'doc_database_row',
		data: {
			id,
			workspaceId: MOBILE_PREVIEW_WS_ID,
			databaseId: MOBILE_PREVIEW_DB_ID,
			pageId,
			title,
			position,
			createdBy: MOBILE_PREVIEW_USER_ID,
			updatedBy: MOBILE_PREVIEW_USER_ID,
			archivedAt: null,
			createdAt: now,
			updatedAt: now,
			version: 1,
			cells
		}
	})

	return [
		{
			entity: 'doc_database',
			data: {
				id: MOBILE_PREVIEW_DB_ID,
				workspaceId: MOBILE_PREVIEW_WS_ID,
				teamspaceId: MOBILE_PREVIEW_TEAMSPACE_ID,
				parentPageId: null,
				title: 'Mobile Release Tracker',
				icon: '🚀',
				isInline: false,
				createdBy: MOBILE_PREVIEW_USER_ID,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		},
		prop(MOBILE_PREVIEW_DB_PROP_TITLE, 'Deliverable', 'title', 'B'),
		prop(MOBILE_PREVIEW_DB_PROP_STATUS, 'Status', 'status', 'D', {
			options: [
				{ id: 'todo', name: 'Todo', color: 'default' },
				{ id: 'in_progress', name: 'In Progress', color: 'info' },
				{ id: 'done', name: 'Shipped', color: 'success' }
			]
		}),
		prop(MOBILE_PREVIEW_DB_PROP_PRIORITY, 'Track', 'select', 'F', {
			options: [
				{ id: 'mail', name: 'Mail', color: 'accent' },
				{ id: 'docs', name: 'Docs', color: 'info' },
				{ id: 'db', name: 'Databases', color: 'success' }
			]
		}),
		prop(MOBILE_PREVIEW_DB_PROP_POINTS, 'Points', 'number', 'H'),
		prop(MOBILE_PREVIEW_DB_PROP_DUE, 'Target Date', 'date', 'J'),
		prop(MOBILE_PREVIEW_DB_PROP_DONE, 'QA Signed', 'checkbox', 'L'),
		prop(MOBILE_PREVIEW_DB_PROP_FORMULA, 'Effort Hours', 'formula', 'N', {
			expression: 'prop("Points") * 4'
		}),
		{
			entity: 'doc_database_view',
			data: {
				id: '0190a0b1-0000-7000-8000-000000000621',
				workspaceId: MOBILE_PREVIEW_WS_ID,
				databaseId: MOBILE_PREVIEW_DB_ID,
				name: 'All Deliverables',
				viewType: 'list',
				config: {},
				position: 'B',
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		},
		row(
			'0190a0b1-0000-7000-8000-000000000631',
			'Mail collaborative drafts & snippets',
			'B',
			MOBILE_PREVIEW_DOC_CHILD_ID,
			{
				[MOBILE_PREVIEW_DB_PROP_STATUS]: cell({ text: 'In Progress' }),
				[MOBILE_PREVIEW_DB_PROP_PRIORITY]: cell({ text: 'Mail' }),
				[MOBILE_PREVIEW_DB_PROP_POINTS]: cell({ number: 5 }),
				[MOBILE_PREVIEW_DB_PROP_DUE]: cell({ dateStart: tomorrow }),
				[MOBILE_PREVIEW_DB_PROP_DONE]: cell({ boolean: false })
			}
		),
		row('0190a0b1-0000-7000-8000-000000000632', 'Native 16-type database property sheet', 'D', null, {
			[MOBILE_PREVIEW_DB_PROP_STATUS]: cell({ text: 'Shipped' }),
			[MOBILE_PREVIEW_DB_PROP_PRIORITY]: cell({ text: 'Databases' }),
			[MOBILE_PREVIEW_DB_PROP_POINTS]: cell({ number: 3 }),
			[MOBILE_PREVIEW_DB_PROP_DUE]: cell({ dateStart: nextWeek }),
			[MOBILE_PREVIEW_DB_PROP_DONE]: cell({ boolean: true })
		}),
		row('0190a0b1-0000-7000-8000-000000000633', 'Reader-first Docs suggestion mode diffs', 'F', null, {
			[MOBILE_PREVIEW_DB_PROP_STATUS]: cell({ text: 'Todo' }),
			[MOBILE_PREVIEW_DB_PROP_PRIORITY]: cell({ text: 'Docs' }),
			[MOBILE_PREVIEW_DB_PROP_POINTS]: cell({ number: 2 }),
			[MOBILE_PREVIEW_DB_PROP_DONE]: cell({ boolean: false })
		})
	]
}

export async function bootstrapMobileRuntime(args: {
	readonly session?: MobileAuthSession | null | undefined
	readonly preview?: boolean | undefined
	readonly sqliteDb?: SqliteDatabaseLike | undefined
	readonly platform?: 'ios' | 'android' | 'web' | undefined
	/** Test seam — custom axios adapter routed into both api client and sync transport. */
	readonly httpAdapter?: AxiosRequestConfig['adapter'] | undefined
}): Promise<MobileRuntime> {
	const workspaceId = args.session?.workspaceId ?? MOBILE_PREVIEW_WS_ID
	const userId = args.session?.userId ?? MOBILE_PREVIEW_USER_ID
	const storage = await createMobileReplicaStorage(workspaceId, args.sqliteDb)

	if (args.preview || !args.session) {
		await storage.set('huriro:replica:v1', JSON.stringify(createMobilePreviewSnapshot()))
		const engine = new HuriroSyncEngine({
			workspaceId,
			currentUserId: userId,
			storage,
			onPresence: (users) => useMobileAvailabilityStore.getState().setPresence(users)
		})
		await engine.bootstrap({ skipNetwork: true })
		engine.collections.applyDatabaseScopeRows(createMobilePreviewDatabaseRows())
		const previewAvailRows = engine.collections.userAvailability.toArray
		useMobileAvailabilityStore.getState().setWorkspaceAvailability(previewAvailRows)
		const myPreviewAvail = previewAvailRows.find((r) => r.userId === userId) ?? null
		useMobileAvailabilityStore.getState().setMyAvailability(myPreviewAvail)
		const api = new HuriroMobileApiClient({
			serverUrl: 'http://localhost:3001',
			workspaceId,
			platform: args.platform,
			getToken: () => null,
			httpAdapter: args.httpAdapter
		})
		return { engine, api, storage, isPreview: true, dispose: () => engine.dispose() }
	}

	const session = args.session
	const transport = new HttpSyncTransport({
		baseUrl: session.serverUrl,
		workspaceId: session.workspaceId,
		clientName: 'huriro-mobile',
		credentials: 'omit',
		getHeaders: () => ({
			authorization: `Bearer ${session.token}`,
			'x-huriro-platform': args.platform ?? 'ios'
		}),
		httpAdapter: args.httpAdapter
	})

	const engine = new HuriroSyncEngine({
		workspaceId: session.workspaceId,
		currentUserId: session.userId,
		storage,
		transport,
		wsUrl: deriveWsUrl(session.serverUrl),
		useRealtimeTicket: true,
		onPresence: (users) => useMobileAvailabilityStore.getState().setPresence(users)
	})
	await engine.bootstrap()
	const availRows = engine.collections.userAvailability.toArray
	useMobileAvailabilityStore.getState().setWorkspaceAvailability(availRows)
	const myAvail = availRows.find((r) => r.userId === session.userId) ?? null
	useMobileAvailabilityStore.getState().setMyAvailability(myAvail)

	const api = new HuriroMobileApiClient({
		serverUrl: session.serverUrl,
		workspaceId: session.workspaceId,
		platform: args.platform,
		getToken: () => session.token,
		httpAdapter: args.httpAdapter
	})

	return {
		engine,
		api,
		storage,
		isPreview: false,
		dispose: () => engine.dispose()
	}
}
