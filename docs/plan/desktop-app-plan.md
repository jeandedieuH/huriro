# Huriro Desktop App Plan (Electron — `apps/desktop`)

**Status:** Phases 0–5 Implemented — Awaiting Manual OS QA Sign-Off ([desktop-qa-checklist.md](./desktop-qa-checklist.md))  
**Scope:** macOS (`arm64` + `x64`), Windows (`x64` + `arm64`), Linux (`x64` + `arm64`) — connects to both **Huriro Cloud** (`https://app.huriro.xyz`) and **Self-Hosted** Huriro instances  
**Planned ADR:** `ADR-0044` (supersedes the Tauri 2 preference in [18-client-platform-strategy.md](./18-client-platform-strategy.md) §18.1; retains all §18.2 acceptance targets)  
**License:** `AGPL-3.0-only` (consistent with `apps/server` and `apps/*`)

---

## 1. Decision Rationale (Why Electron Over Tauri 2 & `anomalyco/rune`)

Huriro's earlier strategy ([18-client-platform-strategy.md](./18-client-platform-strategy.md) §18.1) favored Tauri 2 before GetStream Video meetings, 1080p screen sharing, and the PixiJS 8 whiteboard landed. Against the current `apps/platform` stack, a single pinned Chromium runtime beats an OS-WebView shell on correctness, security parity, and engineering velocity:

| Huriro Requirement | Electron (Bundled Chromium) | Tauri 2 (`WebView2` / `WKWebView` / `WebKitGTK`) | `anomalyco/rune` (Rust GPU UI) |
| :--- | :--- | :--- | :--- |
| **Meetings, Huddles & 1080p Screen Share** (`@stream-io/video-react-sdk`, [ADR-0039](../adr/0039-getstream-huddles-meetings-billing-calendar.md)) | Consistent Chromium WebRTC + `setDisplayMediaRequestHandler` / `desktopCapturer` (with system audio) across macOS, Windows, and Linux | Distro `WebKitGTK` ships without working `RTCPeerConnection`; macOS `WKWebView` `getDisplayMedia()` is brittle across OS versions | No GetStream Rust SDK; no built-in WebRTC call stack |
| **Auth, Cookies & Passkeys** (Better Auth, [`context.ts`](../../apps/server/src/api/context.ts)) | Native Chromium WebAuthn/Passkeys, predictable `httpOnly` / `SameSite` cookies, system-browser OAuth + `huriro://` callback | Custom `tauri://` schemes have cross-OS `Secure`/`SameSite` cookie quirks; `WKWebView` lacks native passkeys and blocks Google OAuth | Complete client auth rewrite |
| **TipTap v3 + Yjs Docs & PixiJS 8 Whiteboard** (`packages/editor`, `packages/whiteboard`) | One pinned Chromium engine — identical to web builds and Playwright E2E; zero `contenteditable`, IME, or WebGL2 drift | Three distinct rendering, `contenteditable`, IME, clipboard, and WebGL/OPFS engines (Linux `WebKitGTK` is the weakest) | `rune-edit` is a composer (no inline images, no Yjs/CRDT binding, no ProseMirror node views); full whiteboard rewrite |
| **Monorepo & Language Fit** | 100% TypeScript; reuses 100% of `apps/platform` (~140k LOC, 547 files) with zero forked UI | Introduces a Rust toolchain (deferred in [06-technology-stack.md](./06-technology-stack.md) §6.1) + OS-specific build deps | Pure Rust rewrite (~200k LOC across platform + shared packages) |
| **Maintenance & Dependency Gate (§6.5)** | Stable release line (`45.x`), huge ecosystem, first-party security cadence | Stable v2; Tauri 3 `tauri-runtime-cef` is still alpha (`3.0.0-alpha.x`) and forfeits the small-installer advantage (~170–200 MB) | Pre-release `0.0.x`, pinned `dev` git revs with `[patch.crates-io]`, PRs not accepted |
| **Installer Size & Idle RAM** | Heavier (~120–180 MB installer, ~150–350 MB idle RAM) — trade-off accepted for 1:1 parity | Lighter (~5–15 MB installer, ~40–80 MB idle RAM) | Lightest (~10–22 MB idle RAM) — better suited only to a future narrow companion utility |

> **Optional future companion note:** If a tiny menubar Quick Capture / Agent Approval / Spotlight launcher is ever desired separately from the main workspace app, `anomalyco/rune` remains a viable candidate for that standalone utility.

---

## 2. Core Architecture — Hosted-Origin Thin Shell + Isolated Server Partitions

