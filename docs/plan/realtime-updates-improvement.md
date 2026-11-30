# Realtime audit & completion plan (platform)

The signal plane and replicated collections are solid, but several high-traffic surfaces never update live, and the socket-revoke path has correctness bugs. This plan fixes the bugs, routes the missing surfaces through permission-filtered change-feed hints, and adds realtime UX polish to the web platform. Mobile is out of scope.

## Audit findings

### What already works
- **Server signal plane** (`apps/server/src/realtime/index.ts`): `/ws` with cookie or ticket auth, 250 ms/1 s cursor coalescing, heartbeat, 5-min re-auth, per-socket rate limit, presence, typing, and a per-channel `chat` signal. Cross-node fan-out runs over InProcess, PG NOTIFY, or Valkey with failover.
- **Writers publish cursors**: tasks, docs, doc-databases, availability, notifications, graph, collab persistence and the worker outbox drain all publish. Chat messages, edits, deletes, reactions and polls publish `chat` signals.
- **Sync client** (`packages/sync-client`): delta pull on cursor signal, 10 s poll fallback, resume on focus/visibility, zombie-socket detection, grant/revoke scope purge, tier-2 scopes.
- **Live on the platform**: tasks list/board/home, docs tree, databases, notifications inbox, availability, chat messages/threads/typing/presence in the active channel, and doc bodies (Hocuspocus).

### Bugs
1. **A resource-level revoke wipes the user's whole replica and leaves them stuck.**
   - Triggers: `acl_revoked` (tenancy `DELETE /acl/:id`) and `channel_removed` (chat member removal) call `publishRevoke(userId)`.
   - The server closes every socket for that user with code 4003. The client's `handleRevocation` then clears all collections and the outbox, but does not reset `cursor`.
   - `revokedReason` is never cleared, so a "revoked" banner stays up forever.
   - The replica stays empty until a 410 resync happens.
   - §9.3 says only the affected scope should be purged, and the change feed already writes `revoke` rows for that.
2. **`publishRevoke(ws, '*', …)` does nothing.** `channel_archived`, `doc_visibility_changed`, `doc_locked` and `doc_deleted` match no socket, because the match is `ws.data.userId === '*'`.
3. **The client reconnects forever after a 4003 or 4001 close.** `ws-signal.ts` `onclose` always calls `scheduleReconnect`, so a removed member keeps sending hello and getting `not_member`.
4. **Server memory leak**: the `typingThrottle` and `lastPresencePublish` maps in the realtime server are never pruned.

### Surfaces that never update live (fetch-once)
| Surface | File | Why |
|---|---|---|
| Mail conversation list, timeline, inbox `openCount` badges | `features/mail/store/mail-store.ts`, `mail-workspace.tsx` | `mail_*` change rows have no scope, so the sync filter drops them. Inbound mail writes no change row. |
| Issue comments | `task-detail-panel.tsx` | `issue_comment` rows are delivered, but `collections.applyChanges` ignores them (`default: break`). |
| Issue relations in the detail panel | `task-detail-panel.tsx` | Fetched over REST even though the `issueRelations` collection is replicated and live. |
| Doc comments, suggestions, versions | `docs-workspace.tsx` | Loaded once when the page opens. `doc_comment` rows are dropped on the client. |
| Agent approvals queue | `approvals-panel.tsx` | No change row exists for approvals. |
| Triage queue | `triage-inbox.tsx` | Uses REST `listTriageQueue` once. |
| Chat sidebar metadata: new channels, being added to a channel, renames/topic/archive, pins, bookmarks | `chat/index.ts` routes | None of these publish anything. |
| Chat in degraded mode (WS down) | `__root.tsx` | Poll fallback syncs only the workspace cursor. Chat catches up only on reconnect. |
| Chat unread counts for inactive channels | `chat-store.handleChatSignal` | Every message in any channel triggers a full `listChannels()` on every client (thundering herd). Typing is not cleared when a message lands. Read state is not shared across tabs. |

### UX gaps
- `SyncEngineStatus.wsConnected` is exposed but unused, so there is no "reconnecting" state.
- No toast when notifications or mentions arrive.
- No unread count in the tab title and no PWA app badge.
- No desktop notifications.

## Design (decided: change-feed hints)

