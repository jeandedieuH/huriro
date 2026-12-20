# Huriro Desktop App v2 Plan

**Status:** Implemented (V2-P1 through V2-P6; V2-P6 spike concluded with No-Go in [ADR-0045](../adr/0045-companion-launcher-spike.md)) — Ready for Manual OS QA Sign-Off  
**Scope:** macOS (`arm64` + `x64`), Windows (`x64` + `arm64`), Linux (`x64` + `arm64`) — connects to both **Huriro Cloud** (`https://app.huriro.xyz`) and **Self-Hosted** Huriro instances  
**Baseline:** [desktop-app-plan.md](./desktop-app-plan.md) (v1 Phases 0–5 implemented; awaiting manual OS QA sign-off in [desktop-qa-checklist.md](./desktop-qa-checklist.md)), [ADR-0044](../adr/0044-electron-desktop-shell.md)  
**License:** `AGPL-3.0-only` (consistent with `apps/server` and `apps/*`)

> **Out of Scope / Deferred to v2.1:** OS package-manager and store distribution channels (Homebrew Cask, Winget, Flathub/Flatpak) and expanded signing/notarization automation beyond v1's existing `.github/workflows/desktop-release.yml`.

---

## 1. v1 Baseline vs. v2 Leap (Starting Point)

Huriro Desktop v1 (`apps/desktop`) ships the hardened hosted-origin Electron `45.7.0` shell across all five planned phases, with Electron-free `*-policy.ts` modules, isolated `persist:server-<sha256_16>` partitions, TypeBox-validated IPC, and automated E2E/security audit scripts. v2 transforms that solid single-view shell into a best-in-class daily-driver workspace instrument.

| Area | Shipped v1 Baseline | Present Limitation | What v2 Unlocks |
| :--- | :--- | :--- | :--- |
| **Window & View Host** | [`windows.ts`](../../apps/desktop/src/main/windows.ts) hosts one active `WebContentsView` per window; [`geometry.ts`](../../apps/desktop/src/main/geometry.ts) persists bounds | No native tabs, no split view, no tab session restore, no idle discarding | Native **Tab Strip** (`Mod+T`, `Mod+W`, `Mod+Shift+T`, `Mod+1..9`), side-by-side **Split View**, tear-off/merge, and `hibernation-policy.ts` |
| **Multi-Server Switching** | [`servers.ts`](../../apps/desktop/src/main/servers.ts) (`servers.json`, max 20 profiles) + Server Picker modal | Only the active server view is visible; tray/dock badge reflects only the foreground server | **Warm Multi-Server Rail** (`Cmd/Ctrl+Shift+1..9`) with `< 50 ms` switches and cross-server aggregated unread badges (`BADGE_CAP = 99`) |
| **Meetings & Presence** | [`screen-share.ts`](../../apps/desktop/src/main/screen-share.ts), [`power.ts`](../../apps/desktop/src/main/power.ts), `setCallActive`, `system-resume` | Switching tabs/apps hides active call controls; no global mute; no OS idle availability sync | Floating **PiP mini-call bar**, call-scoped **Global Mute / Push-to-Talk**, and OS idle-time Away/Active sync ([ADR-0035](../adr/0035-shared-user-availability-and-presence.md)) |
| **OS Productivity** | [`tray.ts`](../../apps/desktop/src/main/tray.ts), [`notifications.ts`](../../apps/desktop/src/main/notifications.ts), [`shortcuts.ts`](../../apps/desktop/src/main/shortcuts.ts), [`preferences.ts`](../../apps/desktop/src/main/preferences.ts) | Notifications are click-to-route only; Quick Capture needs an online/active window; no local Settings UI or diagnostics bundle | **Inline Quick Reply** & one-click R2/waiting-room actions, **encrypted offline Quick Capture queue** + file drop, **Desktop Settings** window, and **redacted Diagnostics Export** |
| **Enterprise & Fleet** | OS trust store TLS + 6 Electron Fuses + [`updater.ts`](../../apps/desktop/src/main/updater.ts) | No MDM policy overrides, no per-server custom CA / mTLS picker, no proxy UI, no app lock, no local crash dumps | Read-only **MDM policy loader**, additive **custom CA + mTLS picker**, **corporate proxy config**, optional **Touch ID / Windows Hello app lock**, and local-only crash minidumps |
| **Companion Launcher** | Not started | Full Chromium process runs even for quick capture or agent triage | Decoupled **optional spike** (V2-P6) evaluating a ~10–20 MB standalone menubar sidekick against Electron's hibernated tray mode |

