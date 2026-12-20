# ADR-0045: Ultra-Light Companion Launcher Spike (`V2-P6`)

- **Status:** Accepted — **No-Go** (Defer standalone companion binary for v2 GA)
- **Date:** 2026-12-20
- **Plan refs:** [desktop-app-v2-plan.md](../plan/desktop-app-v2-plan.md) §6 & §8 (V2-P6), [06-technology-stack.md](../plan/06-technology-stack.md) §6.1 & §6.5, [ADR-0021](./0021-cli-and-agent-api-keys.md), [ADR-0044](./0044-electron-desktop-shell.md)
- **Prototype:** [`spikes/companion-launcher/`](../../spikes/companion-launcher/) (decoupled, outside workspaces)

## Context

Huriro Desktop v2 ([desktop-app-v2-plan.md](../plan/desktop-app-v2-plan.md) §6) scoped an optional, time-boxed spike (**V2-P6**) to evaluate shipping a standalone `~10–20 MB` (`< 25 MB` target) menubar/tray **Quick Capture, Search & Agent Approval** sidekick alongside `apps/desktop` (Electron `45.x`).

Any companion binary must remain strictly decoupled from `apps/desktop` (zero shared UI code, zero webview, zero Yjs, zero WebRTC) and communicate exclusively with Huriro's documented REST / OpenAPI 3.1 endpoints using RFC 8628 device flow or scoped `hrk_` workspace API keys ([ADR-0021](./0021-cli-and-agent-api-keys.md)).

## Candidate Evaluation Matrix

| Candidate | Idle RAM | Stack & Supply Chain (§6.1 / §6.5) | UI / Maintenance Cost | Assessment |
| :--- | :--- | :--- | :--- | :--- |
| **1. `anomalyco/rune`** (MIT, GPU-rendered Rust) | ~10–22 MB | Fails §6.5 stability/blast-radius gates (pre-release, pins `dev` git revisions with workspace patches, does not accept PRs) and conflicts with §6.1 (Rust remains deferred) | New Rust toolchain, separate release/signing pipeline, zero code reuse with TS monorepo | **Rejected** |
| **2. Native OS tray utility** (SwiftUI `MenuBarExtra` / WinUI 3 / GTK4 + libayatana) | ~10–20 MB | Native OS SDKs; satisfies §6.5 dependency hygiene | Triples non-TS UI implementations, platform build runners, code signing, and notarization overhead for a narrow sidekick | **Rejected for v2 GA** |
| **3. Electron-only Quick Capture** (`apps/desktop` v2 hibernated tray mode) | Higher than `< 25 MB` standalone, bounded via `hibernation-policy.ts` | 100% TypeScript, already built and audited under [ADR-0044](./0044-electron-desktop-shell.md) (6 Fuses, `safeStorage`, `capture-queue.ts`, actionable notifications) | Zero additional binary, installer, auto-updater, or signing surface | **Recommended (No-Go on second binary)** |

## Prototype Findings & Measured Numbers

A decoupled headless REST prototype was built in [`spikes/companion-launcher/`](../../spikes/companion-launcher/) using pure TypeScript + Bun built-ins (zero external dependencies) to validate the REST contract and establish a memory/latency baseline.

Measured via `bun spikes/companion-launcher/src/bench.ts` (Windows, Bun `1.5.0`, in-process loopback mock server):

| Metric | Value | Note |
| :--- | :--- | :--- |
| Target idle RSS | `< 25 MB` | Plan §6 goal |
| Baseline RSS / heapUsed / heapTotal | `14.75 MB` / `1.36 MB` / `1.36 MB` | Headless Bun process before dispatch |
| Post-dispatch RSS / heapUsed / heapTotal | `17.69 MB` / `0.78 MB` / `1.39 MB` | After 4 round-trips + mock `Bun.serve` (`meetsRssTarget: true`) |
| Total dispatch latency (4 commands) | `3.49 ms` | Loopback HTTP round-trips |
| `capture task` (`tasks.create`) | `2.58 ms` | Includes `Idempotency-Key` |
| `capture note` (`docs.create`) | `0.35 ms` | Includes `Idempotency-Key` |
| `search` (`search.unified`) | `0.32 ms` | Read-only query |
| `approval` (`approvals.status`) | `0.22 ms` | Status inspection only |

Unit tests (`bun test spikes/companion-launcher`) pass: `9 pass, 0 fail` across origin validation, RFC 8628 device flow (`authorization_pending` → `slow_down` → token), `Idempotency-Key` writes, `401`/`403` error handling with secret redaction, `SecretStore` persistence, and end-to-end local dispatch.

> **Caveat:** These numbers measure a *headless* runtime with no native GUI toolkit, tray daemon, global hotkey listener, or GPU compositor. A real menubar GUI adds windowing/compositor overhead on top of this baseline.

## Server Auth & API Gap Discovered

Inspecting [`apps/server/src/modules/agents/index.ts`](../../apps/server/src/modules/agents/index.ts) exposed a key boundary constraint for any standalone companion launcher:

- **Works today via bearer token (`hrk_` or RFC 8628 device flow, audience `/api/v1/agent`):**
  - `POST /api/v1/agent/tools/tasks.create`
  - `POST /api/v1/agent/tools/docs.create`
  - `POST /api/v1/agent/tools/search.unified`
  - `POST /api/v1/agent/tools/approvals.status`
- **Blocked today for standalone bearer clients:**
  - Human R2 approval *decisions* (`POST /api/v1/approvals/:id/decide`) are mounted under `workspaceDerive(sql, auth)` and require a **cookie session + `approval.decide`**. Under [ADR-0019](./0019-agent-credentials-and-audience.md)'s audience split, agent bearer tokens cannot decide approvals.

Therefore, shipping one-click R2 approvals in a standalone companion binary would first require a separate ADR and server change introducing a human-scoped bearer/device-flow audience (distinct from `/api/v1/agent`).

## Decision

**No-Go for Huriro Desktop v2 GA.** Do not ship a standalone companion launcher binary.

Huriro Desktop v2 already covers the core productivity loop inside `apps/desktop`:
- Always-available offline Quick Capture (`Cmd/Ctrl+Shift+Space`) backed by encrypted [`capture-queue.ts`](../../apps/desktop/src/main/capture-queue.ts) (`safeStorage`) and automatic flush.
- Actionable native notifications (inline reply + one-click R2/waiting-room actions) using the authenticated hosted-origin session.
- Aggressive idle resource management via [`hibernation-policy.ts`](../../apps/desktop/src/main/hibernation-policy.ts) (30 min tab / 60 min background server hibernation, default `maxWarmViews = 6`).

### Re-Open / Go Criteria

Re-evaluate a standalone companion binary only if **all** of the following hold after v2 GA:

1. Measured post-GA user feedback shows strong demand for sub-25 MB idle Quick Capture that hibernated Electron tray mode fails to satisfy.
2. A server-side human-scoped bearer/device-flow audience (separate from `/api/v1/agent`) is approved so R2 approval decisions work safely without browser cookies.
3. Either a single cross-OS GUI framework passes all [§6.5](../plan/06-technology-stack.md) adoption gates, or maintainers explicitly budget per-OS native tray apps (SwiftUI / WinUI 3 / GTK4) with separate release/signing pipelines.
