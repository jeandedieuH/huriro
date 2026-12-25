import './crypto-polyfill'
import {
	ChatSession,
	createMobilePreviewDatabaseRows,
	createMobilePreviewSnapshot,
	createPreviewChatApi,
	createSharedChatApi,
	HttpSyncTransport,
	HuriroSyncEngine,
	MOBILE_PREVIEW_USER_ID,
	MOBILE_PREVIEW_WS_ID,
	type ReplicaStorage,
	type SqliteDatabaseLike
} from '@huriro/sync-client'
import type { AxiosRequestConfig } from 'axios'
import { useMobileAvailabilityStore } from '../stores/availability-store'
import { HuriroMobileApiClient } from './api-client'
import type { MobileAuthSession } from './auth-store'
import { defaultServerUrl, deriveWsUrl } from './env'
import { createMobileReplicaStorage } from './sqlite-adapter'

export {
	createMobilePreviewDatabaseRows,
	createMobilePreviewSnapshot,
	MOBILE_PREVIEW_CYCLE_ID,
	MOBILE_PREVIEW_DB_ID,
	MOBILE_PREVIEW_DB_PROP_DONE,
	MOBILE_PREVIEW_DB_PROP_DUE,
	MOBILE_PREVIEW_DB_PROP_FORMULA,
	MOBILE_PREVIEW_DB_PROP_POINTS,
	MOBILE_PREVIEW_DB_PROP_PRIORITY,
	MOBILE_PREVIEW_DB_PROP_STATUS,
	MOBILE_PREVIEW_DB_PROP_TITLE,
	MOBILE_PREVIEW_DOC_CHILD_ID,
	MOBILE_PREVIEW_DOC_ROOT_ID,
	MOBILE_PREVIEW_INITIATIVE_ID,
	MOBILE_PREVIEW_PROJ_ID,
	MOBILE_PREVIEW_STATUS_DONE_ID,
	MOBILE_PREVIEW_STATUS_PROGRESS_ID,
	MOBILE_PREVIEW_STATUS_TODO_ID,
	MOBILE_PREVIEW_STATUS_TRIAGE_ID,
	MOBILE_PREVIEW_TEAMMATE_ID,
	MOBILE_PREVIEW_TEAMSPACE_ID,
	MOBILE_PREVIEW_USER_ID,
	MOBILE_PREVIEW_WS_ID
} from '@huriro/sync-client'

export interface MobileRuntime {
	readonly engine: HuriroSyncEngine
	readonly api: HuriroMobileApiClient
	readonly chat: ChatSession
	readonly storage: ReplicaStorage
	readonly workspaceId: string
	readonly workspaceSlug?: string | undefined
	readonly isPreview: boolean
	readonly dispose: () => void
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
		const chatApi = createPreviewChatApi({
			workspaceId,
			currentUserId: userId,
			currentDisplayName: 'Owner'
		})
		const chat = new ChatSession({ api: chatApi, currentUserId: userId, refreshDebounceMs: 40 })
		const engine = new HuriroSyncEngine({
			workspaceId,
			currentUserId: userId,
			storage,
			onPresence: (users) => useMobileAvailabilityStore.getState().setPresence(users),
			onChatSignal: (ev) => {
				void chat.handleChatSignal(ev)
			},
			onTyping: (ev) => chat.applyTyping(ev),
			onDegradedPoll: () => {
				void chat.handleDegradedPoll()
			},
			onResume: () => {
				void chat.handleResume()
			}
		})
		await engine.bootstrap({ skipNetwork: true })
		engine.collections.applyDatabaseScopeRows(createMobilePreviewDatabaseRows())
		const previewAvailRows = engine.collections.userAvailability.toArray
		useMobileAvailabilityStore.getState().setWorkspaceAvailability(previewAvailRows)
		const myPreviewAvail = previewAvailRows.find((r) => r.userId === userId) ?? null
		useMobileAvailabilityStore.getState().setMyAvailability(myPreviewAvail)
		const unsubscribeAvailability = watchAvailabilityCollection(engine, userId)
		const api = new HuriroMobileApiClient({
			serverUrl: defaultServerUrl(),
			workspaceId,
			platform: args.platform,
			getToken: () => null,
			httpAdapter: args.httpAdapter
		})
		return {
			engine,
			api,
			chat,
			storage,
			workspaceId,
			isPreview: true,
			dispose: () => {
				chat.dispose()
				unsubscribeAvailability()
				engine.dispose()
			}
		}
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

	const api = new HuriroMobileApiClient({
		serverUrl: session.serverUrl,
		workspaceId: session.workspaceId,
		platform: args.platform,
		getToken: () => session.token,
		httpAdapter: args.httpAdapter
	})
	const chatApi = createSharedChatApi((path, init) => api.request(path, init))
	const chat = new ChatSession({ api: chatApi, currentUserId: session.userId })

	const engine = new HuriroSyncEngine({
		workspaceId: session.workspaceId,
		currentUserId: session.userId,
		storage,
		transport,
		wsUrl: deriveWsUrl(session.serverUrl),
		useRealtimeTicket: true,
		onPresence: (users) => useMobileAvailabilityStore.getState().setPresence(users),
		// ADR-0037: chat messages ride the per-channel rev feed, never the
		// workspace change log — signals + degraded poll + resume are the live path.
		onChatSignal: (ev) => {
			void chat.handleChatSignal(ev)
		},
		onTyping: (ev) => chat.applyTyping(ev),
		onDegradedPoll: () => {
			void chat.handleDegradedPoll()
		},
		onResume: () => {
			void chat.handleResume()
		}
	})
	await engine.bootstrap()
	const availRows = engine.collections.userAvailability.toArray
	useMobileAvailabilityStore.getState().setWorkspaceAvailability(availRows)
	const myAvail = availRows.find((r) => r.userId === session.userId) ?? null
	useMobileAvailabilityStore.getState().setMyAvailability(myAvail)
	const unsubscribeAvailability = watchAvailabilityCollection(engine, session.userId)

	return {
		engine,
		api,
		chat,
		storage,
		workspaceId,
		workspaceSlug: args.session.workspaceSlug,
		isPreview: false,
		dispose: () => {
			chat.dispose()
			unsubscribeAvailability()
			engine.dispose()
		}
	}
}

/** Keep the Zustand availability view in lockstep with replica changes (WS deltas + outbox). */
function watchAvailabilityCollection(engine: HuriroSyncEngine, userId: string): () => void {
	const sync = () => {
		const rows = engine.collections.userAvailability.toArray
		const store = useMobileAvailabilityStore.getState()
		store.setWorkspaceAvailability(rows)
		store.setMyAvailability(rows.find((row) => row.userId === userId) ?? null)
	}
	const subscription = engine.collections.userAvailability.subscribeChanges(sync, {
		includeInitialState: false
	})
	return () => subscription.unsubscribe()
}