### Non-Negotiable v2 Invariants

1. **Hosted-origin thin shell:** Keep `apps/desktop` strictly a thin shell over each server's hosted `apps/platform` origin — never fork product UI inside `apps/desktop`.
2. **Tiny sandboxed preload:** Keep [`packages/contracts/src/desktop-ipc.ts`](../../packages/contracts/src/desktop-ipc.ts) schema-free so `dist/preload/index.cjs` stays `<= 15 KB` gzipped (`scripts/check-bundles.ts`).
3. **Electron-free policy modules:** Put all state machines, validation, hibernation, redaction, and MDM precedence logic in pure `apps/desktop/src/main/*-policy.ts` files unit-tested via `bun test src`.
4. **Zero app-to-app coupling:** All cross-boundary contracts live in `@huriro/contracts/desktop` and `@huriro/contracts/desktop-ipc`; `apps/platform` integrates only through `src/lib/desktop-bridge.ts` (no-op on web/PWA).
5. **Budgets & supply-chain posture:** Preserve §18.2 targets (`<= 1.5 s` cold start, `<= 1.4×` equivalent Chromium tab idle RAM — enforced via hibernation), keep all 6 Electron Fuses enabled, maintain zero telemetry on self-host (§2.5), and pass `scripts/check-licenses.ts` for any new dependency.

---

## 2. Pillar 1 — Native Multi-Tab Chrome & Warm Multi-Server Rail

### 2.1 Native Tab Strip (`Mod+T`, `Mod+W`, `Mod+Shift+T`, `Mod+1..9`)

Fulfills [17-ui-ux-system.md](./17-ui-ux-system.md) §17.3 ("tabs are a first-class concept (`Mod+T`), restoring with history and scroll position").

- **Host architecture:** Refactor `DesktopWindowManager` ([`windows.ts`](../../apps/desktop/src/main/windows.ts)) from a single hosted `WebContentsView` per `BrowserWindow` to a **tabbed `WebContentsView` host** positioned below a compact local chrome surface (`apps/desktop/src/renderer/components/tab-bar/` and `server-rail/`).
- **Tab capabilities:**
  - `Mod+T` opens a new tab on the active server; `Mod+W` closes the active tab; `Mod+Shift+T` reopens the most recently closed tab (bounded stack, default 20 entries); `Mod+1..9` jumps by index.
  - Drag-to-reorder tabs, pin/unpin tabs, middle-click or `Mod+Click` links to open in a background tab, tear-off a tab into a new `BrowserWindow`, and merge a window back into a tab strip.
  - Per-tab back/forward history preserved while warm.
- **Side-by-side Split View:** Pair two tabs from the same or different registered servers into a dual-pane horizontal layout (`splitGroupId`) with a draggable divider so users can compare docs, tasks, boards, or mail without tiling OS windows.
- **Session Restore (`userData/tabs-state.json`):** Atomically persisted (`id`, `serverId`, `path`, `title`, `pinned`, `splitGroupId?`, `lastActiveAt`). Restores open tabs on relaunch while filtering out transient auth-callback routes (`/auth/callback`, `/reset-password`) and validating every path against the server's trusted origin.

### 2.2 Warm Multi-Server Rail & Cross-Server Unread Badges (`Cmd/Ctrl+Shift+1..9`)

