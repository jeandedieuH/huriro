# Huriro Desktop GA QA Checklist & Launch Readiness (`ADR-0044`)

Companion sign-off document for [desktop-app-plan.md](./desktop-app-plan.md) Phase 5 and [18-client-platform-strategy.md](./18-client-platform-strategy.md) §18.2.

---

## 1. Automated Verification Record

| Gate | Command | Status | Notes |
| :--- | :--- | :--- | :--- |
| Monorepo gate | `bun run verify` | ☐ Pending / ☑ Pass | Lint, typecheck, test, build, `gen:check`, boundaries, licenses, bundles, shared-code |
| Desktop unit tests | `bun --cwd apps/desktop test` | ☐ Pending | Origin validation, `huriro://` parser, IPC guards, geometry, fuses, preferences, tray, screen share, OAuth, updater rollback, security audit |
| Security audit | `bun --cwd apps/desktop run audit:security` | ☐ Pending | Verifies all 6 Electron Fuses, zero forbidden flags/telemetry, guarded `ipcMain` registrations, clean preload bundles |
| Playwright `_electron` E2E | `bun --cwd apps/desktop run test:e2e` | ☐ Pending | Picker/bridge, offline recovery, deep links, Quick Capture, external/popup/IPC guards, multi-server partition isolation |
| Cold-start & RAM bench | `bun --cwd apps/desktop run bench -- --runs=3` | ☐ Pending | §18.2 budgets: cold start `<= 1.5 s`, idle RAM `<= 1.4×` equivalent Chromium tab |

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
- **Verified cold start (median):** `______ ms` (budget `<= 1500 ms`)
- **Verified idle RAM ratio:** `______ ×` (budget `<= 1.4×`)
- **QA Owner:** ______________________ · **Date:** ____________
- **Security Reviewer:** ______________________ · **Date:** ____________
