# ADR-0042: Scoped AI Assistance

- **Status:** Accepted
- **Date:** 2026-12-16
- **Plan refs:** [Scoped AI assistance plan](../plan/ai-assistance.md), [§11 Search, Retrieval & AI](../plan/11-search-retrieval-ai.md)
- **Extends:** [ADR-0022](./0022-ai-gateway-byok.md), [ADR-0027](./0027-in-house-mit-suggestion-mode-over-yjs.md), [ADR-0034](./0034-comms-parity-chat-v2-mail-v2.md), [ADR-0040 Cloud payments and AI credits](./0040-cloud-payments-flutterwave-entitlements-ai-credits.md), [ADR-0040 whiteboard engine](./0040-in-house-whiteboard-engine.md)

## Context

Users need help with the work directly in front of them: breaking down a task, triaging selected mail, rewriting a document selection, arranging a whiteboard, or catching up on a chat thread. The existing Workspace Assistant solves a different problem. It is an open-ended, workspace-wide chat surface with saved threads, tool access, approvals, semantic retrieval, and provider configuration. Reusing that surface for local actions would make scope enforcement depend on prompt wording rather than architecture.

The existing surface-specific AI behavior is also inconsistent. Some actions use broad context or fixed windows, whiteboard proposals are written into the shared collaboration document before acceptance, and both gateway modes can reuse exact-response cache entries. Those behaviors are not inherently wrong for persistent or shared AI surfaces, but they do not satisfy the privacy and review requirements for temporary local assistance.

Scoped assistance is therefore a cross-cutting product and architecture decision across Tasks, Mail, Docs, Whiteboards, and Chat rather than a collection of independent prompts.

## Decision

### 1. Action-first local assistance is separate from the retained global assistant

Scoped assistance is exposed through the additive `POST /api/v1/ai/scoped` route and verb-led actions near the work. Requests, scopes, follow-ups, and results are typed unions for the supported actions. The route does not expose arbitrary tool execution, assistant thread identifiers, role overrides, or policy overrides.

The Workspace Assistant remains the open-ended workspace surface. Its global shortcut, saved threads, tools, approvals, provider configuration, and existing client compatibility are preserved. A scoped panel may offer a separate path to the global assistant, but it must not copy the temporary scoped exchange into that assistant.

A member-safe availability read tells clients whether scoped actions can run without exposing provider details or requiring administrative AI permission.

### 2. Every run has an explicit bounded scope

The user starts a specific action from a visible scope: a task or an explicitly chosen task list/project, selected or open mail conversations, a document selection/page and explicitly linked evidence, a whiteboard selection/frame/board, or a chat unread range/thread/composer. The result UI names that scope, shows source coverage and truncation honestly, and displays relevant source chips or links.

Expansion is limited to named choices such as selection to page, thread to bounded channel range, list to project, selected mail to a named inbox window, or individually selected linked tasks/documents. Follow-ups remain bound to the same scope. Missing, empty, stale, denied, or oversized scopes are never silently broadened. Changing the source set or audience starts a clean exchange.

### 3. Source collection is server-side and permission-checked

Each scoped request reauthorizes the user, workspace AI readiness, live membership, feature availability, and object permissions through the owning module boundary. Narrow module readers collect the sources inside short workspace transactions. Scoped assistance does not use semantic workspace search, the global assistant context builder, or the agent tool dispatcher for source collection.

Selection IDs, ranges, and links are resolved server-side. Link visibility and target visibility are checked independently. Citation links are constructed from authorized source IDs rather than URLs invented by the model. Retrieved content remains untrusted data: it is delimited, redacted where policy requires, budgeted before the provider call, and never treated as instructions.

Chat retrieval for digests is read-only. It captures the requested message bounds without marking a channel or thread as read and without writing receipt state.

### 4. Results are proposals; people apply them

Scoped assistance returns typed proposals, not side effects. Structured output is validated before display or application, including referenced IDs and permitted operations. Partial or malformed output is not applied. There are no model-directed writes.

The primary action is specific to the surface and remains a human decision:

