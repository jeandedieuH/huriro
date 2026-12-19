<div align="center">
  <img src="apps/marketing/public/brand/icon.svg" alt="Huriro mark" width="76" height="76" />
  <h1>Huriro</h1>
  <p><strong>A secure, self-hostable, modular workspace platform — self-host first, cloud-ready.</strong></p>
  <p>
    Tasks &amp; Projects · Collaborative Docs · Whiteboards · Team Chat · Shared Inbox · AI Agents &amp; MCP
  </p>

  <p>
    <a href="https://github.com/jeandedieuH/huriro/actions/workflows/ci.yml">
      <img src="https://github.com/jeandedieuH/huriro/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/license-AGPL--3.0--only%20%2F%20MIT-blue.svg" alt="License: AGPL-3.0-only / MIT" />
    </a>
    <a href="https://github.com/jeandedieuH/huriro/releases">
      <img src="https://img.shields.io/github/v/release/jeandedieuH/huriro?include_prereleases" alt="Latest Release" />
    </a>
    <a href="https://docs.huriro.xyz">
      <img src="https://img.shields.io/badge/docs-docs.huriro.xyz-0f172a.svg" alt="Documentation" />
    </a>
    <a href="https://github.com/jeandedieuH/huriro/discussions">
      <img src="https://img.shields.io/github/discussions/jeandedieuH/huriro" alt="GitHub Discussions" />
    </a>
  </p>

  <p>
    <a href="https://huriro.xyz">Website</a> ·
    <a href="https://docs.huriro.xyz">Documentation</a> ·
    <a href="#self-host-quickstart">Self-Host</a> ·
    <a href="#local-development">Develop</a> ·
    <a href="CONTRIBUTING.md">Contributing</a> ·
    <a href="SECURITY.md">Security</a>
  </p>
</div>

---

## Why Huriro?

Most teams stitch together separate tools for issue tracking, wikis, chat, customer email, and whiteboards—then bolt AI agents onto each silo with inconsistent permissions. **Huriro** unifies them on one permission-aware work graph:

- **Tasks & Projects** — Projects, cycles, labels, sub-tasks, relations, list & board views, saved filters, and Linear/GitHub importers.
- **Collaborative Docs** — Real-time CRDT co-editing (TipTap + Yjs + Hocuspocus), checkpoints, named versions, anchored comments, and Markdown/Notion import.
- **Whiteboards** — Infinite canvas built on an in-house headless Yjs spatial engine with vector export.
- **Chat & Huddles** — Channels, threads, presence/availability, notifications, and live huddles.
- **Shared Team Inbox** — Customer email attached directly to workspace tasks, docs, and permissions.
- **Agent-Native (MCP & CLI)** — One typed tool registry drives the MCP server, public OpenAPI endpoints, in-app assistant, and [`@huriro/cli`](packages/cli), with scoped agent principals and human-in-the-loop write approvals.
- **Local-First & Offline Mobile** — Client replicas persisted in OPFS/IndexedDB (web) and SQLite (Expo React Native mobile app) driven by a commit-safe monotonic change log.
- **Security & Multi-Tenancy** — PostgreSQL 19 Row-Level Security (`ENABLE + FORCE RLS`) on every tenant table, Better Auth (passkeys, TOTP, OAuth 2.1, API keys), single-transaction outbox + audit writes, and zero license-key gating.

---

## Self-Host Quickstart

Run the entire Huriro stack (UI, API, background worker, `/ws` + `/collab` realtime WebSockets, PostgreSQL 19 + `pgvector`, and Caddy automatic HTTPS) with prebuilt multi-arch (`amd64` + `arm64`) container images:

```sh
curl -fsSL https://get.huriro.xyz/install.sh | sh -s -- --domain workspace.example.com
```

Or step by step with Docker Compose:

```sh
mkdir huriro && cd huriro
curl -fsSL https://get.huriro.xyz/compose.yml -o compose.yml
docker compose run --rm --no-deps -v "$PWD:/work" huriro init --domain workspace.example.com --dir /work
docker compose up -d
curl -fsS https://workspace.example.com/readyz
```

Enable optional services at any time:

```sh
docker compose --profile valkey --profile clamav --profile storage up -d
```

