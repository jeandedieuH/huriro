# ADR-0039: GetStream Huddles, Video Meetings, Cloud Add-On Billing, BYOK & Two-Way Calendar Sync

- **Status:** Accepted (standalone Free+Pro add-on, Cloud BYOK removal, and Flutterwave replacement updated in [ADR-0040](./0040-cloud-payments-flutterwave-entitlements-ai-credits.md))
- **Date:** 2026-12-01
- **Supersedes:** LiveKit huddles decision in ADR-0034 (and planned ADR-0029)
- **Plan refs:** [huddles-meetings-stream-plan.md](../plan/huddles-meetings-stream-plan.md), [ADR-0022](./0022-ai-gateway-byok.md), [ADR-0024](./0024-mobile-and-cloud-billing-boundary.md), [ADR-0034](./0034-comms-parity-chat-v2-mail-v2.md), [ADR-0035](./0035-shared-user-availability-and-presence.md)

## Context

`ADR-0034` left LiveKit huddles behind a backend token-signing stub in `apps/server/src/modules/chat/advanced-chat-service.ts` with no WebRTC client SDK shipped in `apps/platform` or `apps/mobile`. Moving from a stub to a full real-time communications surface — covering **channel/DM huddles**, **standalone and scheduled meetings**, **external unauthenticated guest links with waiting rooms**, and **two-way Google Calendar / Microsoft Outlook sync** — exposed five forces against keeping LiveKit:

1. **Cross-platform client & operational complexity.** LiveKit requires Huriro to build and maintain custom call UI, state plumbing, and mobile audio routing across React 19 and Expo SDK 58 (`react-native` 0.88), plus run and operate an SFU + TURN/UDP cluster on self-hosted deployments (`R28` in `docs/plan/advaced-features-plan.md`). GetStream Video ships batteries-included React and React Native/Expo SDKs, Dynascale adaptive bitrate/resolution scaling, and global edge TURN/SFU routing.
2. **Self-hoster economics.** GetStream includes `$100/month` in free Video/Audio credits (~333k audio participant-minutes or ~66k 720p video minutes/month) with zero extra Docker containers, UDP firewall configuration, or TURN infrastructure.
3. **Huriro Cloud unit economics (`ADR-0024`).** Huriro Cloud is priced at a flat `$10.00 USD / workspace / month` (or RWF equivalent via IremboPay). Bundling metered video participant-minutes (`~$0.30/1k` audio, `~$1.50/1k` 720p, `~$3.00/1k` 1080p) inside the base `$10` subscription would destroy unit margins on active teams.
4. **Polar vs. IremboPay billing asymmetry.** Polar supports recurring add-ons and metered billing in USD, whereas IremboPay (Rwanda RWF, MTN Mobile Money, Airtel Money) is invoice/prepaid-oriented. Uncapped post-paid overage cannot be collected reliably across both payment rails.
5. **Product scope expansion.** Beyond drop-in Slack-style channel huddles, Huriro needs standalone instant/scheduled meetings, unauthenticated guest access (`/meet/:code`) with host-admitted waiting rooms, and two-way calendar sync wired into shared user availability (`ADR-0035`).

## Decision

1. **Provider-neutral adapter seam with a GetStream-only implementation.**
   - Introduce a dedicated `apps/server/src/modules/meetings/` module exposing a provider-neutral `MeetingsMediaProvider` interface backed by `GetStreamVideoProvider`.
   - Remove the dead LiveKit HMAC signing stub from `apps/server/src/modules/chat/advanced-chat-service.ts` and transition `chat_huddle_sessions` to the unified `meetings` domain model via expand → migrate → contract.
   - Keep database columns, API contracts, and client DTOs provider-neutral (`media_provider`, `external_call_cid`, `join_url`, `token`) so an alternate SFU remains pluggable later without breaking schemas or clients.

2. **Cryptographic Cloud multi-tenancy on a single GetStream App.**
   - Huriro Cloud runs a single managed GetStream App (`STREAM_API_KEY` / `STREAM_API_SECRET_FILE`).
   - Every call ID is workspace-namespaced (`<workspaceUuidHex><meetingUuidHex>` — see Erratum below) with `custom.workspace_id` stamped server-side.
   - Short-lived GetStream JWTs are minted exclusively by `apps/server` after RBAC/ACL or waiting-room checks and are strictly scoped via `call_cids` so a token can never access another workspace or call.