- **Server rail UI:** A narrow persistent left rail (`apps/desktop/src/renderer/components/server-rail/`) automatically hidden when only one server profile exists (toggleable in Desktop Settings). Displays Huriro Cloud plus registered self-hosted instances, connection health dots, and per-server unread counts.
- **Instant switching:** Active and recently visited server partitions remain warm in memory for `< 50 ms` switching (`Cmd/Ctrl+Shift+1..9` or clicking the rail).
- **Cross-server unread aggregation:** Each warm server reports its own unread count over IPC (`serverId` derived from the verified `event.senderFrame` origin — never trusted blindly from the payload). [`tray.ts`](../../apps/desktop/src/main/tray.ts) and the OS dock/taskbar badge display the aggregated sum across all servers, capped at `BADGE_CAP = 99`.

### 2.3 Idle Tab & Background Server Hibernation (`hibernation-policy.ts`)

Without lifecycle management, a multi-tab + multi-server shell would quickly blow past the §18.2 `1.4×` RAM budget. A pure Electron-free controller (`apps/desktop/src/main/hibernation-policy.ts`) enforces strict memory bounds:

- **Defaults:** Hibernate idle background tabs after `30 min` and inactive background server views after `60 min`; cap simultaneously warm views (default `<= 6`, user-configurable).
- **Hard hibernation exemptions** (never discarded):
  - `isCallActive === true` or active screen sharing.
  - Unsaved / dirty editor or form state reported via `setDirtyState(tabId, boolean)`.
  - Active file upload or download tied to the view.
  - Currently visible tab(s), including both panes of an active Split View.
  - Pinned tabs (configurable; exempt by default).
- **Transparent resume:** Discarded views preserve their URL, scroll metadata, and tab state in memory/disk; clicking a hibernated tab recreates its `WebContentsView` and restores immediately from the partition cache + `@huriro/sync-client` local replica.

### 2.4 Window Composition Architecture

```mermaid
flowchart TD
    subgraph Window["BrowserWindow (per OS window)"]
        chrome["Local Chrome View (Titlebar + Server Rail + Tab Strip)"]
        primary["Active WebContentsView (Tab A)"]
        split["Optional Split WebContentsView (Tab B)"]
        lock["Optional App Lock Overlay"]
    end

    subgraph Main["Main Process Controllers"]
        tabs["Tab Manager (tabs-policy.ts + tabs-state.json)"]
        hib["Hibernation Controller (hibernation-policy.ts)"]
        badges["Cross-Server Badge Aggregator (tray.ts)"]
        pip["Floating PiP Call Window (pip-policy.ts)"]
        mdm["Enterprise Policy Loader (enterprise-policy.ts)"]
    end

    subgraph Partitions["Isolated Server Partitions"]
        p1["persist:server-cloud (Huriro Cloud)"]
        p2["persist:server-org1 (Self-Hosted A)"]
        p3["persist:server-org2 (Self-Hosted B)"]
    end

    tabs --> primary
    tabs --> split
    tabs --> hib
    hib -->|"Exempt: active call, dirty, download, pinned"| primary
    chrome <-->|"Restricted local preload IPC"| tabs
    primary --> p1
    split --> p2
    p1 --> badges
    p2 --> badges
    p3 --> badges
    primary -.->|"isCallActive = true on blur/tab switch"| pip
    mdm -->|"Highest precedence overrides"| tabs
    lock -->|"Hides hosted views when locked"| Window
```

---

## 3. Pillar 2 — Meetings & Presence Upgrades (ADR-0039 + ADR-0035)

### 3.1 Floating Picture-in-Picture (PiP) Mini-Call & Huddle Bar

