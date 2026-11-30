# ADR-0037: Change-Feed Invalidation Hints for Non-Replicated Surfaces

- **Status:** Accepted
- **Date:** 2026-12-01
- **Plan refs:** `docs/plan/realtime-updates-improvement.md`

## Context

The workspace change feed was designed as a replication channel: clients apply
rows into local collections and render offline-first. Several busy surfaces are
deliberately NOT replicated — mail conversations (high volume, server-side
pagination), chat metadata, agent approvals, issue/doc comments — and before
this ADR they never updated live:

- Mail change rows existed but carried no scope, so the sync filter dropped
  them all; inbound mail wrote nothing at all.
- Chat sidebar structure (new channels, membership, pins, bookmarks, renames,
  archival) produced no signal of any kind. Two socket-level revokes existed
  instead, both broken: the `'*'` broadcast matched no socket, and the
  per-principal `channel_removed` revoke closed ALL of the affected user's
  sockets and wiped their entire local replica — a disproportionate response
  to losing access to one channel. The same over-broad revoke fired on single
  ACL entry removal.
- Comments, approvals and the triage queue were fetch-once on mount.

Separately, two client defects compounded the damage: the client reconnected
forever after terminal close codes (4001/4003), and `handleRevocation` kept
the sync cursor after wiping the replica, leaving the workspace permanently
empty behind a "revoked" banner.

## Decision

1. **Invalidation hints ride the workspace change feed.** Writers append
   content-free rows (`mail_conversation`, `mail_inbox`, `chat_channel`,
   `agent_approval`) as the LAST write in their transaction, so cursor order
   stays commit order (§9.2). Payloads are minimal — clients treat them as
   "refetch this surface" signals, never as data.
2. **The sync filter permission-filters every hint** with lazily-computed
   access sets (only when a page actually contains rows of that type):
   - mail rows scoped `mail_inbox:<inboxId>` → `accessibleInboxIds` (`null` =
     all); rows without the scope fail closed.
   - `chat_channel` rows scoped `chat_channel:<id>` → `canUserAccessChannel`;
     membership changes additionally carry `user:<affectedUserId>` so the
     added/removed user is reached even when the channel check fails closed
     for them. The `channel:` prefix is deliberately never used — it collides
     with the tier-2 subscription kind and would ship raw rows.
   - `agent_approval` rows scoped `perm:approval.decide` → domain `can()`;
     payload is `{id, status}` only, never tool args or preview.
3. **Resource-level socket revokes are gone.** ACL entry removal, channel
   removal and doc visibility changes propagate exclusively through scoped
   change-feed rows. `revokeUserSockets` refuses `'*'` and workspace
   membership loss remains the only socket-level revoke.
4. **The sync client exposes an entity-change bus.**
   `subscribeEntityChanges` emits every applied change per delta page
   (replicated or hint) plus `resync: true` on full/410/initial snapshots;
   `useSyncInvalidation(match, cb)` is the trailing-debounced React hook.
   `actorId` passes through the feed so clients can skip self-echo UX.
   `onDegradedPoll` lets per-channel chat feeds catch up during the 10 s
   fallback poll, and `broadcastLocal`/`onLocalMessage` carry app-level
   cross-tab messages (chat read state) over the existing BroadcastChannel.
5. **Terminal close codes stop reconnecting**: 4003 (not member/revoked)
   fires the revoke path once; 4001 (unauthorized) fires session-invalid.
   `handleRevocation` resets the cursor to 0 so a re-granted user resyncs
   from snapshot instead of sitting on a stale cursor with an empty replica.
6. **Chat messages stay off the workspace feed.** They keep their per-channel
   rev/seq feed (§15.1) — only low-volume metadata hints use the shared
   cursor, so the workspace counter never takes high-rate traffic.
7. **UX polish**: connection indicator, arrival toasts with deep links,
   remote-change row highlights, tab-title + app-badge unread counts, and
   opt-in per-device desktop notifications complete the realtime feel.

## Consequences

- Old mail change rows (scope-less) remain undelivered — harmless, nothing
  ever consumed them.
- Every mutation route that writes hints must publish the workspace cursor
  post-commit (`readWorkspaceCursor` inside the tx + `publishCursor` after);
  worker paths aggregate cursors through the drain. Missing one means the
  write is correct but invisible until the next unrelated signal.
- Cross-device chat read sync is explicitly deferred; cross-tab sync ships.
- Mobile is out of scope for this round.

## Verification

Deny-path integration tests per hint type (non-member gets no chat hint,
removed member gets the user-scoped hint, private inbox hidden, non-deciders
get no approval hint), plus sync-client tests for the bus, revocation reset
and terminal close codes.