3. **Self-hosted BYOK (`HURIRO_MODE=selfhost` only).**
   - When `HURIRO_MODE=selfhost`, workspace admins (`meetings.manage`) configure GetStream credentials in Workspace Settings (`meeting_provider_configs`). Secrets are envelope-encrypted at rest (`api/crypto.ts`, AAD-bound to `meeting-provider:<workspaceId>:<id>`) and write-only on the API (`hasApiSecret: boolean` on read, matching `ADR-0022`).
   - An optional instance-level env/`*_FILE` fallback (`STREAM_API_KEY`, `STREAM_API_SECRET` / `STREAM_API_SECRET_FILE`) supports single-org Docker Compose setups without UI configuration.
   - Inbound GetStream webhooks are **optional** on self-host (calling works out of the box with just API key + secret; participant departure updates and a server empty-room sweep close idle sessions) and **mandatory** on Cloud.

4. **Cloud paid add-ons & symmetrical cost guardrails (`HURIRO_MODE=cloud` only).**
   - BYOK is disabled in Cloud mode (`403` / hidden); Cloud workspaces always use Huriro's managed GetStream account.
   - **Plan eligibility:** Workspaces must hold an active **Pro** or **Enterprise** subscription (`billing_subscriptions`) before purchasing calling add-ons. Checkout remains strictly web-only (`403 web_only_billing` on mobile clients per `ADR-0024`).
   - **Two tiered add-ons (separate from the `$10` base plan, env-configurable prices & quotas):**
     - **Voice Huddles (`voice`):** Audio-only channel/DM huddles and audio meetings, with an included monthly audio participant-minute pool.
     - **Meetings & Video (`video`):** Includes Voice Huddles plus camera video, screen sharing, standalone/scheduled meetings, external guest links, and waiting rooms, with an included monthly video-equivalent participant-minute pool.
   - **Quota enforcement & prepaid top-ups:** Authoritative GetStream webhooks (`call.session_participant_left`, `call.session_ended`) append `meeting_usage_ledger` rows and atomically update period usage counters. Workspaces receive warnings at `80%` and hit a hard cap at `100%` (blocking new starts/joins while letting active calls finish). One-time prepaid minute top-up packs are sold symmetrically via both **Polar (USD)** and **IremboPay (RWF / MTN MoMo / Airtel Money)**.

5. **Server-enforced media quality & tier grants.**
   - Two GetStream call types enforce tier capabilities server-side so clients cannot escalate privileges:
     - `huriro_voice`: disables video publishing and screen sharing at the call-type/grant level.
     - `huriro_video`: enables GetStream **Dynascale**, caps camera video at **720p**, caps screen sharing at **1080p**, and applies an env-configurable max participant limit on Cloud (default `25`, unrestricted on self-host BYOK).

6. **Huriro-gated external guest waiting room (`/meet/:code`).**
   - Public meeting links resolve only a minimal lookup record (`meeting_public_codes`) via `withSystem` — never exposing workspace member lists, channels, or session cookies.
   - Unauthenticated external guests submit a display name (and optional meeting passcode) to create a `meeting_guest_requests` row and wait over an isolated guest realtime channel scoped to their single-use knock secret.
   - Host approval is **on by default**. While waiting, guests receive **no GetStream token** and consume **zero GetStream participant-minutes**. Only upon host admission does Huriro mint a short-lived, single-call GetStream guest JWT.
   - In-meeting chat for external meetings is stored on the meeting session and remains strictly isolated from workspace Chat channels.

7. **Two-way Google Calendar & Microsoft Graph OAuth sync.**
   - Calendar adapters mirror `apps/server/src/modules/mail/providers.ts`: Huriro tables (`calendar_connections`, `calendar_event_mappings`, `calendar_busy_blocks`) are canonical; OAuth refresh/access tokens are envelope-encrypted at rest; sync runs incrementally using provider sync/delta tokens with SSRF-safe egress.
   - Huriro scheduled meetings push create/update/cancel changes to connected Google/Outlook calendars and reconcile external time/RSVP updates back.
   - External calendar busy intervals project into Huriro's shared availability engine (`ADR-0035`) as `"In a meeting"` status without building a full general-purpose calendar clone; Huriro surfaces a focused **Meetings & Schedule** view.

8. **Live calls first (deferring recording & transcription).**
   - This milestone delivers live audio, video, screen share, waiting rooms, host controls (mute, remove, lock room, admit/deny), in-call chat, and reactions. Cloud recording and live call transcription are explicitly deferred to a follow-up phase.

9. **Client architecture (`apps/platform` & `apps/mobile`).**
   - **Web (`apps/platform`):** `@stream-io/video-react-sdk` lives in a strictly lazy-loaded dynamic chunk so `scripts/check-bundles.ts` (`<= 200 KB` gzip initial shell) stays green. The UI uses a hybrid approach: custom Huriro shadcn/Tailwind controls, floating huddle mini-bar, waiting-room drawer, and `/meet/:code` guest lobby wrapped around GetStream React hooks and `ParticipantView` video primitives (preserving design tokens, dark/light themes, RTL, and Lingui i18n).
   - **Mobile (`apps/mobile`, Expo SDK 58):** Integrates `@stream-io/video-react-native-sdk` + `@stream-io/react-native-webrtc` via EAS development builds (`expo-dev-client`), delivering voice, video, screen-share viewing, and a persistent floating mini-bar above the tab bar. Incoming calls use standard Expo push notifications and live in-app join banners; native OS CallKit / Android Telecom full-screen ringing is deferred to a follow-up.