- **Behavior:** When `isCallActive === true` and the user minimizes/defocuses the call window or switches to another tab/server, a dedicated frameless, always-on-top floating window (`setAlwaysOnTop(true, 'floating')`, visible across macOS Spaces and Windows Virtual Desktops) appears automatically (toggleable in preferences).
- **Compact modes:**
  - **Audio huddle mode (`~320×84px`):** Active speaker avatar/name, live indicator dot, duration timer, and quick controls.
  - **Video PiP mode (`~360×220px`):** Active speaker / shared-screen preview thumbnail frame + overlay controls on hover.
- **Controls synced via typed IPC:** **Mute/Unmute Mic**, **Camera On/Off**, **Stop Screen Share**, **Return to Call** (focuses the owning server tab), and **Leave Call**.
- **Single-source-of-truth:** `apps/platform`'s GetStream runtime remains authoritative for media state; the PiP window only renders pushed snapshots (`call-pip-state`) and emits action intents back to the owning `WebContentsView`.

### 3.2 Global Mute / Push-to-Talk Shortcut

- **Default:** `DEFAULT_GLOBAL_MUTE_SHORTCUT = 'CommandOrControl+Shift+M'`, remappable and disableable in Desktop Settings (WCAG 2.1.4).
- **Call-scoped registration:** Registered via `globalShortcut` **only while `isCallActive === true`** and immediately unregistered when the call ends — preventing any conflict with other apps outside meetings.
- **Modes:** Supports **Toggle Mute** (default) and optional **Push-to-Talk** mode in Desktop Settings, with an optional subtle local audio cue on state change.

### 3.3 OS Idle-Time Availability Sync (ADR-0035)

- **Signal source:** Main process polls `powerMonitor.getSystemIdleTime()` / `powerMonitor.getSystemIdleState(thresholdSeconds)` (configurable threshold, default `5 min`) alongside `lock-screen` / `unlock-screen` events.
- **Privacy boundary:** Emits only a coarse enum (`'active' | 'idle' | 'locked'`) over `idle-state-changed` — **never** window titles, active app names, or keystroke/pointer details. Opt-in/toggleable in Desktop Settings.
- **Platform integration:** `apps/platform` feeds the signal into Huriro's shared availability engine ([ADR-0035](../adr/0035-shared-user-availability-and-presence.md)) so Away/Active status stays accurate even when the desktop window is minimized or in the background.

---

## 4. Pillar 3 — Deep OS Productivity

### 4.1 Actionable Native Notifications (Quick Reply & One-Click Approvals)

- **Inline Quick Reply:**
  - macOS (`hasReply: true`, `replyPlaceholder`) and Windows toast text input let users reply directly to Chat DMs or channel mentions from the OS notification banner.
  - Main process routes the reply (`{ notificationId, serverId, targetPath, replyText }`) exclusively to the originating server's partition (queueing safely if the view is hibernated or offline).
- **One-Click Action Buttons:**
  - **R2 AI Agent Approvals** (§13.5): *Approve*, *Deny*, *Review*. Destructive R2 actions can optionally require focusing the main window or biometric confirmation before dispatching.
  - **Meeting Waiting Room Knocks** (ADR-0039): *Admit*, *Deny*, *Open*.
- **Graceful fallback:** On Linux notification daemons or environments without inline reply support, notifications degrade cleanly to click-to-open action buttons (or click-to-focus).

### 4.2 Offline Quick Capture Queue & File Drop

- **Always-available capture:** Upgrades v1's Global Quick Capture (`Cmd/Ctrl+Shift+Space`) so users can capture tasks, notes, or drafts even when the target server is offline, hibernated, or the main window is closed.
- **Encrypted local queue (`capture-queue.ts`):** Persists drafts atomically in `userData/quick-capture-queue.json`. Draft title/body payloads are encrypted at rest with Electron `safeStorage` and strictly bound to their target `serverId`.
- **Automatic flush:** As soon as the target server's hosted view comes online and finishes bridge handshake, main drains pending items into `apps/platform`'s `@huriro/sync-client` outbox. The Quick Capture footer and tray menu tooltip show the pending draft count until acknowledged.
- **File drop staging:** Dropping local files onto the Quick Capture window (or onto the macOS Dock / tray icon) stages file metadata/handles for attachment to the captured task or doc (strictly validated; never reads arbitrary paths requested by hosted JS).