Non-replicated surfaces learn about changes through **permission-filtered, cursor-ordered `change_log` rows** ("hints"). The socket keeps carrying cursors only (§9.1). Hints are durable across disconnects and poll fallback.

### Engine entity-change bus
Add to `packages/sync-client/src/engine.ts`:

```ts
export interface SyncEntityChange {
  readonly entity: SyncEntityType
  readonly id: string
  readonly action: SyncAction
  readonly scope: readonly string[]
  readonly data: Record<string, unknown> | null
  readonly actorId?: string | null
}
export interface SyncEntityChangeBatch {
  readonly changes: readonly SyncEntityChange[]
  /** true after a full or 410 snapshot resync: hints may have been skipped, so every subscriber refetches */
  readonly resync: boolean
}
subscribeEntityChanges(listener: (batch: SyncEntityChangeBatch) => void): () => void
```

- Emit once per applied delta page, after `collections.applyChanges`, with **every** change, replicated or not.
- Emit `resync: true` on the full-snapshot and 410 paths.
- Add the hook `useSyncInvalidation(match, onInvalidate, { debounceMs = 300 })` in `react.tsx`.
  - It fires on a matching change or on resync.
  - It is trailing-debounced and keeps the latest callback in a ref.

### Contract changes (`packages/contracts/src/sync.ts`)
- Add `chat_channel` and `agent_approval` to `SyncEntityType`.
- Add optional `actorId` to `SyncChangeDto`. It is already a `change_log` column; select it in `readChangeLogAfter` and pass it through `filterRowForActor`.
- Add `ChatChannelHintPayload = { channelId, kind: 'channel' | 'members' | 'pins' | 'bookmarks' }`.

### Server filter rules (`modules/sync/service.ts` `filterRowForActor`)
Each access set is computed **lazily**, only when the page actually contains rows of that entity type.

| entity | Scope written | Delivered to |
|---|---|---|
| `mail_inbox`, `mail_conversation` | `mail_inbox:<inboxId>` | Inbox ids from `accessibleInboxIds` (exported via the mail `index.ts`; `null` means all). Rows without the scope are dropped (fail closed). |
| `chat_channel` | `chat_channel:<id>` and, for membership changes, `user:<affectedUserId>` | Actors with `canUserAccessChannel`, plus the affected user. The removed user gets a content-free hint so their client can drop the channel. Do **not** use the `channel:` prefix: it is a tier-2 subscription kind and would be shipped raw through scope intersection. |
| `agent_approval` | `perm:approval.decide` | Actors where domain `can(actor, 'approval.decide')` is true. Payload is `{ id, status }` only. |
| `issue_comment`, `doc_comment` | already scoped | Unchanged; the client now routes them to the bus. |

### Writers that must append hints (last statement in the tx, then `publishCursor`)
- **Mail**: every service writer that changes a conversation or inbox. That includes assign/status/snooze/tags/bulk triage/split/notes/draft send/the outbound-due sweep and `ingestRawMime`.
  - `ingestRawMime` returns `cursor`. Its two callers (poll at around line 1745 and the job at around line 2008) publish it.
  - Add the `mail_inbox:` scope to the existing `mail_inbox` and `mail_conversation` writes.
- **Chat metadata**: create channel/DM, update/archive, add/remove member, pin/unpin, bookmark create/delete.
  - Each appends a `chat_channel` hint and publishes a cursor.
  - Chat **messages stay on the per-channel feed**, so the §9.2 rule is respected.
- **Approvals**: `insertApproval` in `agents/dispatch.ts` and `decideApproval`.
- Record the decision as **ADR-0037** "Change-feed invalidation hints for non-replicated surfaces". Add a short note in `docs/plan/09` §9.3.

## Implementation steps

### Phase 1: Fix revoke and reconnect bugs
1. **Server**: resource-level revocations stop using socket revoke.
   - In `tenancy/index.ts` `DELETE /acl/:id`, drop `publishRevoke` and keep `publishCursor`. The `revokeAcl` change rows already drive the scoped purge.
   - Chat member removal emits a `chat_channel` hint (Phase 2) instead of a revoke.
   - Docs `'*'` revokes become `publishCursor` only. Chat archive becomes a hint.
   - Socket revoke stays only for workspace-level loss: re-auth `membership_revoked` and `account_erased`.
   - Make `revokeUserSockets` reject `'*'` explicitly.