10. **API, CLI & MCP parity.**
    - Meeting lifecycle endpoints (list, schedule, update, cancel, inspect, calendar connection status) are exposed via REST, `huriro` CLI, and `@huriro/agent-tools` MCP tools through the same RBAC/ACL checks.
    - Agent tokens cannot mint WebRTC media tokens (`R3` / refused for `/join`), and inviting external guests via an agent token requires `R2` human approval (`packages/domain/src/agent-scopes.ts`).

## Consequences

- **Self-hosted simplicity:** Self-hosters enable huddles and full video meetings simply by entering GetStream credentials in Workspace Settings (or `*_FILE` env vars) with zero extra Docker services.
- **No air-gapped media path:** Because GetStream's edge infrastructure carries WebRTC media, completely offline/air-gapped self-hosted deployments cannot run live huddles until a future self-hosted SFU adapter is implemented behind `MeetingsMediaProvider`.
- **Protected Cloud unit economics:** Tiered add-ons, Pro/Enterprise gating, 720p Dynascale caps, Huriro-gated waiting rooms, and hard minute caps with prepaid top-ups ensure Cloud calling cannot generate unrecovered GetStream COGS across Polar or IremboPay.
- **License & bundle discipline:** Adding GetStream packages requires passing `scripts/check-licenses.ts` and `scripts/check-bundles.ts`, plus preserving `>= 60%` shared client code (`scripts/check-shared-code.ts`) across web and mobile.

## Alternatives Rejected

- **LiveKit OSS sidecar + LiveKit Cloud:** Rejected because LiveKit requires operating SFU/TURN infrastructure for self-hosters (`R28`) and building bespoke call UI and mobile audio-routing plumbing across React 19 and Expo SDK 58.
- **Bundling voice/video into the flat `$10/month` Cloud plan:** Rejected because participant-minute COGS scale linearly with usage and would invert unit margins on active workspaces.
- **Stream-native waiting rooms for external guests:** Rejected because unauthenticated guests waiting in a Stream lobby consume Stream connections/minutes before admission and leak call topology earlier than necessary.
- **Post-paid overage billing only:** Rejected because IremboPay (Mobile Money) is invoice/prepaid-based and cannot auto-charge overages at month-end.

## Errata

- **2026-12-16 — Call-ID format corrected for Stream's 64-character limit.** The
  originally specified `ws_<workspaceId>_<meetingId>` shape is 68 characters
  (`ws_` + 32 hex + `_` + 32 hex), but GetStream caps call IDs at 64 characters,
  so every get-or-create-call request was rejected upstream with HTTP 400 before
  provisioning. The implemented format is the two UUID hex strings concatenated
  directly without separators (32 + 32 = exactly 64 chars): the first 32 chars
  remain the workspace UUID and the last 32 the meeting UUID, so webhook payload
  attribution and deterministic rebuilding are unchanged. Migration
  `0053_stream_call_id_length.sql` rewrites the deterministic stored
  `meetings.external_call_cid` values; no active upstream call is orphaned
  because the legacy shape could never have been created in GetStream.
  Upstream non-2xx error bodies (Stream `code`/`message`/`unrecoverable`) are
  now captured in sanitized server-side warn logs, and 4xx/`unrecoverable`
  provisioning failures surface to clients as non-retryable (`ext.retryable:
  false`) problem+json responses so callers stop retrying configuration
  failures that can never succeed.
- **2026-12-20 — Automatic on-demand call-type provisioning and built-in role mapping.**
  GetStream apps do not ship with `huriro_voice` or `huriro_video` call types
  pre-created, so fresh Cloud or self-host BYOK apps rejected
  `POST /video/call/<type>/<id>` with HTTP 404 (`code: 16`,
  `call type does not exist`). `GetStreamVideoProvider.ensureCall` now detects
  that error, creates the missing call type once via
  `POST /api/v2/video/calltypes` (with in-flight deduplication and idempotent
  handling of HTTP 409 / `"already exists"` responses), enforces tier media
  settings (`huriro_voice`: audio-only; `huriro_video`: 720p camera + 1080p
  screen share), denies the default `user` role (`user: []`), and retries call
  creation once. `mintToken` now maps Huriro roles to GetStream built-in call
  roles (`host` → `host`, `cohost` → `moderator`, `participant`/`guest` →
  `call_member`) so scoped JWTs work cleanly with restricted `user` grants
  without requiring custom dashboard roles.
