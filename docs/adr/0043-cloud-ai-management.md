# ADR-0043: Cloud AI Management in the Admin Console

- **Status:** Accepted
- **Date:** 2026-12-16
- **Extends:** [ADR-0041](./0041-cloud-admin-backoffice.md), [ADR-0022](./0022-ai-gateway-byok.md), [ADR-0040](./0040-cloud-payments-flutterwave-entitlements-ai-credits.md)
- **Plan refs:** [§11 Search, Retrieval & AI](../plan/11-search-retrieval-ai.md)

## Context

Cloud AI previously had no operator surface in `apps/admin`: the three chat model
presets (`fast`, `balanced`, `deep`) were compiled constants in
`packages/domain/src/ai-credits.ts`, the cost multiplier and embedding char cap
were environment variables, and the Cloud embedding model was hard-coded in
three server files despite an `embedding_models` registry table. Operators
needed to manage models, tune runtime controls, and inspect AI usage without
breaking ADR-0041's metadata-only, Cloud-only, zero-impersonation guarantees.

## Decision

### 1. Fixed chat tier catalog, DB-backed in Cloud

- `fast` / `balanced` / `deep` remain the only chat tiers (contracts, workspace
  policy, reservations, and pickers key off tiers; no arbitrary model registry).
- New instance-level `ai_cloud_chat_models` table stores `gateway_model_id`,
  `label`, `description`, `estimated_usd_micros_per_1k_chars`, `is_active`,
  `updated_by`, `updated_at`. Compiled `CLOUD_AI_MODEL_PRESETS` stay as seed and
  fallback (also used by self-host).
- Structural validation only: no outbound gateway pricing fetch or test calls
  from admin.
- At least one active tier is enforced. Explicit requests for an inactive tier
  fail `503 ai_model_unavailable` (never silently substituted). Implicit calls
  resolve workspace default (if active) → global default (if active) → first
  active tier.
- Workspace-facing AI settings/credits read the same DB catalog with constant
  fallback: inactive tiers are hidden and edited labels/descriptions flow to
  clients.

### 2. Embedding registry management + backfill

- Admin manages `embedding_models` rows (`id`, `provider`, `dimensions`,
  `is_active`): `id` immutable after create, `provider` editable, `dimensions`
  editable only while inactive, delete blocked for the active row or rows
  referenced by `chunk_embeddings`.
- Exactly one active Cloud embedding model (`uq_embedding_models_single_active`).
  Activation requires an existing partial HNSW index for `(model_id,
  dimensions)` (`ai_embedding_model_has_index`); otherwise
  `422 embedding_index_missing`. No DDL runs from the app.
- Cloud embedding writes follow the active model. Switching creates an
  `ai_embedding_switches` row plus per-workspace `ai_embedding_backfill_items`
  for workspaces that have existing chunks, and pins each workspace's current
  search model in `ai_workspace_embedding_state`. The worker queue
  `ai-embedding-backfill` re-embeds those workspaces (cap-aware, kill-switch
  deferral, capped exponential backoff, failed after 5 attempts) and cuts each
  workspace over atomically: delete non-target chunks, clear the state override,
  mark the item complete. Latest activation wins (running switch superseded,
  unfinished items cancelled). No separate cancel action — re-activate the
  previous model.
- `/ai/models` shows pending/in-progress/complete/failed/cancelled counts and
  failed workspaces (slug, attempts, last error).

### 3. Runtime knobs (`/ai/settings`)

- Four `instance_settings` keys: `ai_kill_switch` (plain boolean, manual off
  only), `ai_default_model_tier`, `ai_cost_multiplier` (override of
  `BILLING_AI_COST_MULTIPLIER`), `ai_embedding_monthly_char_cap` (override of
  `AI_CLOUD_EMBEDDING_MONTHLY_CHAR_CAP`). DB override wins; clearing restores
  env defaults. Per-process config cache TTL is 30 seconds; admin mutations
  invalidate the local process immediately.
- Kill switch ON fails all Cloud AI entry points with `503 ai_unavailable`
  before credit reservation or provider calls; in-flight streams may finish;
  embeddings and backfill defer and retry. Scoped availability reports
  `ai_unavailable`.

### 4. Usage & spend (`/ai`)

- Aggregation-first metadata-only surface: KPIs (runs, tokens in/out, credits
  charged, provider cost, error rate, cache-hit rate), time-series buckets,
  breakdown by model/tier, top workspaces by credits, paginated runs table with
  filters (workspace, tier, model, outcome, run type, opaque user id, date
  range 24h/7d/30d/90d default 7d) and a metadata-only run drawer. No CSV export
  in v1.
- `admin_ai_usage_summary`, `admin_list_ai_runs`, and
  `admin_get_workspace_ai_usage` read only `ai_runs` metadata columns — never
  `prompt_trace`, `response_trace`, or `ai_cache` content. Opaque `user_id` is
  shown/filterable without email/name joins.
- Workspace detail returns a 30-day AI usage summary card linking to filtered
  usage.

### 5. RBAC, audit, and UX

- New platform-admin permissions `ai.read` (all four roles) and `ai.write`
  (`super_admin` only, in `TIER1_ADMIN_PERMISSIONS`). Every mutation requires a
  ≥ 8 char reason + 15-minute step-up and writes an immutable `audit_log` entry
  (`admin.ai.*`). Rows carry `updated_by` / `updated_at`; no separate change
  history table.
- New "AI" nav group in `apps/admin` with lazy routes `/ai`, `/ai/models`,
  `/ai/settings`; billing page untouched.
- Catalog/knob changes are silent to workspaces in v1 (no banner/email).

## Consequences

- Operators can remap chat tiers, tune pricing/quotas, freeze all Cloud AI, and
  rotate the Cloud embedding model without a deploy, with full auditability.
- Workspace AI UI reflects live tier availability/labels from the same catalog.
- Embedding switches are safe under concurrency and partial failure; workspaces
  retain semantic search on their previous model until cutover.
- Self-host behavior is unchanged (admin routes are never mounted; constants
  remain the fallback catalog).

## Rollback Note (Migration `0051_cloud_ai_management.sql`)

Drop the new admin functions, `ai_embedding_backfill_items`,
`ai_embedding_switches`, `ai_workspace_embedding_state`, `ai_cloud_chat_models`,
and `uq_embedding_models_single_active`; drop `updated_by` / `updated_at` from
`embedding_models`; delete any `ai_*` override rows from `instance_settings`.
Restore the pre-0051 two-active `embedding_models` seed state only if needed.