### 2.1 Why Hosted-Origin Loading (Not a Bundled `app://` Custom Scheme)

Huriro Desktop follows the **hosted-origin thin shell** pattern (used by Slack, Linear, and Notion): it loads each configured server URL directly inside a persistent, isolated Electron session partition instead of bundling a second copy of `apps/platform`'s static HTML on a custom `app://` scheme.

This matches how Huriro's existing client and server are built:

- [`apps/server/src/api/context.ts`](../../apps/server/src/api/context.ts) (`assertCookieCsrf`) enforces same-origin cookies, `sec-fetch-site`, and the `x-huriro-client` header.
- [`apps/platform/src/lib/http.ts`](../../apps/platform/src/lib/http.ts) sends `withCredentials: true` and `x-huriro-client: 'huriro-web'` against same-origin relative paths when `VITE_API_URL` is unset.
- [`apps/platform/src/lib/sync-bootstrap.ts`](../../apps/platform/src/lib/sync-bootstrap.ts) derives the realtime WebSocket URL from `window.location.protocol` and `window.location.host` (`/ws`).
- [`apps/platform/src/lib/use-hocuspocus-provider.ts`](../../apps/platform/src/lib/use-hocuspocus-provider.ts) derives the collaborative docs WebSocket URL from `window.location.host` (`/collab`).
- [`apps/platform/src/lib/auth.ts`](../../apps/platform/src/lib/auth.ts) constructs password-reset and verification callbacks from `window.location.origin`.

Loading the configured server origin inside `session.fromPartition('persist:server-<sha256_16>')` gives us four structural guarantees:

1. **Zero server config changes for self-hosters:** Same-origin cookies, WebSockets, and `x-huriro-client` work out of the box on every existing Huriro instance.
2. **Native WebAuthn / Passkeys & cookies:** The page origin matches the server's `rpId` and cookie domain, avoiding cross-scheme cookie and passkey workarounds.
3. **Zero UI-vs-server version skew:** Connecting to an older or newer self-hosted Huriro server automatically loads the matching client bundle for that server.
4. **Strict multi-server isolation:** Cookies, `y-indexeddb`, OPFS (`@huriro/sync-client`), service worker caches, and Chromium disk caches are completely segregated between Huriro Cloud and any self-hosted organizations.

### 2.2 Offline Cold-Start & Recovery

- Already-visited servers reuse Chromium's persistent partition disk cache, [`apps/platform/public/sw.js`](../../apps/platform/public/sw.js), `y-indexeddb`, and `@huriro/sync-client` OPFS/IDB replicas so offline launches render cached workspace state immediately.
- Note: `sw.js` currently precaches `/manifest.webmanifest` and `/images/icon.png` and caches `/assets/*` and `/images/*` on fetch while falling back to `caches.match('/')` on navigation failures. During Phase 1 we will ensure `/` (the SPA shell) is reliably cached after first visit so cold offline launches succeed without hitting the fallback error screen.
- On `did-fail-load` (cold cache or unreachable server, excluding aborted sub-navigations), the main process swaps in the local **Offline / Server Unreachable** view with **Retry**, **Switch Server**, and **Network Diagnostics** (redacted host/status/TLS error details).

### 2.3 Process & Window Architecture

```mermaid
flowchart TD
    subgraph Main["Main Process (apps/desktop/src/main/)"]
        lifecycle["Window Lifecycle & Geometry"]
        servers["Server Registry (servers.json + safeStorage)"]
        sessions["Session Partitions (persist:server-id)"]
        os["Tray, Menus, Shortcuts, Notifications, Power"]
        deeplink["huriro:// Deep-Link Router"]
        capture["Screen Capture & Media Permissions"]
        updater["Auto-Updater (electron-updater)"]
        ipc["Validated IPC Handlers"]
    end

    subgraph Preload["Sandboxed Preload (apps/desktop/src/preload/)"]
        bridge["window.huriroDesktop (contextBridge)"]
        localBridge["Local Shell Preload (restricted)"]
    end

    subgraph Hosted["Hosted Platform View (Trusted Server Origin)"]
        platform["apps/platform SPA (same-origin /api, /ws, /collab)"]
        adapter["src/lib/desktop-bridge.ts (no-op on web/PWA)"]
    end

    subgraph LocalUI["Local Shell Renderer (apps/desktop/src/renderer/)"]
        picker["Server Switcher / First-Run Picker"]
        quick["Global Quick Capture Modal"]
        screen["Screen-Share Source Picker"]
        offline["Offline / Connection Error Screen"]
        updateui["Update Banner / About Dialog"]
    end

    lifecycle --> sessions
    sessions --> Hosted
    bridge -->|"Injected only on trusted server origins"| platform
    platform --> adapter
    adapter <-->|"Typed IPC (@huriro/contracts/desktop)"| bridge
    bridge <--> ipc
    localBridge <--> ipc
    localBridge --> LocalUI
    ipc --> servers
    ipc --> os
    ipc --> deeplink
    ipc --> capture
    ipc --> updater
```

