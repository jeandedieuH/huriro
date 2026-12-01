# Unified Implementation Plan: GetStream Huddles, Video Meetings, Cloud Add-Ons, BYOK & Two-Way Calendar Sync

- **Status:** Ready for execution
- **Date:** 2026-12-01
- **ADR:** [ADR-0039](../adr/0039-getstream-huddles-meetings-billing-calendar.md)
- **Related ADRs:** [ADR-0022](../adr/0022-ai-gateway-byok.md) (BYOK), [ADR-0024](../adr/0024-mobile-and-cloud-billing-boundary.md) (Cloud Billing), [ADR-0034](../adr/0034-comms-parity-chat-v2-mail-v2.md) (Comms Parity), [ADR-0035](../adr/0035-shared-user-availability-and-presence.md) (Availability)

---

## 1. Architecture & Module Layout

### 1.1 Hard Boundaries (`dependency-cruiser`)
- **Apps never import apps; packages never import apps.** Shared pure logic (quota math, waiting-room state transitions, availability projection, permission checks) lives in `packages/domain`; wire DTOs live in `packages/contracts`; Drizzle schemas/migrations live in `packages/db`; env schemas live in `packages/env`.
- **Cross-module imports use `index.ts` only.** The new `apps/server/src/modules/meetings/` module exposes its public API through `apps/server/src/modules/meetings/index.ts`.
- **Chat module integration:** `apps/server/src/modules/chat/advanced-chat-service.ts` removes the `signLivekitToken` / `livekitUrl` stub and delegates channel/DM huddle lifecycle calls to the `meetings` module, keeping `chat_messages` (`message_kind = 'huddle_session'`) and channel feed `rev` ordering intact.

### 1.2 Server Module Structure (`apps/server/src/modules/meetings/`)
```text
apps/server/src/modules/meetings/
├── index.ts                # Elysia routes + public module exports
├── schema.ts               # Re-exports / binds TypeBox contracts for Elysia routes
├── policy.ts               # RBAC + channel/meeting ACL + guest isolation checks
├── events.ts               # Outbox event type constants & payload builders
├── repo.ts                 # Drizzle / SQL queries inside withWorkspace / withSystem
├── provider.ts             # Provider-neutral MeetingsMediaProvider interface & types
├── stream-provider.ts      # GetStreamVideoProvider (JWT minting, call upsert, call-type grants)
├── byok.ts                 # Self-host encrypted BYOK resolution + env *_FILE fallback
├── service.ts              # Huddles, instant & scheduled meetings, host controls, quota checks
├── waiting-room.ts         # Public /meet/:code lookup, knock, admit/deny, guest token minting
├── webhooks.ts             # GetStream webhook HMAC verification & idempotent minute metering
├── ics.ts                  # RFC 5545 .ics generation for scheduled meeting email invites
├── calendar-google.ts      # Google Calendar OAuth + REST adapter (SSRF-safe egress)
├── calendar-microsoft.ts   # Microsoft Graph Calendar OAuth + REST adapter (SSRF-safe egress)
└── calendar-sync.ts        # Two-way meeting sync + busy-block projection into availability
```

---

## 2. Database Schema & Migration (`0033_meetings_huddles_stream_calendar.sql`)

All new tenant tables strictly satisfy Huriro §4.2 invariants: `workspace_id uuid NOT NULL`, composite `UNIQUE (workspace_id, id)`, composite foreign keys, `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` with `tenant_isolation` policy, and classification entries in `packages/test-utils/src/rls.ts`.

### 2.1 Drizzle Schema Files
- **New:** `packages/db/src/schema/meetings.ts` (exported from `packages/db/src/index.ts`)
- **Updated:** `packages/db/src/schema/billing.ts` (add-on subscriptions & prepaid minute credit packs)

### 2.2 Table Inventory & RLS Classification

#### Tenant Tables (`TENANT_TABLES` in `packages/test-utils/src/rls.ts`)

1. **`meeting_provider_configs`** (Self-host BYOK config per workspace; blocked on `HURIRO_MODE=cloud`)
   - `id`, `workspace_id` (unique per workspace), `provider` (`'getstream'`), `api_key`, `api_secret_enc` (envelope-encrypted via `api/crypto.ts`, AAD `meeting-provider:<workspaceId>:<id>`), `webhook_secret_enc` (nullable), `enabled` (`boolean`), `updated_by`, timestamps, `version`.
