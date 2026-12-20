# Huriro Desktop v2 GA QA Checklist & Launch Readiness (`ADR-0044`)

Companion sign-off document for [desktop-app-plan.md](./desktop-app-plan.md) Phases 0–5, [desktop-app-v2-plan.md](./desktop-app-v2-plan.md) V2-P1 through V2-P5, and [18-client-platform-strategy.md](./18-client-platform-strategy.md) §18.2.

---

## 1. Automated Verification Record

| Gate | Command | Status | Notes |
| :--- | :--- | :--- | :--- |
| Monorepo gate | `bun run verify` | ⚠ Partial | `@huriro/desktop` (`lint`, `typecheck`, `test`, `build`, `gen:check`), `check:boundaries`, `check:licenses`, and `check:shared-code` (`70.2%`) all passed. Pre-existing env blocks: `@huriro/server:test` (needs `*_test` DB or `HURIRO_TESTCONTAINERS=1`) and `check:bundles` (missing `apps/platform/.output/public/index.html`). |
| Desktop unit tests | `bun --cwd apps/desktop test` | ☑ Pass | 154 pass, 0 fail (801 expect() calls, 30 files): origin validation, `huriro://` parser, IPC guards, tabs, hibernation, PiP, idle, capture queue, diagnostics redactor, MDM policy, additive TLS/mTLS, App Lock, security audit |
| Security audit | `bun --cwd apps/desktop run audit:security` | ☑ Pass | 21/21 checks passed: all 6 Electron Fuses, forbidden switches/bypass/telemetry/upload patterns, guarded `ipcMain` registrations, additive `setCertificateVerifyProc`, local-only `crashReporter`, preload size (`1248 B` gz `<= 15360 B`), lazy renderer chunks |
| Playwright `_electron` E2E | `bun --cwd apps/desktop run test:e2e` | ☑ Pass | 15/15 passed (31.3s): v1 core (1–6), tabs & split view (7), warm rail & badges (8), session restore (9), PiP mini-call bar (10), offline capture queue flush (11), Settings & redacted diagnostics zip (12), MDM policy lock enforcement (13), App Lock overlay (14), hibernation cap & dirty exemption (15) |
| Cold-start, warm-switch & RAM bench | `bun --cwd apps/desktop run bench -- --runs=3` | ☑ Pass | Cold start median `793 ms` (`<= 1500 ms`), warm switch median `23.1 ms` (`<= 50 ms`), idle RAM `508 MB`, multi-tab idle RAM `1043.8 MB` (`totalTabs=11`, `warmTabs=6`, `hibernatedTabs=5`) |

---

## 2. Manual OS QA Matrix

Verify every row on physical/VM hardware against a packaged build from `.github/workflows/desktop-release.yml` before promoting a draft release to GA.

Legend: `☐` Pending · `☑` Pass · `⚠` Known limitation (document in release notes) · `✖` Fail (blocker)

| Capability | macOS `arm64` | macOS `x64` | Windows 11 `x64` | Windows 11 `arm64` | Linux Wayland | Linux X11 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Installer launch & first-run Server Picker | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Multi-server partition isolation (Cloud + self-hosted) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Offline cold-start & recovery diagnostics | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| WebAuthn Passkeys (Touch ID / Windows Hello / security key) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| External OAuth handoff (`huriro://auth/callback` + nonce) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| `huriro://` deep links (cold + warm launch) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| GetStream video meetings & huddles | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| 1080p screen sharing + system audio loopback | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| `powerSaveBlocker` prevents sleep during active call | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| System tray menu & close-to-tray behavior | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Unread badge count (`BADGE_CAP = 99`) & urgent bounce/flash | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Native OS notifications + click-to-route | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Global Quick Capture (`Cmd/Ctrl+Shift+Space`) & remap/disable | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Native menu / spellcheck locale sync / context menu | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Downloads (safe filename, progress, reveal in folder) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Native printing (docs / reports) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Sleep/wake (`system-resume`) sync reconnect | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Launch at Login toggle | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Custom titlebar insets & light/dark theme sync | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Signed auto-update (`N → N+1`, call-aware deferral) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Crash-loop rollback guard (2 crashes within 10 s) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |

### v2 Capabilities

| Capability | macOS `arm64` | macOS `x64` | Windows 11 `x64` | Windows 11 `arm64` | Linux Wayland | Linux X11 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Native Tab Strip (`Mod+T`/`W`/`Shift+T`/`1..9`) & Split View | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Session Restore (`tabs-state.json`, auth callback sanitization) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Warm Multi-Server Rail (`Cmd/Ctrl+Shift+1..9`) & Cross-Server Badges | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Idle Tab Hibernation & Exemptions (call, dirty, download, pinned) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Floating PiP Mini-Call Bar (audio huddle + video PiP modes) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Call-Scoped Global Mute / Push-to-Talk Shortcut (`Cmd/Ctrl+Shift+M`) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| OS Idle Availability Sync (`powerMonitor`, ADR-0035) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Actionable Native Notifications (inline reply + R2 / waiting-room actions) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Offline Quick Capture Queue (`safeStorage`) & File Drop | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Desktop Settings Window & Redacted Diagnostics Export (`.zip`) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Enterprise MDM Policy Overrides (plist / Registry / `/etc` JSON) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Additive Custom CA Pinning & mTLS Client Cert Picker | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Corporate Proxy Configuration & `safeStorage` Proxy Auth | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Optional Biometric / Passphrase App Lock & Notification Redaction | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Local-Only Crash Minidumps (`uploadToServer: false`) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |

---

## 3. Feature Parity Checklist (100% `apps/platform` Parity)

| Product Area | Verified on Desktop | Notes |
| :--- | :---: | :--- |
| Tasks (boards, list, filters, optimistic sync) | ☐ | |
| Docs (TipTap v3 + Yjs collab, IME, inline images, slash menu) | ☐ | |
| Chat (channels, threads, unread badges, notifications) | ☐ | |
| Mail (sandboxed HTML body iframe denies permissions) | ☐ | |
| Whiteboards (PixiJS 8 WebGL2 pan/zoom, SVG export) | ☐ | |
| Databases (views, inline editing, formulas) | ☐ | |
| AI Assistant (drawer, streaming, approvals) | ☐ | |
| Meetings & Huddles (GetStream WebRTC, 1080p screen share) | ☐ | |

---

## 4. Platform Caveats & Signing Status

- **macOS unsigned builds:** Until `CSC_LINK`, `CSC_KEY_PASSWORD`, and Apple notary secrets are configured in GitHub Actions, Squirrel.Mac auto-updates are inactive on macOS and users upgrade manually via `.dmg`.
- **Windows unsigned builds:** Until `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` are configured, SmartScreen displays an unrecognized-app warning; differential NSIS updates run with `verifyUpdateCodeSignature: false`.
- **Linux Wayland:** Screen capture delegates to XDG Desktop Portal / PipeWire; global shortcuts depend on compositor support for the GlobalShortcuts portal and surface status in desktop preferences.

---

## 5. GA Sign-Off

- **Release version / tag:** `desktop-v______`
- **Electron version:** `45.7.0`
- **Verified cold start (median):** `793 ms` (budget `<= 1500 ms`, Windows dev run)
- **Verified warm server switch (median):** `23.1 ms` (budget `<= 50 ms`, Windows dev run)
- **Verified idle RAM ratio:** `______ ×` (single-window working set `508 MB`; budget `<= 1.4×` — verify with `--compare-chromium` on each OS)
- **Verified multi-tab hibernation RAM:** `1043.8 MB` (`totalTabs=11`, `warmTabs=6`, `hibernatedTabs=5`)
- **QA Owner:** ______________________ · **Date:** ____________
- **Security Reviewer:** ______________________ · **Date:** ____________