2. **Client** (`engine.ts` `handleRevocation`): reset `cursor = 0`, stop `wsClient`, keep `revokedReason`, and persist.
   - Add `clearRevocation()` for workspace switching or recovery.
3. **Client** (`ws-signal.ts`): on close code `4003`, stop reconnecting and call `onRevokeSignal(reason)` if it has not fired yet. On `4001`, stop and call a new `onUnauthorized` handler, which the engine maps to `onSessionInvalid`.
4. **Server**: prune `typingThrottle` and `lastPresencePublish`.
   - Delete a user's keys when their last socket leaves (`removeSocket`).
   - Run a 60 s sweep that drops entries older than their window.

### Phase 2: Hint infrastructure
5. Contracts: the additions listed above.
6. Server: select and pass through `actorId`, add the filter branches, and export `accessibleInboxIds` from the mail `index.ts`.
7. Server writers: mail, chat metadata and approvals, as listed above.
8. Sync client: the entity-change bus, `useSyncInvalidation`, and a resync emission on snapshot paths.
   - Add engine option `onDegradedPoll`, called from `onPollFallback`.
   - Export everything from `index.ts` and update the package `AGENTS.md`.

### Phase 3: Wire platform surfaces
9. **Mail** (`mail-store.ts` and a new `features/mail/hooks/use-mail-realtime.ts`, mounted in `mail-workspace.tsx` and the inbox sidebar):
   - On `mail_conversation` or `mail_inbox` hints, debounce-refresh `loadInboxes` (for badges) and `loadConversations`, keeping pagination and selection.
   - Run `refreshTimeline` when the hint id equals `activeConversationId`.
   - Add a `refreshInPlace` action that merges by id instead of resetting the list, so scroll position survives.
10. **Task detail**: replace the REST relations fetch with a live query on `engine.collections.issueRelations`. Refetch comments through `useSyncInvalidation` on `issue_comment` where `data.issueId === issue.id`.
11. **Docs** (`docs-workspace.tsx`): on `doc_comment` or `doc_page` hints for the open page id, refetch comments and suggestions. Refetch versions only while the versions panel is open.
12. **Approvals panel and triage inbox**: refetch on `agent_approval` hints, and on `issue` hints for the project, respectively.
13. **Chat** (`chat-store.ts` and a new `features/chat/hooks/use-chat-realtime.ts`):
    - **`chat_channel` hint**: refresh `listChannels`. For `pins`/`bookmarks` on the active channel, reload those. If the channel is no longer accessible, drop it and leave it if it is active.
    - **`handleChatSignal` for an inactive channel**:
      - Optimistically patch `lastRev`, `lastMsgSeq` and `hasUnread` from the signal.
      - Debounce `listChannels` (1.5 s trailing) to get exact `unreadCount` and `mentionCount`.
    - **Typing**: after `syncChannelDelta`, clear `typingByChannel[ch][authorId]` for each new message's author.
    - **Degraded mode**: `onDegradedPoll` triggers `syncChannelDelta` for the active channel.
    - **Cross-tab read state**: post `{ t: 'chat_read', channelId, lastReadSeq }` on the existing `huriro-sync:<ws>` BroadcastChannel through a small engine API (`broadcastLocal` / `onLocalMessage`) and apply it in other tabs. Cross-device read sync is deferred.

### Phase 4: Realtime UX polish
14. **Connection indicator**: a `ConnectionIndicator` component in `features/sync/components`, rendered in the app shell.
    - Show a subtle "Reconnecting…" pill when `online && !wsConnected` for more than 3 s after the first connect.
    - Show a brief "Back live" confirmation when the socket returns.
    - Hidden in preview mode.
15. **Arrival feedback**:
    - **Notifications** (`features/notifications/hooks/use-notification-arrivals.ts`): diff new unread notifications, skipping the initial hydrate and any with `actorId === me`. Toast mentions, assignments and DMs through `ui-store.pushToast` with a deep link, unless the user is already on the relevant view.
    - **Remote-change highlight**: a `useRemoteChangeHighlight(entity)` hook fed by the bus (`actorId !== me`) that keeps a short-lived id set. List and board rows get a fading token-based highlight, with no animation under `prefers-reduced-motion`.
16. **Tab title and app badge** (`lib/use-unread-badge.ts`):
    - Count = unread notifications + `selectTotalChatUnread`.
    - Set `document.title = "(n) …"` and call `navigator.setAppBadge` / `clearAppBadge` when available.