2. **`meetings`** (Unified table for channel huddles, instant meetings, and scheduled meetings)
   - `id`, `workspace_id`, `kind` (`'huddle' | 'instant' | 'scheduled'`), `tier` (`'voice' | 'video'`), `status` (`'scheduled' | 'active' | 'ended' | 'canceled'`), `media_provider` (`'getstream'`), `external_call_type` (`'huriro_voice' | 'huriro_video'`), `external_call_cid` (e.g. `huriro_video:ws_<ws>_<id>`), `channel_id` (nullable FK to `chat_channels`), `message_id` (nullable `huddle_session` message), `linked_doc_id` / `linked_issue_id` (nullable), `title`, `description`, `scheduled_start_at`, `scheduled_end_at`, `timezone`, `allow_external_guests` (`boolean`), `waiting_room_enabled` (`boolean DEFAULT true`), `passcode_hash` (nullable), `public_code` (unique short slug when external guests enabled), `is_locked` (`boolean DEFAULT false`), `host_user_id`, `started_at`, `ended_at`, `created_by`, timestamps, `version`.
3. **`meeting_participants`** (Internal members, external invitees, and admitted guests)
   - `id`, `workspace_id`, `meeting_id` (composite FK to `meetings`), `principal_type` (`'user' | 'guest' | 'external_email'`), `user_id` (nullable), `guest_name`, `guest_email`, `role` (`'host' | 'cohost' | 'participant'`), `rsvp_status` (`'pending' | 'accepted' | 'declined' | 'tentative'`), `joined_at`, `left_at`, `created_at`.
