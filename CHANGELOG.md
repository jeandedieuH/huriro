# Changelog

All notable changes to **Huriro** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- 🐛 Keep remote audio playing when huddles are minimized and show a retry when joining fails.
- 🐛 Enable meeting boards by default for active Unlimited workspaces, while respecting explicit overrides.
- 🐛 Keep mobile microphone and camera controls in sync with the actual call when a device toggle fails.

### Performance

- ⚡ Tasks UI: memoized list rows and board cards with derived per-row store selectors — editing one task no longer re-renders the whole list (~40x faster single-task edit, ~100x faster keyboard focus moves in jsdom probes); the table view no longer scans rows quadratically for focus lookup.
- ⚡ Chat: memoized message items with stabilized workspace handlers and per-author availability computed once per member instead of per message — presence ticks dropped from seconds to milliseconds at large member counts; fixed a `useSyncExternalStore` identity-churn render loop in the shared collection hooks.
- ⚡ Sync client: replica persistence is debounced and batch-written (~78x cheaper per edit at 10k tasks), availability directory lookups are index-based, and initial workspace boot payloads are gzip-compressed server-side.
- ⚡ Whiteboard: the React overlay layer now reuses an incrementally-maintained element mirror instead of re-parsing the whole board on every revision (O(board) per pen-stroke segment before), and cursor/viewport awareness publishes flush their trailing position instead of dropping it.
- ⚡ Server: the bulk-task fast path removes a planner-defeating projects join (10x probe amplification at scale), reuses the UPDATE's own RETURNING rows instead of a second 200-row re-read, and skips unchanged label/module map re-reads — gate G7 bulk ingest p95 improved ~35% (374→242ms at 200 tasks/call over 50k tasks).

### Added

- ✨ Start a video huddle from the chat header’s huddle options.
- ✨ Marketing site visual refresh: hand-painted valley artwork (generated, self-hosted WebP) behind the hero and dusk final CTA, an interactive Board/List/Timeline workspace preview with assignee filter, a lazily-loaded “Watch demo” product tour dialog, generated team portraits inside product mocks, a studio illustration on /features, and a clearer pricing hero with plan-card highlights — all copy stays live HTML through the i18n catalog.

## [1.0.0] - 2026-12-14

First open-source GA release of Huriro (`v1.0.0`).

### Platform & Product

- **Identity, Tenancy & Security Spine**: Better Auth (email/password, passkeys, TOTP, OAuth 2.1, API keys), workspace RBAC + relational ACLs, PostgreSQL 19 Row-Level Security (`ENABLE + FORCE RLS`) on every tenant table, single-transaction outbox + audit writes, and `problem+json` error contracts.
- **Tasks & Projects**: Projects, statuses, labels, cycles, tasks, sub-tasks, relations, comments, list & board views, saved views, unified search, and Linear/GitHub Issues importers.
- **Collaborative Docs & Whiteboards**: TipTap v3 + Yjs + Hocuspocus collaborative rooms with checkpoints, named versions, anchored comments, Markdown/Notion import/export, and an in-house headless Yjs whiteboard engine (`@huriro/whiteboard`).
- **Chat, Huddles & Shared Inbox**: Real-time channels, threads, presence/availability, notifications, huddles/meetings, and connected shared team inbox attached to workspace items.
- **AI Agents, MCP & CLI**: Unified `@huriro/agent-tools` registry driving MCP tools, OpenAPI agent operations, and the MIT-licensed `@huriro/cli` (`huriro`) with device-flow login and human-in-the-loop write approvals.
- **Local-First Sync & Mobile**: Monotonic commit-safe change log, OPFS/IndexedDB web client replica (`@huriro/sync-client`), and offline-first Expo SDK 58 mobile app (`apps/mobile`).
- **Web, Docs, Marketing & Cloud Ops**: Vite + React 19 + Tailwind v4 web app (`apps/platform`), static Fumadocs documentation (`apps/docs`), static marketing site (`apps/marketing`), and Cloud ops console (`apps/admin`).

### Self-Hosting & Supply Chain

- **Unified Multi-Arch Images**: `huriro` (`api`, `worker`, `realtime`, and `all-in-one` roles) and `huriro-postgres` (PostgreSQL 19 + `pgvector` + `pgBackRest`) for `linux/amd64` and `linux/arm64`.
- **Deployment Blueprints**: Zero-clone Docker Compose (`deploy/compose/`), BYO reverse proxy, Coolify, Dokploy, Fly.io, Helm, Railway, and Render configurations.
- **Open-Source Governance**: AGPL-3.0-only root license, MIT licenses on `@huriro/cli` and `@huriro/design-tokens`, DCO enforcement, `TRADEMARK.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and `CONTRIBUTING.md`.
