## Summary

<!-- Describe what this PR changes and why. Link related issues or discussions. -->

Closes #

## Type of Change

- [ ] Bug fix (`fix`)
- [ ] New feature (`feat`)
- [ ] Refactor / cleanup (`refactor`)
- [ ] Documentation (`docs`)
- [ ] Build / CI / dependencies (`ci`, `chore`)

## Verification & Checks

- [ ] `bun run verify` passes locally (lint, typecheck, unit tests, build, gen:check, boundaries, licenses, bundles, shared-code)
- [ ] If touching `packages/db`, permissions, or `apps/server`: RLS coverage (`bun test packages/test-utils`) and server integration tests pass against PostgreSQL 19
- [ ] If adding a DB migration: expand → migrate → contract followed and rollback note included
- [ ] If making a cross-cutting architectural decision: ADR added under `docs/adr/`

## DCO Sign-Off

- [ ] All commits include a `Signed-off-by` trailer (`git commit -s`) certifying the [Developer Certificate of Origin](https://developercertificate.org/) per [CONTRIBUTING.md](CONTRIBUTING.md)