4. **`meeting_guest_requests`** (Huriro-gated waiting room knocks)
   - `id`, `workspace_id`, `meeting_id` (composite FK to `meetings`), `display_name`, `knock_token_hash` (SHA-256 of guest's single-use lobby secret), `status` (`'waiting' | 'admitted' | 'denied' | 'expired'`), `decided_by` (nullable user ID), `decided_at`, `expires_at`, `created_at`, `updated_at`.
5. **`meeting_chat_messages`** (Isolated in-meeting chat so external guest rooms never touch `chat_messages`)
   - `id`, `workspace_id`, `meeting_id` (composite FK to `meetings`), `sender_participant_id`, `sender_name`, `body_text`, `created_at`.
6. **`meeting_usage_ledger`** (Append-only participant-minute ledger, Cloud & optional self-host telemetry)
   - `id`, `workspace_id`, `meeting_id` (composite FK), `provider_session_id`, `participant_key`, `media_tier` (`'voice' | 'video'`), `seconds_consumed` (`integer`), `minutes_billed` (`integer`), `source` (`'webhook' | 'sweep'`), `billing_period_start`, `created_at`.
   - Unique index on `(workspace_id, provider_session_id, participant_key)` to guarantee idempotent webhook accrual.
7. **`billing_addon_subscriptions`** (`HURIRO_MODE=cloud` add-on entitlement & minute balances)
   - `id`, `workspace_id` (unique), `addon_tier` (`'none' | 'voice' | 'video'`), `status` (`'inactive' | 'active' | 'past_due' | 'canceled'`), `provider` (`'polar' | 'irembopay' | 'manual'`), `provider_subscription_id`, `currency` (`'USD' | 'RWF'`), `monthly_included_minutes` (`integer`), `period_minutes_used` (`integer`), `topup_minutes_balance` (`integer`), `warned_80_pct_at`, `capped_100_pct_at`, `current_period_start`, `current_period_end`, `cancel_at_period_end`, timestamps, `version`.
8. **`calendar_connections`** (Encrypted Google / Microsoft Calendar OAuth tokens per user per workspace)
   - `id`, `workspace_id`, `user_id`, `provider` (`'google' | 'microsoft'`), `account_email`, `calendar_id`, `credentials_enc` (envelope-encrypted access/refresh tokens + expiry), `sync_cursor` (Google `syncToken` / Microsoft `deltaLink`), `sync_status` (`'active' | 'error' | 'paused'`), `last_synced_at`, `last_error`, timestamps, `version`.
9. **`calendar_event_mappings`** (Two-way link between Huriro `meetings` and external provider event IDs)
   - `id`, `workspace_id`, `meeting_id` (composite FK), `connection_id` (composite FK), `external_event_id`, `external_etag`, `last_pushed_version`, `last_synced_at`.
10. **`calendar_busy_blocks`** (External non-Huriro busy intervals projected into `user_availability`)
    - `id`, `workspace_id`, `connection_id` (composite FK), `user_id`, `external_event_id`, `starts_at`, `ends_at`, `summary_redacted` (`boolean DEFAULT true`), `updated_at`.

#### System Tables (`SYSTEM_TABLES` in `packages/test-utils/src/rls.ts`)

1. **`stream_webhook_events`** — Pre-tenant webhook inbox (mirrors `billing_webhook_events`) keyed by `provider_event_id` for signature verification and idempotency before resolving `workspace_id`.
2. **`meeting_public_codes`** — Minimal public lookup table (`code PK`, `workspace_id`, `meeting_id`, `status`, `requires_passcode`, `expires_at`) queried via `withSystem` so `/meet/:code` never leaks workspace metadata.

### 2.3 Expand → Migrate → Contract Migration (`0033_meetings_huddles_stream_calendar.sql`)
1. **Expand:** Create the 10 tenant tables + 2 system tables, apply `ENABLE+FORCE RLS` and `tenant_isolation` policies, and update the `role_permissions` action `CHECK` constraint for the new `meetings.*` permissions.
2. **Migrate:** Copy any existing `chat_huddle_sessions` rows into `meetings` (`kind = 'huddle'`, `tier = 'voice'`, preserving `id`, `channel_id`, `message_id`, `status`, `started_by`, `started_at`, `ended_at`).
3. **Contract note (documented rollback):** Keep `chat_huddle_sessions` read-compatible during migration and drop it cleanly in a follow-up contract migration (`0034`) once all callers read from `meetings`; provide explicit `DROP TABLE` / constraint rollback SQL in migration comments per §4.2.

---

## 3. Domain, Permissions, Contracts & Environment

### 3.1 Permissions & Agent Scopes (`packages/domain`)
- **`packages/domain/src/permissions.ts`:**
  - Add actions: `'meetings.manage'` (BYOK config & workspace meeting settings), `'meetings.create'` (start huddles, create/schedule meetings), `'meetings.join'` (join huddles/meetings), `'meetings.host'` (admit/deny guests, mute/remove/lock, end others' meetings), `'meetings.calendar.manage'` (connect/disconnect own Google/Outlook calendar).
  - Seed default role grants: `owner` & `admin` get all 5; `member` gets `meetings.create`, `meetings.join`, `meetings.host` (own meetings), `meetings.calendar.manage`; `guest` gets none at workspace level (channel/meeting ACL only).
  - Update permission matrix tests in `packages/domain/src/policy.test.ts`.
- **`packages/domain/src/agent-scopes.ts`:**
  - Add `'meetings.read'` (`[]` / read check) and `'meetings.write'` (`['meetings.create']`).
  - **Hard agent guards:** Agents are explicitly blocked (`403` / `R3`) from `/meetings/:id/join` (cannot mint WebRTC media tokens) and from `/meetings/byok`. Inviting external email guests via an agent tool defaults to **`R2` human approval**.
- **`packages/domain/src/meetings.ts`:**
  - Pure functions for:
    - Quota calculation (`evaluateMeetingQuota` — computes remaining included + top-up minutes, `80%` warning threshold, `100%` hard block, and voice-vs-video entitlement check).
    - Waiting-room state machine (`canTransitionGuestRequest`).
    - Busy-block availability resolution helper integrating with `packages/domain/src/availability.ts` (`"In a meeting"` status).

### 3.2 Wire Contracts (`packages/contracts`)
- **`packages/contracts/src/meetings.ts`:** TypeBox schemas for:
  - `MeetingProviderConfigDto` / `UpsertStreamByokBody` (write-only `apiSecret`, read returns `hasApiSecret` + `hasWebhookSecret` + `source: 'workspace' | 'instance_env' | 'cloud'`).
  - `MeetingDto`, `CreateMeetingBody`, `UpdateMeetingBody`, `MeetingJoinTokenDto` (`provider`, `apiKey`, `callType`, `callId`, `token`, `userId`, `expiresAt`, `capabilities`).
  - `PublicMeetingPreviewDto`, `GuestKnockBody`, `GuestKnockResponseDto`, `GuestStatusResponseDto`, `AdmitDenyGuestBody`.
  - `CalendarConnectionDto`, `CalendarConnectStartResponseDto`, `MeetingsQuotaDto`.
- **`packages/contracts/src/billing.ts`:** Extend `BillingSummaryResponse` and checkout schemas with `addonTier` (`'none' | 'voice' | 'video'`), `addonStatus`, `includedMinutes`, `usedMinutes`, `topupMinutesBalance`, and checkout kinds (`'addon_voice' | 'addon_video' | 'topup_minutes'`).

### 3.3 Environment Configuration (`packages/env/server/index.ts`)
Add validated zod env vars (and run `bun run genenv` / `check` for `.env.example` parity):
- **Stream credentials (`*_FILE` supported):**
  - `STREAM_API_KEY`, `STREAM_API_SECRET`, `STREAM_API_SECRET_FILE`
  - `STREAM_WEBHOOK_SECRET`, `STREAM_WEBHOOK_SECRET_FILE`
- **Cloud Add-On Pricing & Quotas (`HURIRO_MODE=cloud`):**
  - `BILLING_VOICE_ADDON_USD_CENTS` (e.g. default `500`), `BILLING_VOICE_INCLUDED_MINUTES` (e.g. default `2500`)
  - `BILLING_VIDEO_ADDON_USD_CENTS` (e.g. default `1500`), `BILLING_VIDEO_INCLUDED_MINUTES` (e.g. default `3000`)
  - `BILLING_TOPUP_PACK_USD_CENTS` (e.g. default `1000`), `BILLING_TOPUP_PACK_MINUTES` (e.g. default `2500`)
  - `MEETINGS_CLOUD_MAX_PARTICIPANTS` (default `25`)
  - `POLAR_VOICE_ADDON_PRODUCT_ID`, `POLAR_VIDEO_ADDON_PRODUCT_ID`, `POLAR_TOPUP_PRODUCT_ID`
  - `IREMBOPAY_VOICE_ADDON_PRODUCT_CODE`, `IREMBOPAY_VIDEO_ADDON_PRODUCT_CODE`, `IREMBOPAY_TOPUP_PRODUCT_CODE`
- **Calendar OAuth (`*_FILE` supported):**
  - `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_CLIENT_SECRET_FILE`
  - `MICROSOFT_CALENDAR_CLIENT_ID`, `MICROSOFT_CALENDAR_CLIENT_SECRET`, `MICROSOFT_CALENDAR_CLIENT_SECRET_FILE`

---

## 4. Server Implementation (`apps/server`)

### 4.1 GetStream Provider & BYOK Resolution
- **`stream-provider.ts`:** Implements `MeetingsMediaProvider` using `@stream-io/node-sdk` (or direct Stream Video REST + HMAC JWT signing if lighter/faster—verify license check first):
  - Ensures call types `huriro_voice` (audio only, video/screenshare grants disabled) and `huriro_video` (Dynascale enabled, 720p camera cap, 1080p screenshare cap) exist/are configured cleanly.
  - Upserts call (`ws_<workspaceId>_<meetingId>`) with `custom: { workspace_id, meeting_id, tier }` and `settings_override` enforcing Cloud participant limits (`25`) and resolution caps.
  - Mints short-lived (`15m`) Stream user/guest JWTs strictly scoped with `call_cids: ['<callType>:ws_<workspaceId>_<meetingId>']`.
- **`byok.ts`:**
  - In `HURIRO_MODE=cloud`: rejects BYOK endpoints (`403`), resolves Huriro's managed `STREAM_API_KEY` / `STREAM_API_SECRET`.
  - In `HURIRO_MODE=selfhost`: checks workspace `meeting_provider_configs` (decrypts via `api/crypto.ts`), falling back to instance env/`*_FILE` (`STREAM_API_KEY` / `STREAM_API_SECRET`). Returns `404` / `503` cleanly when unconfigured.

### 4.2 Huddles, Meetings & Waiting Room Flows
- **Channel & DM Huddles (`service.ts` + `chat` module):**
  - `POST /api/v1/chat/huddles` & `GET /api/v1/chat/channels/:id/huddle` & `POST /api/v1/chat/huddles/:id/join` & `POST /api/v1/chat/huddles/:id/end` delegate to `meetings/service.ts`.
  - Supports `tier: 'voice' | 'video'` (gated by workspace add-on in Cloud mode or BYOK availability in self-host).
  - Auto-ends huddle when the last participant leaves (via Stream webhook `call.session_ended` / client leave beacon + worker idle-room sweep).
- **Standalone & Scheduled Meetings (`service.ts`):**
  - `GET/POST /api/v1/meetings`, `GET/PATCH/DELETE /api/v1/meetings/:id`, `POST /api/v1/meetings/:id/join`, `POST /api/v1/meetings/:id/end`, `POST /api/v1/meetings/:id/controls` (mute all, kick participant, lock/unlock room).
  - Writes meeting rows + outbox event + audit log in **one transaction**; sends `.ics` email invitations (`ics.ts`) via `apps/server/src/email/` when external or member email invites are added.
- **External Guest Waiting Room (`waiting-room.ts`):**
  - `GET /api/v1/public/meetings/:code` — `withSystem` lookup on `meeting_public_codes`, returns only `{ title, scheduledStartAt, status, requiresPasscode, waitingRoomEnabled }` (`404` if missing/canceled/ended).
  - `POST /api/v1/public/meetings/:code/knock` — rate-limited, verifies optional passcode hash, inserts `meeting_guest_requests` (`status = 'waiting'`), returns `{ requestId, knockToken }` (never sets workspace cookies, never calls Stream). Emits realtime notification to meeting hosts.
  - `GET /api/v1/public/meetings/:code/knock/:requestId` (authenticated via `x-huriro-guest-token` matching `knock_token_hash`) & realtime subscription — polls/streams status; **only when `status === 'admitted'`** does the server mint and return the single-call Stream guest JWT.
  - `POST /api/v1/meetings/:id/waiting-room/:requestId/admit` and `.../deny` — host-only (`meetings.host`).
  - `GET/POST /api/v1/meetings/:id/chat` — isolated in-meeting chat accessible to workspace participants and admitted guests (authenticated via `knock_token_hash`), stored in `meeting_chat_messages`.

### 4.3 Cloud Billing Add-Ons, Webhooks & Metering
- **Billing (`apps/server/src/modules/billing/`):**
  - Extend `service.ts` & `provider.ts` (Polar + IremboPay) to create checkouts for `addon_voice`, `addon_video`, and `topup_minutes` (strictly web-only via `assertWebOnlyBillingClient`, requiring `billing_subscriptions.plan IN ('pro', 'enterprise')` and `status = 'active'`).
  - Webhook handlers in `billing/service.ts` activate/upgrade `billing_addon_subscriptions` or credit `topup_minutes_balance` atomically inside `withSystem` + idempotent `billing_webhook_events`.
- **Stream Metering Webhook (`apps/server/src/modules/meetings/webhooks.ts`):**
  - Endpoint: `POST /api/v1/webhooks/stream` (verifies `x-signature` HMAC-SHA256 using raw request body against `STREAM_WEBHOOK_SECRET` or workspace BYOK webhook secret).
  - Records `stream_webhook_events`, resolves `workspace_id` from `call_cid`, computes participant minutes from `call.session_participant_left` / `call.session_ended`, inserts into `meeting_usage_ledger`, increments `period_minutes_used` (consuming included pool first, then `topup_minutes_balance`), emits `80%` warning notification/email once per period, and sets `capped_100_pct_at` at `100%`.

### 4.4 Two-Way Google & Microsoft Calendar Sync
- **OAuth Connect Flow (`index.ts`, `calendar-google.ts`, `calendar-microsoft.ts`):**
  - `POST /api/v1/meetings/calendar/connect/:provider` (`google | microsoft`) returns PKCE/state OAuth URL; callback stores encrypted credentials in `calendar_connections` and queues initial sync.
  - All outbound HTTP calls route through `safeEgress` (`apps/server/src/api/egress.ts`) to uphold SSRF protection.
- **Sync Engine (`calendar-sync.ts`) & Availability Bridge:**
  - Outbound: meeting create/update/cancel outbox events push/patch/delete events in connected Google/Outlook calendars (attaching the `/meet/:code` join URL and `.ics` metadata), storing `external_event_id` & `external_etag` in `calendar_event_mappings`.
  - Inbound: worker incremental sync (`syncToken` / `deltaLink`) updates Huriro meeting times/RSVPs and refreshes `calendar_busy_blocks`.
  - Availability bridge: `packages/domain/src/availability.ts` & `apps/server/src/modules/availability/` read active `calendar_busy_blocks` alongside OOO/DND/working hours to surface `"In a meeting"` without exposing private external event titles to coworkers.

### 4.5 Background Workers, Realtime, CLI & MCP
- **`apps/server/src/worker/`:**
  - `huddle-sweep`: auto-ends idle active huddles/meetings when no participants remain (essential for webhook-less self-host BYOK).
  - `meeting-reminders`: dispatches 10-minute pre-meeting in-app + push/email reminders.
  - `calendar-sync-worker`: periodic delta sync for active `calendar_connections` + busy-block expiry cleanup.
- **`apps/server/src/realtime/`:**
  - Broadcast `{ t: 'huddle', channelId, huddleId, status }` to channel members.
  - Broadcast `{ t: 'waiting_room', meetingId, requestId, status }` to hosts and guest lobby channel.
- **`packages/agent-tools/` & `apps/server/src/cli/`:**
  - Register `meetings.list`, `meetings.get`, `meetings.schedule`, `meetings.update`, `meetings.cancel`, `meetings.calendar.status` (all enforcing `meetings.read` / `meetings.write`, with external guest invites gated behind `R2` approval). Regenerate OpenAPI & `huriro` CLI commands (`genapi`).

---

## 5. Web Client (`apps/platform`)

- **Bundle Budget Protection (`scripts/check-bundles.ts`):**
  - Install `@stream-io/video-react-sdk` in `apps/platform`.
  - Wrap all Stream SDK imports inside a dedicated lazy-loaded boundary (`apps/platform/src/components/meetings/stream-call-runtime.tsx`) loaded via `React.lazy` only when a user joins a call or opens `/meet/:code`.
  - Add a verification assertion in `scripts/check-bundles.ts` ensuring `@stream-io/video-react-sdk` never enters `__root__` or initial preloads (`<= 200 KB` gzip).
- **UI Components (`apps/platform/src/components/meetings/`):**
  - `meeting-stage.tsx`: Hybrid call canvas using Stream React hooks (`useCallStateHooks`, `useParticipants`) + `ParticipantView` tiles inside custom Huriro shadcn/Tailwind layout (grid, active speaker, pinned screen share, audio-only avatar ring mode).
  - `meeting-controls.tsx`: Mic, camera (disabled/hidden on `voice` tier), screen share, reactions, in-call chat panel, host controls (mute all, lock, end), leave/end.
  - `huddle-mini-bar.tsx`: Persistent floating mini-bar docked across workspace routes when in an active huddle/call.
  - `waiting-room-drawer.tsx`: Host badge + one-click Admit / Deny list for knocking guests.
  - `meetings-schedule-view.tsx`: Focused **Meetings & Schedule** page (upcoming/past meetings, "New instant / scheduled meeting" modal, RSVP status, Google/Outlook calendar connection status).
  - `apps/platform/src/routes/meet.$code.tsx`: Public guest route (`/meet/:code`) — clean pre-join device preview, display name + passcode knock form, waiting-room lobby screen, and live call stage once admitted.
- **Chat & Settings Wiring:**
  - Replace the toast-only stub in `apps/platform/src/components/chat/chat-workspace.tsx`, `chat-store.ts`, `message-embeds.tsx`, `sync-bootstrap.ts`, and `preview-workspace.ts` so clicking Start/Join Huddle connects directly to `huddle-mini-bar.tsx` / `meeting-stage.tsx` (offering Voice vs. Video huddle when entitled).
  - Workspace Settings:
    - Self-host (`mode === 'selfhost'`): **Video & Huddles (BYOK)** card for GetStream API Key, Secret, optional Webhook Secret, and connection test.
    - Cloud (`mode === 'cloud'`): **Huddles & Meetings Add-On** card inside Billing Settings showing Pro/Enterprise requirement, Voice vs. Video add-on upgrade buttons (Polar / IremboPay), live participant-minute usage meter, and prepaid minute top-up checkout.

---

## 6. Mobile Client (`apps/mobile`, Expo SDK 58)

- **Packages & Native Config:**
  - Install `@stream-io/video-react-native-sdk` and `@stream-io/react-native-webrtc` (plus required peer deps verified for RN 0.88 / Expo 58) and register the Stream Expo config plugin in `apps/mobile/app.config.*`.
  - Note: requires EAS development builds (`eas:dev-a` / `eas:dev-i`, `expo-dev-client` is already present in `apps/mobile/package.json`).
- **UI & Screens:**
  - `apps/mobile/components/meetings/`: Active call sheet (voice-first speaker rings + video grid + screen-share pinch-zoom viewer + speaker/Bluetooth audio route toggle + host waiting-room sheet), plus **persistent floating huddle mini-bar** positioned cleanly above the 4-tab bar.
  - `apps/mobile/app/meetings/index.tsx` & `apps/mobile/app/meetings/[id].tsx`: Upcoming/instant Meetings & Schedule view and active meeting screen.
  - `apps/mobile/app/chat/[channelId].tsx`: Wire header Huddle button & message huddle card to launch the Stream call sheet / mini-bar.
  - **Notifications:** Standard `expo-notifications` push alerts + live in-app join banners when a huddle starts or a meeting begins (no native CallKit / Android Telecom full-screen ringing in this phase).
  - **Billing Boundary (`ADR-0024`):** Mobile displays current add-on tier and remaining minute quota read-only and instructs workspace owners to manage add-ons or top-ups on the web app.

---

## 7. Verification & Acceptance Gates

Every gate below must pass after implementation:

1. **Database & RLS (`bun test packages/test-utils`):**
   - All 10 new tenant tables + 2 system tables classified in `packages/test-utils/src/rls.ts`.
   - Cross-tenant deny-path tests proving Workspace B cannot read/admit/join Workspace A's `meetings`, `meeting_guest_requests`, `meeting_usage_ledger`, `billing_addon_subscriptions`, or `calendar_connections`.
   - Public `/meet/:code` isolation tests proving guest knock tokens cannot access any workspace API, Chat channel, or unapproved Stream token.
2. **Billing, Quota & BYOK Tests (`apps/server`):**
   - Self-host mode: workspace encrypted BYOK round-trip (secret never returned in `GET`), `*_FILE` env fallback, webhook-less huddle start/join/sweep.
   - Cloud mode: BYOK rejected (`403`), Free plan blocked from purchasing add-ons, Voice add-on blocks video/screenshare grants (`huriro_voice`), `80%` warning + `100%` hard cap block, Polar + IremboPay webhook idempotency for add-ons & top-up packs, mobile billing endpoints returning `403 web_only_billing`.
   - Stream webhook HMAC verification (invalid signature `401`, duplicate event idempotent).
3. **Calendar Sync & Availability Tests (`apps/server` & `packages/domain`):**
   - Mocked Google Calendar & Microsoft Graph adapter tests covering OAuth token encryption, two-way meeting create/update/cancel, RSVP reconciliation, incremental delta cursor updates, and `user_availability` `"In a meeting"` projection without leaking external event titles.
4. **Client & Monorepo CI Gates:**
   - `bun run check:licenses` — verifies all new Stream/WebRTC dependencies pass the AGPL-compatible allowlist in `scripts/check-licenses.ts`.
   - `bun run check:bundles` — verifies `apps/platform` initial entry stays `<= 200 KB` gzip and Stream Video SDK is absent from `__root__` preloads.
   - `bun run check:shared-code` — verifies `>= 60%` shared TypeScript client LOC in `packages/*`.
   - `bun run verify` — full lint, typecheck, unit/integration tests, build, `gen:check`, dependency-cruiser boundaries, licenses, bundles, and shared-code checks all green.