17. **Desktop notifications**:
    - Add an opt-in toggle in `notifications-settings-panel.tsx`, persisted per device in a zustand persist store. Request permission on that click.
    - When `document.hidden`, show mention/DM/assignment notifications through `serviceWorker.registration.showNotification` (fallback `new Notification`). Use `tag = notification.id` so the browser dedupes across tabs.
    - On click, focus the tab and navigate using the existing navigators.
18. Add new strings to `packages/i18n/locales/en.ts` and run `bun run gen`.

### Phase 5: Docs
19. Write ADR-0037 and update `docs/plan/09` §9.3/§9.4 notes.
20. Update `apps/server/AGENTS.md` (realtime revoke semantics, hint writers) and `packages/sync-client/AGENTS.md` (bus and hook).

## Files to modify (main)
- **Server**: `realtime/index.ts`, `modules/sync/{service,repo}.ts`, `api/changelog.ts` (types), `modules/tenancy/index.ts`, `modules/chat/{index,service,advanced-chat-service}.ts`, `modules/docs/index.ts`, `modules/mail/{index,service,advanced-mail-service}.ts`, `modules/agents/{dispatch,service}.ts`, plus the worker callers of `ingestRawMime`.
- **Packages**: `contracts/src/sync.ts`; `sync-client/src/{engine,ws-signal,react,index}.ts`.
- **Platform**: `routes/__root.tsx`, the chat store and new hooks, the mail store and new hook, `task-detail-panel.tsx`, `docs-workspace.tsx`, `approvals-panel.tsx`, `triage-inbox.tsx`, `features/sync/components/*`, `features/notifications/*`, `notifications-settings-panel.tsx`, the app shell, and a new `lib/use-unread-badge.ts`.
- **Docs**: the new ADR-0037, `docs/plan/09`, and both AGENTS files.

## Verification
- **Server integration** (`apps/server/src/integration/sync.integration.test.ts`, needs a `*_test` DB or `HURIRO_TESTCONTAINERS=1`):
  - **Deny paths**: a non-member gets no `chat_channel` hint; a removed member gets the user-scoped hint; a private inbox is hidden from non-ACL users; guests see no mail; non-deciders get no `agent_approval`.
  - **Revoke**: an ACL revoke no longer closes sockets or sends `t:'revoke'`; workspace membership loss still does.
  - **Inbound mail**: inbound MIME produces a cursor bump and a hint.
- **Sync-client** (`bun test packages/sync-client`):
  - The bus emits non-replicated hints and `resync: true` on snapshot.
  - `handleRevocation` resets the cursor.
  - ws-signal stops reconnecting on 4003/4001.
  - `onDegradedPoll` fires only while disconnected.
  - The `useSyncInvalidation` debounce works.
- **Platform** (`bun run test` in `apps/platform`):
  - Chat store: optimistic patch plus debounced `listChannels`, typing clear on message, cross-tab read.
  - Mail in-place refresh keeps selection.
  - Task-detail comment refetch.
  - Unread-badge hook.
  - Connection indicator: story, play test, axe.
  - Notification arrival toast is skipped on the initial hydrate.
- **Manual**: two browsers, two users. Check comments, mail inbound, approvals, a channel invite, pins, the reconnect pill (stop the realtime role), the tab badge, and a desktop notification while the tab is hidden.
- **Final gate**: `bun run verify`, including bundle-size checks; new hooks must stay out of the initial web shell budget.

## Risks and considerations
- **Workspace counter load**: mail inbound and chat metadata now take the `workspace_seq` row lock. Both are low-rate, and chat messages stay off it. Watch `changeLogWriteMs`. A burst import should batch hints per conversation.
- **Filter cost**: inbox and channel access sets are computed per pull only when needed. `accessibleInboxIds` loops per inbox; acceptable now, but flag it for caching later.
- **Old `mail_*` rows have no scope** and will be dropped (fail closed). That is fine because nothing consumed them.
- **Self-echo refetches** are debounced. `actorId` lets the highlight and toast logic skip your own changes.
- **Out of scope / follow-ups**:
  - Mobile parity.
  - Cross-device chat read sync.
  - O(N) presence list broadcast per change.
  - Rebuilding remote presence after a node restart.
  - Caching the chat fan-out authorization queries.