### 2.4 Zero App-to-App Coupling (Shared Contract Seam)

- Define the typed desktop bridge contract in **`packages/contracts/src/desktop.ts`** (automatically exported via `@huriro/contracts/desktop` because [`packages/contracts/package.json`](../../packages/contracts/package.json) uses `"./*": "./src/*.ts"`):
  - `HuriroDesktopBridge` (runtime API exposed on `window.huriroDesktop`)
  - `DesktopServerProfile` (`id`, `label`, `origin`, `isCloud`, `lastUsedAt`, `customCaNote?`)
  - `DesktopScreenSource` (`id`, `name`, `kind: 'screen' | 'window'`, `thumbnailDataUrl`, `appIconDataUrl?`)
  - `DesktopUpdateState` (`status: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error'`, `version?`, `progress?`, `channel`)
  - `DesktopDeepLink` (discriminated union validated with TypeBox)
- Add a thin feature-detection adapter at **`apps/platform/src/lib/desktop-bridge.ts`**:
  - Returns `window.huriroDesktop` when running inside Electron, otherwise `null` (safe no-op on browsers and PWA).
  - Keeps `dependency-cruiser`'s `no-app-to-app-*` rules completely intact — `apps/platform` never imports from `apps/desktop`, and `apps/desktop` never imports from `apps/platform`.

---

## 3. Feature Specification (V1 Native Capabilities)

### 3.1 Multi-Server & Multi-Window Management

- **Server registry:** Persists Huriro Cloud (`https://app.huriro.xyz`, default) plus any user-added self-hosted instances in `app.getPath('userData')/servers.json`. Sensitive desktop metadata (e.g., pending auth nonces or proxy credentials if added later) is encrypted with Electron `safeStorage`.
- **Origin validation:** Production builds require `https://` URLs with normalized origins (no embedded credentials, no arbitrary query/path). `http://localhost:*` and `http://127.0.0.1:*` are allowed only in dev builds (or behind an explicit dev flag).
- **Partition isolation:** Each server profile maps to `persist:server-<sha256(origin).slice(0, 16)>`. Removing a server offers an option to clear its partition data (`session.clearStorageData()`).
- **Multi-window:** `Cmd/Ctrl+N` opens a secondary window on the active server; links can pop out tasks, docs, or meetings into dedicated windows.
- **Geometry persistence:** Saves window bounds, maximized/fullscreen state, and target display per profile/window key. On restore, validates bounds against `screen.getAllDisplays()` and clamps off-screen windows back onto a visible monitor.
- **Single-instance lock:** `app.requestSingleInstanceLock()` ensures subsequent launches focus the existing window and forward CLI arguments / `huriro://` URLs via `second-instance`.

### 3.2 Custom Titlebar & Native Menus

