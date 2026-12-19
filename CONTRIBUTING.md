# Contributing to Huriro

Thank you for contributing to Huriro! Whether you are fixing a bug, improving documentation, hardening security, or adding a feature, this guide covers our setup, engineering rules, and review expectations.

Before diving in, read [`AGENTS.md`](AGENTS.md) for the full monorepo map, architectural boundaries, and non-negotiable invariants.

## Licensing & Developer Certificate of Origin (DCO)

Per [ADR-0015](docs/adr/0015-license.md):

- **Server, web, mobile, and core packages** are licensed under **AGPL-3.0-only** ([`LICENSE`](LICENSE)).
- **`@huriro/cli`**, **`@huriro/design-tokens`**, and generated MCP tool schemas / OpenAPI specifications are licensed under **MIT** ([`packages/cli/LICENSE`](packages/cli/LICENSE), [`packages/design-tokens/LICENSE`](packages/design-tokens/LICENSE)).
- **No CLA — DCO required**: Every commit in a pull request must include a `Signed-off-by` trailer certifying the [Developer Certificate of Origin (v1.1)](https://developercertificate.org/).

Sign off commits automatically with `-s`:

```sh
git commit -s -m "feat(tasks): support keyboard card reordering"
```

If you forgot `-s` on your last commit:

```sh
git commit --amend --no-edit -s
```

Pull requests without DCO sign-off on all commits will fail the `dco` check in CI.

## Prerequisites

- **Bun**: `>= 1.5.0`
- **Node.js**: `>= 24.22.3`
- **Docker** (optional, required for PostgreSQL 19 + `pgvector` integration/RLS tests and Compose smoke tests)

## Local Development

```sh
git clone https://github.com/jeandedieuH/huriro.git
cd huriro
bun install
bun run dev
```

### Verification Gate

Every pull request must pass the repository verification gate before merge:

```sh
bun run verify
```

`bun run verify` runs:
1. `turbo lint` (Biome format + lint)
2. `turbo typecheck`
3. `turbo test` (unit tests without database)
4. `turbo build`
5. `turbo run gen:check` (generated tokens, CLI commands, API schemas)
6. `bun run check:boundaries` (`dependency-cruiser` architectural rules)
7. `bun run check:licenses` (dependency license allowlist)
8. `bun run check:bundles` (web initial bundle budget)
9. `bun run check:shared-code` (shared package LOC threshold)

### Database & RLS Integration Tests

Integration and Row-Level Security tests require PostgreSQL 19 with `pgvector` (`halfvec`):

```sh
# Point DATABASE_URL to a dedicated *_test database (dev DBs are refused),
# or use Testcontainers:
HURIRO_TESTCONTAINERS=1 bun test packages/test-utils
bun test --cwd apps/server --timeout 30000
```

## Engineering Rules

1. **Respect module boundaries**: Apps never import other apps; packages never import apps; `packages/domain` stays pure (no fs, fetch, db, clock, or randomness); cross-module imports go through `index.ts`.
2. **Multi-tenant safety**: Every tenant table needs `workspace_id`, composite `(workspace_id, id)` targeting, `ENABLE + FORCE ROW LEVEL SECURITY`, an entry in `packages/test-utils/src/rls.ts`, and deny-path tests.
3. **One-transaction writes**: Domain rows, outbox entries, and audit rows commit in a single transaction, allocating the sync cursor last.
4. **Migrations**: Follow expand → migrate → contract and include a rollback note.
5. **Dependencies**: New dependencies must pass `bun run check:licenses` ([allowlist](scripts/check-licenses.ts)). MIT packages (`packages/cli`, `packages/design-tokens`) may only pull permissive dependencies.
6. **Commit messages**: Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `ci:`).

## Pull Request Process

1. Open an issue or start a discussion in [GitHub Discussions](https://github.com/jeandedieuH/huriro/discussions) for large architectural changes (and record cross-cutting decisions as an ADR under `docs/adr/`).
2. Create a focused branch from `main` and commit with `-s` (DCO).
3. Run `bun run verify` (and integration/RLS tests if touching `packages/db`, `apps/server`, or permissions).
4. Fill out the pull request template completely.

## Reporting Security Issues

Do **not** open public issues for security vulnerabilities. Follow [`SECURITY.md`](SECURITY.md).
