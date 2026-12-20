# Huriro Desktop (`apps/desktop`)

Electron hosted-origin desktop shell for Huriro Cloud and self-hosted Huriro instances (`ADR-0044`, [`docs/plan/desktop-app-plan.md`](../../docs/plan/desktop-app-plan.md)).

## Local Development

```bash
bun --cwd apps/desktop run build
bun --cwd apps/desktop test
```

## Verification & Launch Readiness (Phase 5)

```bash
bun --cwd apps/desktop test                 # Unit tests (src/**/*.test.ts)
bun --cwd apps/desktop run audit:security   # Security fuses, IPC guards, forbidden flags, preload bundle check
bun --cwd apps/desktop run test:e2e         # Playwright _electron E2E suite (builds first)
bun --cwd apps/desktop run bench -- --runs=3 # Cold-start & idle RAM benchmark (§18.2)
```

For manual cross-OS QA sign-off (macOS `arm64`/`x64`, Windows 11, Linux Wayland + X11) and the 100% feature parity checklist, see [`docs/plan/desktop-qa-checklist.md`](../../docs/plan/desktop-qa-checklist.md).

Configure optional dev overrides in `apps/desktop/.env` (generated schema lives in `@huriro/env/desktop`):

- `HURIRO_DESKTOP_DEFAULT_SERVER_URL` — default first-run origin (default: `https://app.huriro.xyz`).
- `HURIRO_DESKTOP_DEV_SERVER_URL` — local loopback HTTP dev server (only honored when unpackaged).
- `HURIRO_DESKTOP_UPDATE_URL` — optional custom HTTPS update feed (S3/R2/static host). When unset in dev, remote update checks are disabled; packaged builds default to GitHub Releases.
- `HURIRO_DESKTOP_CHANNEL` — `stable` (default) or `beta`.

## Packaging

From the repo root:

```bash
bun run desktop:package
```

Or unpacked directory output for local smoke inspection:

```bash
bun --cwd apps/desktop run package:dir
```

`electron-builder.yml` runs `scripts/after-pack.cjs` before signing to flip all six Electron security fuses (`@electron/fuses`).

## Auto-Updates & Rollback Guard

- **Channels:** `stable` (default) and `beta` (opt-in from **About & Updates**).
- **Schedule:** Checks 15 seconds after startup and every 4 hours thereafter, downloading silently in the background.
- **Call-aware deferral:** Restarts and `autoInstallOnAppQuit` are paused while an active meeting/huddle reports `setCallActive(true)`.
- **Crash-loop rollback guard:** Persists state in `userData/update-guard.json`. If a newly applied version crashes twice within 10 seconds of startup before stabilizing, automatic re-application of that version is blocked and the UI surfaces a recovery link to the previous release.

## Release CI Secrets

`.github/workflows/desktop-release.yml` runs on `desktop-v*` tags and manual `workflow_dispatch`, publishing a **draft** GitHub Release with CycloneDX SBOM, `SHA256SUMS.txt`, and build provenance attestation.

macOS and Windows currently ship **unsigned by default** (`notarize: false` and `verifyUpdateCodeSignature: false` in `electron-builder.yml`). Once you add the secrets below, the release workflow automatically enables signing, macOS notarization, and Windows update signature verification:

| Secret                 | Platform | Purpose                                                          |
| :--------------------- | :------- | :--------------------------------------------------------------- |
| `CSC_LINK`             | macOS    | Base64-encoded Developer ID Application `.p12` certificate       |
| `CSC_KEY_PASSWORD`     | macOS    | Password for `CSC_LINK`                                          |
| `APPLE_API_KEY`        | macOS    | App Store Connect API key (`.p8` path/contents) for `notarytool` |
| `APPLE_API_KEY_ID`     | macOS    | App Store Connect API Key ID                                     |
| `APPLE_API_ISSUER`     | macOS    | App Store Connect Issuer ID                                      |
| `WIN_CSC_LINK`         | Windows  | Base64-encoded Authenticode code-signing certificate (`.pfx`)    |
| `WIN_CSC_KEY_PASSWORD` | Windows  | Password for `WIN_CSC_LINK`                                      |

> **Unsigned platform notes:**
>
> - **macOS:** Squirrel.Mac in-app auto-updates require Developer ID signing. Until an Apple Developer account is configured, users update macOS builds by downloading the new `.dmg` manually (and may need to right-click → Open or approve in Privacy & Security on first launch).
> - **Windows:** Unsigned NSIS installers and in-app updates work out of the box with `verifyUpdateCodeSignature: false`, though Windows SmartScreen will display an unrecognized-app warning until Authenticode signing is configured.