### 4.3 Desktop Settings & Redacted Diagnostics Export

- **Dedicated local Settings window (`apps/desktop/src/renderer/components/settings/`):**
  - **Shortcuts:** Interactive remapper with live OS conflict detection for Quick Capture, Global Call Mute, App Lock, and Server Switch.
  - **Window & Tray:** Close-to-tray, Launch at Login, tab strip & server rail visibility, hibernation timeouts, max warm views, OS idle availability sync toggle.
  - **System & Updates:** Spellcheck languages, hardware acceleration toggle (requires restart; helps buggy Linux/Windows GPU drivers), update channel (`stable` / `beta`).
  - **Storage & Partitions:** Per-server disk usage breakdown (`persist:server-<id>`), one-click *Clear Cache* (keeps login/replica), and *Reset Partition* (clears session + local replica with confirmation).
- **One-Click Redacted Diagnostics Export (`diagnostics-redactor.ts`):**
  - Generates a user-initiated local `.zip` archive containing app/Electron/OS versions, Electron Fuse verification state, redacted `servers.json` entries (scheme + host label only), bounded main-process ring-buffer logs, and optional local crash minidumps.
  - Pure regex/AST scrubber strictly strips `cookie`, `set-cookie`, `authorization`, bearer/JWT tokens, query parameters, passwords, and email addresses. **Zero automatic upload** (§2.5).

---

## 5. Pillar 4 — Enterprise & Self-Host Fleet

### 5.1 Enterprise Managed Policy / MDM Overrides (`enterprise-policy.ts`)

Read-only OS policy layer loaded at startup with highest precedence over `preferences.json` and `servers.json`. Any policy-controlled setting displays a lock badge in Desktop Settings and rejects mutation IPC calls.

| OS | Managed Policy Source |
| :--- | :--- |
| **macOS** | `/Library/Managed Preferences/xyz.huriro.desktop.plist` (or MDM profile) |
| **Windows** | Registry `HKLM\Software\Policies\Huriro\Desktop` |
| **Linux** | `/etc/huriro/desktop-policy.json` |

Supported TypeBox-validated policy keys:

- `managedServers[]` — pre-seeded, non-removable server profiles (optional custom display label + pinned CA fingerprint).
- `disableCloudServer` — hides/blocks Huriro Cloud for air-gapped or self-host-only organizations.
- `allowUserAddedServers` — toggles whether end users can add arbitrary self-hosted origins.
- `lockedUpdateChannel` (`'stable' | 'beta'`) and `disableAutoUpdate` (for IT-managed package rollouts).
- `proxyMode` (`'system' | 'direct' | 'fixed' | 'pac'`), `proxyRules`, `proxyPacUrl`.
- `enforceAppLockMinutes` — mandates OS biometric/credential lock timeout.

### 5.2 Custom CA & Mutual TLS (mTLS) Client Certificates (`tls-policy.ts`)

- **Additive Custom CA pinning:** Allows pinning a PEM CA bundle per self-hosted server profile (`customCaPath` + SHA-256 fingerprint verified at load and stored in `servers.json`) via Electron's `session.setCertificateVerifyProc`. Verification is strictly **additive** to the OS trust store — it **never** disables TLS checks or calls `ignore-certificate-errors`.
- **mTLS client certificates:** Handles `app.on('select-client-certificate')` with a clean local certificate picker modal (`apps/desktop/src/renderer/components/cert-picker/`). Users can optionally remember the selected certificate thumbprint per server origin.

### 5.3 Corporate Proxy Configuration

- Supports `system` (default), `direct`, explicit HTTP/HTTPS/SOCKS5 `proxyRules`, and `proxyPacUrl` via `session.setProxy(...)` (configurable per app in Desktop Settings or locked by MDM policy).
- Handles `login` events for authenticated corporate proxies with credentials stored encrypted via Electron `safeStorage` (never written in plaintext).

