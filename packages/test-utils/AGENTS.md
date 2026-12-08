# @huriro/test-utils

Factories, the Testcontainers/`DATABASE_URL` harness, and the RLS coverage
test (§21.3, §4.2).

## Owns

- `db.ts` — `getTestDb()`: owner pool (fixture setup, bypasses RLS) + app pool
  (the owner connection started with `role=huriro_app`, the FORCE-RLS role
  under test). Never reset the real `huriro_app` password in tests: Postgres
  roles are cluster-global and doing so breaks dev databases sharing the
  cluster. `DATABASE_URL` wins; else Testcontainers
  when `HURIRO_TESTCONTAINERS=1`; else null → callers `skip()`. Env URLs must
  point at a database named `*_test` — anything else is refused (Bun auto-loads
  `apps/server/.env`, so tests would otherwise fill the DEV database with
  fixtures); `HURIRO_TEST_ALLOW_NON_TEST_DB=1` is the explicit escape hatch.
- `factories.ts` — typed builders (`aUser`, `aWorkspace` seeds system roles,
  `anAclEntry`, `seedTwoTenants`). Extend, don't hand-SQL fixtures.
- `rls.ts` + `rls.test.ts` — the table classification allowlist and the
  coverage assertions.

## The hard rule

**Every new `public` table must be classified in `rls.ts`** (tenant /
instance_rls / system) in the same PR that creates it — the coverage test fails
otherwise. That is the §4.2 "entry in the RLS coverage test" requirement.

## Never do

- Assertions never run through the owner pool (it bypasses RLS — worthless test).
- No shared global fixture state; factories use a per-process counter (§21.3).
