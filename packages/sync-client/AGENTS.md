# @huriro/sync-client

Client local-first replication adapter over Huriro's change feed (§9.5).

## Owns

- `src/storage.ts` — `ReplicaStorage` (OPFS → IndexedDB → Memory fallback)
- `src/collections.ts` — TanStack DB collections (`projects`, `projectStatuses`, `labels`, `cycles`, `tasks`, `savedViews`, `notifications`)
- `src/outbox.ts` — `@tanstack/offline-transactions` durable mutation queue (5,000 / 25 MB cap) + 3-way conflict handling
- `src/ws-signal.ts` — WebSocket signal client (`/ws?v=1`) + 10 s degraded HTTP poll + multi-tab leader coordination
- ADR-0037 entity-change bus: `engine.subscribeEntityChanges` fires per applied
  delta page with EVERY change (replicated or invalidation hint) and
  `resync: true` on full/410 snapshots; `useSyncInvalidation(match, cb)` in
  react.tsx is the debounced hook non-replicated surfaces (mail, chat metadata,
  approvals, comments) use to refetch live. `onDegradedPoll` fires per poll
  tick for catch-up while the socket is down; `broadcastLocal`/`onLocalMessage`
  carry app-level cross-tab messages (chat read state).
- `src/engine.ts` & `src/react.tsx` — `HuriroSyncEngine`, `SyncProvider`, `useLiveQuery`.
  Replica persistence is either scheduled (mutations/delta batches share a 400ms
  trailing debounce with a 2s max wait) or immediate/awaited at durability and
  security boundaries (full snapshots, revocations, revoke-carrying deltas,
  pagehide/hidden flush); `persistOutbox` remains the mutation durability guarantee.
  `useCollectionItems` exposes ONE shared readonly snapshot per collection through
  `useSyncExternalStore` — callers must copy before sorting/mutating.

## Never do

- Never import `@huriro/db` or server modules.
- Never copy replicated server data into Zustand — query TanStack DB collections directly.
- Never create replica collections without `gcTime: 0` — TanStack DB's idle GC wipes unsubscribed collections after 5 min, and the next `persistReplica` would save an advanced cursor beside rows that no longer exist (M-sync durability postmortem).
