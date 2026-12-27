import type { Collection } from '@tanstack/db'
import { eq, useLiveQuery } from '@tanstack/react-db'
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useSyncExternalStore
} from 'react'
import type { HuriroSyncEngine, SyncEngineStatus, SyncEntityChange } from './engine'
import type { QueuedMutation, SyncConflict } from './outbox'
import type { ScopeSyncState } from './scoped-sync'

export { eq, useLiveQuery }

const SyncContext = createContext<HuriroSyncEngine | null>(null)

export interface SyncProviderProps {
	readonly engine: HuriroSyncEngine
	readonly children: ReactNode
}

export function SyncProvider({ engine, children }: SyncProviderProps) {
	return <SyncContext.Provider value={engine}>{children}</SyncContext.Provider>
}

export function useSyncEngine(): HuriroSyncEngine {
	const engine = useContext(SyncContext)
	if (!engine) {
		throw new Error('useSyncEngine must be used inside <SyncProvider>')
	}
	return engine
}

/**
 * Non-throwing variant for leaf UI that must render outside a booted
 * workspace (component tests, stories) without losing provider-less fallbacks.
 */
export function useOptionalSyncEngine(): HuriroSyncEngine | null {
	return useContext(SyncContext)
}

export function useSyncStatus(): SyncEngineStatus {
	const engine = useSyncEngine()
	return useSyncExternalStore(
		(cb) => engine.subscribe(cb),
		() => engine.getStatus(),
		() => engine.getStatus()
	)
}

export function useSyncConflicts(): readonly SyncConflict[] {
	const engine = useSyncEngine()
	return useSyncExternalStore(
		(cb) => engine.subscribe(cb),
		() => engine.getConflicts(),
		() => engine.getConflicts()
	)
}

export function usePendingMutations(): readonly QueuedMutation[] {
	const engine = useSyncEngine()
	return useSyncExternalStore(
		(cb) => engine.subscribe(cb),
		() => engine.getPendingMutations(),
		() => engine.getPendingMutations()
	)
}

interface SharedCollectionStore<T extends { readonly id: string }> {
	snapshot: readonly T[] | null
	subscriberCount: number
	listeners: Set<() => void>
	unsubscribeCollection: (() => void) | null
	// Index over the current array snapshot for identity-stable row lookups.
	// Rebuilt lazily only when the array snapshot identity changes.
	rowIndex: Map<string, T> | null
	rowIndexSource: readonly T[] | null
}

type AnyRow = { readonly id: string }
type AnyCollection = Collection<AnyRow, string>

// Dozens of components subscribe to the same hot collections (notably tasks).
// One store per collection means one TanStack subscription and one array copy
// per change, instead of one of each per mounted component.
const sharedCollectionStores = new WeakMap<AnyCollection, SharedCollectionStore<AnyRow>>()
const EMPTY_COLLECTION_ITEMS: readonly never[] = []

function itemsElementwiseEqual<T extends AnyRow>(a: readonly T[], b: readonly T[]): boolean {
	if (a.length !== b.length) return false
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return false
	}
	return true
}

function sharedStoreFor<T extends AnyRow>(collection: Collection<T, string>): SharedCollectionStore<T> {
	const key = collection as unknown as AnyCollection
	let store = sharedCollectionStores.get(key)
	if (!store) {
		store = {
			snapshot: null,
			subscriberCount: 0,
			listeners: new Set(),
			unsubscribeCollection: null,
			rowIndex: null,
			rowIndexSource: null
		}
		sharedCollectionStores.set(key, store)
	}
	return store as SharedCollectionStore<T>
}

function refreshSharedSnapshot<T extends AnyRow>(
	collection: Collection<T, string>,
	store: SharedCollectionStore<T>
): readonly T[] {
	const next = collection.toArray
	if (store.snapshot && itemsElementwiseEqual(store.snapshot, next)) return store.snapshot
	store.snapshot = next
	return next
}

