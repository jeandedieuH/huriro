/**
 * HuriroSyncEngine — client replication & mutation coordinator (§9.5, §9.6).
 */
import type {
	CreateDocDatabaseBody,
	CreateDocDatabasePropertyBody,
	CreateDocDatabaseRowBody,
	CreateDocDatabaseViewBody,
	CreateDocPageBody,
	CreateInitiativeBody,
	CreateProjectBody,
	CreateProjectMilestoneBody,
	CreateProjectUpdateBody,
	CreateSavedViewBody,
	CreateTaskBody,
	DocDatabaseDetailDto,
	DocDatabaseDto,
	DocDatabasePropertyDto,
	DocDatabaseRowDto,
	DocDatabaseViewDto,
	DocPageDto,
	InitiativeDto,
	MoveDocPageBody,
	MoveTaskBody,
	MutationEntity,
	MutationEnvelope,
	MutationResultDto,
	MutationsBatchResponse,
	NotificationDto,
	ProjectDto,
	ProjectMilestoneDto,
	ProjectUpdateDto,
	SavedViewDto,
	SyncChangesResponse,
	SyncScopeSnapshotResponse,
	SyncSnapshotResponse,
	TaskDto,
	UpdateDocDatabaseBody,
	UpdateDocDatabasePropertyBody,
	UpdateDocDatabaseRowBody,
	UpdateDocDatabaseViewBody,
	UpdateDocPageBody,
	UpdateInitiativeBody,
	UpdateMyAvailabilityBody,
	UpdateProjectBody,
	UpdateProjectMilestoneBody,
	UpdateTaskBody,
	UserAvailabilityDto,
	WorkingHoursSchedule,
	WorkingHoursScheduleInput,
	WsDocPresencePage
} from '@huriro/contracts'
import { defaultProjectFeatures, generateKeyBetween, normalizeProjectFeatures } from '@huriro/domain'
import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios'
import {
	HuriroSyncCollections,
	isTier2Task,
	type PersistedReplicaState,
	REPLICA_SCHEMA_VERSION
} from './collections'
import {
	type FlushOptions,
	generateUuidV7,
	HuriroMutationOutbox,
	type MutationTransport,
	type QueuedMutation,
	type SyncConflict
} from './outbox'
import { type PersistedScopeEntry, ScopedSyncManager, type ScopeRegistryEntry } from './scoped-sync'
import {
	createBestReplicaStorage,
	MemoryReplicaStorage,
	type ReplicaStorage,
	type ReplicaStorageMode
} from './storage'
import { WsSignalClient } from './ws-signal'

const REPLICA_KEY = 'huriro:replica:v1'
const CLIENT_ID_KEY = 'huriro:client_id:v1'
const SCOPES_KEY = 'huriro:scopes:v1'

/** Default tier-2 scope byte budget — ADR-0031 web quota; mobile passes 30 MB. */
export const DEFAULT_SCOPE_QUOTA_BYTES = 50 * 1024 * 1024

function emptyDatabaseCell(): DocDatabaseRowDto['cells'][string] {
	return { text: null, number: null, boolean: null, dateStart: null, dateEnd: null, json: null }
}

function normalizeDatabaseCells(input: DocDatabaseRowDto['cells'] | undefined): DocDatabaseRowDto['cells'] {
	const out: DocDatabaseRowDto['cells'] = {}
	for (const [propertyId, value] of Object.entries(input ?? {})) {
		out[propertyId] = { ...emptyDatabaseCell(), ...(value ?? {}) }
	}
	return out
}

function mergeDatabaseCells(
	current: DocDatabaseRowDto['cells'],
	patch: DocDatabaseRowDto['cells'] | undefined
): DocDatabaseRowDto['cells'] {
	const out: DocDatabaseRowDto['cells'] = { ...current }
	for (const [propertyId, value] of Object.entries(patch ?? {})) {
		out[propertyId] = { ...emptyDatabaseCell(), ...(value ?? {}) }
	}
	return out
}

function normalizeWorkingHoursInput(
	input: WorkingHoursScheduleInput,
	fallbackTimezone: string
): WorkingHoursSchedule {
	return {
		enabled: input.enabled,
		timezone: input.timezone ?? fallbackTimezone,
		days: {
			mon: [...(input.days?.mon ?? [])],
			tue: [...(input.days?.tue ?? [])],
			wed: [...(input.days?.wed ?? [])],
			thu: [...(input.days?.thu ?? [])],
			fri: [...(input.days?.fri ?? [])],
			sat: [...(input.days?.sat ?? [])],
			sun: [...(input.days?.sun ?? [])]
		}
	}
}

export interface SyncTransport extends MutationTransport {
	/**
	 * `scopes` is the comma-joined active tier-2 subscription list (§8.1,
	 * ADR-0031). Optional fourth parameter — pre-M7 transports keep working.
	 */
	fetchChanges(since: number, limit: number, clientId: string, scopes?: string): Promise<SyncChangesResponse>
	fetchSnapshot(scope?: string): Promise<SyncSnapshotResponse>
	/** Tier-2 scope hydration endpoint. Optional: engines degrade gracefully
	 * (scope subscriptions reject) when the transport predates M7. */
	fetchScopeSnapshot?(scope: string, after: string | null): Promise<SyncScopeSnapshotResponse>
	fetchRealtimeTicket?(deviceId: string): Promise<{ ticket: string }>
}

function formatHttpError(label: string, status: number, data: unknown): Error & { status?: number } {
	const body = data && typeof data === 'object' ? (data as { detail?: unknown; title?: unknown }) : null
	const detail =
		typeof body?.detail === 'string' && body.detail.trim().length > 0
			? body.detail.trim()
			: typeof body?.title === 'string' && body.title.trim().length > 0
				? body.title.trim()
				: null
	const err = new Error(detail ? `${detail} (${status})` : `${label} (${status})`) as Error & {
		status?: number
	}
	err.status = status
	return err
}

function hasPersistedReplicaShape(state: PersistedReplicaState): boolean {
	return (
		Array.isArray(state.projects) &&
		Array.isArray(state.projectStatuses) &&
		Array.isArray(state.labels) &&
		Array.isArray(state.cycles) &&
		Array.isArray(state.tasks) &&
		Array.isArray(state.savedViews) &&
		Array.isArray(state.notifications) &&
		(state.docPages === undefined || Array.isArray(state.docPages)) &&
		(state.teamspaces === undefined || Array.isArray(state.teamspaces))
	)
}

function applyProjectPatchOptimistic(
	existing: ProjectDto,
	patch: Omit<UpdateProjectBody, 'version'>,
	nowIso: string
): ProjectDto {
	const {
		archived,
		features: featuresPatch,
		triageEnabled: triagePatch,
		cycleEnabled: cyclePatch,
		...restPatch
	} = patch
	const featuresTouched = featuresPatch !== undefined || triagePatch !== undefined || cyclePatch !== undefined
	const nextFeatures = normalizeProjectFeatures(
		{
			...existing.features,
			...(featuresPatch ?? {}),
			...(triagePatch !== undefined ? { intake: triagePatch } : {}),
			...(cyclePatch !== undefined ? { cycles: cyclePatch } : {})
		},
		existing.features
	)
	return {
		...existing,
		...restPatch,
		...(archived !== undefined ? { archivedAt: archived ? (existing.archivedAt ?? nowIso) : null } : {}),
		...(featuresTouched
			? {
					features: nextFeatures,
					featuresVersion: existing.featuresVersion + 1,
					triageEnabled: nextFeatures.intake,
					cycleEnabled: nextFeatures.cycles
				}
			: {}),
		updatedAt: nowIso
	}
}

export class HttpSyncTransport implements SyncTransport {
	private readonly baseUrl: string
	private readonly workspaceId: string
	private readonly getHeaders: (() => Record<string, string>) | undefined
	private readonly clientName: string
	private readonly http: AxiosInstance

	constructor(args: {
		readonly baseUrl?: string | undefined
		readonly workspaceId: string
		readonly getHeaders?: (() => Record<string, string>) | undefined
		readonly clientName?: string | undefined
		readonly credentials?: RequestCredentials | undefined
		/** Test seam — injects a custom axios adapter instead of real network I/O. */
		readonly httpAdapter?: AxiosRequestConfig['adapter'] | undefined
	}) {
		this.baseUrl = (args.baseUrl ?? '').replace(/\/$/, '')
		this.workspaceId = args.workspaceId
		this.getHeaders = args.getHeaders
		this.clientName = args.clientName ?? 'huriro-web'
		const credentials = args.credentials ?? 'include'
		this.http = axios.create({
			// fetch `credentials: 'include'` ⇔ axios `withCredentials: true`
			// ('same-origin' is the axios/XHR default for same-origin requests).
			withCredentials: credentials === 'include',
			// fetch resolves on any HTTP status — keep that contract so the
			// status-based branching below stays identical.
			validateStatus: () => true,
			...(args.httpAdapter ? { adapter: args.httpAdapter } : {})
		})
	}

	private buildHeaders(extra?: Record<string, string>): Record<string, string> {
		return {
			'content-type': 'application/json',
			'x-workspace-id': this.workspaceId,
			'x-huriro-client': this.clientName,
			...(this.getHeaders ? this.getHeaders() : {}),
			...extra
		}
	}

	async fetchChanges(
		since: number,
		limit: number,
		clientId: string,
		scopes?: string
	): Promise<SyncChangesResponse> {
		const scopesQs = scopes ? `&scopes=${encodeURIComponent(scopes)}` : ''
		const url = `${this.baseUrl}/api/v1/sync/changes?since=${since}&limit=${limit}&clientId=${encodeURIComponent(clientId)}${scopesQs}`
		const res = await this.http.get(url, { headers: this.buildHeaders() })
		if (res.status === 410) {
			const err = new Error('sync_cursor_expired') as Error & { status?: number }
			err.status = 410
			throw err
		}
		if (res.status >= 300) {
			throw formatHttpError('sync/changes failed', res.status, res.data)
		}
		return res.data as SyncChangesResponse
	}

	async fetchScopeSnapshot(scope: string, after: string | null): Promise<SyncScopeSnapshotResponse> {
		const afterQs = after !== null ? `&after=${encodeURIComponent(after)}` : ''
		const res = await this.http.get(
			`${this.baseUrl}/api/v1/sync/scope-snapshot?scope=${encodeURIComponent(scope)}${afterQs}`,
			{ headers: this.buildHeaders() }
		)
		if (res.status >= 300) {
			throw formatHttpError('sync/scope-snapshot failed', res.status, res.data)
		}
		return res.data as SyncScopeSnapshotResponse
	}

	async fetchSnapshot(scope?: string): Promise<SyncSnapshotResponse> {
		const qs = scope ? `?scope=${encodeURIComponent(scope)}` : ''
		const res = await this.http.get(`${this.baseUrl}/api/v1/sync/snapshot${qs}`, {
			headers: this.buildHeaders()
		})
		if (res.status >= 300) {
			throw formatHttpError('sync/snapshot failed', res.status, res.data)
		}
		return res.data as SyncSnapshotResponse
	}

	async sendBatch(mutations: readonly MutationEnvelope[]): Promise<MutationsBatchResponse> {
		const idempotencyKey = mutations[0]?.mutationId ?? generateUuidV7()
		const res = await this.http.post(
			`${this.baseUrl}/api/v1/mutations`,
			{ mutations },
			{
				headers: this.buildHeaders({ 'idempotency-key': idempotencyKey })
			}
		)
		if (res.status >= 300) {
			throw formatHttpError('mutations failed', res.status, res.data)
		}
		return res.data as MutationsBatchResponse
	}

	async fetchRealtimeTicket(deviceId: string): Promise<{ ticket: string }> {
		const res = await this.http.post(
			`${this.baseUrl}/api/v1/realtime/ticket`,
			{ deviceId },
			{ headers: this.buildHeaders() }
		)
		if (res.status >= 300) throw formatHttpError('ticket failed', res.status, res.data)
		return res.data as { ticket: string }
	}
}

export interface SyncEngineStatus {
	readonly cursor: number
	readonly online: boolean
	readonly wsConnected: boolean
	readonly syncing: boolean
	readonly pendingCount: number
	readonly conflictCount: number
	readonly storageMode: ReplicaStorageMode
	readonly storageDegraded: boolean
	readonly lastError: string | null
	readonly revokedReason: string | null
}

export interface HuriroSyncEngineOptions {
	readonly workspaceId: string
	readonly currentUserId: string
	readonly transport?: SyncTransport | undefined
	readonly storage?: ReplicaStorage | undefined
	readonly wsUrl?: string | undefined
	readonly pollIntervalMs?: number | undefined
	readonly useRealtimeTicket?: boolean | undefined
	readonly onMutationRejected?: ((error: string) => void) | undefined
	readonly onSessionInvalid?: (() => void) | undefined
	/** ADR-0037: fired on each degraded-mode HTTP poll tick so non-replicated
	 * surfaces (e.g. the open chat channel) can catch up while the socket is down. */
	readonly onDegradedPoll?: (() => void) | undefined
	/** ADR-0037: app-level cross-tab messages (e.g. chat read state sync). */
	readonly onLocalMessage?: ((message: Record<string, unknown>) => void) | undefined
	readonly onResume?: (() => void) | undefined
	readonly syncRetryBaseMs?: number | undefined
	readonly wsHeartbeatTimeoutMs?: number | undefined
	readonly webSocketFactory?: ((url: string) => WebSocket) | undefined
	readonly onChatSignal?: ((ev: { channelId: string; rev: number; lastMsgSeq: number }) => void) | undefined
	readonly onPresence?:
		| ((users: readonly { userId: string; status: 'online' | 'away'; lastSeenAt: number }[]) => void)
		| undefined
	readonly onTyping?: ((ev: { channelId: string; userId: string; until: number }) => void) | undefined
	readonly onDocPresence?: ((pages: readonly WsDocPresencePage[]) => void) | undefined
	/** Tier-2 scope byte budget (ADR-0031): 50 MB web default, 30 MB on mobile. */
	readonly scopeQuotaBytes?: number | undefined
	/** Trailing debounce for non-critical replica writes; durability-critical paths persist immediately. */
	readonly replicaPersistDelayMs?: number | undefined
	/** Notified when the LRU evicts a scope — the UI can resubscribe or go stale. */
	readonly onScopeEvicted?: ((scope: string) => void) | undefined
}

/**
 * ADR-0037: entity-change bus. Every applied change — replicated or pure
 * invalidation hint (mail_conversation, chat_channel, agent_approval,
 * task_comment, doc_comment) — is emitted here so non-replicated surfaces
 * can refetch live. Payloads are deliberately content-free for hints.
 */
export interface SyncEntityChange {
	readonly entity: string
	readonly id: string
	readonly action: string
	readonly scope: readonly string[]
	readonly data: Record<string, unknown> | null
	readonly actorId?: string | null
}
export interface SyncEntityChangeBatch {
	readonly changes: readonly SyncEntityChange[]
	/** true after a full or 410 snapshot resync: hints may have been skipped,
	 * so every subscriber must refetch regardless of entity matching. */
	readonly resync: boolean
}

