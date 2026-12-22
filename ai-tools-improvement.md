# AI, Agent Tools, and CLI Release Improvement Plan

Prioritized pre-release review of the agent registry/dispatcher, client CLI, global assistant, and scoped AI for both Cloud and self-hosted deployments, with confirmed defects, runtime risks, fixes, and verification gates.

## Summary

The architecture is sound: one canonical registry (`packages/agent-tools`) feeds REST, MCP, CLI generation, OpenAPI, docs, and assistant tools; REST and MCP converge on the single dispatcher; Cloud and self-host share the same AI execution path with deployment-specific provider/credit policy. The main release risk is not the architecture but end-to-end correctness of ordinary first-use flows and write-application paths. I confirmed concrete release blockers in the documented CLI quickstart, undo safety, scoped evidence coverage, collaborative `docs.append`, MCP dependency wiring, generated OpenAPI completeness, assistant approval UI behavior, and scoped client output determinism. There are also runtime-critical risks around assistant-stream disconnects, Cloud credit reservations/refunds, approval-executing reconciliation, mobile/global assistant UX, and release artifacts that cannot be honestly certified from static review alone.

This document is the review and implementation plan only. It is written to the planning path first as required by Plan mode. No production code has been changed. Before any implementation, copy this file to the repository root as `ai-tools-improvement.md` (the user's requested location) and obtain approval for the staged fix sequence.

## Review scope and method

Reviewed these surfaces for Cloud and self-host parity:

- `packages/agent-tools` — registry invariants and manifest generation.
- `apps/server/src/modules/agents` — REST, MCP, dispatcher, principals, API keys, approvals, undo, audit, rate limits, consent, handlers.
- `packages/cli` — command generation, aliases, credentials, exit codes, idempotency, packaging/release workflow.
- `apps/server/src/modules/ai` — global assistant, gateway, redaction, cache/retention, credits, providers, scoped service/source/prompt/output pipeline.
- `apps/platform/src/features/ai-assistant` plus Tasks/Mail/Docs/Whiteboard/Chat scoped integrations.
- `apps/mobile` assistant/approval usage.
- Generated surfaces: `docs/api/openapi.json`, `docs/api/reference.md`, `docs/api/cli.md`, `docs/api/llms.txt`, `apps/server/src/api/llms-txt.gen.ts`, `packages/cli/src/generated/commands.ts`, docs-site generated reference content.
- Existing integration/unit/browser tests and release workflow.

Static verification already completed:

- Registry, handler, and generated CLI command inventories are exactly aligned: 47/47/47, no missing or extra names.
- No duplicate registry entries.
- 11 registry entries are marked `undoable`.
- The server boot-time `assertRegistryCoverage()` is present and agent handlers are registered 1:1.
- OpenAPI currently exposes only 18 agent tool POST operations, so 29 registry tools are missing from the generated OpenAPI path surface.

## Release decision

**Not ready for public release as-is.** The blockers below are small in count but high in impact because they affect the exact first-run and trust-critical paths a public evaluator will use: install CLI → login → select workspace → run a command; let the assistant act → inspect/undo/approve it; ask scoped AI to summarize/triage current content; rely on generated public API docs.

Recommended release gate: complete P0 fixes, pass the listed regression tests, run the Cloud/self-host runtime matrix, regenerate artifacts, then run `bun run verify` and the packaged CLI smoke test in a clean environment.

---

## P0 release blockers

### P0-1. Public CLI documentation quickstart fails or misleads first-time users

**Status:** confirmed by code inspection.

**Evidence**

- `apps/docs/content/cli/index.mdx` shows:
  - `huriro login --url https://huriro.example.com --write`
  - `huriro workspace use my-workspace`
  - `huriro queue`
- `packages/cli/src/index.ts` resolves the server only from `--url` or `HURIRO_URL` for each invocation; the login command does not persist a selected server independent of credentials.
- `huriro workspace use` also requires the server to be resolved again (`normalizeServer(flags['url'] ?? env.HURIRO_URL)`), so a literal copy/paste of the documented sequence cannot reliably target the logged-in server.
- The example uses slug `my-workspace`; the API path sends `X-Workspace-Id` as a UUID (`apps/server/src/modules/agents/index.ts` requires `format: 'uuid'`). `workspace use` stores the raw target without resolving slug → UUID.
- `login` does accept a UUID workspace and auto-selects exactly one membership, but it does not resolve a slug provided with `--workspace`; its multi-workspace error lists slugs while the required value is an ID.
- Generated CLI reference (`packages/cli/src/gen.ts`) similarly advertises `workspace use <id|slug>` although implementation only stores the raw target.
- `packages/cli/src/index.ts` exposes a `--profile` parser/global flag, but there is no profile-aware credential store behavior: credentials are keyed only by normalized server URL. Profiles are documented but ineffective.

**Impact**

First public users following docs may see `no server — pass --url`, use a slug that every tool call rejects as a non-UUID workspace header, or unknowingly overwrite one credential/profile with another. This is an evaluator-facing failure.

**Fix direction**

1. Decide the intended credential model before implementation:
   - Recommended: persist a per-profile server URL + workspace UUID in the credential store, or introduce a small config state keyed by profile/server.
   - Resolve workspace slugs to UUIDs during `login` and `workspace use` using `/api/v1/agent/workspaces`; store only UUID.
   - Make `workspace use` work without repeating `--url` when exactly one server/profile is configured; error clearly when ambiguous.
   - Either implement `--profile` end-to-end or remove it from public docs/generated reference for v1.
2. Update `apps/docs/content/cli/index.mdx` source and regenerate `docs/api/cli.md`/docs-site content.
3. Add integration coverage to `apps/server/src/integration/cli-m3.integration.test.ts` that copies the documented quickstart verbatim in a fresh config dir.

**Regression tests**

- Fresh store: documented three-command quickstart succeeds against a test server with a single workspace.
- Multi-workspace login with `--workspace <slug>` stores UUID and subsequent `queue` succeeds without repeating `--url`.
- `workspace use <slug>` resolves to UUID and does not require URL repetition when unambiguous.
- Two profiles on same server do not overwrite each other; no profile flag means default profile.
- Expired token refresh still writes the rotated refresh token before using access token.

---

### P0-2. Agent undo can roll back newer edits or fail incorrectly because versions are mishandled

**Status:** confirmed by code inspection.

**Evidence**

- `apps/server/src/modules/agents/service.ts` undo for `tasks.update`/`tasks.triage` calls `updateTask` with `version: before.version`.
- `before.version` is the pre-write version for `tasks.update`; after the original write, the row version has already incremented. Passing the old version makes normal immediate undo fail with the service's optimistic concurrency check rather than restoring.
- For `tasks.triage`, the undo entry stores `version: updated.version` — the post-write version — so immediate undo can succeed. But if any later legitimate edit increments the task version, the same undo token can no longer be applied. Worse, the current design conflates “restore only if untouched” with optimistic concurrency and does not produce a clear user-facing conflict outcome.
- Database-row undo uses a similarly versioned write; `docs.append` restore relies on `prepareRestoreDocVersion(..., false, ...)`, whose behavior must be runtime-verified for “only if no later edits”.
- `availability` undo data omits `version` in `before` even though the update service supports `expectedVersion`; current undo may overwrite concurrent status changes because it does not use a guarded expected version.

**Impact**

Undo is a trust feature surfaced directly in assistant cards. Incorrect undo either fails confusingly or destroys newer user work — both unacceptable for release.

**Fix direction**

1. Define explicit undo semantics per entity:
   - “Undo only if the entity has not changed since the agent write” should compare against the post-write version/hash, not the pre-write version.
   - If changed, fail closed with `conflict`/`undo_stale` and do not overwrite.
2. Store both `beforeVersion` and `afterVersion` (or a post-write content/version checkpoint) in undo entries.
3. Implement compare-and-set restore using the post-write version as expected version; use pre-write values only as restore payload.
4. Apply same semantics to tasks, triage, database rows, availability, doc append checkpoint restore, whiteboard added-element undo.
5. Expose a safe user-facing message in assistant undo cards and CLI output when undo is stale.

**Regression tests**

- Immediate undo of `tasks.update` succeeds and restores prior fields.
- Undo after a human/agent subsequent edit fails closed and preserves the newer edit.
- `tasks.triage` immediate undo succeeds; later edit blocks undo.
- Database row create/update undo same matrix.
- Availability immediate undo does not clobber a newer status.
- `docs.append` undo with no later edit restores checkpoint; with a later collaborative edit fails closed or follows explicitly documented safe semantics.
- Double undo remains idempotent/conflict-safe.

---

### P0-3. Scoped AI evidence truncation uses oldest items while coverage text says oldest overflow is omitted; newest context can silently disappear

**Status:** confirmed by code inspection.

**Evidence**

- `packages/server` scoped source constants cap evidence: 12 task comments, 30 mail messages, 10 mail notes, 8 doc comments, 200 chat messages.
- Task comments are ordered ascending (`ORDER BY created_at ASC`) and then `slice(0, MAX_TASK_COMMENTS)` keeps the oldest 12.
- Mail messages are likewise loaded then `slice(0, MAX_MAIL_MESSAGES)` keeps the first/oldest 30.
- Coverage strings say overflow omitted by range/order but do not accurately represent recency semantics for task/mail scopes.
- For summarization, triage, handoff, and drafting, the most recent state is usually the most important evidence.

**Impact**

Scoped AI can summarize or draft from stale context while appearing permission-checked and bounded. This is a correctness defect in the primary value proposition of scoped AI.

**Fix direction**

1. Choose recency-aware windows per source:
   - Mail conversation: latest N messages plus optionally first message for context.
   - Task comments: latest N comments, with coverage stating omitted older count.
   - Doc comments and notes: latest N.
   - Chat ranges already have explicit frozen seq ranges; validate whether ordering truncation is newest-appropriate and make coverage precise.
2. Preserve deterministic ordering in prompts (e.g. chronological after selecting the latest window).
3. Update coverage `sourceCount`, `includedCount`, and detail text to identify exactly what was omitted.

**Regression tests**

- 31-message mail thread includes message 31 (and defined first-message policy) and coverage states older omissions.
- 13-comment task includes newest comments.
- Customer/internal scoped mail outputs still respect notes/reference restrictions after window selection.
- Prompt snapshots prove chronological rendering after window selection.

---

### P0-4. `docs.append` can report success without actually appending in live collaborative mode

**Status:** strongly indicated by inspected dependencies; requires one focused runtime confirmation but should be treated as a blocker because the wiring mismatch is visible statically.

**Evidence**

- `apps/server/src/modules/agents/tool-handlers.ts` `docs.append` calls `appendToDocPage(..., deps.hasCollabBridge)`.
- `hasCollabBridge` is only a boolean in REST/MCP deps. If the docs service interprets that flag as “collaborative bridge exists/room active” and therefore returns nodes for bridge application instead of directly mutating non-collaborative state, there is no actual bridge object in agent deps to apply those nodes.
- `toolDeps` construction drops the actual `collabBridge` object and passes only `hasCollabBridge` into both REST (`agents/index.ts`) and MCP (`mcp.ts` `toolDepsOf`).
- Existing static comments say collaborative mode audits and returns nodes for bridge application; agent execution has no bridge application step.

**Impact**

An agent or assistant can append to a doc, receive success and an undo token, while the document content does not change. This is a severe silent write failure.

**Fix direction**

1. Trace `appendToDocPage` contract precisely and implement one of:
   - pass/use the real collab bridge through the dispatcher and apply returned nodes in the same transactional/audited flow; or
   - make agent append use the authoritative non-collaborative Y.Doc update path when no real bridge exists; or
   - refuse with a clear error when live collab application is unavailable rather than returning success.
2. Include undo checkpoint semantics in the same path.

**Regression tests**

- Integration test with collab bridge unavailable: append is durable in Y.Doc/markdown export.
- Integration test with bridge available/live room: append appears for connected clients exactly once.
- Retry with same idempotency key does not duplicate content.
- Undo after append behaves per P0-2 semantics.

---

### P0-5. Meetings/calendar tools are registered but their dependency bridge is not wired through production app construction

**Status:** confirmed wiring risk; runtime confirmation needed for exact failure mode.

**Evidence**

- Registry includes `meetings.*` tools; handlers expect `deps.meetings` for configuration-sensitive operations and fall back to self-host dev defaults in at least `meetings.schedule`.
- `agentsModule` accepts `opts.meetings` and passes it into REST `toolDeps`, but `mcp.ts` `toolDepsOf` only forwards `hasCollabBridge` and `automations`, not `meetings`.
- Production app construction in `apps/server/src/api/app.ts` must be checked end-to-end; static inspection showed the meetings option surface exists but not clearly that the correct deployment config reaches all agent paths.
- Fallback root secret string is a development default and must never be used in production behavior.

**Impact**

Meeting scheduling/cancel/update tools can behave differently over REST vs MCP, use wrong mode/secrets, or fail only in production-like configuration. Public release cannot ship silent environment-dependent tool behavior.

**Fix direction**

1. Thread the real meetings module config through REST and MCP identically.
2. Fail fast at boot in cloud/production if required meeting configuration is absent while meeting tools remain registered; alternatively disable meeting tools explicitly with a documented capability flag.
3. Remove any production-reachable development fallback secret behavior.

**Regression tests**

- Boot-time dependency assertion validates not only handler presence but required per-tool dependency bridges.
- REST and MCP `meetings.calendar.status` return equivalent results in self-host and cloud test harnesses.
- `meetings.schedule` fails with a clear config error, not a dev fallback, when unconfigured.

---

### P0-6. Generated OpenAPI omits 29 of 47 agent tools, so public API/agent documentation is incomplete

**Status:** confirmed.

**Evidence**

- Local comparison: registry 47, CLI generated commands 47, server handlers 47, OpenAPI agent POST paths 18.
- Missing includes core evaluator-visible tools such as `workspace.describe`, `tasks.get`, `tasks.create`, `tasks.update`, `tasks.comment`, `tasks.search`, `docs.get`, `docs.create`, `docs.append`, `search.unified`, most `meetings.*`, and whiteboard create/get/propose.
- Root cause is very likely Elysia OpenAPI's default `exclude.staticFile=true`: dotted tool names such as `tasks.get` look like static file paths and are filtered (`@elysia/openapi` code checks `isLikelyStaticFilePath`). The 18 present tools are names without a dot in the final segment pattern or otherwise not classified as static-looking.
- `docs/api/reference.md` still lists all registry tools in its generated table, so docs contradict the OpenAPI path list.

**Impact**

Public OpenAPI and generated docs are wrong for the majority of the agent surface. Coding agents and integrators will not discover or be able to use the documented contract reliably.

**Fix direction**

1. Configure OpenAPI generation not to exclude agent tool routes as static files, or explicitly include these routes.
2. Add a generator assertion: every registry tool must have exactly one POST `/api/v1/agent/tools/<name>` path in `openapi.json`.
3. Regenerate `openapi.json`, `reference.md`, `llms.txt`, server generated copy, docs-site API reference.
4. Keep machine-owned artifacts generated; do not hand-edit.

**Regression tests**

- Snapshot/contract test compares registry names to OpenAPI operation IDs.
- `gen:check` fails if any tool disappears.
- Docs build includes all 47 operations.

---

### P0-7. Assistant R2 approval cards can falsely report “approved” before execution finishes and expose URLs that may not exist

**Status:** confirmed UX/API contract mismatch.

**Evidence**

- Server `decideApproval` returns terminal status only after synchronous execution; success shape is `{status:'executed', executionResult}` and failure `{status:'failed', executionResult:errorCode}`.
- Platform `use-ai-assistant.ts` ignores the result and `AssistantActionCards` marks local state as `approved` solely when the request does not throw.
- Mobile assistant sheet likewise calls `decideApproval` and appears to treat a non-throwing call as success.
- `approveUrl` generated by dispatcher is `/approvals/<id>`; platform route tree does not expose a `/approvals/$id` route. Approval management is in settings panels/deep links, not necessarily that URL. The URL may be intended as a web deep link contract (`packages/sync-client/src/deep-links.ts` parses `/approvals/:id`), but no matching platform route was found.
- There is no visible reconciliation for approvals that remain `executing` after process crash/restart. `sweepExpiredApprovals` expires pending rows; execution-state recovery is not evident.

**Impact**

Users can believe a high-risk write executed when it actually failed. A click/copy of `approveUrl` can lead nowhere. A crash during execution can strand approval state indefinitely.

**Fix direction**

1. Change API/client contracts to make execution outcome explicit (`executed` vs `failed`) and render failure distinctly.
2. In cards, show pending/executing state until response returns; on `failed`, show error code and keep audit trail.
3. Either implement `/approvals/$id` in platform or change `approveUrl` to the real deep link/route.
4. Add startup/worker reconciliation for stale `executing` approvals with a clearly defined safe policy (probably mark `failed` with `execution_interrupted` after confirming no transaction is active; never blindly re-execute because the original transaction either committed or rolled back).

**Regression tests**

- Approval success renders executed result.
- Forced handler failure renders failed, not approved.
- Double approval remains idempotent and returns current terminal state.
- Interrupted executing row is reconciled by sweep/startup test.
- `approveUrl` navigates in web platform to a real approval detail or queue state.

---

### P0-8. Task-list scoped AI session keys/order are unstable because they depend on the current filtered visible task array

**Status:** confirmed client correctness risk.

**Evidence**

- `TaskListScopedAi` receives `visibleTasks` from the current filtered/sorted list and uses `visibleTasks.slice(0,100).map(id)`.
- Panel/session key includes `run.taskIds.join(',')`; reordering the list or changing filters produces a different scope key and wipes/abandons memory-only session state.
- Server loader also receives explicit IDs and caps at 100; ordering may affect which tasks are selected when more than 100 are visible.

**Impact**

Users can lose a scoped exchange merely by sorting/filtering, and the AI scope may silently differ from what the user thinks was selected. This undermines explicit scope preservation.

**Fix direction**

1. Capture the exact task ID set at action launch and keep it stable for the session.
2. Sort IDs deterministically for keying while preserving a separate display/evidence order if needed.
3. Show count and truncation state in UI; never silently change scope mid-run.
4. Consider explicit user selection rather than implicit first 100 visible rows for high-risk actions.

**Regression tests**

- Reordering same visible tasks does not reset session.
- Filter change either intentionally starts a new explicitly labeled scope or preserves the launched session, never mutates it silently.
- >100 visible tasks show deterministic inclusion and coverage.

---

## P1 high-priority improvements (should complete before or immediately after public launch)

### P1-1. Assistant stream disconnect/abort lifecycle is weaker than scoped AI lifecycle

**Evidence**

- Scoped AI SSE route creates `runAbort`, listens to request abort, propagates signal into `runScopedAiAction`, suppresses late writes, and finalizes cancellation carefully.
- Assistant SSE route creates a `ReadableStream` but inspected code does not show equivalent request-abort propagation into `chatWithAssistant`/gateway, nor stream cancel handling.
- `chatWithAssistant` persists the user message before provider execution. If provider call fails or client disconnects, the user message remains without an assistant error/result row; this may be acceptable if deliberate, but must be defined and tested.
- AI SDK `streamText` defaults to `maxRetries=2`; code does not visibly pass `maxRetries` or timeout/cancellation policy. Hidden retries can duplicate provider cost and delay aborts.

**Fix/tests**

- Propagate request abort into assistant gateway calls.
- Define partial persistence: either persist an assistant error/cancelled row or explicitly leave only user row with UI retry semantics.
- Set explicit retry policy and per-provider timeout; test abort reaches provider in self-host and cloud paths.
- Verify reservation refund on abort/error and no cache write for partial output.

### P1-2. Cloud credit reservation/refund/settlement needs runtime proof across abort/provider failure/cache paths

**Evidence**

- Cloud path reserves credits in phase 1, performs network call unlocked, then settles/refunds in phase 3; exact cache hits bypass charge and scoped ephemeral bypasses cache.
- Static logic is thoughtful, but release-critical invariants need integration proof: reserved credits never leak; refunds do not retain provider text for ephemeral calls; settlement consumes monthly then top-up correctly; member caps remain enforced for exempt workspaces.
- `hasActiveCloudAiAccess` currently treats reservation as encumbering both monthly and top-up in a conservative way; verify behavior under concurrent requests.

**Fix/tests**

- Cloud integration tests for success, provider error, abort, timeout, cache hit, exact cache disabled ephemeral, member cap exceeded, exempt workspace.
- Concurrent same-prompt requests do not double-write cache or double-charge.
- Ledger rows contain model, generation id, tokens, cached tokens, cost multiplier, and no ephemeral prompt text.

### P1-3. Global assistant tool parsing is prompt-string based and capped opaquely

**Evidence**

- Assistant parses `<tool_call>` JSON blocks from free text, accepts only registered tools, max 3.
- This is simple and auditable but brittle: malformed JSON silently disappears, duplicate/invalid calls are not explained to user, and streaming text can expose partial tool markup before final cleanup depending on deltas.
- `availableTools` is every registry key, not filtered by the current user's effective scopes. Dispatcher correctly enforces scope, but prompt advertises impossible capabilities.

**Fix/tests**

- Filter advertised tools by the assistant principal/user effective scopes.
- Record/emit a user-visible trace when a tool block is malformed or denied.
- Consider structured tool calling for providers that support it post-v1; for v1, add strict parser tests and stream redaction of partial `<tool_call>` blocks if visible.

### P1-4. Approval execution timeout/cancellation and long-running handler behavior are undefined

**Evidence**

- MCP calls use `AbortSignal.timeout(30_000)`, but REST approval execution and direct REST calls do not show an equivalent overall timeout.
- Long-running handlers may hold transactions, locks, rate-limit slots, or worker/API resources.

**Fix/tests**

- Define per-tool/transport execution deadlines.
- Ensure handler cancellation rolls back transactional writes.
- Add a slow-handler integration test.

### P1-5. MCP workspace hint/header naming and discovery need a final spec conformance pass

**Evidence**

- MCP uses `x-huriro-workspace` for hint in `resolveMcpWorkspace`; REST uses `X-Workspace-Id` UUID.
- This may be deliberate because MCP tokens are user-level, but it must be documented consistently in `llms.txt`, MCP metadata, integration tests, and public docs.
- Confirm protected resource metadata, stateless POST-only behavior, legacy rejection, CIMD redirect refusal, audience split, and 2025 initialization behavior against the current MCP TypeScript SDK docs.

**Fix/tests**

- Use Context7/current MCP SDK documentation before changing code.
- Add contract tests for header names, `WWW-Authenticate` resource metadata, POST-only rejection, audience rejection of REST/API keys.

### P1-6. Mobile global assistant is behind web functionality and lacks streaming/tool-result fidelity

**Evidence**

- Mobile uses non-streaming `chatWithAssistant`, keeps local initial thread state, supports approval button, and falls back to local replica summary in some contexts.
- It does not appear to render undo affordances/citations with parity to web, and quota errors are handled coarsely.
- Push approval actions are a documented ambition but need verification in current mobile codebase.

**Fix/tests**

- Define v1 mobile support explicitly: either full parity for thread persistence/citations/approvals/undo or clearly read-only/degraded behavior.
- Test offline mode, expired session, workspace switch, push approval deep link, 1-tap approval success/failure.
- Never silently mix local replica answers with server assistant answers without labeling provenance.

### P1-7. Scoped apply flows need deterministic end-to-end browser validation

**Evidence**

Static design is strong: memory-only sessions, typed output validation, ephemeral retention, explicit citations/coverage, bounded follow-ups, private whiteboard ghost previews, exact doc anchors. The risk is now integration-level.

Required deterministic proofs:

- Tasks: blocker filtering, selected subtasks, partial failure rollback of created subtasks before retry.
- Mail: tag suggestions and customer draft isolation from internal notes/linked titles.
- Docs: exact diff application under concurrent edits; stale target hash fails closed.
- Whiteboard: two-client privacy, no shared elements before accept, single-step undo after accept.
- Chat: unread frozen boundary, citations, task creation without posting, separate composer drafts.
- Session behavior: cancellation, late response rejection, duplicate instructions, edited text, max sessions/follow-ups, workspace cleanup.

### P1-8. CLI generated flag mapping is primitive and can silently mistype inputs

**Evidence**

- `flagsToInput` converts numeric strings to numbers and `true`/`false` strings to booleans indiscriminately.
- Generated schemas are present in `GENERATED_TOOLS`, but the CLI does not appear to validate flag-derived input client-side before sending.
- Some IDs that are numeric-looking strings could be coerced incorrectly; arrays/objects cannot be represented ergonomically except `--input` JSON.

**Fix/tests**

- Validate final input against the generated TypeBox/JSON schema client-side where practical; at minimum validate required fields and types for generated commands.
- Document that complex input requires `--input`/`--input-file`.
- Add CLI unit tests for numeric-string IDs, booleans, arrays, and missing required fields.

### P1-9. API key throttling/failure memory and operational behavior need production confirmation

**Evidence**

- API keys are workspace-bound and deliberately not cross-tenant probed; failure throttling is in-process.
- In multi-replica deployment, in-process throttles/rate limits may be inconsistent unless shared externally. This may be acceptable for v1 but must be documented.

**Fix/tests**

- Confirm deployment topology and whether rate limiting is per-instance by design.
- Document operator expectations and add metrics for key failures/lockouts.
- Verify keys are rejected on MCP/session routes and scrubbed from logs.

### P1-10. Scoped availability and global assistant availability may diverge

**Evidence**

- Scoped availability endpoint exposes member-safe reasons (`ai_disabled`, `ai_provider_unconfigured`, `ai_credits_exhausted`, `ai_unavailable`).
- Global assistant uses `requireAiReady`; clients separately fetch credits/settings with fallback behavior.
- Users may see inconsistent entry-point enablement between scoped buttons and assistant drawer.

**Fix/tests**

- Define a shared availability projection for all AI entry points while preserving member-safe disclosure.
- Snapshot tests for cloud/self-host, provider missing, kill switch, no credits, AI disabled.

---

## P2 lower-priority improvements / post-v1 hardening

1. **Assistant conversation retrieval is limited.** History uses last 6 messages, thread detail caps 200; document and test long-thread behavior. Consider token-budgeted selection.
2. **Citation quality is heuristic.** Global assistant uses workspace search hits plus context hints; add eval fixtures for citation correctness and no permission leakage.
3. **Approval UX needs a dedicated queue/detail route.** Settings panels are not enough for deep links, mobile push, and CLI `approveUrl`.
4. **Agent inspector and audit export** should expose enough operational detail without leaking secrets/untrusted content as instructions.
5. **CLI UX polish:** shell completion, machine-readable error envelopes, `--jq`/fields, better pagination helpers.
6. **OpenAPI examples:** add examples for tool responses, approval states, problem+json, idempotency behavior.
7. **MCP client compatibility matrix:** test Claude/Cursor/other common clients, elicitation-capable and non-elicitation paths.
8. **Observability:** correlate requestId, approvalId, toolCallId, undoId, aiRunId, provider generationId across logs/metrics/tracing without recording secrets.
9. **Release provenance:** checksums/signatures/SBOM for CLI binaries and clear install instructions per OS/architecture.
10. **Desktop/mobile deep-link parity** for approvals and assistant actions.

---

## Implementation sequence (after approval)

### Stage 0 — plan handoff only

1. Copy this file to repository root `ai-tools-improvement.md` unchanged or with approved amendments.
2. Confirm no production implementation has begun.

### Stage 1 — correctness blockers

1. Fix CLI identity/workspace/profile persistence and docs quickstart; add verbatim quickstart integration test.
2. Redesign undo metadata/compare-and-set semantics; implement entity regression tests.
3. Fix scoped evidence window recency and coverage honesty.
4. Resolve `docs.append` collaborative write application/failure semantics.
5. Wire meetings dependencies consistently across REST/MCP and remove production fallback risk.

### Stage 2 — generated surfaces and approval UX

1. Fix OpenAPI dotted-path exclusion and add registry↔OpenAPI assertion.
2. Regenerate all machine-owned artifacts.
3. Correct approval client states in web/mobile; implement or correct `/approvals/:id` deep link.
4. Add stale `executing` reconciliation policy.

### Stage 3 — streaming, credits, and lifecycle hardening

1. Assistant abort propagation and partial persistence semantics.
2. Explicit AI SDK retry/timeout policy.
3. Cloud/self-host credit reservation/refund/settlement runtime matrix.
4. Approval execution timeouts and slow-handler tests.

### Stage 4 — client integration proof

1. Deterministic platform browser tests for Tasks/Mail/Docs/Whiteboard/Chat scoped flows.
2. Mobile assistant/approval/offline tests.
3. CLI schema validation and packaging smoke tests.
4. MCP compatibility matrix.

### Stage 5 — release gate

1. Regenerate i18n and generated artifacts.
2. Run all package/integration/browser/mobile feasible checks.
3. Run clean-environment release workflow build.
4. Run `bun run verify`.
5. Produce release signoff matrix with any explicitly accepted limitations.

---

## Verification matrix

### Static/package gates

- [ ] `bun test packages/agent-tools`
- [ ] `bun test packages/cli`
- [ ] `bun test packages/contracts packages/editor packages/whiteboard`
- [ ] `bun test apps/server/src/modules/ai`
- [ ] `bun run --filter @huriro/i18n gen`
- [ ] `bun run --filter @huriro/server gen`
- [ ] CLI `gen:check`; server/docs generated artifact checks
- [ ] `bun run check:bundles`
- [ ] `bun run check:shared-code`
- [ ] `bun run verify`

### Server integration

Use a `*_test` database or Testcontainers. Never run fixture tests against the development database.

- [ ] `apps/server/src/integration/agents-m3.integration.test.ts`
- [ ] `apps/server/src/integration/cli-m3.integration.test.ts`
- [ ] `apps/server/src/integration/mcp-m3.integration.test.ts`
- [ ] `apps/server/src/integration/ai-m3.integration.test.ts`
- [ ] `apps/server/src/integration/ai-scoped.integration.test.ts`
- [ ] New regression tests listed under each P0 item.

### Platform/browser

- [ ] `bun run --filter @huriro/platform test`
- [ ] `bun run --filter @huriro/platform build`
- [ ] `bun run --filter @huriro/platform test:visual`
- [ ] Storybook/axe interaction checks for assistant drawer, approval cards, scoped panels.
- [ ] Keyboard/focus/Escape/touch/dark/light/long translations/narrow/wide layout.
- [ ] Late response, cancellation, source switching, offline errors.

### Mobile

- [ ] Relevant mobile unit/integration tests.
- [ ] Manual or Maestro smoke: login/workspace switch, assistant send, approval approve/deny, offline fallback, push deep link if implemented.

### Cloud and self-host runtime matrix

| Case | Self-host expected | Cloud expected |
| ---- | ------------------ | -------------- |
| AI disabled | member-safe unavailable; no provider call | same |
| Provider missing | `ai_provider_unconfigured`; no charge | not applicable/BYOK disabled |
| Kill switch | not applicable/config behavior | `ai_unavailable` |
| No credits | uncapped BYOK execution if configured | `ai_credits_exhausted`/add-on required |
| Exact cache hit | zero-cost cached response where allowed | zero-credit cached response where allowed |
| Scoped ephemeral | no cache hit/write, no trace/thread; metering preserved | same plus correct credit metering |
| Provider error | refund/no partial cache | refund/no partial cache |
| Client abort | abort reaches provider; reservation cleanup | abort reaches provider; reservation cleanup |
| tracing on | default traffic traces only as configured; scoped remains ephemeral | same |
| tracing off | no prompt trace; metering remains | same |

### Release artifact checks

- [ ] Clean checkout `bun install --frozen-lockfile`.
- [ ] Release workflow `verify` job passes.
- [ ] Compiled CLI binaries launch on Linux/macOS/Windows targets.
- [ ] `--help`, `login`, `workspace list/use`, `queue`, `task view`, write idempotency, approval wait smoke tests.
- [ ] Archives include LICENSE and expected binary names.
- [ ] No secrets in logs, env dumps, client bundles, or artifacts.

---

## Operational/rollout considerations

- Feature-flag or workspace-setting rollback: `mcp_enabled` kill switch already exists for agent surfaces; verify it covers REST/MCP/assistant tool execution uniformly.
- AI kill switch exists for Cloud; test drill before launch.
- Document incident response for stuck approvals, credit reservation mismatch, provider outage, and malformed AI output.
- Add metrics/alerts for approval queue age, failed execution rate, tool denial spikes, AI provider errors, refund failures, cache-write failures, stale `executing` rows.
- Never log provider prompts, API keys, bearer tokens, or ephemeral scoped content. Redaction list must cover `hrk_` keys and OAuth tokens.
- Public documentation must clearly separate client CLI from server operator CLI despite shared binary name.

## Open prerequisites / not yet runtime-verified

These cannot be marked passed from static review:

1. Live database/Testcontainers integration run.
2. Cloud deployment configuration and billing/credit test workspace.
3. Self-host provider configuration (including at least one OpenAI-compatible endpoint and, if supported, Ollama private egress).
4. Realtime collaborative bridge running for doc append/whiteboard tests.
5. Mobile device/emulator and push-notification environment.
6. Release workflow execution in a clean CI environment.
7. MCP client compatibility checks with real elicitation-capable and non-elicitation clients.
8. Browser visual/accessibility passes.
9. Confirm exact `appendToDocPage` behavior under live collab; static wiring already indicates a blocker-risk mismatch.
10. Confirm approval `executing` recovery semantics under process crash.

## Files most likely to change during implementation

Do not edit these before approval; this is the implementation map.

- `packages/cli/src/index.ts`, `store.ts`, `args.ts`, `aliases.ts`, `gen.ts`, tests.
- `apps/docs/content/cli/index.mdx` and generated CLI/API docs through generators.
- `apps/server/src/modules/agents/service.ts`, `tool-handlers.ts`, `dispatch.ts`, `mcp.ts`, `index.ts`, tests.
- `apps/server/src/modules/ai/assistant.ts`, `gateway.ts`, `scoped/sources.ts`, `scoped/service.ts`, tests.
- `apps/platform/src/features/ai-assistant/**` and feature-specific scoped components.
- `apps/mobile/src/components/ai/ai-assistant-sheet.tsx` and related runtime API bindings.
- `apps/server/src/api/app.ts` / OpenAPI generation configuration and `apps/server/src/cli/genapi.ts`.
- Generated artifacts only via their generators.

## Final recommendation

Proceed with implementation only after approving this plan. The fastest safe path is to fix the eight P0 items as a tightly scoped release-correctness patch set, then run the runtime matrix. Do not expand feature scope during this patch set; defer capability additions and broader UX redesigns until the public-release contract is stable.