function subscribeSharedCollection<T extends AnyRow>(
	collection: Collection<T, string>,
	listener: () => void
): () => void {
	const store = sharedStoreFor(collection)
	store.listeners.add(listener)
	if (store.subscriberCount === 0) {
		// Refresh before subscribing so a write that landed between render and
		// the effect is included in the first subscribed snapshot.
		refreshSharedSnapshot(collection, store)
		// Explicit `includeInitialState: false` calls `markAllStateAsSeen()` in @tanstack/db so
		// delete events for rows already present at mount time are not filtered out.
		const sub = collection.subscribeChanges(
			() => {
				refreshSharedSnapshot(collection, store)
				for (const notify of store.listeners) notify()
			},
			{ includeInitialState: false }
		)
		store.unsubscribeCollection = () => sub.unsubscribe()
	}
	store.subscriberCount += 1

	return () => {
		store.listeners.delete(listener)
		store.subscriberCount -= 1
		if (store.subscriberCount === 0) {
			store.unsubscribeCollection?.()
			store.unsubscribeCollection = null
		}
	}
}

function sharedCollectionSnapshot<T extends AnyRow>(collection: Collection<T, string>): readonly T[] {
	const store = sharedStoreFor(collection)
	// With no subscribers there is no live change feed, so read fresh on every
	// snapshot request but retain the prior array when all row identities match.
	if (store.subscriberCount === 0) return refreshSharedSnapshot(collection, store)
	return store.snapshot ?? refreshSharedSnapshot(collection, store)
}

/**
 * Identity-stable single-row snapshot derived from the shared array snapshot.
 *
 * collection.get(key) re-enriches rows with TanStack virtual props through a
 * cache that does not guarantee identity stability for a live, subscribed
 * collection — every call can return a fresh object, which makes
 * useSyncExternalStore tear/loop forever. The array snapshot, in contrast, is
 * already elementwise-stabilised, so row objects inside it keep their identity
 * across renders. Row lookups are therefore served from a Map over that array,
 * rebuilt once per actual collection change and shared by every consumer.
 */
function sharedCollectionRowSnapshot<T extends AnyRow>(
	collection: Collection<T, string>,
	key: string
): T | null {
	const arr = sharedCollectionSnapshot(collection)
	const store = sharedStoreFor(collection)
	if (store.rowIndexSource !== arr || !store.rowIndex) {
		const index = new Map<string, T>()
		for (const row of arr) index.set(collection.getKeyFromItem(row), row)
		store.rowIndex = index as Map<string, AnyRow> as Map<string, T>
		store.rowIndexSource = arr
	}
	return store.rowIndex.get(key) ?? null
}

