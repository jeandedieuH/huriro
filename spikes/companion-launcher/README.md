# Huriro Companion Launcher Spike (`V2-P6`)

Time-boxed, **decoupled** prototype evaluating a lightweight Quick Capture, Search, and Agent Approval sidekick against Huriro's REST / OpenAPI 3.1 endpoints ([desktop-app-v2-plan.md](../../docs/plan/desktop-app-v2-plan.md) §6 & §8, [ADR-0045](../../docs/adr/0045-companion-launcher-spike.md)).

## Isolation Guarantees

- Lives **outside** `apps/*` and `packages/*` workspaces — zero impact on monorepo builds, bundles, or CI release artifacts.
- Zero shared UI code with `apps/desktop`, zero Electron, zero webview, zero Yjs, zero WebRTC.
- Zero external dependencies — pure TypeScript + Bun built-ins.

## Endpoints Exercised

- RFC 8628 device flow: `POST /api/auth/device/code` and `POST /api/auth/oauth2/token`
- Quick Capture: `POST /api/v1/agent/tools/tasks.create` and `POST /api/v1/agent/tools/docs.create` (with `Idempotency-Key`)
- Unified Search: `POST /api/v1/agent/tools/search.unified`
- Approval Status: `POST /api/v1/agent/tools/approvals.status`

> **Note:** Human R2 approval _decisions_ (`POST /api/v1/approvals/:id/decide`) currently require a cookie session (`session + approval.decide`), so this REST-only prototype can inspect approval status but cannot submit decisions without a future audience expansion (documented in [ADR-0045](../../docs/adr/0045-companion-launcher-spike.md)).

## Commands

```bash
bun test spikes/companion-launcher
bun spikes/companion-launcher/src/bench.ts
bun spikes/companion-launcher/src/launcher.ts metrics
```

## Outcome

See [ADR-0045](../../docs/adr/0045-companion-launcher-spike.md) for the candidate evaluation matrix, measured RSS/latency numbers, and the **No-Go** recommendation for Huriro Desktop v2 GA.