### 5.4 Optional Biometric / OS App Lock (`app-lock-policy.ts`)

- Opt-in (or MDM-enforced) lock after idle timeout (`1 / 5 / 15 / 30 min`) or manual lock shortcut (`Cmd/Ctrl+Shift+L`).
- Unlocks via macOS Touch ID (`systemPreferences.promptTouchID`), Windows Hello, or OS credential prompt (graceful password/passphrase fallback on Linux desktops without biometric providers).
- While locked: hides/blurs all hosted `WebContentsView`s behind a local lock overlay, pauses Quick Capture submission flush, and redacts native notification body previews.

### 5.5 Local-Only Crash Minidumps

- Configures `crashReporter.start({ uploadToServer: false })` so native renderer/GPU crashes write minidumps strictly inside `userData` for optional attachment to a user-initiated Diagnostics Export.

---

## 6. Pillar 5 — Optional Ultra-Light Companion Launcher (Decoupled Track)

- **Purpose:** An optional standalone `~10–20 MB` idle RAM menubar/tray **Quick Capture, Search & Agent Approval** sidekick for users who want instant `Cmd/Ctrl+Shift+Space` triage without keeping a full Chromium process running.
- **Strict isolation:** Completely decoupled from `apps/desktop` — zero shared UI code, separate release artifact, and never blocks Huriro Desktop v2 GA.
- **API posture:** Communicates exclusively with Huriro's documented **REST / OpenAPI 3.1** endpoints using device-flow auth or scoped PATs stored in the OS Keychain (matching `packages/cli`, [ADR-0021](../adr/0021-cli-and-agent-api-keys.md)). Zero webview, zero Yjs, zero WebRTC.
- **Runtime evaluation candidates** (decided in a short spike ADR before writing production code):
  1. **`anomalyco/rune`** (MIT, GPU-rendered Rust, ~10–22 MB RAM) — fits this narrow non-editor scope well once API stability meets Huriro's adoption gate (§6.5).
  2. **Native OS menu bar/tray utility** (SwiftUI `MenuBarExtra` / WinUI).
  3. **Electron-only Quick Capture** (skip building a second binary if v2's idle hibernation already satisfies user RAM expectations).
- **Go/No-Go gate:** Proceed beyond the spike only if real user feedback after v2 GA demonstrates strong demand for a sub-25 MB standalone launcher beyond Electron's hibernated tray mode.
- **Spike outcome (V2-P6):** Completed with a decoupled headless prototype in [`spikes/companion-launcher/`](../../spikes/companion-launcher/) and evaluated in [ADR-0045](../adr/0045-companion-launcher-spike.md). **Decision: No-Go for v2 GA** (re-open only if post-GA demand, human-scoped bearer approval auth, and cross-OS framework/maintenance gates are met).

---

## 7. Shared Contract & Architecture Additions

### 7.1 Contracts (`packages/contracts/src/desktop.ts` & `desktop-ipc.ts`)

- **New channel/event keys** (schema-free constants in `desktop-ipc.ts` to keep preload tiny):
  - Tabs & split view: `tabCreate`, `tabClose`, `tabActivate`, `tabReorder`, `tabTogglePin`, `tabSplit`, `tabRestoreClosed`, `setDirtyState`
  - Meetings PiP & mute: `updateCallPipState`, `callPipAction`, `setGlobalMuteShortcut`
  - Presence: event `idleStateChanged` (`'active' | 'idle' | 'locked'`)
  - Notifications & capture: `notificationAction`, event `notificationReply`, `captureQueueEnqueue`, `captureQueueList`, `captureQueueAck`
  - Enterprise & settings (local-shell-only): `getPolicyState`, `setProxyConfig`, `selectClientCert`, `clearPartitionCache`, `exportDiagnostics`, `lockApp`, `unlockApp`
- **New TypeBox schemas** in `desktop.ts`:
  - `DesktopTabStateSchema`, `DesktopSplitLayoutSchema`, `DesktopServerBadgeMapSchema`
  - `DesktopCallPipStateSchema`, `DesktopCallPipActionSchema`, `DesktopIdleStateSchema`
  - `DesktopNotificationActionSchema`, `DesktopQuickCaptureDraftSchema`
  - `DesktopEnterprisePolicySchema`, `DesktopProxyConfigSchema`, `DesktopClientCertOptionSchema`
  - Extended `DesktopPreferencesPatchSchema` (all new fields optional for seamless v1 → v2 migration).

### 7.2 New Electron-Free Policy Modules (`apps/desktop/src/main/`)

Each module ships with a companion `*.test.ts` file run under `bun test src`:

- `tabs-policy.ts` — tab ordering, pinning, MRU reopen stack, split-pair invariants, session restore sanitization.
- `hibernation-policy.ts` — idle thresholds, warm view cap, hard exemption rules (call, dirty, download, pinned, visible).
- `pip-policy.ts` — PiP visibility state machine, mode switching (`audio` / `video`), safe screen-corner clamping.
- `idle-policy.ts` — debounce/hysteresis between `active`, `idle`, and `locked` transitions.
- `capture-queue.ts` — atomic encrypted draft queue, per-server flush ordering, bounded retry/cap.
- `diagnostics-redactor.ts` — secret/PII scrubbing rules and zip manifest builder.
- `enterprise-policy.ts` — OS policy schema validation, precedence merge with user prefs, lock flags.
- `tls-policy.ts` — additive PEM CA parsing/fingerprint matching, remembered mTLS thumbprint store.
- `app-lock-policy.ts` — timeout state machine, lock/unlock transitions, notification redaction flag.

### 7.3 `apps/platform` Additive Hooks & Bundle Budgets

- Minimal optional methods on [`apps/platform/src/lib/desktop-bridge.ts`](../../apps/platform/src/lib/desktop-bridge.ts) (all safe no-ops in browsers/PWA):
  - `setDirtyState(dirty)`, `onIdleStateChange(cb)`, `onCallPipAction(cb)`, `updateCallPipState(snapshot)`, `onNotificationReply(cb)`, `onFlushCaptureQueue(cb)`.
- **Bundle budgets (`scripts/check-bundles.ts`):**
  - `dist/preload/index.cjs`: **remains `<= 15 KB` gzipped** (strict invariant).
  - `dist/renderer`: keep initial shell JS compact (target `<= 120 KB` gz; raise to at most `<= 160 KB` gz *only* if measured necessary, lazy-loading **Desktop Settings**, **Diagnostics**, and **Cert Picker** views).

---

## 8. Phased v2 Delivery Roadmap & Release Gates

| Phase | Scope | Exit Gate |
| :--- | :--- | :--- |
| **V2-P0 — v1 QA Prerequisite** | Complete manual OS QA in [desktop-qa-checklist.md](./desktop-qa-checklist.md); cut `desktop-v1.0.0` baseline | All v1 GA sign-off items passed |
| **V2-P1 — Multi-Tab Chrome & Warm Server Rail** | Refactor `windows.ts` to tabbed `WebContentsView` host; Tab Strip + Split View + `tabs-state.json` restore; Server Rail + cross-server unread aggregation; `hibernation-policy.ts` | `Mod+T`/`W`/`Shift+T`, split view, `< 50 ms` warm server switch, and hibernation exemptions verified by unit + E2E tests |
| **V2-P2 — Meetings PiP, Mute & Idle Presence** | Floating PiP mini-call bar; call-scoped Global Mute / Push-to-Talk shortcut; `powerMonitor` idle sync wired to ADR-0035 availability | PiP controls, call-only shortcut lifecycle, and Away/Active transitions verified in live GetStream call |
| **V2-P3 — Deep OS Productivity** | Actionable native notifications (inline reply + R2/waiting-room actions); encrypted offline Quick Capture queue + file drop; Desktop Settings window; Redacted Diagnostics Export | Offline capture flushes reliably on reconnect; diagnostics export passes automated secret-leak test |
| **V2-P4 — Enterprise & Self-Host Fleet** | MDM policy loader (macOS/Windows/Linux); additive custom CA + mTLS client cert picker; corporate proxy UI + `safeStorage` proxy auth; optional biometric App Lock; local crash minidumps | Policy locks reject override IPC calls; custom CA never bypasses invalid certs; App Lock hides all hosted views |
| **V2-P5 — Hardening, Benchmarks & v2 GA** | Expanded Playwright `_electron` E2E suite; updated `audit:security` checks; multi-tab + multi-server RAM benchmark; v2 manual OS QA pass | `bun run verify`, `audit:security`, and v2 §18.2 budgets green across macOS, Windows, and Linux |
| **V2-P6 — Optional Spike: Companion Launcher** | Write evaluation ADR & time-boxed prototype for standalone `< 25 MB` menubar launcher (Rune vs. native vs. skip) | Explicit Go/No-Go decision; **No-Go recorded in [ADR-0045](../adr/0045-companion-launcher-spike.md)** ([`spikes/companion-launcher/`](../../spikes/companion-launcher/)), independent of v2 GA |

---

## 9. Acceptance Criteria & Risk Register

### 9.1 Quantitative v2 Acceptance Criteria

- **Cold start to interactive:** `<= 1.5 s` (warm partition cache, session restore active).
- **Warm server switch:** `< 50 ms` visual switch between active server profiles in the rail.
- **Idle RAM with hibernation:** `<= 1.4×` equivalent Chromium tab running `apps/platform` with 10 open background tabs after hibernation sweep.
- **Diagnostics safety:** `0` leaked cookies, `Authorization` headers, tokens, query secrets, or emails across unit-tested redaction fixtures.
- **MDM integrity:** `100%` of locked policy keys enforced in main process (UI disabled + IPC mutations rejected).
- **Zero regressions:** `bun run verify`, `bun --cwd apps/desktop test`, `bun --cwd apps/desktop run audit:security`, and `bun --cwd apps/desktop run test:e2e` all green.

### 9.2 Risk Register & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Multi-`WebContentsView` z-order & focus quirks** (especially Linux Wayland & macOS traffic lights) | Local dropdowns, lock overlays, or tab chrome could clip behind hosted views | Use dedicated non-overlapping layout rects for chrome vs. hosted views; hide/detach hosted views completely when App Lock or full-window modals open; verify on Wayland + X11 in V2-P1 |
| **Hibernation discarding unsaved work** | Users could lose typed ProseMirror docs or long forms in background tabs | Require `setDirtyState(tabId, true)` exemption + active-call/download exemptions; default conservative `30 min` tab timeout |
| **Notification inline-reply fragmentation across OSes** | Linux desktops vary widely in notification action/reply capabilities | Feature-detect OS capabilities; fall back cleanly to action buttons or click-to-open route without breaking notification delivery |
| **Biometric unavailability on Linux / headless VMs** | App Lock could trap users or fail to unlock | Support OS credential/session-unlock fallback and require confirming unlock availability before enabling App Lock |
| **MDM testing matrix complexity** | macOS plist, Windows Registry, and Linux `/etc` JSON behave differently | Normalize all three loaders into one validated `DesktopEnterprisePolicy` object in `enterprise-policy.ts` and test precedence/locking thoroughly in Electron-free unit tests |
| **Custom CA / mTLS weakening TLS by mistake** | Accidental bypass could expose credentials to MITM | Keep `setCertificateVerifyProc` strictly additive (check OS verification first; accept only explicitly pinned profile CA thumbprint on mismatch); never disable certificate errors globally |