export function useCollectionItems<T extends { readonly id: string }>(
	collection: Collection<T, string>
): readonly T[] {
	const subscribe = useCallback(
		(listener: () => void) => subscribeSharedCollection(collection, listener),
		[collection]
	)
	const getSnapshot = useCallback(() => sharedCollectionSnapshot(collection), [collection])
	const getServerSnapshot = useCallback(() => sharedCollectionSnapshot(collection), [collection])
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

/** Null-safe variant for provider-less stories/tests. */
export function useOptionalCollectionItems<T extends { readonly id: string }>(
	collection: Collection<T, string> | null
): readonly T[] {
	const subscribe = useCallback(
		(listener: () => void) => (collection ? subscribeSharedCollection(collection, listener) : () => {}),
		[collection]
	)
	const getSnapshot = useCallback(
		() => (collection ? sharedCollectionSnapshot(collection) : EMPTY_COLLECTION_ITEMS),
		[collection]
	)
	const getServerSnapshot = useCallback(() => EMPTY_COLLECTION_ITEMS, [])
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

/** Subscribe to one row by key while sharing the collection-level feed. */
export function useCollectionItem<T extends { readonly id: string }>(
	collection: Collection<T, string>,
	id: string
): T | null {
	const subscribe = useCallback(
		(listener: () => void) => subscribeSharedCollection(collection, listener),
		[collection]
	)
	const getSnapshot = useCallback(() => sharedCollectionRowSnapshot(collection, id), [collection, id])
	const getServerSnapshot = useCallback(() => sharedCollectionRowSnapshot(collection, id), [collection, id])
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

/** Null-safe single-row variant for provider-less stories/tests. */
export function useOptionalCollectionItem<T extends { readonly id: string }>(
	collection: Collection<T, string> | null,
	id: string | null
): T | null {
	const subscribe = useCallback(
		(listener: () => void) => (collection ? subscribeSharedCollection(collection, listener) : () => {}),
		[collection]
	)
	const getSnapshot = useCallback(
		() => (collection && id ? sharedCollectionRowSnapshot(collection, id) : null),
		[collection, id]
	)
	const getServerSnapshot = useCallback(() => null, [])
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

export interface UseSyncScopeResult {
	/**
	 * `idle` — no scope requested (null input). `stale` — no live registry entry:
	 * either rows only exist from a previous session (lazy rehydration pending)
	 * or the scope was evicted under memory pressure (rows purged). Apps that
	 * need to distinguish the two can listen to `onScopeEvicted` on the engine.
	 * `hydrating`/`ready`/`error` mirror the manager lifecycle; on `error` the
	 * hook re-subscribes only after the scope input changes (recovery is
	 * release + re-subscribe by design).
	 */
	readonly state: ScopeSyncState | 'idle'
	readonly ready: boolean
}

/**
 * Subscribe a tier-2 scope (§8.1, ADR-0031) for the lifetime of the component:
 * subscribes on mount, releases on unmount, re-subscribes when the scope input
 * changes. `pinned` exempts the scope from LRU eviction while mounted. Pass
 * `null` to render conditionally without subscribing.
 */
export function useSyncScope(scope: string | null, opts?: { readonly pinned?: boolean }): UseSyncScopeResult {
	const engine = useSyncEngine()
	const pinned = opts?.pinned ?? false

	useEffect(() => {
		if (scope === null) return
		if (pinned) engine.pinScope(scope)
		// The rejection is already reflected in the manager's `error` state read
		// below — swallowing it here only avoids an unhandled rejection warning.
		void engine.subscribeScope(scope).catch(() => {})
		return () => {
			if (pinned) engine.unpinScope(scope)
			engine.releaseScope(scope)
		}
	}, [engine, scope, pinned])

	const state = useSyncExternalStore(
		(cb) => engine.subscribe(cb),
		(): ScopeSyncState | 'idle' =>
			scope === null ? 'idle' : (engine.getScopeState(scope)?.state ?? 'stale'),
		(): ScopeSyncState | 'idle' => 'idle'
	)
	return { state, ready: state === 'ready' }
}

/**
 * ADR-0037: invalidate a non-replicated surface when matching change-feed
 * hints arrive. `match` receives each change (entity/id/scope/data/actorId);
 * on any match — or on a full/410 resync — `onInvalidate` fires, trailing-
 * debounced (default 300 ms) so a burst of hints collapses into one refetch.
 * The latest callback is always used (ref-updated), so callers can close
 * over current state without re-subscribing.
 */
export function useSyncInvalidation(
	match: (change: SyncEntityChange) => boolean,
	onInvalidate: () => void,
	opts?: { readonly debounceMs?: number }
): void {
	const engine = useOptionalSyncEngine()
	const debounceMs = opts?.debounceMs ?? 300
	const cbRef = useRef(onInvalidate)
	cbRef.current = onInvalidate
	const matchRef = useRef(match)
	matchRef.current = match

	useEffect(() => {
		if (!engine) return
		let timer: ReturnType<typeof setTimeout> | null = null
		const schedule = () => {
			if (timer !== null) return
			timer = setTimeout(() => {
				timer = null
				cbRef.current()
			}, debounceMs)
		}
		const unsub = engine.subscribeEntityChanges((batch) => {
			if (batch.resync || batch.changes.some((c) => matchRef.current(c))) {
				schedule()
			}
		})
		return () => {
			unsub()
			if (timer !== null) clearTimeout(timer)
		}
	}, [engine, debounceMs])
}