export class HuriroSyncEngine {
	readonly workspaceId: string
	readonly currentUserId: string
	readonly collections = new HuriroSyncCollections()
	private storage: ReplicaStorage
	private readonly hasExplicitStorage: boolean
	private outbox: HuriroMutationOutbox
	private readonly transport: SyncTransport | null
	private readonly wsUrl: string | undefined
	private readonly pollIntervalMs: number | undefined
	private readonly useRealtimeTicket: boolean
	private readonly onMutationRejected: ((error: string) => void) | undefined
	private readonly onSessionInvalid: (() => void) | undefined
	private readonly onDegradedPoll: (() => void) | undefined
	private readonly onLocalMessage: ((message: Record<string, unknown>) => void) | undefined
	private readonly onResume: (() => void) | undefined
	private readonly syncRetryBaseMs: number
	private readonly wsHeartbeatTimeoutMs: number | undefined
	private readonly webSocketFactory: ((url: string) => WebSocket) | undefined
	private readonly onChatSignal:
		| ((ev: { channelId: string; rev: number; lastMsgSeq: number }) => void)
		| undefined
	private readonly onPresence:
		| ((users: readonly { userId: string; status: 'online' | 'away'; lastSeenAt: number }[]) => void)
		| undefined
	private readonly onTyping: ((ev: { channelId: string; userId: string; until: number }) => void) | undefined
	private readonly onDocPresence: ((pages: readonly WsDocPresencePage[]) => void) | undefined
	private readonly onScopeEvicted: ((scope: string) => void) | undefined
	private readonly scopedSync: ScopedSyncManager

	private wsClient: WsSignalClient | null = null
	private cursor = 0
	private clientId = generateUuidV7()
	private online =
		typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true
	private wsConnected = false
	private syncing = false
	private storageDegraded = false
	private lastError: string | null = null
	private lastFlushError: string | null = null
	private lastSyncError: string | null = null
	private revokedReason: string | null = null
	private disposed = false
	private syncPromise: Promise<void> | null = null
	private syncAgain = false
	private snapshotResyncPromise: Promise<boolean> | null = null
	private retryTimer: ReturnType<typeof setTimeout> | null = null
	private syncRetryTimer: ReturnType<typeof setTimeout> | null = null
	private syncRetryAttempt = 0
	private listeners = new Set<() => void>()
	private entityChangeListeners = new Set<(batch: SyncEntityChangeBatch) => void>()
	private cachedStatus: SyncEngineStatus | null = null
	private onlineHandler: (() => void) | null = null
	private offlineHandler: (() => void) | null = null
	private visibilityHandler: (() => void) | null = null
	private focusHandler: (() => void) | null = null
	private pagehideHandler: (() => void) | null = null
	private lastResumeAt = 0
	private pendingScopeRegistryWrite: Promise<void> | null = null
	private replicaPersistChain: Promise<void> = Promise.resolve()
	private pendingReplicaPersist: { readonly promise: Promise<void>; started: boolean } | null = null
	private replicaPersistTimer: ReturnType<typeof setTimeout> | null = null
	private replicaPersistMaxTimer: ReturnType<typeof setTimeout> | null = null
	private replicaPersistHalted = false
	private readonly replicaPersistDelayMs: number

	constructor(opts: HuriroSyncEngineOptions) {
		this.workspaceId = opts.workspaceId
		this.currentUserId = opts.currentUserId
		this.hasExplicitStorage = opts.storage !== undefined
		this.storage = opts.storage ?? new MemoryReplicaStorage()
		this.outbox = new HuriroMutationOutbox(this.storage)
		this.transport = opts.transport ?? null
		this.wsUrl = opts.wsUrl
		this.pollIntervalMs = opts.pollIntervalMs
		this.useRealtimeTicket = opts.useRealtimeTicket ?? false
		this.onMutationRejected = opts.onMutationRejected
		this.onSessionInvalid = opts.onSessionInvalid
		this.onDegradedPoll = opts.onDegradedPoll
		this.onLocalMessage = opts.onLocalMessage
		this.onResume = opts.onResume
		this.syncRetryBaseMs = opts.syncRetryBaseMs ?? 1_000
		this.wsHeartbeatTimeoutMs = opts.wsHeartbeatTimeoutMs
		this.webSocketFactory = opts.webSocketFactory
		this.onChatSignal = opts.onChatSignal
		this.onPresence = opts.onPresence
		this.onTyping = opts.onTyping
		this.onDocPresence = opts.onDocPresence
		this.onScopeEvicted = opts.onScopeEvicted
		this.replicaPersistDelayMs = opts.replicaPersistDelayMs ?? 400

		// Tier-2 lazy scope hydration (§8.1, ADR-0031). Rows land in the SAME
		// tasks collection as the core feed — version-guarded upserts keep
		// mid-pagination pages from clobbering newer change-feed rows, and the
		// purge only deletes rows that are STILL tier-2 shaped so reopened
		// tasks survive their scope's release/eviction.
		this.scopedSync = new ScopedSyncManager({
			quotaBytes: opts.scopeQuotaBytes ?? DEFAULT_SCOPE_QUOTA_BYTES,
			fetchPage: async (scope, after) => {
				if (!this.transport?.fetchScopeSnapshot) {
					throw new Error('Transport does not support tier-2 scope hydration')
				}
				const page = await this.transport.fetchScopeSnapshot(scope, after)
				return { rows: page.rows, nextAfter: page.nextAfter, hasMore: page.hasMore }
			},
			applyRows: (scope, rows) => {
				if (scope.startsWith('db:')) {
					this.collections.applyDatabaseScopeRows(rows)
					this.reapplyPendingOptimisticState()
					return
				}
				if (!scope.startsWith('task_hist:')) return
				this.collections.tasksManaged.upsertMany(rows as unknown as TaskDto[])
				// Re-overlay pending optimistic edits so hydration pages never hide
				// a local offline change that is still queued in the outbox.
				this.reapplyPendingOptimisticState()
			},
			purgeRows: (scope, _rowIds) => {
				if (scope.startsWith('db:')) {
					this.collections.purgeDatabaseScope(scope.slice('db:'.length))
					return
				}
				if (!scope.startsWith('task_hist:')) return
				const projectId = scope.slice('task_hist:'.length)
				const nowMs = Date.now()
				// Scan by project rather than trust the manager's id list: boot-restored
				// scopes have no recorded ids, and tier-1 rows that aged into tier-2 while
				// held belong to the scope's memory budget just the same. Rows that no
				// longer look like tier-2 (reopened, deletedAt cleared) survive the purge.
				const keys = this.collections.tasksManaged
					.values()
					.filter((i) => i.projectId === projectId && isTier2Task(i, nowMs))
					.map((i) => i.id)
				this.collections.tasksManaged.deleteMany(keys)
			},
			onEvict: (scope) => {
				this.onScopeEvicted?.(scope)
				this.scheduleReplicaPersist()
			},
			onRegistryChange: (entries) => {
				void this.persistScopeRegistry(entries)
				this.emit()
			}
		})
	}

	/** ADR-0037: subscribe to the entity-change bus. Fires once per applied
	 * delta page with EVERY change (replicated or hint), and with
	 * `resync: true` after full/410 snapshot resyncs. */
	subscribeEntityChanges(listener: (batch: SyncEntityChangeBatch) => void): () => void {
		this.entityChangeListeners.add(listener)
		return () => {
			this.entityChangeListeners.delete(listener)
		}
	}

	private emitEntityChanges(batch: SyncEntityChangeBatch): void {
		for (const l of this.entityChangeListeners) {
			try {
				l(batch)
			} catch {
				// A throwing subscriber must not break sync or other subscribers.
			}
		}
	}