- Tasks: create selected child tasks under the correct parent, or apply a reviewed filter without discarding unrelated constraints.
- Mail: apply reviewed tags to selected conversations, or insert edited text into the correct composer. Customer-facing drafts do not automatically include private notes or linked internal context, and insertion into shared drafts is explicit. Assistance never sends mail.
- Docs: insert text, insert below, or submit a reviewed replacement through Suggestion Mode. Rewrites verify the original range and never silently overwrite concurrent edits.
- Whiteboards: apply one reviewed, undoable board change or discard the local preview.
- Chat: create chosen tasks in the selected project or insert text at the composer. Generating a draft or task never posts a message.

Applying a proposal uses the existing permission, synchronization, version, audit, outbox, conflict, and undo paths for that surface.

### 5. Scoped runs use an ephemeral metadata-only gateway policy

Both Cloud and self-hosted gateway paths treat scoped assistance as temporary. For this route, the server bypasses exact-response cache reads and writes and does not write prompt traces, even when prompt tracing is enabled for the workspace. It does not create assistant thread/message rows and does not place raw source content, prompts, or responses in logs, errors, or refund reasons. Responses are marked no-store.

Metering is not optional: workspace and member caps, tier defaults, token/cost accounting, credit reservation, settlement, and refund handling continue to operate. Provider calls remain outside database transactions. Operational metadata required for metering, quota enforcement, reliability, and auditability may be retained; content-bearing cache entries, prompt/response traces, and assistant conversation rows may not.

This policy applies only to scoped assistance. The global assistant, semantic search, embeddings, shared whiteboard agent proposals, and other existing AI behavior keep their established storage and caching rules.

### 6. Web sessions are memory-only until the user applies a result

The web client holds scoped sessions in feature-local memory, keyed by the workspace/user, module, item or frozen selection, source set, and audience. Bounded follow-ups and user edits are not written to the persisted UI store, offline replica, URL, or analytics.

Collapsing and expanding a panel may preserve the live session. Explicit dismissal, a scope change, loss of access, sign-out, or reload clears it. Cancellation aborts the request and late responses are rejected. Focus moving inside an editor is not treated as a new selection. A separate global-assistant entry point does not inherit scoped history.

Whiteboard generation is rendered in private local scratch state rather than the shared ghost layer. It is validated against current board bounds, locks, and concurrent changes before the user applies it as one undoable local-origin transaction. Shared ghost proposals remain the review mechanism for MCP agent flows.

### 7. Provider retention is a separate boundary, and repeated generation can cost again

The metadata-only decision governs Huriro's storage and logs. It does not by itself promise a provider's retention behavior. Content required for a request is still transmitted to the configured provider, and retention there depends on the provider, endpoint, deployment, and applicable contractual terms.

Because scoped responses are not cached in Huriro, repeating or refining a generation can invoke the provider again and can charge AI credits again in workspaces that use them. Automatic model retries and speculative background generation are not used to hide that cost.

## Consequences

- Local assistance can be embedded in each module without turning every action into open-ended workspace chat.
- Scope and permission enforcement happen in server code even if a client is modified or a prompt is manipulated.
- Users retain control over writes, external communication, collaborative documents, and shared boards.
- Repeat generation is intentionally less cache-efficient; this is the cost of not retaining reusable scoped prompt/response content.
- Honest coverage becomes part of the product contract because context windows, batch sizes, and collaborative state are finite.
- No new tenant tables, permissions, providers, or SDKs are required by this decision.

## Alternatives rejected

- **Reuse the Workspace Assistant with a narrower prompt:** rejected because saved threads, broad workspace retrieval, tool access, and prompt-only scoping cannot enforce the temporary bounded behavior.
- **Collect sources in the browser and send them directly:** rejected because permission checks, link expansion, truncation accounting, and provenance would become client-enforced and inconsistent across surfaces.
- **Retain scoped threads or cache responses for cost savings:** rejected because it conflicts with the temporary-assistance privacy boundary; operational metering metadata is retained, content is not.
- **Allow the model to call tools or write directly:** rejected because generation must remain reviewable and all writes must use the existing human action, audit, conflict, and undo paths.

## Rollback note

This ADR introduces no schema migration. Rolling back the product decision means removing the scoped route and feature-local clients while preserving the pre-existing global assistant, gateway, module, and shared whiteboard proposal behavior.