- **Window chrome:**
  - macOS: `titleBarStyle: 'hiddenInset'` with tuned `trafficLightPosition`.
  - Windows & Linux: `titleBarOverlay` (colors synced dynamically with Huriro's light/dark theme tokens via IPC).
  - Exposes safe inset dimensions through `window.huriroDesktop` so `apps/platform` can add top-bar drag padding (`-webkit-app-region: drag`) when running on desktop.
- **Application menu:** Native macOS menu bar (`Huriro`, `File`, `Edit`, `View`, `Window`, `Help`) with standard clipboard/undo/zoom/reload/DevTools roles and app actions (New Window, Switch Server, Quick Capture, Check for Updates). On Windows/Linux, keep chrome clean and expose the same actions through the Command Palette, tray menu, and keyboard shortcuts.
- **Spellcheck:** Uses Chromium's built-in spellchecker (`session.setSpellCheckerLanguages`) synced to the user's active Lingui locale (English, French, etc.).
- **Context menu:** Main-process `context-menu` handler provides Cut/Copy/Paste/Select All, spellcheck suggestions, Copy Link, and Open Link in Browser — yielding when an in-app Radix context menu calls `preventDefault()`.

### 3.3 System Tray, Unread Badges & Presence

- **Unread badge wiring:** Update [`apps/platform/src/lib/use-unread-badge.ts`](../../apps/platform/src/lib/use-unread-badge.ts) to call `getDesktopBridge()?.setBadgeCount(total)` alongside the existing `navigator.setAppBadge?.(total)` call (keeping `BADGE_CAP = 99`).
  - macOS: `app.setBadgeCount(total)` + optional `app.dock.bounce('informational')` on urgent mentions or incoming calls.
  - Windows: Taskbar overlay badge icon + `win.flashFrame(true)` when unfocused on urgent events.
  - Linux: `app.setBadgeCount(total)` (supported on Unity / StatusNotifier-compatible shells; graceful no-op elsewhere).
- **System tray:** Platform-appropriate tray icon (macOS template image, Windows/Linux crisp multi-DPI PNG/ICO) with menu:
  - *Open Huriro*
  - *Quick Capture (`Cmd/Ctrl+Shift+Space`)*
  - *Switch Server ▸*
  - *Check for Updates…*
  - *Launch at Login* (checkbox via `app.setLoginItemSettings`)
  - *Quit Huriro*
- **Close-to-tray behavior:** Configurable in desktop preferences. Default: closing the last main window hides to tray/dock when notifications or an active call exist so calls and alerts are not abruptly dropped; `Cmd/Ctrl+Q` / Tray → *Quit* exits cleanly.

### 3.4 Global Quick Capture (`Cmd/Ctrl+Shift+Space`)

- Registered via `globalShortcut.register(...)`; **remappable and disableable** in desktop preferences (honoring WCAG 2.1.4 and [17-ui-ux-system.md](./17-ui-ux-system.md) §17.6).
- Opens a lightweight, frameless, always-on-top floating window (`~560×180px`) rendered by the local shell UI (`apps/desktop/src/renderer/components/quick-capture/`).
- Dismisses cleanly on `Esc` or blur. Supports:
  1. Jumping straight to the active window's Command Palette (`Mod+K`).
  2. Quick task capture draft routed into the active server window (navigating/submitting through `apps/platform` so auth, optimistic sync, and offline queuing reuse one path).
- If the OS refuses registration (e.g., shortcut conflict or Wayland portal denial), records the status and surfaces a non-blocking hint in desktop settings.

### 3.5 Deep Links (`huriro://`) & Protocol Handler

- Registered via `app.setAsDefaultProtocolClient('huriro')` (and declared in OS manifests by `electron-builder`).
- Supported canonical routes:
  - `huriro://task/<key>` (e.g., `huriro://task/ENG-142`)
  - `huriro://doc/<id>`
  - `huriro://chat/<channelId>`
  - `huriro://inbox`
  - `huriro://meet/<code>`
  - `huriro://open?server=<host>&path=<relativePath>`
  - `huriro://auth/callback?...`
- **Lifecycle handling:** Supports cold launch (`process.argv` on Windows/Linux, `open-url` on macOS before `ready`) and warm launch (`second-instance` + `open-url`). Queues pending deep links until the main window is ready.
- **Strict validation:** A pure parser in `packages/contracts/src/desktop.ts` allowlists route shapes, enforces relative paths without protocol overrides, rejects unknown/unregistered `server=` hosts (instead prompting the user before adding a server), and **never** passes raw deep-link URLs to `loadURL()`.

### 3.6 Meetings, Huddles & 1080p Screen Sharing (ADR-0039)

- **Screen-share handler:** Main process calls `session.setDisplayMediaRequestHandler(request, callback)` on each trusted server partition and queries sources via:
  ```ts
  desktopCapturer.getSources({
    types: ['window', 'screen'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true
  })
  ```
- **Custom Screen-Share Picker:** Local modal (`apps/desktop/src/renderer/components/screen-picker/`) lets users pick a screen or window, preview thumbnails, and toggle **Share system audio** where supported (`audio: 'loopback'` on Windows; macOS audio capture availability checked per OS version). On Linux Wayland, defers cleanly to the system XDG Desktop Portal / PipeWire picker.
- **Sleep prevention:** `apps/platform/src/features/meetings/` calls `getDesktopBridge()?.setCallActive(true/false)`. While `true`, main holds `powerSaveBlocker.start('prevent-display-sleep')` and delays auto-update restarts.
- **macOS permissions & entitlements:** `Info.plist` declares `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, and `NSScreenCaptureUsageDescription`; requests runtime access via `systemPreferences.askForMediaAccess('camera' | 'microphone')` and links users to System Settings if Screen Recording permission is denied.

### 3.7 Auth, Passkeys & External OAuth

- **Email/password, MFA, and WebAuthn Passkeys:** Run natively inside the hosted HTTPS server origin using Chromium's WebAuthn stack. Verify platform authenticators (Touch ID, Windows Hello) and roaming security keys across all three OSes in Phase 3.
- **External OAuth handoff:** Providers that reject embedded webviews (Google sign-in, Google/Microsoft Calendar OAuth, GitHub/Apple SSO as configured) open in the user's default system browser via `shell.openExternal()` (strictly `https://` allowlisted URLs). After completion, the browser redirects to `huriro://auth/callback?code=<one-time-code>&state=<nonce>`. The desktop app **never** accepts raw session tokens or cookies in URL parameters — it validates the `state` nonce and exchanges the short-lived one-time code against the server origin.

### 3.8 Native Notifications, Downloads, Printing & Power/Network Hooks

- **Notifications:** `apps/platform` sends validated notification requests (`title`, `body`, `silent?`, `routePath`, `serverId`, `urgent?`) via IPC. Clicking a native OS `Notification` restores/focuses the matching server window and navigates via deep-link routing.
- **Downloads:** Handled via `session.on('will-download')` with safe filenames, user Downloads folder default (or Save dialog preference), progress forwarding, and click-to-reveal (`shell.showItemInFolder`).
- **Printing:** Exposes native `webContents.print()` for docs and invoice/report views.
- **Power & reconnect hints:** `powerMonitor.on('resume')` and `powerMonitor.on('unlock-screen')` emit a `system-resume` event to `apps/platform` so [`sync-bootstrap.ts`](../../apps/platform/src/lib/sync-bootstrap.ts) and [`use-hocuspocus-provider.ts`](../../apps/platform/src/lib/use-hocuspocus-provider.ts) can immediately check connectivity and trigger sync/reconnect instead of waiting for backoff timers.

---

## 4. Security & Hardening Architecture (§18.2 + §12)

### 4.1 Electron Fuses (`@electron/fuses`)

Applied at package time before code signing:

| Fuse | Value | Reason |
| :--- | :--- | :--- |
| `RunAsNode` | `false` | Prevents hijacking the signed binary as a generic Node runtime |
| `EnableCookieEncryption` | `true` | Encrypts the Chromium cookie store with OS keychain primitives |
| `EnableNodeOptionsEnvironmentVariable` | `false` | Blocks `NODE_OPTIONS` injection into the packaged app |
| `EnableNodeCliInspectArguments` | `false` | Disables `--inspect` / `--inspect-brk` in production builds |
| `EnableEmbeddedAsarIntegrityValidation` | `true` | Verifies integrity of `app.asar` before execution |
| `OnlyLoadAppFromAsar` | `true` | Prevents loading tampered unpackaged code from `resources/app` |

### 4.2 Window & WebContents Hardening

Every `BrowserWindow` / `WebContentsView` sets:

- `contextIsolation: true`
- `nodeIntegration: false`
- `sandbox: true`
- `webSecurity: true`
- `allowRunningInsecureContent: false`
- `webviewTag: false`
- `navigateOnDragDrop: false`

### 4.3 Navigation, Popup & Permission Guards

- **`will-navigate`:** Main hosted view may only navigate within the active trusted server origin (or allowed server-switching flow handled by main). Any external navigation is cancelled and routed to `shell.openExternal()` if `https:` / `http:` / `mailto:`.
- **`setWindowOpenHandler`:** Opens validated external `https:` / `http:` / `mailto:` URLs in the system browser and denies all other schemes (`javascript:`, `file:`, `data:`, `blob:` top-level popups). Same-origin pop-out routes matching an allowlist open as hardened child windows with identical `webPreferences`.
- **Permissions (`setPermissionRequestHandler` & `setPermissionCheckHandler`):**
  - **Allowed only for the active trusted server's top-level origin:** `media`, `display-capture`, `notifications`, `clipboard-sanitized-write`, `fullscreen`.
  - **Denied everywhere else** — including third-party origins and sandboxed iframes (preserving Mail HTML body sandboxing).

### 4.4 IPC Validation & Origin Checks

- Expose only a narrow, typed API via `contextBridge.exposeInMainWorld('huriroDesktop', ...)` — never expose raw `ipcRenderer`, `fs`, `shell.openExternal`, or arbitrary command runners.
- Every `ipcMain.handle` / `ipcMain.on` handler:
  1. Validates `event.senderFrame?.url` origin against either the packaged local shell bundle **or** the exact registered server origin for that `webContents`.
  2. Restricts local-shell-only privileged channels (e.g., adding/removing servers, clearing partition data, applying updates) to the local shell renderer.
  3. Validates all payloads at runtime with TypeBox schemas from `@huriro/contracts/desktop`.

### 4.5 TLS & Privacy Posture (§2.5)

- **TLS:** Invalid TLS certificates are rejected by default — never call `app.commandLine.appendSwitch('ignore-certificate-errors')`. Enterprise self-hosted instances using internal CAs are trusted automatically when the CA is installed in the OS certificate store.
- **Zero telemetry:** No third-party analytics, crash-tracking SDKs, or phone-home pings are bundled in the desktop app. Diagnostic export writes a user-initiated local bundle that scrubs `cookie`, `authorization`, tokens, query secrets, and email addresses.

---

## 5. Tooling, Monorepo Integration & CI Gates

### 5.1 Pinned Stack

| Concern | Choice | Notes |
| :--- | :--- | :--- |
| Desktop runtime | **Electron `45.x`** (pinned exact) | Aligns with current Chromium & Wayland-native support; upgraded via Renovate |
| Build tooling | **Vite+ / Vite 8** (separate configs for `main`, `preload`, `renderer`) | Matches `apps/platform` (`vite-plus`); bundles `main` and `preload` as clean `.cjs` with only `electron` external |
| Packaging & updates | **`electron-builder` `26.x` + `electron-updater`** | Chosen over Electron Forge for static S3/R2/GitHub Releases update manifests, NSIS + DMG + AppImage/DEB/RPM makers, and differential updates |
| Binary hardening | **`@electron/fuses`** | Applied post-pack before codesigning |
| E2E testing | **`@playwright/test` (`_electron`)** | Reuses Huriro's existing Playwright dependency |

> **Bun + Electron packaging note:** Electron's main process runs Electron's bundled Node runtime (not Bun). Bundling `src/main` and `src/preload` into self-contained `.cjs` outputs (marking only `electron` and built-in Node modules as external) guarantees zero Bun workspace symlink leakage inside `app.asar`.

### 5.2 Directory Layout (`apps/desktop/`)

```text
apps/desktop/
├── package.json
├── tsconfig.json
├── electron-builder.yml
├── vite.main.config.ts
├── vite.preload.config.ts
├── vite.renderer.config.ts
├── build/
│   ├── entitlements.mac.plist
│   ├── entitlements.mac.inherit.plist
│   └── icons/                    # icon.icns, icon.ico, icon.png (multi-DPI + tray)
├── src/
│   ├── main/
│   │   ├── index.ts              # App lifecycle, single-instance lock, boot sequence
│   │   ├── windows.ts            # Window manager, geometry persistence, pop-outs
│   │   ├── servers.ts            # Server registry, origin validation, partitions
│   │   ├── ipc.ts                # Origin-checked, schema-validated IPC router
│   │   ├── permissions.ts        # Permission + navigation + window-open guards
│   │   ├── deep-links.ts         # huriro:// cold/warm launch & routing queue
│   │   ├── tray.ts               # Tray icon, menu, badge/flash helpers
│   │   ├── menu.ts               # Native macOS menu & spellcheck locale sync
│   │   ├── shortcuts.ts          # Global Quick Capture shortcut management
│   │   ├── screen-share.ts       # setDisplayMediaRequestHandler + desktopCapturer
│   │   ├── updater.ts            # electron-updater, channels, call-aware restart, rollback
│   │   └── power.ts              # powerMonitor resume hints + powerSaveBlocker
│   ├── preload/
│   │   ├── index.ts              # Trusted server origin bridge (window.huriroDesktop)
│   │   └── local.ts              # Local shell renderer bridge
│   └── renderer/
│       └── components/
│           ├── server-picker/    # First-run & Switch Server dialog
│           ├── quick-capture/    # Floating Cmd/Ctrl+Shift+Space launcher
│           ├── screen-picker/    # Screen/window + audio capture picker
│           ├── offline-screen/   # Offline / server unreachable recovery view
│           └── update-banner/    # Non-disruptive update & About UI
└── e2e/                          # Playwright _electron tests
```

### 5.3 Monorepo & CI Gate Integration (`bun run verify`)

- **`packages/contracts/src/desktop.ts`:** Shared TypeBox schemas and TS interfaces (`@huriro/contracts/desktop`).
- **`packages/env/src/desktop.ts`:** `@huriro/env/desktop` validating `HURIRO_DESKTOP_DEFAULT_SERVER_URL`, `HURIRO_DESKTOP_UPDATE_URL`, and `HURIRO_DESKTOP_CHANNEL` (`stable` | `beta`).
- **`packages/config/dependency-cruiser.cjs`:**
  - Add `apps/desktop/` to `no-server-only-in-clients`.
  - Add `desktop-allowed-deps`: allow `@huriro/contracts`, `@huriro/design-tokens`, and `@huriro/env` only; forbid `apps/*`, `packages/db`, `packages/test-utils`, `packages/editor`, `packages/whiteboard`, and `packages/sync-client`.
  - Exclude `apps/desktop/dist/` and `apps/desktop/release/` from graph traversal.
- **`scripts/check-licenses.ts`:** Audit Electron and `electron-builder` transitive dependencies in Phase 0 before merging. Document any allowlist reviews explicitly.
- **`scripts/check-bundles.ts`:** Add budget gates for the local shell UI (`apps/desktop/dist/renderer` `<= 120 KB` gzipped initial JS) and preload script (`apps/desktop/dist/preload/index.cjs` `<= 15 KB` gzipped).
- **`turbo.json`:** Enroll `apps/desktop` in `lint`, `typecheck`, `test`, and `build`. Keep `turbo build` scoped to compiling TypeScript/Vite bundles only; run native installer generation via a dedicated `desktop:package` script and release workflow so `bun run verify` stays fast on every machine.

---

## 6. Packaging, Signing, Auto-Updates & Release CI

### 6.1 Installer Matrix

| OS | Architectures | Formats | Signing & Registration |
| :--- | :--- | :--- | :--- |
| **macOS** | `arm64` + `x64` (universal or per-arch) | `.dmg` + `.zip` (for Squirrel.Mac / `electron-updater`) | Developer ID Application codesign + hardened runtime + Apple `notarytool` + `stapler`; `CFBundleURLTypes` for `huriro://` |
| **Windows** | `x64` + `arm64` | NSIS `.exe` (per-user default, silent differential updates) + optional enterprise `.msi` | Authenticode signing (Azure Trusted Signing or EV cert); `huriro://` protocol registration |
| **Linux** | `x64` + `arm64` | `.AppImage` (auto-updatable), `.deb`, `.rpm` | `.desktop` entry with `MimeType=x-scheme-handler/huriro;`; checksums + cosign attestation |

### 6.2 Auto-Updates (`electron-updater`)

- **Channels:** `stable` (default) and `beta` (opt-in inside desktop settings).
- **Hosting:** GitHub Releases (OSS/self-host default) or static S3/R2 bucket serving `latest*.yml` manifests + blockmaps for differential downloads. Signature verification is mandatory.
- **UX invariants:**
  - Checks on startup (after a short idle delay) and periodically every 4 hours.
  - Downloads silently in the background; surfaces a subtle **"Restart to update"** indicator in the chrome/tray menu.
  - **Call-aware deferral:** Never prompts an immediate restart or auto-installs while `isCallActive === true`.
- **Crash-loop rollback guard:** Persists `{ pendingUpdateVersion, consecutiveEarlyCrashes }` in `userData`. If the app crashes twice within 10 seconds of launching a newly applied version, disables auto-applying that version and shows a safe recovery notice with a link to the previous release.

### 6.3 Release Workflow (`.github/workflows/desktop-release.yml`)

- Triggered on `desktop-v*` git tags (or manual `workflow_dispatch`).
- Runs a 3-OS build matrix (`macos-latest`, `windows-latest`, `ubuntu-latest`), builds Vite outputs, applies `@electron/fuses`, signs/notarizes installers, runs a smoke launch check, generates a CycloneDX SBOM + SHA-256 checksums (+ `cosign` signature), and publishes draft/staged release artifacts.

---

## 7. Phased Delivery Roadmap & Acceptance Gates

| Phase | Scope | Exit Gate |
| :--- | :--- | :--- |
| **Phase 0 — Foundation & Governance** | Write `ADR-0044`; update [18-client-platform-strategy.md](./18-client-platform-strategy.md); add `@huriro/contracts/desktop` and `@huriro/env/desktop`; scaffold `apps/desktop` build configs; wire `dependency-cruiser`, `check-licenses`, `check-bundles`, and `turbo.json` | `bun run verify` green with empty desktop shell compiled; license audit signed off |
| **Phase 1 — Hardened Shell, Multi-Server & Bridge** | Window lifecycle + geometry restore; Electron Fuses; `persist:server-<id>` partitions; Server Switcher & Offline recovery view; `window.huriroDesktop` preload + `apps/platform/src/lib/desktop-bridge.ts`; `huriro://` deep-link router; custom titlebar; navigation/popup/permission guards | Can connect to Cloud and local/self-hosted instances in isolated partitions; security guard unit tests pass |
| **Phase 2 — Native Productivity & OS Integration** | System tray + `useUnreadBadge` wiring; native OS notifications + click routing; Global Quick Capture (`Cmd/Ctrl+Shift+Space`, remappable); native macOS menu + spellcheck + context menu; Launch at Login; `powerMonitor` resume reconnect; downloads & print | Badges, notifications, quick capture, and offline resume verified across dev builds |
| **Phase 3 — Meetings, Screen Sharing & Auth** | `setDisplayMediaRequestHandler` + custom Screen-Share Picker + system audio; macOS entitlements & permission prompts; `powerSaveBlocker` during active calls; system-browser OAuth + `huriro://auth/callback` one-time code exchange; WebAuthn Passkeys verification | 1080p screen share + call audio + passkeys verified on macOS, Windows, and Linux |
| **Phase 4 — Packaging, Signing & Auto-Updates** | `electron-builder.yml`, signing/notarization secrets setup, `electron-updater` (`stable`/`beta`, call-aware deferral, rollback guard), `.github/workflows/desktop-release.yml`, SBOM + checksums | Signed installers build cleanly in CI and upgrade end-to-end from `N` to `N+1` |
| **Phase 5 — Verification & Launch Readiness** | Playwright `_electron` E2E suite, security audit checks, cold-start/RAM benchmarks against §18.2, manual OS QA pass (macOS `arm64`/`x64`, Windows 11, Linux Wayland + X11) | All §18.2 acceptance targets met; GA sign-off |

---

## 8. Testing, Verification & Acceptance Criteria (§18.2)

### 8.1 Quantitative Budgets

- **Cold start to interactive:** `<= 1.5 s` on a 3-year-old laptop (warm partition cache).
- **Idle RAM:** `<= 1.4×` an equivalent Chromium tab running `apps/platform`.
- **Feature parity:** `100%` parity with `apps/platform` across Tasks, Docs, Chat, Mail, Whiteboards, Databases, AI Assistant, and Meetings.
- **Security baseline:** All 6 Electron Fuses verified enabled/disabled as specified; IPC origin check rejects spoofed frames; `will-navigate` and `setWindowOpenHandler` block external escapes and dangerous schemes; disallowed permissions are denied on third-party origins/iframes.

### 8.2 Verification Commands

- `bun run verify` — repo-wide lint, typecheck, test, build, `gen:check`, `check:boundaries`, `check:licenses`, `check:bundles`, and `check:shared-code`.
- `bun --cwd apps/desktop test` — unit tests for origin validation, `huriro://` deep-link parsing, IPC origin/schema guards, geometry clamping, and update rollback state machine.
- `bun --cwd apps/desktop test:e2e` — Playwright `_electron.launch()` suite covering first-run server picker, offline fallback, deep-link routing, quick capture, external link blocking, and partition isolation.
- **Manual OS QA matrix:** macOS (`arm64` + `x64`), Windows 11 (`x64`), Linux (Wayland + X11) — verify Touch ID / Windows Hello passkeys, screen sharing + audio, tray badge, notifications, sleep/wake reconnect, and signed auto-update.

---

## 9. Risk Register & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Linux Wayland vs. X11 differences** (PipeWire screen capture, global shortcuts) | Screen-share picker or `Cmd/Ctrl+Shift+Space` may behave differently across compositors | Delegate Wayland screen capture to XDG Desktop Portal / PipeWire; support Wayland GlobalShortcuts portal and gracefully surface shortcut status in settings |
| **Bun workspace symlinks & `electron-builder` `.asar`** | Packaging can fail or ship broken symlinks inside `app.asar` | Bundle `main` and `preload` into self-contained `.cjs` files via Vite (marking only `electron` external); keep `apps/desktop` free of native Node addons unless explicitly staged |
| **External OAuth handoff on self-hosted instances** | Self-hosted servers may not have desktop-specific redirect URIs pre-registered with OAuth providers | Use a server-side desktop handoff flow (`huriro://auth/callback` with one-time code + state nonce) gated gracefully when a server version does not advertise desktop-handoff capability |
| **Chromium CVE cadence** | Bundled Chromium requires timely security updates | Pin Electron exact, track via Renovate, and keep `.github/workflows/desktop-release.yml` automated so security patch releases ship fast |
| **Transitive license violations in `electron-builder`** | Could fail `scripts/check-licenses.ts` during scaffolding | Audit Electron and `electron-builder` dependency trees in Phase 0 before merging to `main` |
| **Installer & idle RAM footprint** | Larger than Tauri 2 (~120–180 MB installer) | Keep the local shell renderer tiny (`<= 120 KB` gz), avoid duplicate dependencies in `main`, and profile renderer caches against the `1.4×` browser-tab budget |