	/** ADR-0037: post an app-level message to other tabs of this workspace
	 * (cross-tab read state, etc). No-op when BroadcastChannel is unavailable. */
	broadcastLocal(message: Record<string, unknown>): void {
		this.wsClient?.broadcastLocal(message)
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener)
		return () => {
			this.listeners.delete(listener)
		}
	}

	private emit(): void {
		for (const l of this.listeners) l()
	}

	getStatus(): SyncEngineStatus {
		const pendingCount = this.outbox.getPendingCount()
		const conflictCount = this.outbox.getConflicts().length
		if (
			this.cachedStatus &&
			this.cachedStatus.cursor === this.cursor &&
			this.cachedStatus.online === this.online &&
			this.cachedStatus.wsConnected === this.wsConnected &&
			this.cachedStatus.syncing === this.syncing &&
			this.cachedStatus.pendingCount === pendingCount &&
			this.cachedStatus.conflictCount === conflictCount &&
			this.cachedStatus.storageMode === this.storage.mode &&
			this.cachedStatus.storageDegraded === this.storageDegraded &&
			this.cachedStatus.lastError === this.lastError &&
			this.cachedStatus.revokedReason === this.revokedReason
		) {
			return this.cachedStatus
		}
		this.cachedStatus = {
			cursor: this.cursor,
			online: this.online,
			wsConnected: this.wsConnected,
			syncing: this.syncing,
			pendingCount,
			conflictCount,
			storageMode: this.storage.mode,
			storageDegraded: this.storageDegraded,
			lastError: this.lastError,
			revokedReason: this.revokedReason
		}
		return this.cachedStatus
	}

	getConflicts(): readonly SyncConflict[] {
		return this.outbox.getConflicts()
	}

	getPendingMutations(): readonly QueuedMutation[] {
		return this.outbox.getPendingMutations()
	}

	async discardPendingMutation(mutationId: string): Promise<boolean> {
		const removed = await this.outbox.discardMutation(mutationId)
		if (removed) this.emit()
		return removed
	}

	getPendingMutationIds(): ReadonlySet<string> {
		return new Set(this.outbox.getPendingMutations().map((m) => m.envelope.entityId))
	}

	async bootstrap(opts?: { readonly skipNetwork?: boolean }): Promise<void> {
		if (!this.hasExplicitStorage && this.storage.mode === 'memory' && !opts?.skipNetwork) {
			// Only upgrade storage if caller didn't inject an explicit ReplicaStorage.
			const best = await createBestReplicaStorage(this.workspaceId)
			if (best.mode !== 'memory') {
				this.storage = best
				this.outbox = new HuriroMutationOutbox(best)
				this.storageDegraded = false
			} else {
				this.storageDegraded = true
			}
		}

		// Step 1: Hydrate local replica + client id + outbox immediately (no spinners, §9.5).
		const savedClientId = await this.storage.get(CLIENT_ID_KEY)
		if (savedClientId) {
			this.clientId = savedClientId
		} else {
			await this.storage.set(CLIENT_ID_KEY, this.clientId)
		}

		const rawReplica = await this.storage.get(REPLICA_KEY)
		if (rawReplica) {
			try {
				const parsed = JSON.parse(rawReplica) as PersistedReplicaState
				if (!hasPersistedReplicaShape(parsed)) {
					throw new Error('Persisted replica shape is invalid')
				}
				// Hydrate even legacy rows for instant local rendering, but only a
				// current-schema replica proves the cursor matches those collections.
				this.collections.applyFullSnapshot(parsed)
				this.cursor =
					parsed.schemaVersion === REPLICA_SCHEMA_VERSION && Number.isFinite(parsed.cursor)
						? parsed.cursor
						: 0
			} catch {
				this.cursor = 0
				this.collections.markAllReady()
			}
		} else {
			this.collections.markAllReady()
		}

		// Restore the tier-2 scope registry AFTER the collections are hydrated:
		// boot-restored entries come back `stale` (rows already in the replica,
		// lazy rehydration on next subscribe) and an over-quota restore evicts
		// LRU-first — the eviction purge scans the collections, so they must be
		// populated before this runs.
		const rawScopes = await this.storage.get(SCOPES_KEY)
		if (rawScopes) {
			try {
				const parsed = JSON.parse(rawScopes) as PersistedScopeEntry[]
				if (Array.isArray(parsed)) {
					this.scopedSync.restoreRegistry(
						parsed.filter(
							(e) =>
								e &&
								typeof e === 'object' &&
								typeof (e as { scope?: unknown }).scope === 'string' &&
								Number.isFinite((e as { byteSize?: unknown }).byteSize) &&
								Number.isFinite((e as { lastAccess?: unknown }).lastAccess)
						)
					)
				}
			} catch {
				// Corrupt registry metadata is non-fatal — scopes simply rehydrate fresh.
			}
		}

		await this.outbox.load()
		this.reapplyPendingOptimisticState()
		this.emit()

		if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
			this.onlineHandler = () => {
				this.setOnline(true)
			}
			this.offlineHandler = () => {
				this.setOnline(false)
			}
			this.focusHandler = () => {
				void this.resume()
			}
			this.pagehideHandler = () => {
				this.flushScheduledReplicaPersist()
			}
			window.addEventListener('online', this.onlineHandler)
			window.addEventListener('offline', this.offlineHandler)
			window.addEventListener('focus', this.focusHandler)
			window.addEventListener('pagehide', this.pagehideHandler)
		}
		if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
			this.visibilityHandler = () => {
				if (document.visibilityState === 'visible') {
					void this.resume()
				} else if (document.visibilityState === 'hidden') {
					this.flushScheduledReplicaPersist()
				}
			}
			document.addEventListener('visibilitychange', this.visibilityHandler)
		}

		if (opts?.skipNetwork || !this.transport) return

		const transport = this.transport
		const fetchTicket = transport.fetchRealtimeTicket?.bind(transport)
		const getTicket =
			this.useRealtimeTicket && fetchTicket
				? async () => (await fetchTicket(this.clientId)).ticket
				: undefined
		this.wsClient = new WsSignalClient({
			workspaceId: this.workspaceId,
			wsUrl: this.wsUrl,
			getCursor: () => this.cursor,
			getTicket,
			onCursorSignal: (remoteCursor) => {
				if (remoteCursor > this.cursor) {
					void this.syncNow()
				}
			},
			onReconnect: () => {
				if (this.disposed || !this.online) return
				this.onResume?.()
				if (this.outbox.getPendingCount() > 0) {
					void this.flushOutbox({ force: true }).then(() => this.syncNow())
				} else {
					void this.syncNow()
				}
			},
			onChatSignal: (ev) => {
				this.onChatSignal?.(ev)
			},
			onPresence: (users) => {
				this.onPresence?.(users)
			},
			onTyping: (ev) => {
				this.onTyping?.(ev)
			},
			onDocPresence: (pages) => {
				this.onDocPresence?.(pages)
			},
			onRevokeSignal: (reason) => {
				void this.handleRevocation(reason)
			},
			onLocalMessage: (message) => {
				this.onLocalMessage?.(message)
			},
			onUnauthorized: () => {
				// Terminal 4001 close — the session/ticket is rejected, so surface
				// it through the same path as a 401 sync response.
				this.onSessionInvalid?.()
			},
			onPollFallback: () => {
				if (!this.online) return
				// ADR-0037: surfaces that ride their own feeds (chat per-channel
				// seq) must catch up on degraded polls too, not just on reconnect.
				this.onDegradedPoll?.()
				if (this.outbox.getPendingCount() > 0) {
					void this.flushOutbox().then(() => this.syncNow())
				} else {
					void this.syncNow()
				}
			},
			onConnectionChange: (connected) => {
				this.wsConnected = connected
				this.emit()
			},
			...(this.pollIntervalMs !== undefined ? { pollIntervalMs: this.pollIntervalMs } : {}),
			...(this.wsHeartbeatTimeoutMs !== undefined ? { heartbeatTimeoutMs: this.wsHeartbeatTimeoutMs } : {}),
			...(this.webSocketFactory !== undefined ? { webSocketFactory: this.webSocketFactory } : {})
		})
		this.wsClient.start()

		if (this.online) {
			await this.flushOutbox()
			await this.syncNow()
		}
	}

	private clearRetryTimer(): void {
		if (this.retryTimer !== null) {
			clearTimeout(this.retryTimer)
			this.retryTimer = null
		}
	}

	private clearSyncRetryTimer(): void {
		if (this.syncRetryTimer !== null) {
			clearTimeout(this.syncRetryTimer)
			this.syncRetryTimer = null
		}
	}

	private scheduleSyncRetry(): void {
		this.clearSyncRetryTimer()
		if (this.disposed || !this.online || !this.transport) return
		const base = this.syncRetryBaseMs
		const delay = Math.min(30_000, base * 2 ** this.syncRetryAttempt)
		const jitter = Math.floor(Math.random() * Math.min(250, Math.max(10, Math.floor(delay / 4))))
		this.syncRetryAttempt += 1
		this.syncRetryTimer = setTimeout(() => {
			this.syncRetryTimer = null
			if (!this.disposed && this.online && this.transport) {
				void this.syncNow()
			}
		}, delay + jitter)
	}

	private scheduleOutboxRetry(): void {
		this.clearRetryTimer()
		if (this.disposed || !this.online || !this.transport) return
		const nextAt = this.outbox.getNextAttemptAt()
		if (nextAt === null) return
		const delayMs = Math.max(50, nextAt - Date.now())
		this.retryTimer = setTimeout(() => {
			this.retryTimer = null
			if (!this.disposed && this.online && this.transport) {
				void this.flushOutbox()
			}
		}, delayMs)
	}

	private reapplyPendingOptimisticState(filterEntity?: MutationEntity, filterEntityId?: string): void {
		for (const item of this.outbox.getPendingMutations()) {
			const { envelope } = item
			if (
				filterEntity !== undefined &&
				(envelope.entity !== filterEntity ||
					(filterEntityId !== undefined && envelope.entityId !== filterEntityId))
			) {
				continue
			}
			if (envelope.entity === 'project') {
				if (envelope.op === 'create') {
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					const featureDefaults = defaultProjectFeatures({
						existing: false,
						triageEnabled: envelope.patch['triageEnabled'] === true,
						cycleEnabled: envelope.patch['cycleEnabled'] === true
					})
					const features = normalizeProjectFeatures(
						{
							...featureDefaults,
							...((envelope.patch['features'] as Partial<ProjectDto['features']> | undefined) ?? {}),
							...(envelope.patch['triageEnabled'] !== undefined
								? { intake: Boolean(envelope.patch['triageEnabled']) }
								: {}),
							...(envelope.patch['cycleEnabled'] !== undefined
								? { cycles: Boolean(envelope.patch['cycleEnabled']) }
								: {})
						},
						featureDefaults
					)
					const synthetic: ProjectDto = {
						id: envelope.entityId,
						workspaceId: this.workspaceId,
						key: String(envelope.patch['key'] ?? 'TMP'),
						name: String(envelope.patch['name'] ?? 'Untitled Project'),
						description: String(envelope.patch['description'] ?? ''),
						visibility: (envelope.patch['visibility'] as 'workspace' | 'private') ?? 'workspace',
						position: String(envelope.patch['position'] ?? 'V'),
						archivedAt: null,
						triageEnabled: features.intake,
						cycleEnabled: features.cycles,
						cycleDurationDays: Number(envelope.patch['cycleDurationDays'] ?? 14),
						cycleCooldownDays: Number(envelope.patch['cycleCooldownDays'] ?? 0),
						cycleAutoRolloverMode:
							(envelope.patch['cycleAutoRolloverMode'] as ProjectDto['cycleAutoRolloverMode']) ??
							'next_cycle',
						cycleStartWeekday: Number(envelope.patch['cycleStartWeekday'] ?? 1),
						leadUserId: (envelope.patch['leadUserId'] as string | null | undefined) ?? null,
						icon: (envelope.patch['icon'] as string | null | undefined) ?? null,
						cover: (envelope.patch['cover'] as string | null | undefined) ?? null,
						timezone: (envelope.patch['timezone'] as string | null | undefined) ?? null,
						goal: String(envelope.patch['goal'] ?? ''),
						estimatePreset:
							(envelope.patch['estimatePreset'] as ProjectDto['estimatePreset'] | undefined) ?? 'numeric',
						labelsRestricted: false,
						features,
						featuresVersion: 1,
						createdBy: this.currentUserId,
						createdAt: nowIso,
						updatedAt: nowIso,
						version: 1
					}
					this.collections.projectsManaged.upsertMany([synthetic])
				} else if (envelope.op === 'update') {
					const existing = this.collections.projects.get(envelope.entityId)
					if (existing) {
						const nowIso = envelope.queuedAt ?? new Date().toISOString()
						this.collections.projectsManaged.upsertMany([
							applyProjectPatchOptimistic(
								existing,
								envelope.patch as Omit<UpdateProjectBody, 'version'>,
								nowIso
							)
						])
					}
				}
			} else if (envelope.entity === 'initiative') {
				if (envelope.op === 'delete') {
					this.collections.initiativesManaged.deleteMany([envelope.entityId])
				} else if (envelope.op === 'create') {
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					this.collections.initiativesManaged.upsertMany([
						{
							id: envelope.entityId,
							workspaceId: this.workspaceId,
							name: String(envelope.patch['name'] ?? 'Untitled initiative'),
							description: envelope.patch['description'] ?? null,
							descriptionText: String(envelope.patch['descriptionText'] ?? ''),
							health: (envelope.patch['health'] as InitiativeDto['health']) ?? 'on_track',
							ownerId: (envelope.patch['ownerId'] as string | null) ?? null,
							targetDate: (envelope.patch['targetDate'] as string | null) ?? null,
							position: String(envelope.patch['position'] ?? 'V'),
							projectIds: (envelope.patch['projectIds'] as string[]) ?? [],
							createdAt: nowIso,
							updatedAt: nowIso,
							version: 1
						}
					])
				} else {
					const existing = this.collections.initiatives.get(envelope.entityId)
					if (existing) {
						this.collections.initiativesManaged.upsertMany([
							{ ...existing, ...envelope.patch, updatedAt: new Date().toISOString() }
						])
					}
				}
			} else if (envelope.entity === 'project_milestone') {
				if (envelope.op === 'delete') {
					this.collections.milestonesManaged.deleteMany([envelope.entityId])
				} else if (envelope.op === 'create') {
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					this.collections.milestonesManaged.upsertMany([
						{
							id: envelope.entityId,
							workspaceId: this.workspaceId,
							projectId: String(envelope.patch['projectId'] ?? ''),
							name: String(envelope.patch['name'] ?? 'Milestone'),
							description: String(envelope.patch['description'] ?? ''),
							targetDate: (envelope.patch['targetDate'] as string | null) ?? null,
							status: (envelope.patch['status'] as ProjectMilestoneDto['status']) ?? 'planned',
							position: String(envelope.patch['position'] ?? 'V'),
							createdAt: nowIso,
							updatedAt: nowIso,
							version: 1
						}
					])
				} else {
					const existing = this.collections.projectMilestones.get(envelope.entityId)
					if (existing) {
						const { projectId: _projectId, ...patch } = envelope.patch
						this.collections.milestonesManaged.upsertMany([
							{ ...existing, ...patch, updatedAt: new Date().toISOString() }
						])
					}
				}
			} else if (envelope.entity === 'project_update' && envelope.op === 'create') {
				const nowIso = envelope.queuedAt ?? new Date().toISOString()
				this.collections.projectUpdatesManaged.upsertMany([
					{
						id: envelope.entityId,
						workspaceId: this.workspaceId,
						projectId: String(envelope.patch['projectId'] ?? ''),
						health: (envelope.patch['health'] as ProjectUpdateDto['health']) ?? 'on_track',
						body: envelope.patch['body'] ?? null,
						bodyText: String(envelope.patch['bodyText'] ?? ''),
						completedTasks: Number(envelope.patch['completedTasks'] ?? 0),
						totalTasks: Number(envelope.patch['totalTasks'] ?? 0),
						scopeChange: Number(envelope.patch['scopeChange'] ?? 0),
						createdBy: this.currentUserId,
						createdAt: nowIso,
						updatedAt: nowIso,
						version: 1
					}
				])
			} else if (envelope.entity === 'saved_view') {
				if (envelope.op === 'create') {
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					const synthetic: SavedViewDto = {
						id: envelope.entityId,
						workspaceId: this.workspaceId,
						projectId: (envelope.patch['projectId'] as string | null) ?? null,
						ownerUserId: this.currentUserId,
						name: String(envelope.patch['name'] ?? 'Saved view'),
						layout: (envelope.patch['layout'] as SavedViewDto['layout']) ?? 'list',
						filters: (envelope.patch['filters'] as SavedViewDto['filters']) ?? {},
						filterExpr: (envelope.patch['filterExpr'] as SavedViewDto['filterExpr']) ?? null,
						displayOptions: (envelope.patch['displayOptions'] as SavedViewDto['displayOptions']) ?? {},
						sort: (envelope.patch['sort'] as Record<string, unknown>) ?? {},
						isShared: Boolean(envelope.patch['isShared'] ?? false),
						position: String(envelope.patch['position'] ?? 'V'),
						createdAt: nowIso,
						updatedAt: nowIso,
						version: 1
					}
					this.collections.viewsManaged.upsertMany([synthetic])
				} else if (envelope.op === 'update') {
					const existing = this.collections.savedViews.get(envelope.entityId)
					if (existing) {
						this.collections.viewsManaged.upsertMany([
							{ ...existing, ...envelope.patch, updatedAt: new Date().toISOString() }
						])
					}
				}
			} else if (envelope.entity === 'notification' && envelope.op === 'mark_read') {
				const existing: NotificationDto | undefined = this.collections.notifications.get(envelope.entityId)
				if (existing && existing.readAt === null) {
					this.collections.notificationsManaged.upsertMany([
						{ ...existing, readAt: envelope.queuedAt ?? new Date().toISOString() }
					])
				}
			} else if (envelope.entity === 'user_availability' && envelope.op === 'update') {
				const existing = this.collections.userAvailability.get(envelope.entityId)
				if (existing) {
					const p = envelope.patch as Partial<UpdateMyAvailabilityBody>
					this.collections.userAvailabilityManaged.upsertMany(
						[
							{
								...existing,
								...(p.manualState !== undefined ? { manualState: p.manualState } : {}),
								...(p.manualStateExpiresAt !== undefined
									? { manualStateExpiresAt: p.manualStateExpiresAt }
									: {}),
								...(p.statusEmoji !== undefined ? { statusEmoji: p.statusEmoji } : {}),
								...(p.statusText !== undefined ? { statusText: p.statusText } : {}),
								...(p.statusExpiresAt !== undefined ? { statusExpiresAt: p.statusExpiresAt } : {}),
								...(p.dndUntil !== undefined ? { dndUntil: p.dndUntil } : {}),
								...(p.workingHours !== undefined
									? {
											workingHours: normalizeWorkingHoursInput(
												p.workingHours,
												p.timezone ?? existing.timezone
											)
										}
									: {}),
								...(p.timezone !== undefined ? { timezone: p.timezone } : {}),
								...(p.suppressNotificationsOffHours !== undefined
									? { suppressNotificationsOffHours: p.suppressNotificationsOffHours }
									: {}),
								...(p.allowUrgentOverride !== undefined
									? { allowUrgentOverride: p.allowUrgentOverride }
									: {}),
								version: existing.version + 1,
								updatedAt: envelope.queuedAt ?? new Date().toISOString()
							}
						],
						{ force: true }
					)
				}
			} else if (envelope.entity === 'task') {
				if (envelope.op === 'delete') {
					this.collections.tasksManaged.deleteMany([envelope.entityId])
				} else if (envelope.op === 'create') {
					const proj = this.collections.projects.get(String(envelope.patch['projectId'] ?? ''))
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					const statusId = String(envelope.patch['statusId'] ?? '')
					const status = statusId ? this.collections.projectStatuses.get(statusId) : undefined
					const closedAt =
						status && (status.category === 'completed' || status.category === 'cancelled') ? nowIso : null
					const sourceKind = (envelope.patch['sourceKind'] as TaskDto['sourceKind']) ?? 'manual'
					const triageStatus: TaskDto['triageStatus'] =
						proj?.triageEnabled && (sourceKind !== 'manual' || envelope.patch['triage'] === true)
							? 'pending'
							: 'none'
					const synthetic: TaskDto = {
						id: envelope.entityId,
						workspaceId: this.workspaceId,
						projectId: String(envelope.patch['projectId'] ?? ''),
						projectKey: proj?.key ?? 'TMP',
						number: 0,
						identifier: `${proj?.key ?? 'TMP'}-…`,
						parentId: (envelope.patch['parentId'] as string | null) ?? null,
						cycleId: (envelope.patch['cycleId'] as string | null) ?? null,
						milestoneId: (envelope.patch['milestoneId'] as string | null) ?? null,
						title: String(envelope.patch['title'] ?? ''),
						description: envelope.patch['description'] ?? null,
						descriptionText: String(envelope.patch['descriptionText'] ?? ''),
						statusId,
						priority: Number(envelope.patch['priority'] ?? 0),
						assigneeType: (envelope.patch['assigneeType'] as 'user' | 'agent' | null) ?? null,
						assigneeId: (envelope.patch['assigneeId'] as string | null) ?? null,
						creatorId: this.currentUserId,
						position: String(envelope.patch['position'] ?? 'V'),
						startDate: (envelope.patch['startDate'] as string | null) ?? null,
						dueDate: (envelope.patch['dueDate'] as string | null) ?? null,
						estimate: typeof envelope.patch['estimate'] === 'number' ? envelope.patch['estimate'] : null,
						closedAt,
						triageStatus,
						triageSnoozedUntil: null,
						triageDeclinedReason: null,
						sourceKind,
						labelIds: (envelope.patch['labelIds'] as string[]) ?? [],
						...(envelope.patch['typeId'] !== undefined ? { typeId: envelope.patch['typeId'] as string } : {}),
						...(envelope.patch['propertyValues'] !== undefined
							? { propertyValues: envelope.patch['propertyValues'] as Record<string, unknown> }
							: {}),
						...(envelope.patch['secondaryAssigneeIds'] !== undefined
							? { secondaryAssigneeIds: envelope.patch['secondaryAssigneeIds'] as string[] }
							: {}),
						createdAt: nowIso,
						updatedAt: nowIso,
						deletedAt: null,
						version: 1
					}
					this.collections.tasksManaged.upsertMany([synthetic])
				} else {
					const existing = this.collections.tasks.get(envelope.entityId)
					if (existing) {
						this.collections.tasksManaged.upsertMany([
							{ ...existing, ...envelope.patch, updatedAt: new Date().toISOString() }
						])
					}
				}
			} else if (envelope.entity === 'doc_database') {
				if (envelope.op === 'delete') {
					this.collections.purgeDatabaseScope(envelope.entityId)
				} else if (envelope.op === 'create') {
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					const pos = generateKeyBetween(null, null)
					this.collections.docDatabasesManaged.upsertMany([
						{
							id: envelope.entityId,
							workspaceId: this.workspaceId,
							teamspaceId: (envelope.patch['teamspaceId'] as string | null) ?? null,
							parentPageId: (envelope.patch['parentPageId'] as string | null) ?? null,
							title: String(envelope.patch['title'] ?? 'Untitled database'),
							icon: (envelope.patch['icon'] as string | null) ?? null,
							isInline: Boolean(envelope.patch['isInline'] ?? false),
							createdBy: this.currentUserId,
							createdAt: nowIso,
							updatedAt: nowIso,
							version: 1
						}
					])
					const titlePropertyId = envelope.patch['titlePropertyId']
					if (typeof titlePropertyId === 'string' && titlePropertyId.length > 0) {
						this.collections.docDatabasePropertiesManaged.upsertMany([
							{
								id: titlePropertyId,
								workspaceId: this.workspaceId,
								databaseId: envelope.entityId,
								name: 'Name',
								propType: 'title',
								config: {},
								position: pos,
								createdAt: nowIso,
								updatedAt: nowIso,
								version: 1
							}
						])
					}
					const tableViewId = envelope.patch['tableViewId']
					if (typeof tableViewId === 'string' && tableViewId.length > 0) {
						this.collections.docDatabaseViewsManaged.upsertMany([
							{
								id: tableViewId,
								workspaceId: this.workspaceId,
								databaseId: envelope.entityId,
								name: 'Table',
								viewType: 'table',
								config: {},
								position: pos,
								createdAt: nowIso,
								updatedAt: nowIso,
								version: 1
							}
						])
					}
				} else {
					const existing = this.collections.docDatabases.get(envelope.entityId)
					if (existing)
						this.collections.docDatabasesManaged.upsertMany([
							{ ...existing, ...envelope.patch, updatedAt: new Date().toISOString() }
						])
				}
			} else if (envelope.entity === 'doc_database_property') {
				const databaseId = String(envelope.patch['databaseId'] ?? '')
				if (envelope.op === 'delete') {
					this.collections.docDatabasePropertiesManaged.deleteMany([envelope.entityId])
				} else if (envelope.op === 'create') {
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					this.collections.docDatabasePropertiesManaged.upsertMany([
						{
							id: envelope.entityId,
							workspaceId: this.workspaceId,
							databaseId,
							name: String(envelope.patch['name'] ?? 'Property'),
							propType: (envelope.patch['propType'] as DocDatabasePropertyDto['propType']) ?? 'text',
							config: (envelope.patch['config'] as Record<string, unknown>) ?? {},
							position: String(envelope.patch['position'] ?? 'V'),
							createdAt: nowIso,
							updatedAt: nowIso,
							version: 1
						}
					])
				} else {
					const existing = this.collections.docDatabaseProperties.get(envelope.entityId)
					if (existing) {
						const { databaseId: _databaseId, ...rest } = envelope.patch
						this.collections.docDatabasePropertiesManaged.upsertMany([
							{ ...existing, ...rest, updatedAt: new Date().toISOString() }
						])
					}
				}
			} else if (envelope.entity === 'doc_database_view') {
				const databaseId = String(envelope.patch['databaseId'] ?? '')
				if (envelope.op === 'delete') {
					this.collections.docDatabaseViewsManaged.deleteMany([envelope.entityId])
				} else if (envelope.op === 'create') {
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					this.collections.docDatabaseViewsManaged.upsertMany([
						{
							id: envelope.entityId,
							workspaceId: this.workspaceId,
							databaseId,
							name: String(envelope.patch['name'] ?? 'View'),
							viewType: (envelope.patch['viewType'] as DocDatabaseViewDto['viewType']) ?? 'table',
							config: (envelope.patch['config'] as Record<string, unknown>) ?? {},
							position: String(envelope.patch['position'] ?? 'V'),
							createdAt: nowIso,
							updatedAt: nowIso,
							version: 1
						}
					])
				} else {
					const existing = this.collections.docDatabaseViews.get(envelope.entityId)
					if (existing) {
						const { databaseId: _databaseId, ...rest } = envelope.patch
						this.collections.docDatabaseViewsManaged.upsertMany([
							{ ...existing, ...rest, updatedAt: new Date().toISOString() }
						])
					}
				}
			} else if (envelope.entity === 'doc_database_row') {
				const databaseId = String(envelope.patch['databaseId'] ?? '')
				const nowIso = envelope.queuedAt ?? new Date().toISOString()
				if (envelope.op === 'delete') {
					const existing = this.collections.docDatabaseRows.get(envelope.entityId)
					if (existing)
						this.collections.docDatabaseRowsManaged.upsertMany([
							{ ...existing, archivedAt: nowIso, updatedAt: new Date().toISOString() }
						])
				} else if (envelope.op === 'create') {
					this.collections.docDatabaseRowsManaged.upsertMany([
						{
							id: envelope.entityId,
							workspaceId: this.workspaceId,
							databaseId,
							pageId: null,
							title: String(envelope.patch['title'] ?? ''),
							position: String(envelope.patch['position'] ?? 'V'),
							createdBy: this.currentUserId,
							updatedBy: this.currentUserId,
							archivedAt: null,
							createdAt: nowIso,
							updatedAt: nowIso,
							version: 1,
							cells: normalizeDatabaseCells(envelope.patch['cells'] as DocDatabaseRowDto['cells'] | undefined)
						}
					])
				} else {
					const existing = this.collections.docDatabaseRows.get(envelope.entityId)
					if (existing) {
						const { databaseId: _databaseId, cells, archived, ...rest } = envelope.patch
						this.collections.docDatabaseRowsManaged.upsertMany([
							{
								...existing,
								...rest,
								cells: mergeDatabaseCells(existing.cells, cells as DocDatabaseRowDto['cells'] | undefined),
								...(archived !== undefined ? { archivedAt: archived ? nowIso : null } : {}),
								updatedBy: this.currentUserId,
								updatedAt: new Date().toISOString()
							}
						])
					}
				}
			} else if (envelope.entity === 'doc_page') {
				if (envelope.op === 'delete') {
					this.collections.purgeDocPageScope(envelope.entityId)
				} else if (envelope.op === 'create') {
					const parentId = (envelope.patch['parentId'] as string | null) ?? null
					const parent = parentId ? this.collections.docPages.get(parentId) : undefined
					const nowIso = envelope.queuedAt ?? new Date().toISOString()
					const synthetic: DocPageDto = {
						id: envelope.entityId,
						workspaceId: this.workspaceId,
						parentId,
						teamspaceId: (envelope.patch['teamspaceId'] as string | null) ?? parent?.teamspaceId ?? null,
						path: parent ? `${parent.path}/${envelope.entityId}` : envelope.entityId,
						depth: parent ? parent.depth + 1 : 0,
						slug: String(envelope.patch['slug'] ?? envelope.entityId.slice(0, 8)),
						title: String(envelope.patch['title'] ?? 'Untitled'),
						icon: (envelope.patch['icon'] as string | null) ?? null,
						coverFileId: null,
						coverGradient: (envelope.patch['coverGradient'] as string | null) ?? null,
						coverPositionY: 50,
						fontStyle: (envelope.patch['fontStyle'] as 'sans' | 'serif' | 'mono') ?? 'sans',
						fullWidth: Boolean(envelope.patch['fullWidth'] ?? false),
						smallText: Boolean(envelope.patch['smallText'] ?? false),
						isLocked: false,
						lockedBy: null,
						lockedAt: null,
						verificationStatus: null,
						verificationExpiresAt: null,
						visibility: (envelope.patch['visibility'] as 'workspace' | 'private') ?? 'workspace',
						isTemplate: Boolean(envelope.patch['isTemplate'] ?? false),
						isFavorite: false,
						position: String(envelope.patch['position'] ?? 'V'),
						createdBy: this.currentUserId,
						archivedAt: null,
						createdAt: nowIso,
						updatedAt: nowIso,
						version: 1,
						byteSize: 0
					}
					this.collections.docPagesManaged.upsertMany([synthetic])
				} else if (envelope.op === 'move') {
					const existing = this.collections.docPages.get(envelope.entityId)
					if (existing) {
						const parentId = (envelope.patch['parentId'] as string | null) ?? null
						const parent = parentId ? this.collections.docPages.get(parentId) : undefined
						const position =
							typeof envelope.patch['position'] === 'string' ? envelope.patch['position'] : existing.position
						this.collections.docPagesManaged.upsertMany([
							{
								...existing,
								parentId,
								path: parent ? `${parent.path}/${existing.id}` : existing.id,
								depth: parent ? parent.depth + 1 : 0,
								position,
								updatedAt: new Date().toISOString()
							}
						])
					}
				} else {
					const existing = this.collections.docPages.get(envelope.entityId)
					if (existing) {
						const { archived, ...restPatch } = envelope.patch as Omit<UpdateDocPageBody, 'version'>
						const nowIso = envelope.queuedAt ?? new Date().toISOString()
						this.collections.docPagesManaged.upsertMany([
							{
								...existing,
								...restPatch,
								...(restPatch.isLocked !== undefined
									? {
											isLocked: restPatch.isLocked,
											lockedBy: restPatch.isLocked ? this.currentUserId : null,
											lockedAt: restPatch.isLocked ? nowIso : null
										}
									: {}),
								...(archived !== undefined ? { archivedAt: archived ? nowIso : null } : {}),
								updatedAt: new Date().toISOString()
							}
						])
					}
				}
			}
		}
	}

	setOnline(online: boolean): void {
		this.online = online
		this.emit()
		if (online && this.transport) {
			this.syncRetryAttempt = 0
			this.clearSyncRetryTimer()
			this.wsClient?.ensureAlive()
			this.onResume?.()
			void this.flushOutbox({ force: true }).then(() => this.syncNow())
		} else if (!online) {
			this.clearRetryTimer()
			this.clearSyncRetryTimer()
		}
	}

	/**
	 * Re-verify socket liveness and catch up any missed workspace/chat changes
	 * after tab visibility restore, window focus, or mobile app foregrounding.
	 */
	async resume(opts?: { readonly force?: boolean }): Promise<void> {
		if (this.disposed || !this.online || !this.transport) return
		const now = Date.now()
		if (!opts?.force && now - this.lastResumeAt < 1_000) return
		this.lastResumeAt = now

		this.wsClient?.ensureAlive()
		this.onResume?.()
		if (this.outbox.getPendingCount() > 0) {
			await this.flushOutbox({ force: true })
		}
		await this.syncNow()
	}

	async syncNow(): Promise<void> {
		if (!this.transport || !this.online || this.disposed) return
		if (this.syncPromise) {
			// A cursor signal that arrives after the in-flight page was read would
			// otherwise be dropped; make the active run take one trailing pass.
			this.syncAgain = true
			return this.syncPromise
		}

		const run = (async () => {
			do {
				this.syncAgain = false
				await this.runSync()
			} while (this.syncAgain && !this.disposed && this.online && this.transport)
		})().finally(() => {
			if (this.syncPromise === run) {
				this.syncPromise = null
			}
		})
		this.syncPromise = run
		return run
	}

	/**
	 * Fetch an authoritative full snapshot to reconcile stale or purged records
	 * (for example, a doc archived remotely or missing after local replica drift).
	 */
	async resyncSnapshot(): Promise<boolean> {
		if (!this.transport || !this.online || this.disposed) return false
		if (this.snapshotResyncPromise) return this.snapshotResyncPromise

		// Capture any in-flight sync before assigning `syncPromise` so we never await ourselves.
		const inFlight = this.syncPromise
		let runVoid: Promise<void> | null = null
		const run = (async () => {
			if (inFlight) {
				await inFlight.catch(() => {})
			}
			if (!this.transport || !this.online || this.disposed) return false
			return this.runSnapshotResync()
		})().finally(() => {
			if (this.snapshotResyncPromise === run) {
				this.snapshotResyncPromise = null
			}
			if (runVoid && this.syncPromise === runVoid) {
				this.syncPromise = null
			}
			if (this.syncAgain) {
				// Snapshot resyncs do not run the trailing-pass loop, so a cursor
				// signal that landed meanwhile still needs a fresh delta sync.
				void this.syncNow()
			}
		})
		runVoid = run.then(() => undefined)
		this.snapshotResyncPromise = run
		this.syncPromise = runVoid
		return run
	}

	private async runSnapshotResync(): Promise<boolean> {
		if (!this.transport) return false
		this.syncing = true
		this.lastSyncError = null
		this.lastError = this.lastFlushError
		this.emit()

		try {
			const snap = await this.transport.fetchSnapshot()
			this.collections.applyFullSnapshot(snap)
			this.collections.clearLostState()
			this.cursor = snap.cursor
			this.emitEntityChanges({ changes: [], resync: true })
			// Keep pending local creates/edits visible when a full snapshot replaces collections.
			this.reapplyPendingOptimisticState()
			await this.persistReplica()
			this.syncRetryAttempt = 0
			this.clearSyncRetryTimer()
			return true
		} catch (err) {
			const status = (err as { status?: number }).status
			if (status === 401) {
				await this.signOutAndWipe()
				this.onSessionInvalid?.()
				return false
			}
			this.lastSyncError = err instanceof Error ? err.message : 'Sync failed'
			this.lastError = this.lastFlushError ?? this.lastSyncError
			return false
		} finally {
			this.syncing = false
			this.emit()
		}
	}

	private async runSync(): Promise<void> {
		if (!this.transport) return
		this.syncing = true
		this.lastSyncError = null
		this.lastError = this.lastFlushError
		this.emit()

		try {
			if (this.cursor === 0 || this.collections.hasLostState()) {
				const snap = await this.transport.fetchSnapshot()
				this.collections.applyFullSnapshot(snap)
				this.collections.clearLostState()
				this.cursor = snap.cursor
				this.emitEntityChanges({ changes: [], resync: true })
				// Keep pending local creates/edits visible when a full snapshot replaces collections.
				this.reapplyPendingOptimisticState()
				await this.persistReplica()
				this.syncRetryAttempt = 0
				this.clearSyncRetryTimer()
				return
			}

			let hasMore = true
			let sawRevoke = false
			while (hasMore && !this.disposed && this.online) {
				// Active tier-2 scope subscriptions ride along on every delta pull
				// (§8.1) — recomputed per page because scopes can activate while a
				// long catch-up pagination is in flight. Pre-M7 servers ignore the
				// parameter; pre-M7 transports simply don't receive it (optional).
				const activeScopes = this.scopedSync.activeScopes()
				const page = await this.transport.fetchChanges(
					this.cursor,
					500,
					this.clientId,
					activeScopes.length > 0 ? activeScopes.join(',') : undefined
				)
				if (page.changes.length > 0) {
					sawRevoke ||= page.changes.some((change) => change.action === 'revoke')
					const { grantScopes, revokedDatabaseIds } = this.collections.applyChanges(page.changes)
					for (const dbId of revokedDatabaseIds) {
						this.scopedSync.forceDrop(`db:${dbId}`)
					}
					// ADR-0037: fan every change — replicated or hint — out to the
					// bus so non-replicated surfaces invalidate live.
					this.emitEntityChanges({ changes: page.changes, resync: false })
					for (const scope of grantScopes) {
						const scopedSnap = await this.transport.fetchSnapshot(scope)
						this.collections.applyScopedSnapshot(scopedSnap)
					}
					if (this.outbox.getPendingCount() > 0) {
						this.reapplyPendingOptimisticState()
					}
				}
				this.cursor = page.nextCursor
				hasMore = page.hasMore
			}
			if (sawRevoke) {
				// Revoked tenant data must leave local disk promptly.
				await this.persistReplica()
			} else {
				this.scheduleReplicaPersist()
			}
			this.syncRetryAttempt = 0
			this.clearSyncRetryTimer()
		} catch (err) {
			const status = (err as { status?: number }).status
			if (status === 401) {
				await this.signOutAndWipe()
				this.onSessionInvalid?.()
				return
			}
			if (status === 410) {
				// Retention expired → full snapshot resync (§9.3).
				const snap = await this.transport.fetchSnapshot()
				this.collections.applyFullSnapshot(snap)
				this.collections.clearLostState()
				this.cursor = snap.cursor
				this.emitEntityChanges({ changes: [], resync: true })
				this.reapplyPendingOptimisticState()
				await this.persistReplica()
				this.syncRetryAttempt = 0
				this.clearSyncRetryTimer()
				return
			}
			this.lastSyncError = err instanceof Error ? err.message : 'Sync failed'
			this.lastError = this.lastFlushError ?? this.lastSyncError
			this.scheduleSyncRetry()
		} finally {
			this.syncing = false
			this.emit()
		}
	}

	async flushOutbox(opts?: FlushOptions): Promise<void> {
		if (!this.transport || !this.online || this.disposed) return
		const result = await this.outbox.flush(
			this.transport,
			{
				onApplied: (item, mutationResult) => {
					this.applyAuthoritativeResult(item, mutationResult)
					if (this.outbox.hasPendingForEntity(item.envelope.entity, item.envelope.entityId)) {
						this.reapplyPendingOptimisticState(item.envelope.entity, item.envelope.entityId)
					}
				},
				onConflict: () => {
					this.emit()
				},
				onRejected: (item, _status, error) => {
					this.rollbackOptimistic(item)
					this.onMutationRejected?.(error)
				}
			},
			opts
		)
		if (result.error !== null) {
			this.lastFlushError = result.error
		} else if (this.outbox.getPendingCount() === 0) {
			this.lastFlushError = null
		}
		this.lastError = this.lastFlushError ?? this.lastSyncError

		if (this.outbox.getPendingCount() > 0) {
			this.scheduleOutboxRetry()
		} else {
			this.clearRetryTimer()
		}

		if (result.cursor !== null && result.cursor > this.cursor) {
			this.wsClient?.broadcastCursor(result.cursor)
			await this.syncNow()
		}
		this.scheduleReplicaPersist()
		this.emit()
	}

	private applyAuthoritativeResult(item: QueuedMutation, result: MutationResultDto): void {
		const { entity, entityId, op } = item.envelope
		if (op === 'delete') {
			if (entity === 'task') {
				this.collections.tasksManaged.deleteMany([entityId])
			} else if (entity === 'doc_database') {
				this.collections.purgeDatabaseScope(entityId)
			} else if (entity === 'doc_database_property') {
				this.collections.docDatabasePropertiesManaged.deleteMany([entityId])
			} else if (entity === 'doc_database_view') {
				this.collections.docDatabaseViewsManaged.deleteMany([entityId])
			} else if (entity === 'doc_database_row') {
				this.collections.docDatabaseRowsManaged.deleteMany([entityId])
			} else if (entity === 'doc_page') {
				this.collections.purgeDocPageScope(entityId)
			} else if (entity === 'initiative') {
				this.collections.initiativesManaged.deleteMany([entityId])
			} else if (entity === 'project_milestone') {
				this.collections.milestonesManaged.deleteMany([entityId])
			}
			return
		}
		if (!result.data) return
		if (entity === 'task') {
			this.collections.tasksManaged.upsertMany([result.data as unknown as TaskDto])
		} else if (entity === 'project') {
			this.collections.projectsManaged.upsertMany([result.data as unknown as ProjectDto])
		} else if (entity === 'saved_view') {
			this.collections.viewsManaged.upsertMany([result.data as unknown as SavedViewDto])
		} else if (entity === 'notification') {
			this.collections.notificationsManaged.upsertMany([result.data as unknown as NotificationDto])
		} else if (entity === 'doc_page') {
			this.collections.docPagesManaged.upsertMany([result.data as unknown as DocPageDto])
		} else if (entity === 'initiative') {
			this.collections.initiativesManaged.upsertMany([result.data as unknown as InitiativeDto])
		} else if (entity === 'project_milestone') {
			this.collections.milestonesManaged.upsertMany([result.data as unknown as ProjectMilestoneDto])
		} else if (entity === 'project_update') {
			this.collections.projectUpdatesManaged.upsertMany([result.data as unknown as ProjectUpdateDto])
		} else if (entity === 'doc_database') {
			this.collections.docDatabasesManaged.upsertMany([result.data as unknown as DocDatabaseDto])
		} else if (entity === 'doc_database_property') {
			this.collections.docDatabasePropertiesManaged.upsertMany([
				result.data as unknown as DocDatabasePropertyDto
			])
		} else if (entity === 'doc_database_view') {
			this.collections.docDatabaseViewsManaged.upsertMany([result.data as unknown as DocDatabaseViewDto])
		} else if (entity === 'doc_database_row') {
			this.collections.docDatabaseRowsManaged.upsertMany([result.data as unknown as DocDatabaseRowDto])
		} else if (entity === 'user_availability') {
			this.collections.userAvailabilityManaged.upsertMany([result.data as unknown as UserAvailabilityDto], {
				force: true
			})
		}
	}

	private rollbackOptimistic(item: QueuedMutation): void {
		const { entity, entityId, op } = item.envelope
		if (entity === 'task') {
			if (op === 'create') {
				this.collections.tasksManaged.deleteMany([entityId])
			} else if (item.base) {
				this.collections.tasksManaged.upsertMany([item.base as unknown as TaskDto])
			}
		} else if (entity === 'project') {
			if (op === 'create') {
				this.collections.projectsManaged.deleteMany([entityId])
			} else if (item.base) {
				this.collections.projectsManaged.upsertMany([item.base as unknown as ProjectDto])
			}
		} else if (entity === 'saved_view') {
			if (op === 'create') {
				this.collections.viewsManaged.deleteMany([entityId])
			} else if (item.base) {
				this.collections.viewsManaged.upsertMany([item.base as unknown as SavedViewDto])
			}
		} else if (entity === 'notification') {
			if (item.base) {
				this.collections.notificationsManaged.upsertMany([item.base as unknown as NotificationDto])
			}
		} else if (entity === 'doc_page') {
			if (op === 'create') {
				this.collections.docPagesManaged.deleteMany([entityId])
			} else if (item.base) {
				this.collections.docPagesManaged.upsertMany([item.base as unknown as DocPageDto])
			}
		} else if (entity === 'initiative') {
			if (op === 'create') {
				this.collections.initiativesManaged.deleteMany([entityId])
			} else if (item.base) {
				this.collections.initiativesManaged.upsertMany([item.base as unknown as InitiativeDto])
			}
		} else if (entity === 'project_milestone') {
			if (op === 'create') {
				this.collections.milestonesManaged.deleteMany([entityId])
			} else if (item.base) {
				this.collections.milestonesManaged.upsertMany([item.base as unknown as ProjectMilestoneDto])
			}
		} else if (entity === 'project_update' && op === 'create') {
			this.collections.projectUpdatesManaged.deleteMany([entityId])
		} else if (entity === 'doc_database') {
			if (op === 'create') this.collections.purgeDatabaseScope(entityId)
			else if (item.base) {
				this.collections.docDatabasesManaged.upsertMany([item.base as unknown as DocDatabaseDto])
				// Re-hydrate properties/views/rows after a rejected delete purged the scope.
				if (op === 'delete') void this.scopedSync.refresh(`db:${entityId}`).catch(() => {})
			}
		} else if (entity === 'doc_database_property') {
			if (op === 'create') this.collections.docDatabasePropertiesManaged.deleteMany([entityId])
			else if (item.base)
				this.collections.docDatabasePropertiesManaged.upsertMany([
					item.base as unknown as DocDatabasePropertyDto
				])
		} else if (entity === 'doc_database_view') {
			if (op === 'create') this.collections.docDatabaseViewsManaged.deleteMany([entityId])
			else if (item.base)
				this.collections.docDatabaseViewsManaged.upsertMany([item.base as unknown as DocDatabaseViewDto])
		} else if (entity === 'doc_database_row') {
			if (op === 'create') this.collections.docDatabaseRowsManaged.deleteMany([entityId])
			else if (item.base)
				this.collections.docDatabaseRowsManaged.upsertMany([item.base as unknown as DocDatabaseRowDto])
		} else if (entity === 'user_availability' && item.base) {
			this.collections.userAvailabilityManaged.upsertMany([item.base as unknown as UserAvailabilityDto], {
				force: true
			})
		}
	}

	async resolveConflict(
		conflictId: string,
		choice: 'keep_local' | 'keep_server' | Record<string, unknown>
	): Promise<void> {
		const { conflict, rebased } = await this.outbox.resolveConflict(conflictId, choice)
		if (conflict.entity === 'task') {
			if (rebased === null) {
				this.collections.tasksManaged.upsertMany([conflict.serverValues as unknown as TaskDto])
			} else {
				this.collections.tasksManaged.upsertMany([
					{ ...(conflict.serverValues as unknown as TaskDto), ...rebased.patch }
				])
			}
		} else if (conflict.entity === 'doc_page') {
			if (rebased === null) {
				this.collections.docPagesManaged.upsertMany([conflict.serverValues as unknown as DocPageDto])
			} else {
				this.collections.docPagesManaged.upsertMany([
					{ ...(conflict.serverValues as unknown as DocPageDto), ...rebased.patch }
				])
			}
		} else if (conflict.entity === 'initiative') {
			if (rebased === null) {
				this.collections.initiativesManaged.upsertMany([conflict.serverValues as unknown as InitiativeDto])
			} else {
				this.collections.initiativesManaged.upsertMany([
					{ ...(conflict.serverValues as unknown as InitiativeDto), ...rebased.patch }
				])
			}
		} else if (conflict.entity === 'project_milestone') {
			const { projectId: _projectId, ...rebasedPatch } = rebased?.patch ?? {}
			if (rebased === null) {
				this.collections.milestonesManaged.upsertMany([
					conflict.serverValues as unknown as ProjectMilestoneDto
				])
			} else {
				this.collections.milestonesManaged.upsertMany([
					{ ...(conflict.serverValues as unknown as ProjectMilestoneDto), ...rebasedPatch }
				])
			}
		} else if (conflict.entity === 'project') {
			if (rebased === null) {
				this.collections.projectsManaged.upsertMany([conflict.serverValues as unknown as ProjectDto])
			} else {
				const serverProject = conflict.serverValues as unknown as ProjectDto
				const nowIso = rebased.queuedAt ?? new Date().toISOString()
				this.collections.projectsManaged.upsertMany([
					applyProjectPatchOptimistic(
						serverProject,
						rebased.patch as Omit<UpdateProjectBody, 'version'>,
						nowIso
					)
				])
			}
		} else if (conflict.entity === 'doc_database') {
			if (rebased === null) {
				this.collections.docDatabasesManaged.upsertMany([conflict.serverValues as unknown as DocDatabaseDto])
			} else {
				this.collections.docDatabasesManaged.upsertMany([
					{ ...(conflict.serverValues as unknown as DocDatabaseDto), ...rebased.patch }
				])
			}
		} else if (conflict.entity === 'doc_database_property') {
			const { databaseId: _databaseId, ...rebasedPatch } = rebased?.patch ?? {}
			if (rebased === null) {
				this.collections.docDatabasePropertiesManaged.upsertMany([
					conflict.serverValues as unknown as DocDatabasePropertyDto
				])
			} else {
				this.collections.docDatabasePropertiesManaged.upsertMany([
					{ ...(conflict.serverValues as unknown as DocDatabasePropertyDto), ...rebasedPatch }
				])
			}
		} else if (conflict.entity === 'doc_database_view') {
			const { databaseId: _databaseId, ...rebasedPatch } = rebased?.patch ?? {}
			if (rebased === null) {
				this.collections.docDatabaseViewsManaged.upsertMany([
					conflict.serverValues as unknown as DocDatabaseViewDto
				])
			} else {
				this.collections.docDatabaseViewsManaged.upsertMany([
					{ ...(conflict.serverValues as unknown as DocDatabaseViewDto), ...rebasedPatch }
				])
			}
		} else if (conflict.entity === 'doc_database_row') {
			const serverRow = conflict.serverValues as unknown as DocDatabaseRowDto
			if (rebased === null) {
				this.collections.docDatabaseRowsManaged.upsertMany([serverRow])
			} else {
				const { databaseId: _databaseId, cells, archived, ...rebasedPatch } = rebased.patch
				const nowIso = rebased.queuedAt ?? new Date().toISOString()
				this.collections.docDatabaseRowsManaged.upsertMany([
					{
						...serverRow,
						...rebasedPatch,
						cells: mergeDatabaseCells(serverRow.cells ?? {}, cells as DocDatabaseRowDto['cells'] | undefined),
						...(archived !== undefined ? { archivedAt: archived ? nowIso : null } : {}),
						updatedBy: this.currentUserId,
						updatedAt: nowIso
					}
				])
			}
		} else if (conflict.entity === 'user_availability') {
			if (rebased === null) {
				this.collections.userAvailabilityManaged.upsertMany(
					[conflict.serverValues as unknown as UserAvailabilityDto],
					{ force: true }
				)
			} else {
				this.collections.userAvailabilityManaged.upsertMany(
					[
						{
							...(conflict.serverValues as unknown as UserAvailabilityDto),
							...(rebased.patch as Partial<UserAvailabilityDto>)
						}
					],
					{ force: true }
				)
			}
		}
		this.scheduleReplicaPersist()
		this.emit()
		if (rebased && this.online && this.transport) {
			await this.flushOutbox()
		}
	}

	// ---------- Optimistic client write operations ----------

	async createTask(input: Omit<CreateTaskBody, 'id'> & { readonly id?: string }): Promise<TaskDto> {
		const id = input.id ?? generateUuidV7()
		const proj = this.collections.projects.get(input.projectId)
		const statuses = this.collections.projectStatuses.toArray
			.filter((s) => s.projectId === input.projectId)
			.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
		const statusId = input.statusId ?? statuses.find((s) => s.isDefault)?.id ?? statuses[0]?.id ?? ''
		const selectedStatus = statusId ? statuses.find((s) => s.id === statusId) : undefined
		const colTasks = this.collections.tasks.toArray
			.filter((i) => i.projectId === input.projectId && i.statusId === statusId)
			.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
		const position = input.position ?? generateKeyBetween(colTasks.at(-1)?.position ?? null, null)
		const nowIso = new Date().toISOString()
		const closedAt =
			selectedStatus && (selectedStatus.category === 'completed' || selectedStatus.category === 'cancelled')
				? nowIso
				: null
		const sourceKind = input.sourceKind ?? 'manual'
		const triageStatus: TaskDto['triageStatus'] =
			proj?.triageEnabled && (sourceKind !== 'manual' || input.triage === true) ? 'pending' : 'none'
		const assigneeId = input.assigneeId ?? null
		const assigneeType = assigneeId ? (input.assigneeType ?? 'user') : null

		const optimistic: TaskDto = {
			id,
			workspaceId: this.workspaceId,
			projectId: input.projectId,
			projectKey: proj?.key ?? 'TMP',
			number: 0,
			identifier: `${proj?.key ?? 'TMP'}-…`,
			parentId: input.parentId ?? null,
			cycleId: input.cycleId ?? null,
			milestoneId: input.milestoneId ?? null,
			title: input.title,
			description: input.description ?? null,
			descriptionText: input.descriptionText ?? '',
			statusId,
			priority: input.priority ?? 0,
			assigneeType,
			assigneeId,
			creatorId: this.currentUserId,
			position,
			startDate: input.startDate ?? null,
			dueDate: input.dueDate ?? null,
			estimate: input.estimate ?? null,
			closedAt,
			triageStatus,
			triageSnoozedUntil: null,
			triageDeclinedReason: null,
			sourceKind,
			labelIds: input.labelIds ?? [],
			moduleIds: [],
			...(input.typeId !== undefined ? { typeId: input.typeId } : {}),
			...(input.propertyValues !== undefined ? { propertyValues: input.propertyValues } : {}),
			...(input.secondaryAssigneeIds !== undefined
				? { secondaryAssigneeIds: input.secondaryAssigneeIds }
				: {}),
			createdAt: nowIso,
			updatedAt: nowIso,
			deletedAt: null,
			version: 1
		}

		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'task',
				entityId: id,
				op: 'create',
				patch: {
					projectId: input.projectId,
					title: input.title,
					...(input.description !== undefined ? { description: input.description } : {}),
					descriptionText: input.descriptionText ?? '',
					...(statusId ? { statusId } : {}),
					priority: input.priority ?? 0,
					position,
					...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
					...(input.cycleId !== undefined ? { cycleId: input.cycleId } : {}),
					...(input.milestoneId !== undefined ? { milestoneId: input.milestoneId } : {}),
					...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
					...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
					...(input.estimate !== undefined ? { estimate: input.estimate } : {}),
					...(input.assigneeId !== undefined
						? {
								assigneeId: input.assigneeId,
								assigneeType: input.assigneeId === null ? null : (input.assigneeType ?? 'user')
							}
						: {}),
					...(input.labelIds !== undefined ? { labelIds: input.labelIds } : {}),
					...(input.typeId !== undefined ? { typeId: input.typeId } : {}),
					...(input.propertyValues !== undefined ? { propertyValues: input.propertyValues } : {}),
					...(input.secondaryAssigneeIds !== undefined
						? { secondaryAssigneeIds: input.secondaryAssigneeIds }
						: {}),
					...(input.sourceKind !== undefined ? { sourceKind: input.sourceKind } : {}),
					...(input.triage !== undefined ? { triage: input.triage } : {})
				},
				queuedAt: nowIso
			},
			title: input.title
		})

		this.collections.tasksManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()

		if (this.online && this.transport) {
			void this.flushOutbox()
		}
		return optimistic
	}

	async updateTask(taskId: string, patch: Omit<UpdateTaskBody, 'version'>): Promise<void> {
		const current = this.collections.tasks.get(taskId)
		if (!current) throw new Error(`Task "${taskId}" not found in local replica`)

		// Normalize assigneeType whenever assigneeId changes so both optimistic state
		// and replayed/restarted outbox mutations clear assigneeType consistently.
		const movesProject = Boolean(patch.projectId && patch.projectId !== current.projectId)
		const wirePatch: Omit<UpdateTaskBody, 'version'> = {
			...patch,
			...(movesProject
				? {
						cycleId: patch.cycleId === undefined ? null : patch.cycleId,
						milestoneId: patch.milestoneId === undefined ? null : patch.milestoneId,
						parentId: patch.parentId === undefined ? null : patch.parentId
					}
				: {}),
			...(patch.assigneeId !== undefined
				? { assigneeType: patch.assigneeId === null ? null : (patch.assigneeType ?? 'user') }
				: {})
		}

		const optimistic: TaskDto = {
			...current,
			...wirePatch,
			...(movesProject ? { moduleIds: [] } : {}),
			projectKey: wirePatch.projectId
				? (this.collections.projects.get(wirePatch.projectId)?.key ?? current.projectKey)
				: current.projectKey,
			updatedAt: new Date().toISOString()
		}

		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'task',
				entityId: taskId,
				op: 'update',
				patch: wirePatch as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title
		})

		this.collections.tasksManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()

		if (this.online && this.transport) {
			void this.flushOutbox()
		}
	}

	async moveTask(taskId: string, move: Omit<MoveTaskBody, 'version'>): Promise<void> {
		const current = this.collections.tasks.get(taskId)
		if (!current) throw new Error(`Task "${taskId}" not found in local replica`)

		const targetStatusId = move.statusId ?? current.statusId
		let position = move.position
		if (!position) {
			const afterPos = move.afterTaskId
				? (this.collections.tasks.get(move.afterTaskId)?.position ?? null)
				: null
			const beforePos = move.beforeTaskId
				? (this.collections.tasks.get(move.beforeTaskId)?.position ?? null)
				: null
			if (afterPos === null && beforePos === null) {
				const tail =
					this.collections.tasks.toArray
						.filter(
							(i) => i.projectId === current.projectId && i.statusId === targetStatusId && i.id !== taskId
						)
						.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
						.at(-1)?.position ?? null
				position = generateKeyBetween(tail, null)
			} else {
				position = generateKeyBetween(afterPos, beforePos)
			}
		}

		const optimistic: TaskDto = {
			...current,
			statusId: targetStatusId,
			position,
			updatedAt: new Date().toISOString()
		}

		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'task',
				entityId: taskId,
				op: 'move',
				patch: {
					statusId: targetStatusId,
					position,
					...(move.afterTaskId !== undefined ? { afterTaskId: move.afterTaskId } : {}),
					...(move.beforeTaskId !== undefined ? { beforeTaskId: move.beforeTaskId } : {})
				},
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title
		})

		this.collections.tasksManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()

		if (this.online && this.transport) {
			void this.flushOutbox()
		}
	}

	async deleteTask(taskId: string): Promise<void> {
		const current = this.collections.tasks.get(taskId)
		if (!current) return
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'task',
				entityId: taskId,
				op: 'delete',
				patch: {},
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title
		})
		this.collections.tasksManaged.deleteMany([taskId])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) {
			void this.flushOutbox()
		}
	}

	async createInitiative(
		input: Omit<CreateInitiativeBody, 'id'> & { readonly id?: string }
	): Promise<InitiativeDto> {
		const id = input.id ?? generateUuidV7()
		const tail =
			this.collections.initiatives.toArray
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
				.at(-1)?.position ?? null
		const position = input.position ?? generateKeyBetween(tail, null)
		const nowIso = new Date().toISOString()
		const optimistic: InitiativeDto = {
			id,
			workspaceId: this.workspaceId,
			name: input.name,
			description: input.description ?? null,
			descriptionText: input.descriptionText ?? '',
			health: input.health ?? 'on_track',
			ownerId: input.ownerId ?? null,
			targetDate: input.targetDate ?? null,
			position,
			projectIds: input.projectIds ?? [],
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'initiative',
				entityId: id,
				op: 'create',
				patch: { ...input, position, projectIds: optimistic.projectIds } as Record<string, unknown>,
				queuedAt: nowIso
			},
			title: input.name
		})
		this.collections.initiativesManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
		return optimistic
	}

	async updateInitiative(initiativeId: string, patch: Omit<UpdateInitiativeBody, 'version'>): Promise<void> {
		const current = this.collections.initiatives.get(initiativeId)
		if (!current) throw new Error(`Initiative "${initiativeId}" not found in local replica`)
		const optimistic: InitiativeDto = {
			...current,
			...patch,
			projectIds: patch.projectIds ?? current.projectIds,
			updatedAt: new Date().toISOString()
		}
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'initiative',
				entityId: initiativeId,
				op: 'update',
				patch: patch as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name
		})
		this.collections.initiativesManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async deleteInitiative(initiativeId: string): Promise<void> {
		const current = this.collections.initiatives.get(initiativeId)
		if (!current) return
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'initiative',
				entityId: initiativeId,
				op: 'delete',
				patch: {},
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name
		})
		this.collections.initiativesManaged.deleteMany([initiativeId])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async createProjectMilestone(
		projectId: string,
		input: Omit<CreateProjectMilestoneBody, 'id'> & { readonly id?: string }
	): Promise<ProjectMilestoneDto> {
		const id = input.id ?? generateUuidV7()
		const tail =
			this.collections.projectMilestones.toArray
				.filter((milestone) => milestone.projectId === projectId)
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
				.at(-1)?.position ?? null
		const position = input.position ?? generateKeyBetween(tail, null)
		const nowIso = new Date().toISOString()
		const optimistic: ProjectMilestoneDto = {
			id,
			workspaceId: this.workspaceId,
			projectId,
			name: input.name,
			description: input.description ?? '',
			targetDate: input.targetDate ?? null,
			status: input.status ?? 'planned',
			position,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'project_milestone',
				entityId: id,
				op: 'create',
				patch: { ...input, projectId, position } as Record<string, unknown>,
				queuedAt: nowIso
			},
			title: input.name
		})
		this.collections.milestonesManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
		return optimistic
	}

	async updateProjectMilestone(
		projectId: string,
		milestoneId: string,
		patch: Omit<UpdateProjectMilestoneBody, 'version'>
	): Promise<void> {
		const current = this.collections.projectMilestones.get(milestoneId)
		if (!current || current.projectId !== projectId)
			throw new Error(`Milestone "${milestoneId}" not found in local replica`)
		const optimistic: ProjectMilestoneDto = { ...current, ...patch, updatedAt: new Date().toISOString() }
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'project_milestone',
				entityId: milestoneId,
				op: 'update',
				patch: { ...patch, projectId } as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name
		})
		this.collections.milestonesManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async deleteProjectMilestone(projectId: string, milestoneId: string): Promise<void> {
		const current = this.collections.projectMilestones.get(milestoneId)
		if (!current || current.projectId !== projectId) return
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'project_milestone',
				entityId: milestoneId,
				op: 'delete',
				patch: { projectId },
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name
		})
		this.collections.milestonesManaged.deleteMany([milestoneId])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async createProjectUpdate(
		projectId: string,
		input: Omit<CreateProjectUpdateBody, 'id'> & { readonly id?: string }
	): Promise<ProjectUpdateDto> {
		const id = input.id ?? generateUuidV7()
		const projectTasks = this.collections.tasks.toArray.filter(
			(task) => task.projectId === projectId && task.deletedAt === null
		)
		const completedTasks = projectTasks.filter(
			(task) => this.collections.projectStatuses.get(task.statusId)?.category === 'completed'
		).length
		const nowIso = new Date().toISOString()
		const optimistic: ProjectUpdateDto = {
			id,
			workspaceId: this.workspaceId,
			projectId,
			health: input.health,
			body: input.body ?? null,
			bodyText: input.bodyText ?? '',
			completedTasks: input.completedTasks ?? completedTasks,
			totalTasks: input.totalTasks ?? projectTasks.length,
			scopeChange: input.scopeChange ?? 0,
			createdBy: this.currentUserId,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'project_update',
				entityId: id,
				op: 'create',
				patch: { ...input, projectId } as Record<string, unknown>,
				queuedAt: nowIso
			},
			title: optimistic.bodyText || optimistic.health
		})
		this.collections.projectUpdatesManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
		return optimistic
	}

	async createProject(input: Omit<CreateProjectBody, 'id'> & { readonly id?: string }): Promise<ProjectDto> {
		const id = input.id ?? generateUuidV7()
		const tail =
			this.collections.projects.toArray
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
				.at(-1)?.position ?? null
		const position = input.position ?? generateKeyBetween(tail, null)
		const nowIso = new Date().toISOString()
		const featureDefaults = defaultProjectFeatures({
			existing: false,
			triageEnabled: input.triageEnabled === true,
			cycleEnabled: input.cycleEnabled === true
		})
		const features = normalizeProjectFeatures(
			{
				...featureDefaults,
				...(input.features ?? {}),
				...(input.triageEnabled !== undefined ? { intake: input.triageEnabled } : {}),
				...(input.cycleEnabled !== undefined ? { cycles: input.cycleEnabled } : {})
			},
			featureDefaults
		)
		const optimistic: ProjectDto = {
			id,
			workspaceId: this.workspaceId,
			key: input.key,
			name: input.name,
			description: input.description ?? '',
			visibility: input.visibility ?? 'workspace',
			position,
			archivedAt: null,
			triageEnabled: features.intake,
			cycleEnabled: features.cycles,
			cycleDurationDays: input.cycleDurationDays ?? 14,
			cycleCooldownDays: input.cycleCooldownDays ?? 0,
			cycleAutoRolloverMode: input.cycleAutoRolloverMode ?? 'next_cycle',
			cycleStartWeekday: input.cycleStartWeekday ?? 1,
			leadUserId: input.leadUserId ?? null,
			icon: input.icon ?? null,
			cover: input.cover ?? null,
			timezone: input.timezone ?? null,
			goal: input.goal ?? '',
			estimatePreset: input.estimatePreset ?? 'numeric',
			labelsRestricted: false,
			features,
			featuresVersion: 1,
			createdBy: this.currentUserId,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'project',
				entityId: id,
				op: 'create',
				patch: {
					key: input.key,
					name: input.name,
					description: input.description ?? '',
					visibility: input.visibility ?? 'workspace',
					position,
					...(input.triageEnabled !== undefined ? { triageEnabled: input.triageEnabled } : {}),
					...(input.cycleEnabled !== undefined ? { cycleEnabled: input.cycleEnabled } : {}),
					...(input.cycleDurationDays !== undefined ? { cycleDurationDays: input.cycleDurationDays } : {}),
					...(input.cycleCooldownDays !== undefined ? { cycleCooldownDays: input.cycleCooldownDays } : {}),
					...(input.cycleAutoRolloverMode !== undefined
						? { cycleAutoRolloverMode: input.cycleAutoRolloverMode }
						: {}),
					...(input.cycleStartWeekday !== undefined ? { cycleStartWeekday: input.cycleStartWeekday } : {}),
					...(input.leadUserId !== undefined ? { leadUserId: input.leadUserId } : {}),
					...(input.icon !== undefined ? { icon: input.icon } : {}),
					...(input.cover !== undefined ? { cover: input.cover } : {}),
					...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
					...(input.goal !== undefined ? { goal: input.goal } : {}),
					...(input.estimatePreset !== undefined ? { estimatePreset: input.estimatePreset } : {}),
					...(input.features !== undefined ? { features: input.features } : {})
				},
				queuedAt: nowIso
			},
			title: input.name
		})
		this.collections.projectsManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
		return optimistic
	}

	async updateProject(projectId: string, patch: Omit<UpdateProjectBody, 'version'>): Promise<void> {
		const current = this.collections.projects.get(projectId)
		if (!current) throw new Error(`Project "${projectId}" not found in local replica`)
		const nowIso = new Date().toISOString()
		const {
			archived,
			features: featuresPatch,
			triageEnabled: triagePatch,
			cycleEnabled: cyclePatch,
			...restPatch
		} = patch
		const featuresTouched =
			featuresPatch !== undefined || triagePatch !== undefined || cyclePatch !== undefined
		const nextFeatures = normalizeProjectFeatures(
			{
				...current.features,
				...(featuresPatch ?? {}),
				...(triagePatch !== undefined ? { intake: triagePatch } : {}),
				...(cyclePatch !== undefined ? { cycles: cyclePatch } : {})
			},
			current.features
		)
		const optimistic: ProjectDto = {
			...current,
			...restPatch,
			...(archived !== undefined ? { archivedAt: archived ? (current.archivedAt ?? nowIso) : null } : {}),
			...(featuresTouched
				? {
						features: nextFeatures,
						featuresVersion: current.featuresVersion + 1,
						triageEnabled: nextFeatures.intake,
						cycleEnabled: nextFeatures.cycles
					}
				: {}),
			updatedAt: nowIso
		}
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'project',
				entityId: projectId,
				op: 'update',
				patch: patch as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: nowIso
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name
		})
		this.collections.projectsManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async createSavedView(input: Omit<CreateSavedViewBody, 'id'>): Promise<SavedViewDto> {
		const id = generateUuidV7()
		const tail =
			this.collections.savedViews.toArray
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
				.at(-1)?.position ?? null
		const position = input.position ?? generateKeyBetween(tail, null)
		const nowIso = new Date().toISOString()
		const optimistic: SavedViewDto = {
			id,
			workspaceId: this.workspaceId,
			projectId: input.projectId ?? null,
			ownerUserId: this.currentUserId,
			name: input.name,
			layout: input.layout ?? 'list',
			filters: input.filters ?? {},
			filterExpr: input.filterExpr ?? null,
			displayOptions: input.displayOptions ?? {},
			sort: input.sort ?? {},
			isShared: input.isShared ?? false,
			position,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'saved_view',
				entityId: id,
				op: 'create',
				patch: input as Record<string, unknown>,
				queuedAt: nowIso
			},
			title: input.name
		})
		this.collections.viewsManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
		return optimistic
	}

	async updateMyAvailability(patch: UpdateMyAvailabilityBody): Promise<UserAvailabilityDto> {
		const current = this.collections.userAvailability.get(this.currentUserId)
		const baseVersion = current?.version ?? patch.expectedVersion ?? 0
		const { expectedVersion: _ignoredExpectedVersion, ...cleanPatch } = patch
		const nowIso = new Date().toISOString()
		const optimistic: UserAvailabilityDto = {
			id: this.currentUserId,
			userId: this.currentUserId,
			displayName: current?.displayName ?? null,
			handle: current?.handle ?? null,
			avatarUrl: current?.avatarUrl ?? null,
			manualState: patch.manualState ?? current?.manualState ?? 'auto',
			manualStateExpiresAt:
				patch.manualStateExpiresAt !== undefined
					? patch.manualStateExpiresAt
					: (current?.manualStateExpiresAt ?? null),
			effectiveState: current?.effectiveState ?? 'offline',
			statusEmoji: patch.statusEmoji !== undefined ? patch.statusEmoji : (current?.statusEmoji ?? null),
			statusText: patch.statusText !== undefined ? patch.statusText : (current?.statusText ?? ''),
			statusExpiresAt:
				patch.statusExpiresAt !== undefined ? patch.statusExpiresAt : (current?.statusExpiresAt ?? null),
			dndUntil: patch.dndUntil !== undefined ? patch.dndUntil : (current?.dndUntil ?? null),
			workingHours: patch.workingHours
				? normalizeWorkingHoursInput(patch.workingHours, patch.timezone ?? current?.timezone ?? 'UTC')
				: (current?.workingHours ?? {
						enabled: false,
						timezone: 'UTC',
						days: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
					}),
			timezone: patch.timezone ?? current?.timezone ?? 'UTC',
			suppressNotificationsOffHours:
				patch.suppressNotificationsOffHours ?? current?.suppressNotificationsOffHours ?? false,
			allowUrgentOverride: patch.allowUrgentOverride ?? current?.allowUrgentOverride ?? true,
			withinWorkingHours: current?.withinWorkingHours ?? true,
			isRoutable: current?.isRoutable ?? true,
			isAcceptingNotifications: current?.isAcceptingNotifications ?? true,
			nextAvailableAt: current?.nextAvailableAt ?? null,
			localTimeLabel: current?.localTimeLabel ?? null,
			delegateUserId: current?.delegateUserId ?? null,
			lastSeenAt: current?.lastSeenAt ?? null,
			version: baseVersion + 1,
			windows: current?.windows ?? [],
			updatedAt: nowIso
		}
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'user_availability',
				entityId: this.currentUserId,
				op: 'update',
				patch: cleanPatch as Record<string, unknown>,
				baseVersion,
				queuedAt: nowIso
			},
			...(current ? { base: current as unknown as Record<string, unknown> } : {}),
			title: optimistic.statusText || 'Availability'
		})
		this.collections.userAvailabilityManaged.upsertMany([optimistic], { force: true })
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
		return optimistic
	}

	async syncUserAvailabilityRow(dto: UserAvailabilityDto): Promise<void> {
		this.collections.userAvailabilityManaged.upsertMany([dto], { force: true })
		this.scheduleReplicaPersist()
		this.emit()
	}

	async syncUserAvailabilityRows(dtos: readonly UserAvailabilityDto[]): Promise<void> {
		if (dtos.length === 0) return
		this.collections.userAvailabilityManaged.upsertMany(dtos, { force: true })
		this.scheduleReplicaPersist()
		this.emit()
	}

	async markNotificationRead(notificationId: string): Promise<void> {
		const current = this.collections.notifications.get(notificationId)
		if (!current || current.readAt !== null) return
		const nowIso = new Date().toISOString()
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'notification',
				entityId: notificationId,
				op: 'mark_read',
				patch: {},
				queuedAt: nowIso
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title
		})
		this.collections.notificationsManaged.upsertMany([{ ...current, readAt: nowIso }])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async createDocPage(input: Omit<CreateDocPageBody, 'id'> & { readonly id?: string }): Promise<DocPageDto> {
		const id = input.id ?? generateUuidV7()
		const parentId = input.parentId ?? null
		const parent = parentId ? this.collections.docPages.get(parentId) : undefined
		const tail =
			this.collections.docPages.toArray
				.filter((p) => p.parentId === parentId && p.archivedAt === null)
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
				.at(-1)?.position ?? null
		const position = input.position ?? generateKeyBetween(tail, null)
		const slugBase = input.title
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 100)
			.replace(/-+$/g, '')
		const slug = input.slug ?? (slugBase || `doc-${id.slice(0, 6)}`)
		const nowIso = new Date().toISOString()

		const optimistic: DocPageDto = {
			id,
			workspaceId: this.workspaceId,
			parentId,
			teamspaceId: input.teamspaceId !== undefined ? input.teamspaceId : (parent?.teamspaceId ?? null),
			path: parent ? `${parent.path}/${id}` : id,
			depth: parent ? parent.depth + 1 : 0,
			slug,
			title: input.title,
			icon: input.icon ?? null,
			coverFileId: null,
			coverGradient: input.coverGradient ?? null,
			coverPositionY: 50,
			fontStyle: input.fontStyle ?? 'sans',
			fullWidth: input.fullWidth ?? false,
			smallText: input.smallText ?? false,
			isLocked: false,
			lockedBy: null,
			lockedAt: null,
			verificationStatus: null,
			verificationExpiresAt: null,
			visibility: input.visibility ?? parent?.visibility ?? 'workspace',
			pageKind: input.pageKind ?? 'doc',
			isTemplate: input.isTemplate ?? false,
			isFavorite: false,
			position,
			createdBy: this.currentUserId,
			archivedAt: null,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1,
			byteSize: 0
		}

		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_page',
				entityId: id,
				op: 'create',
				patch: {
					parentId,
					...(input.teamspaceId !== undefined ? { teamspaceId: input.teamspaceId } : {}),
					title: input.title,
					visibility: optimistic.visibility,
					pageKind: optimistic.pageKind ?? 'doc',
					position,
					...(input.slug !== undefined ? { slug: input.slug } : {}),
					...(input.icon !== undefined ? { icon: input.icon } : {}),
					...(input.coverGradient !== undefined ? { coverGradient: input.coverGradient } : {}),
					...(input.fontStyle !== undefined ? { fontStyle: input.fontStyle } : {}),
					...(input.fullWidth !== undefined ? { fullWidth: input.fullWidth } : {}),
					...(input.smallText !== undefined ? { smallText: input.smallText } : {}),
					...(input.isTemplate !== undefined ? { isTemplate: input.isTemplate } : {}),
					...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
					...(input.markdown !== undefined ? { markdown: input.markdown } : {})
				},
				queuedAt: nowIso
			},
			title: input.title
		})

		this.collections.docPagesManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
		return optimistic
	}

	async updateDocPage(pageId: string, patch: Omit<UpdateDocPageBody, 'version'>): Promise<void> {
		const current = this.collections.docPages.get(pageId)
		if (!current) throw new Error(`Doc page "${pageId}" not found in local replica`)

		const optimistic: DocPageDto = {
			...current,
			...(patch.title !== undefined ? { title: patch.title } : {}),
			...(patch.slug !== undefined ? { slug: patch.slug } : {}),
			...(patch.icon !== undefined ? { icon: patch.icon } : {}),
			...(patch.teamspaceId !== undefined ? { teamspaceId: patch.teamspaceId } : {}),
			...(patch.coverFileId !== undefined ? { coverFileId: patch.coverFileId } : {}),
			...(patch.coverGradient !== undefined ? { coverGradient: patch.coverGradient } : {}),
			...(patch.coverPositionY !== undefined ? { coverPositionY: patch.coverPositionY } : {}),
			...(patch.fontStyle !== undefined ? { fontStyle: patch.fontStyle } : {}),
			...(patch.fullWidth !== undefined ? { fullWidth: patch.fullWidth } : {}),
			...(patch.smallText !== undefined ? { smallText: patch.smallText } : {}),
			...(patch.isLocked !== undefined
				? {
						isLocked: patch.isLocked,
						lockedBy: patch.isLocked ? this.currentUserId : null,
						lockedAt: patch.isLocked ? new Date().toISOString() : null
					}
				: {}),
			...(patch.visibility !== undefined ? { visibility: patch.visibility } : {}),
			...(patch.isTemplate !== undefined ? { isTemplate: patch.isTemplate } : {}),
			...(patch.archived !== undefined
				? { archivedAt: patch.archived ? new Date().toISOString() : null }
				: {}),
			updatedAt: new Date().toISOString()
		}

		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_page',
				entityId: pageId,
				op: 'update',
				patch: patch as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title
		})

		this.collections.docPagesManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async moveDocPage(pageId: string, move: Omit<MoveDocPageBody, 'version'>): Promise<void> {
		const current = this.collections.docPages.get(pageId)
		if (!current) throw new Error(`Doc page "${pageId}" not found in local replica`)

		let position = move.position
		if (!position) {
			const afterPos = move.afterPageId
				? (this.collections.docPages.get(move.afterPageId)?.position ?? null)
				: null
			const beforePos = move.beforePageId
				? (this.collections.docPages.get(move.beforePageId)?.position ?? null)
				: null
			if (afterPos === null && beforePos === null) {
				const tail =
					this.collections.docPages.toArray
						.filter((p) => p.parentId === move.parentId && p.archivedAt === null && p.id !== pageId)
						.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
						.at(-1)?.position ?? null
				position = generateKeyBetween(tail, null)
			} else {
				position = generateKeyBetween(afterPos, beforePos)
			}
		}

		const parent = move.parentId ? this.collections.docPages.get(move.parentId) : undefined
		const optimistic: DocPageDto = {
			...current,
			parentId: move.parentId,
			path: parent ? `${parent.path}/${current.id}` : current.id,
			depth: parent ? parent.depth + 1 : 0,
			position,
			updatedAt: new Date().toISOString()
		}

		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_page',
				entityId: pageId,
				op: 'move',
				patch: {
					parentId: move.parentId,
					position,
					...(move.afterPageId !== undefined ? { afterPageId: move.afterPageId } : {}),
					...(move.beforePageId !== undefined ? { beforePageId: move.beforePageId } : {})
				},
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title
		})

		this.collections.docPagesManaged.upsertMany([optimistic])
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async deleteDocPage(pageId: string): Promise<void> {
		const current = this.collections.docPages.get(pageId)
		if (!current) return
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_page',
				entityId: pageId,
				op: 'delete',
				patch: {},
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title
		})
		this.collections.purgeDocPageScope(pageId)
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	// ---------- M10 structured database optimistic writes (§4.1, ADR-0026) ----------

	private async enqueueDatabaseMutation(args: {
		readonly envelope: MutationEnvelope
		readonly base?: Record<string, unknown> | undefined
		readonly title: string
		readonly applyOptimistic: () => void
	}): Promise<void> {
		const persistOutbox = this.outbox.enqueueImmediate({
			envelope: args.envelope,
			...(args.base ? { base: args.base } : {}),
			title: args.title
		})
		args.applyOptimistic()
		await persistOutbox
		this.scheduleReplicaPersist()
		this.emit()
		if (this.online && this.transport) void this.flushOutbox()
	}

	async createDocDatabase(
		input: Omit<CreateDocDatabaseBody, 'id' | 'titlePropertyId' | 'tableViewId'> & { readonly id?: string }
	): Promise<DocDatabaseDetailDto> {
		const id = input.id ?? generateUuidV7()
		const titlePropertyId = generateUuidV7()
		const tableViewId = generateUuidV7()
		const nowIso = new Date().toISOString()
		const position = generateKeyBetween(null, null)
		const database: DocDatabaseDto = {
			id,
			workspaceId: this.workspaceId,
			teamspaceId: input.teamspaceId ?? null,
			parentPageId: input.parentPageId ?? null,
			title: input.title,
			icon: input.icon ?? null,
			isInline: input.isInline ?? false,
			isTemplate: input.isTemplate ?? false,
			createdBy: this.currentUserId,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		const titleProperty: DocDatabasePropertyDto = {
			id: titlePropertyId,
			workspaceId: this.workspaceId,
			databaseId: id,
			name: 'Name',
			propType: 'title',
			config: {},
			position,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		const tableView: DocDatabaseViewDto = {
			id: tableViewId,
			workspaceId: this.workspaceId,
			databaseId: id,
			name: 'Table',
			viewType: 'table',
			config: {},
			position,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database',
				entityId: id,
				op: 'create',
				patch: { ...input, titlePropertyId, tableViewId },
				queuedAt: nowIso
			},
			title: input.title,
			applyOptimistic: () => {
				this.collections.docDatabasesManaged.upsertMany([database])
				this.collections.docDatabasePropertiesManaged.upsertMany([titleProperty])
				this.collections.docDatabaseViewsManaged.upsertMany([tableView])
			}
		})
		return { database, properties: [titleProperty], views: [tableView] }
	}

	async updateDocDatabase(databaseId: string, patch: Omit<UpdateDocDatabaseBody, 'version'>): Promise<void> {
		const current = this.collections.docDatabases.get(databaseId)
		if (!current) throw new Error(`Database "${databaseId}" not found in local replica`)
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database',
				entityId: databaseId,
				op: 'update',
				patch: patch as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title,
			applyOptimistic: () => {
				this.collections.docDatabasesManaged.upsertMany([
					{ ...current, ...patch, updatedAt: new Date().toISOString() }
				])
			}
		})
	}

	async createDocDatabaseProperty(
		databaseId: string,
		input: Omit<CreateDocDatabasePropertyBody, 'id'>
	): Promise<DocDatabasePropertyDto> {
		const id = generateUuidV7()
		const nowIso = new Date().toISOString()
		const tail =
			this.collections.docDatabaseProperties.toArray
				.filter((p) => p.databaseId === databaseId)
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
				.at(-1)?.position ?? null
		const optimistic: DocDatabasePropertyDto = {
			id,
			workspaceId: this.workspaceId,
			databaseId,
			name: input.name,
			propType: input.propType,
			config: input.config ?? {},
			position: input.position ?? generateKeyBetween(tail, null),
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_property',
				entityId: id,
				op: 'create',
				patch: { ...input, databaseId, position: optimistic.position },
				queuedAt: nowIso
			},
			title: input.name,
			applyOptimistic: () => this.collections.docDatabasePropertiesManaged.upsertMany([optimistic])
		})
		return optimistic
	}

	async updateDocDatabaseProperty(
		databaseId: string,
		propertyId: string,
		patch: Omit<UpdateDocDatabasePropertyBody, 'version'>
	): Promise<void> {
		const current = this.collections.docDatabaseProperties.get(propertyId)
		if (!current) throw new Error(`Database property "${propertyId}" not found in local replica`)
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_property',
				entityId: propertyId,
				op: 'update',
				patch: { ...patch, databaseId } as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name,
			applyOptimistic: () => {
				this.collections.docDatabasePropertiesManaged.upsertMany([
					{ ...current, ...patch, updatedAt: new Date().toISOString() }
				])
			}
		})
	}

	async createDocDatabaseView(
		databaseId: string,
		input: Omit<CreateDocDatabaseViewBody, 'id'>
	): Promise<DocDatabaseViewDto> {
		const id = generateUuidV7()
		const nowIso = new Date().toISOString()
		const tail =
			this.collections.docDatabaseViews.toArray
				.filter((v) => v.databaseId === databaseId)
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
				.at(-1)?.position ?? null
		const optimistic: DocDatabaseViewDto = {
			id,
			workspaceId: this.workspaceId,
			databaseId,
			name: input.name,
			viewType: input.viewType,
			config: input.config ?? {},
			position: input.position ?? generateKeyBetween(tail, null),
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1
		}
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_view',
				entityId: id,
				op: 'create',
				patch: { ...input, databaseId, position: optimistic.position },
				queuedAt: nowIso
			},
			title: input.name,
			applyOptimistic: () => this.collections.docDatabaseViewsManaged.upsertMany([optimistic])
		})
		return optimistic
	}

	async updateDocDatabaseView(
		databaseId: string,
		viewId: string,
		patch: Omit<UpdateDocDatabaseViewBody, 'version'>
	): Promise<void> {
		const current = this.collections.docDatabaseViews.get(viewId)
		if (!current) throw new Error(`Database view "${viewId}" not found in local replica`)
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_view',
				entityId: viewId,
				op: 'update',
				patch: { ...patch, databaseId } as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name,
			applyOptimistic: () => {
				this.collections.docDatabaseViewsManaged.upsertMany([
					{ ...current, ...patch, updatedAt: new Date().toISOString() }
				])
			}
		})
	}

	async createDocDatabaseRow(
		databaseId: string,
		input: Omit<CreateDocDatabaseRowBody, 'id'>
	): Promise<DocDatabaseRowDto> {
		const id = generateUuidV7()
		const nowIso = new Date().toISOString()
		const tail =
			this.collections.docDatabaseRows.toArray
				.filter((r) => r.databaseId === databaseId && r.archivedAt === null)
				.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
				.at(-1)?.position ?? null
		const optimistic: DocDatabaseRowDto = {
			id,
			workspaceId: this.workspaceId,
			databaseId,
			pageId: null,
			title: input.title ?? '',
			position: input.position ?? generateKeyBetween(tail, null),
			createdBy: this.currentUserId,
			updatedBy: this.currentUserId,
			archivedAt: null,
			createdAt: nowIso,
			updatedAt: nowIso,
			version: 1,
			cells: normalizeDatabaseCells(input.cells)
		}
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_row',
				entityId: id,
				op: 'create',
				patch: { ...input, databaseId, position: optimistic.position },
				queuedAt: nowIso
			},
			title: optimistic.title || 'Untitled row',
			applyOptimistic: () => this.collections.docDatabaseRowsManaged.upsertMany([optimistic])
		})
		return optimistic
	}

	async updateDocDatabaseRow(
		databaseId: string,
		rowId: string,
		patch: Omit<UpdateDocDatabaseRowBody, 'version'>
	): Promise<void> {
		const current = this.collections.docDatabaseRows.get(rowId)
		if (!current) throw new Error(`Database row "${rowId}" not found in local replica`)
		const nowIso = new Date().toISOString()
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_row',
				entityId: rowId,
				op: 'update',
				patch: { ...patch, databaseId } as Record<string, unknown>,
				baseVersion: current.version,
				queuedAt: nowIso
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title || 'Untitled row',
			applyOptimistic: () => {
				this.collections.docDatabaseRowsManaged.upsertMany([
					{
						...current,
						...patch,
						cells: mergeDatabaseCells(current.cells, patch.cells),
						archivedAt: patch.archived === undefined ? current.archivedAt : patch.archived ? nowIso : null,
						updatedBy: this.currentUserId,
						updatedAt: nowIso
					}
				])
			}
		})
	}

	async deleteDocDatabase(databaseId: string): Promise<void> {
		const current = this.collections.docDatabases.get(databaseId)
		if (!current) return
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database',
				entityId: databaseId,
				op: 'delete',
				patch: {},
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title,
			applyOptimistic: () => {
				this.scopedSync.forceDrop(`db:${databaseId}`)
			}
		})
	}

	async deleteDocDatabaseProperty(databaseId: string, propertyId: string): Promise<void> {
		const current = this.collections.docDatabaseProperties.get(propertyId)
		if (!current) return
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_property',
				entityId: propertyId,
				op: 'delete',
				patch: { databaseId },
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name,
			applyOptimistic: () => {
				this.collections.docDatabasePropertiesManaged.deleteMany([propertyId])
			}
		})
	}

	async deleteDocDatabaseView(databaseId: string, viewId: string): Promise<void> {
		const current = this.collections.docDatabaseViews.get(viewId)
		if (!current) return
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_view',
				entityId: viewId,
				op: 'delete',
				patch: { databaseId },
				baseVersion: current.version,
				queuedAt: new Date().toISOString()
			},
			base: current as unknown as Record<string, unknown>,
			title: current.name,
			applyOptimistic: () => {
				this.collections.docDatabaseViewsManaged.deleteMany([viewId])
			}
		})
	}

	async archiveDocDatabaseRow(databaseId: string, rowId: string): Promise<void> {
		const current = this.collections.docDatabaseRows.get(rowId)
		if (!current || current.archivedAt !== null) return
		const nowIso = new Date().toISOString()
		await this.enqueueDatabaseMutation({
			envelope: {
				mutationId: generateUuidV7(),
				workspaceId: this.workspaceId,
				entity: 'doc_database_row',
				entityId: rowId,
				op: 'delete',
				patch: { databaseId },
				baseVersion: current.version,
				queuedAt: nowIso
			},
			base: current as unknown as Record<string, unknown>,
			title: current.title || 'Untitled row',
			applyOptimistic: () => {
				this.collections.docDatabaseRowsManaged.upsertMany([
					{ ...current, archivedAt: nowIso, updatedAt: nowIso, updatedBy: this.currentUserId }
				])
			}
		})
	}

	private async handleRevocation(reason: string): Promise<void> {
		this.clearRetryTimer()
		this.clearSyncRetryTimer()
		this.lastFlushError = null
		this.lastSyncError = null
		this.lastError = null
		this.revokedReason = reason
		// ADR-0037: revocation is now workspace-level only (membership loss or
		// account erasure), so the whole replica is dropped AND the cursor resets
		// to zero — keeping the old cursor would make the next sync a no-op delta
		// against an empty replica. The socket is stopped so a removed member
		// does not reconnect forever against a 4003 wall.
		this.wsClient?.stop()
		// Drop all scope registrations WITHOUT purging — the hard collection wipe
		// below already removes every row, and purge scans would be wasted work.
		this.scopedSync.reset()
		this.cursor = 0
		await this.outbox.clearAll()
		this.collections.clearAll()
		await this.persistReplica()
		this.emit()
	}

	/**
	 * Clear the revoked state so the engine can be started again — used when
	 * switching workspaces or after the user re-joins. Callers are expected to
	 * construct a fresh engine (or reload) afterwards; this only unblocks the
	 * status banner.
	 */
	clearRevocation(): void {
		this.revokedReason = null
		this.emit()
	}

	private clearReplicaPersistTimers(): boolean {
		const pending = this.replicaPersistTimer !== null || this.replicaPersistMaxTimer !== null
		if (this.replicaPersistTimer !== null) clearTimeout(this.replicaPersistTimer)
		if (this.replicaPersistMaxTimer !== null) clearTimeout(this.replicaPersistMaxTimer)
		this.replicaPersistTimer = null
		this.replicaPersistMaxTimer = null
		return pending
	}

	private flushScheduledReplicaPersist(): void {
		if (!this.clearReplicaPersistTimers()) return
		void this.persistReplica().catch(() => {})
	}

	private scheduleReplicaPersist(): void {
		if (this.disposed || this.replicaPersistHalted) return
		if (this.replicaPersistTimer !== null) clearTimeout(this.replicaPersistTimer)
		this.replicaPersistTimer = setTimeout(() => {
			this.flushScheduledReplicaPersist()
		}, this.replicaPersistDelayMs)
		// Continuous writes must not starve persistence behind an endlessly
		// resetting trailing debounce; the max timer preserves a 2s outer bound.
		this.replicaPersistMaxTimer ??= setTimeout(() => {
			this.flushScheduledReplicaPersist()
		}, 2_000)
	}

	/**
	 * Persist a consistent cursor+rows snapshot. Ordinary mutations schedule this
	 * because exportState is synchronous, so cursor and rows are always a
	 * consistent pair; a crash before the write leaves an older cursor beside
	 * older rows, unacked edits replay from the durable outbox, and acked edits
	 * are redelivered by the delta feed. Full snapshots and revocations still
	 * await this directly because they are the durability/security boundary.
	 */
	async persistReplica(): Promise<void> {
		if (this.replicaPersistHalted) return
		this.clearReplicaPersistTimers()
		const pending = this.pendingReplicaPersist
		if (pending && !pending.started) return pending.promise

		const token = { started: false, promise: Promise.resolve() }
		const next = this.replicaPersistChain
			.catch(() => {})
			.then(async () => {
				token.started = true
				if (this.replicaPersistHalted) return
				// Never persist an advanced cursor beside rows known to be missing;
				// cursor 0 forces one authoritative snapshot on the next boot/sync.
				const cursor = this.collections.hasLostState() ? 0 : this.cursor
				const state = this.collections.exportState(cursor)
				await this.storage.set(REPLICA_KEY, JSON.stringify(state))
			})
			.finally(() => {
				if (this.pendingReplicaPersist === token) {
					this.pendingReplicaPersist = null
				}
			})
		token.promise = next
		this.pendingReplicaPersist = token
		this.replicaPersistChain = next
		return next
	}

	private async persistScopeRegistry(entries: readonly PersistedScopeEntry[]): Promise<void> {
		// Metadata only — rows live in the replica itself. Writes are fire-and-forget
		// but tracked so `signOutAndWipe` can wait for the in-flight one before
		// clearing storage — otherwise a late landing write could resurrect scope
		// metadata (which embeds project ids) after sign-out.
		const write = this.storage.set(SCOPES_KEY, JSON.stringify(entries)).catch(() => {})
		this.pendingScopeRegistryWrite = write
		await write
	}

	// ---------- Tier-2 scope subscriptions (§8.1, ADR-0031) ----------

	/**
	 * Subscribe a tier-2 scope (in M7: `task_hist:<projectId>`). Resolves when
	 * hydrated; rejects when hydration fails — the caller owns a ref either way
	 * and MUST pair every call with `releaseScope`. Recovery from a failed
	 * hydration is release + re-subscribe.
	 */
	subscribeScope(scope: string): Promise<void> {
		const promise = this.scopedSync.subscribe(scope)
		// Persist hydrated rows once paging completes so offline restarts render
		// them immediately; failures leave the replica untouched.
		void promise
			.then(() => {
				this.scheduleReplicaPersist()
			})
			.catch(() => {})
		return promise
	}

	releaseScope(scope: string): void {
		this.scopedSync.release(scope)
		this.scheduleReplicaPersist()
	}

	refreshScope(scope: string): Promise<void> {
		const promise = this.scopedSync.refresh(scope)
		void promise
			.then(() => {
				this.scheduleReplicaPersist()
			})
			.catch(() => {})
		return promise
	}

	pinScope(scope: string): void {
		this.scopedSync.pin(scope)
	}

	unpinScope(scope: string): void {
		this.scopedSync.unpin(scope)
		this.scheduleReplicaPersist()
	}

	/** Scopes threaded into `/sync/changes` — ready plus boot-restored stale ones. */
	activeScopes(): string[] {
		return this.scopedSync.activeScopes()
	}

	getScopeState(scope: string): ScopeRegistryEntry | null {
		return this.scopedSync.getScopeState(scope)
	}

	sendPresence(status: 'online' | 'away'): void {
		this.wsClient?.sendPresence(status)
	}

	sendTyping(channelId: string): void {
		this.wsClient?.sendTyping(channelId)
	}

	async signOutAndWipe(): Promise<void> {
		// Stop scheduled/queued replica writes before disposal and before the
		// storage wipe; an in-flight write is still awaited below so it cannot
		// land after clear().
		this.replicaPersistHalted = true
		this.clearReplicaPersistTimers()
		this.dispose()
		this.lastFlushError = null
		this.lastSyncError = null
		this.lastError = null
		// Scope registry is dropped before the storage clear, and any in-flight
		// registry write is awaited so it cannot resurrect scope metadata (which
		// embeds project ids) after the wipe.
		this.scopedSync.reset()
		if (this.pendingScopeRegistryWrite) {
			await this.pendingScopeRegistryWrite
			this.pendingScopeRegistryWrite = null
		}
		await this.replicaPersistChain.catch(() => {})
		await this.outbox.clearAll()
		this.collections.clearAll()
		await this.storage.clear()
		this.cursor = 0
		this.emit()
	}

	dispose(): void {
		if (this.replicaPersistTimer !== null || this.replicaPersistMaxTimer !== null) {
			this.flushScheduledReplicaPersist()
		}
		this.disposed = true
		this.clearRetryTimer()
		this.clearSyncRetryTimer()
		this.wsClient?.stop()
		this.wsClient = null
		if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
			if (this.onlineHandler) window.removeEventListener('online', this.onlineHandler)
			if (this.offlineHandler) window.removeEventListener('offline', this.offlineHandler)
			if (this.focusHandler) window.removeEventListener('focus', this.focusHandler)
			if (this.pagehideHandler) window.removeEventListener('pagehide', this.pagehideHandler)
		}
		if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
			if (this.visibilityHandler) document.removeEventListener('visibilitychange', this.visibilityHandler)
		}
	}
}