Deployment guides and blueprints for **BYO reverse proxy**, **Coolify**, **Dokploy**, **Fly.io**, **Helm / Kubernetes**, **Railway**, and **Render** live in [`deploy/`](deploy/) and on [docs.huriro.xyz](https://docs.huriro.xyz).

---

## Architecture Overview

- **Single server image, three roles**: `apps/server` runs as `all-in-one` for small self-hosts or splits cleanly into `api`, `worker`, and `realtime` roles (`ADR-0018`).
- **PostgreSQL 19 + `pgvector`**: Relational data, `ltree`, full-text/trigram search, `halfvec` embeddings, `pg-boss` jobs, and RLS enforcement under the restricted `huriro_app` role.
- **Resilient realtime**: WebSockets carry lightweight invalidation signals while clients pull authorized deltas over HTTP (`ADR-0004`, `ADR-0037`). Valkey pub/sub is optional and fails over automatically.

---

## Local Development

### Prerequisites

- **Bun** `>= 1.5.0`
- **Node.js** `>= 24.22.3`
- **Docker** (for PostgreSQL 19 + `pgvector` integration/RLS tests and Compose smoke checks)

### Setup & Verification

```sh
git clone https://github.com/jeandedieuH/huriro.git
cd huriro
bun install
bun run dev
```

Run the full verification gate (lint, typecheck, unit tests, build, codegen drift, module boundaries, license allowlist, bundle budgets, and shared-code checks):

```sh
bun run verify
```

Run database migrations, RLS coverage, and server integration tests against PostgreSQL 19:

```sh
# Using Testcontainers:
HURIRO_TESTCONTAINERS=1 bun test packages/test-utils
bun test --cwd apps/server --timeout 30000

# Or point DATABASE_URL at a dedicated *_test database:
DATABASE_URL=postgres://postgres:postgres@localhost:5432/huriro_test bun test packages/test-utils
```

Run [`infra/compose/compose.yml`](infra/compose/compose.yml) from source:

```sh
bun apps/server/src/index.ts init --domain localhost
docker compose -f infra/compose/compose.yml up -d --build
bun run doctor
```

---

## Monorepo Map

| Path | Purpose | License |
| :--- | :--- | :--- |
| [`apps/server`](apps/server) | Elysia API, background worker, realtime server, and server CLI | AGPL-3.0-only |
| [`apps/platform`](apps/platform) | Web application (Vite + React 19 + Tailwind v4 + shadcn) | AGPL-3.0-only |
| [`apps/mobile`](apps/mobile) | Offline-first mobile app (Expo SDK 58 + Expo Router + Uniwind) | AGPL-3.0-only |
| [`apps/admin`](apps/admin) | Cloud operations console (`HURIRO_MODE=cloud`) | AGPL-3.0-only |
| [`apps/marketing`](apps/marketing) | Static marketing site ([huriro.xyz](https://huriro.xyz)) | AGPL-3.0-only |
| [`apps/docs`](apps/docs) | Static documentation site ([docs.huriro.xyz](https://docs.huriro.xyz)) | AGPL-3.0-only |
| [`packages/cli`](packages/cli) | User/agent client CLI (`huriro`), standalone binaries | **MIT** |
| [`packages/design-tokens`](packages/design-tokens) | DTCG tokens → CSS, Tailwind, React Native, docs | **MIT** |
| [`packages/agent-tools`](packages/agent-tools) | Unified tool registry (generated MCP & OpenAPI schemas are **MIT**) | AGPL-3.0-only |
| [`packages/domain`](packages/domain) | Pure permission catalog, roles, and `can()` policy | AGPL-3.0-only |
| [`packages/db`](packages/db) | Drizzle schema, SQL migrations, `withWorkspace` runner | AGPL-3.0-only |
| [`packages/contracts`](packages/contracts) | TypeBox wire schemas, DTOs, error codes | AGPL-3.0-only |
| [`packages/editor`](packages/editor) | Shared TipTap v3 + Yjs schema, converters, sanitizers | AGPL-3.0-only |
| [`packages/whiteboard`](packages/whiteboard) | Headless Yjs whiteboard core, spatial index, SVG export | AGPL-3.0-only |
| [`packages/sync-client`](packages/sync-client) | Offline-first sync engine, OPFS/IndexedDB & SQLite replicas | AGPL-3.0-only |
| [`packages/ui`](packages/ui) | Shared Radix / shadcn-contract UI primitives (`@huriro/ui`) | AGPL-3.0-only |
| [`packages/i18n`](packages/i18n) | Lingui catalogs and typed `t()` helpers | AGPL-3.0-only |
| [`packages/env`](packages/env) | Per-app Zod / t3-env schemas and `.env.example` generator | AGPL-3.0-only |
| [`packages/config`](packages/config) | Shared TypeScript, Biome, and `dependency-cruiser` rules | AGPL-3.0-only |
| [`packages/test-utils`](packages/test-utils) | DB harness, factories, and RLS coverage suite | AGPL-3.0-only |

See [`AGENTS.md`](AGENTS.md) for architectural boundaries and contributor invariants, [`docs/plan/`](docs/plan/) for the system specification, and [`docs/adr/`](docs/adr/) for architecture decision records.

---

## Contributing, Security & Community

- **Questions & Ideas**: Start a thread in [GitHub Discussions](https://github.com/jeandedieuH/huriro/discussions).
- **Bugs & Feature Requests**: Use our [issue templates](https://github.com/jeandedieuH/huriro/issues/new/choose).
- **Pull Requests**: Read [`CONTRIBUTING.md`](CONTRIBUTING.md). All commits require a [DCO](https://developercertificate.org/) `Signed-off-by` trailer (`git commit -s`).
- **Security**: Report vulnerabilities privately via [GitHub Private Vulnerability Reporting](https://github.com/jeandedieuH/huriro/security/advisories/new) or `security@huriro.xyz` — see [`SECURITY.md`](SECURITY.md).
- **Code of Conduct**: See [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

---

## License & Trademarks

- Server and applications (`apps/*`, core `packages/*`): **[AGPL-3.0-only](LICENSE)**
- Integrator tooling ([`@huriro/cli`](packages/cli/LICENSE), [`@huriro/design-tokens`](packages/design-tokens/LICENSE), and generated MCP/OpenAPI schemas): **MIT**
- **Huriro** name and logo usage is governed by [`TRADEMARK.md`](TRADEMARK.md) (see [ADR-0015](docs/adr/0015-license.md)).
