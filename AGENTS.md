# Huriro

A secure, self-hostable, modular workspace platform. Monorepo: Bun workspaces

- Turborepo. This file is the map; package-level `AGENTS.md` files carry
  per-package rules. `docs/plan/` is the source of truth (§ = section there);
  `docs/adr/` records decisions.

## Commands

| Command                        | Purpose                                                                                                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun install`                  | install all workspaces                                                                                                                                                                            |
| `bun run verify`               | the gate: lint + typecheck + test + build + gen:check + boundaries + licenses + bundles + shared-code                                                                                             |
| `bun run dev`                  | dev (turbo)                                                                                                                                                                                       |
| `bun run migrate`              | apply DB migrations                                                                                                                                                                               |
| `bun run doctor`               | instance preflight checks                                                                                                                                                                         |
| `bun run check:bundles`        | enforce initial web entry shell `<= 200 KB` gzip and lazy editor chunks                                                                                                                           |
| `bun run check:shared-code`    | enforce `>= 60%` shared TypeScript client LOC in `packages/*`                                                                                                                                     |
| `bun run dr:drill`             | disaster recovery rehearsal (`--live` runs PG19 restore & RLS drill)                                                                                                                              |
| `bun run chaos:smoke`          | Valkey RESP2 pub/sub failover + API rate limiter smoke test                                                                                                                                       |
| `bun run bench:client`         | client render/sync benchmark harness (`apps/platform/scripts/bench-client.ts`)                                                                                                                                           |
| `bun run bench:g7`             | Gate G7 server benchmark — boot payload weight + bulk-task ingest p95 (`apps/server/scripts/g7-bench.ts`); on Windows/Docker Desktop add ~1.5 ms per query round trip when reasoning about budgets                            |
| `bun test packages/test-utils` | RLS/integration suite (needs `DATABASE_URL` pointing at a `*_test` database — the dev DB is refused — or `HURIRO_TESTCONTAINERS=1`; if ryuk can't pull, also `TESTCONTAINERS_RYUK_DISABLED=true`) |

## Layout

- `apps/server` — one image, three roles (api/worker/realtime) + `huriro` CLI.
- `apps/platform` — Vite + React 19 + Tailwind v4 app; `components/ui` shadcn-contract set, app shell, PWA, Storybook.
- `apps/admin` — Cloud-only (`HURIRO_MODE=cloud`) internal ops SPA (Vite+ + TanStack Router/Query/Table + `@huriro/ui`).
- `apps/marketing` — TanStack Start marketing site, fully prerendered to static HTML for Cloudflare Pages.
- `apps/docs` — Fumadocs documentation site on TanStack Start, fully prerendered to static HTML for Cloudflare Pages.
- `apps/mobile` — Expo SDK 58 + Expo Router + Uniwind + `heroui-native` offline-first mobile app (EAS + Maestro).
- `packages/ui` — shared shadcn-contract Radix primitives (`@huriro/ui/*` subpath exports).
- `packages/config` — shared tsconfig/biome/boundary rules.
- `packages/design-tokens` — DTCG token JSON → css/tailwind/rn/docs; `gen` + `gen:check`.
- `packages/i18n` — Lingui catalogs + typed `t()` + generated pseudo-locale.
- `packages/contracts` — wire schemas (TypeBox): problem+json, pagination.
- `packages/env` — env validation (zod + t3-env), one module per app; `genenv` emits `.env.example`.
- `packages/domain` — PURE core: permission catalog, roles, `can()` policy.
- `packages/editor` — shared TipTap v3 + Yjs schema, Markdown/Y.Doc converters, relative anchors, HTML/URL sanitizer.
- `packages/whiteboard` — pure-TS headless whiteboard core (Yjs schema, ops, geometry, rbush spatial index, strokes, SVG export).
- `packages/db` — Drizzle schema + raw SQL migrations + `withWorkspace` + runner.
- `packages/sync-client` — shared optimistic offline-first sync engine, IndexedDB & SQLite replica storage.
- `packages/test-utils` — factories, DB harness, the RLS coverage test.
- `infra/` — compose stack, postgres image (19 + pgvector + pgBackRest).
- `docs/plan`, `docs/adr`, `scripts/` — plan sections, ADRs, repo tooling.

## Hard boundaries (enforced by dependency-cruiser)

- Apps never import other apps. Packages never import apps.
- `domain` is pure: no fs, fetch, db, clock, or randomness.
- `db` owns all schema/SQL. `contracts` owns wire types.
- Only a module's `index.ts` may be imported cross-module.

## Non-negotiables (CI gates + review)

1. Every tenant table: `workspace_id`, composite `(workspace_id, id)` target,
   ENABLE+FORCE RLS, an entry in `test-utils/src/rls.ts`, deny-path tests.
2. All app traffic runs as `huriro_app` inside `withWorkspace`/`withSystem`.
3. Writes: domain rows + outbox + audit in ONE tx; cursor allocated last.
4. Errors are problem+json (§16.2); no stack traces/SQL/secrets in responses.
5. No secrets in code, env dumps, logs, or client bundles — `*_FILE` only.
6. Migrations are expand→migrate→contract, each with a rollback note.
7. New table ⇒ RLS classification entry; new permission ⇒ matrix test row.
8. `bun run verify` green before merge; ADRs for cross-cutting decisions.
