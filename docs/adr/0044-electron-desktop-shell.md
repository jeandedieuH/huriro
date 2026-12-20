# ADR-0044: Electron Desktop Shell (`apps/desktop`)

- **Status:** Accepted
- **Date:** 2026-12-20
- **Supersedes:** Tauri 2 desktop preference in [§18.1 Client Platform Strategy](../plan/18-client-platform-strategy.md)
- **Plan refs:** [desktop-app-plan.md](../plan/desktop-app-plan.md), [§18 Client Platform Strategy](../plan/18-client-platform-strategy.md), [ADR-0039](./0039-getstream-huddles-meetings-billing-calendar.md), [ADR-0040](./0040-in-house-whiteboard-engine.md)

## Context

Huriro's earlier client strategy ([§18.1](../plan/18-client-platform-strategy.md)) favored Tauri 2 as the post-GA native desktop shell before several core product requirements landed:

1. **In-app WebRTC video meetings & 1080p screen sharing ([ADR-0039](./0039-getstream-huddles-meetings-billing-calendar.md)):** `@stream-io/video-react-sdk` requires reliable `RTCPeerConnection` and `getDisplayMedia()` across macOS, Windows, and Linux. Distro `WebKitGTK` on Linux ships without working WebRTC, and macOS `WKWebView` screen capture is brittle across OS versions.
2. **Auth, cookies & passkeys (Better Auth):** Custom `tauri://` URI schemes introduce cross-OS `Secure` / `SameSite` cookie inconsistencies, while `WKWebView` lacks native WebAuthn passkeys and is blocked by Google OAuth embedded-browser checks.
3. **Collaborative Docs (TipTap v3 + Yjs) & Whiteboards (PixiJS 8, [ADR-0040](./0040-in-house-whiteboard-engine.md)):** Running across `WebView2`, `WKWebView`, and `WebKitGTK` creates three distinct `contenteditable`, IME, clipboard, WebGL2, and OPFS engines instead of matching our Playwright E2E Chromium target.
4. **Pure TypeScript monorepo ([§6.1](../plan/06-technology-stack.md)):** Rust remains deferred in Huriro's stack. Introducing a Rust desktop toolchain would raise build and maintenance cost without reusing any existing client code.

## Decision

1. **Adopt Electron `45.x` as the official desktop shell (`apps/desktop`)** targeting macOS (`arm64` + `x64`), Windows (`x64` + `arm64`), and Linux (`x64` + `arm64`), licensed `AGPL-3.0-only`.
2. **Hosted-origin thin shell with isolated server partitions:** Instead of bundling a second copy of `apps/platform`'s static HTML on a custom `app://` scheme, `apps/desktop` loads each configured Huriro server origin (Huriro Cloud or self-hosted) directly inside `session.fromPartition('persist:server-<sha256_16>')`. This preserves same-origin Better Auth cookies, WebAuthn passkeys (`rpId`), `assertCookieCsrf`, `/ws`, and `/collab` with zero server configuration changes and zero UI-vs-server version skew.
3. **Shared contract seam (`@huriro/contracts/desktop`):** All bridge types, IPC channel names, TypeBox payload schemas, origin validation, and `huriro://` deep-link parsing live in `packages/contracts/src/desktop.ts`. `apps/platform` reads `window.huriroDesktop` through a thin no-op-on-web adapter, keeping `dependency-cruiser` app-to-app isolation intact.
4. **Hardened security posture (§18.2):** Production builds apply all six Electron Fuses (`RunAsNode=false`, `EnableCookieEncryption=true`, `EnableNodeOptionsEnvironmentVariable=false`, `EnableNodeCliInspectArguments=false`, `EnableEmbeddedAsarIntegrityValidation=true`, `OnlyLoadAppFromAsar=true`), enforce `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, origin-checked and schema-validated IPC, strict `will-navigate` / `setWindowOpenHandler` guards, and a minimal permission allowlist scoped to the active trusted server origin.
5. **Packaging & updates:** Use Vite+ (`vp build`) to emit self-contained `.cjs` bundles for `main` and `preload` (avoiding Bun workspace symlink leakage into `app.asar`), `electron-builder` `26.x` for signed/notarized installers, and `electron-updater` for call-aware background updates with a crash-loop rollback guard.

## Consequences

- **Positive:** 1:1 parity with `apps/platform` across Tasks, Docs, Chat, Mail, Whiteboards, Databases, AI Assistant, and GetStream Meetings on all three desktop OSes; 100% TypeScript; reuses existing Playwright E2E tooling.
- **Negative:** Larger installer footprint (~120–180 MB) and higher idle RAM than Tauri 2, plus ongoing Chromium CVE bump cadence handled via Renovate and automated release builds.
- **Mitigations:** Keep the local shell renderer (`apps/desktop/dist/renderer`) under `120 KB` gz and preload under `15 KB` gz (enforced by `scripts/check-bundles.ts`), and benchmark cold start (`<= 1.5 s`) and idle RAM (`<= 1.4x` browser tab) per §18.2.

## Alternatives Rejected

- **Tauri 2 (`WebView2` / `WKWebView` / `WebKitGTK`):** Fails Linux WebRTC and macOS `getDisplayMedia()` requirements, adds cookie/passkey friction, fragments `contenteditable`/IME/WebGL behavior across three engines, and introduces a Rust toolchain.
- **Tauri 3 (`tauri-runtime-cef`):** Still pre-release (`3.0.0-alpha.x`) and forfeits Tauri's small-installer advantage once CEF is bundled.
- **`anomalyco/rune`:** Pre-release Rust GPU UI framework that pins `dev` git revisions with workspace patches, does not accept PRs, lacks a ProseMirror/Yjs-class editor, lacks GetStream WebRTC, and would require rewriting ~200k LOC of client TypeScript. May still be considered later only for a narrow standalone menubar quick-capture companion utility.
