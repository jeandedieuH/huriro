# ADR-0041: Cloud-Only Internal Admin Dashboard (`apps/admin`)

- **Status:** Accepted
- **Date:** 2026-12-13
- **Extends:** [ADR-0013](file:///d:/1-Projects/Personal-projects/app-development/huriro/docs/adr/0013-feature-flags.md), [ADR-0025](file:///d:/1-Projects/Personal-projects/app-development/huriro/docs/adr/0025-outbox-dead-letter-policy.md), [ADR-0040](file:///d:/1-Projects/Personal-projects/app-development/huriro/docs/adr/0040-cloud-payments-flutterwave-entitlements-ai-credits.md)

## Context

Huriro Cloud (`HURIRO_MODE=cloud`) operates multi-tenant SaaS workspaces with dual payment rails (Polar + zero-webhook Flutterwave Mobile Money), Cloud AI Smart Credits, GetStream Meetings quotas, global feature flags, and outbox dead-letter queues. Until now, cross-tenant operations lived exclusively in the `huriro` server CLI (`create-admin`, `settings`, `billing reconcile`, `dead-letters`). We needed a dedicated web backoffice under `apps/admin` without weakening tenant RLS guarantees, exposing customer content, or adding bloat to self-hosted deployments.

## Decisions

### 1. Cloud-Only Scope
- `apps/admin` and `/api/v1/admin/*` are strictly for Huriro Cloud internal operations (`HURIRO_MODE=cloud`).
- In `HURIRO_MODE=selfhost`, `/api/v1/admin/*` is never mounted (returns `404`), and `apps/admin` is omitted from the self-hosted container image and `infra/compose/compose.yml`.

### 2. Staff Auth, 4-Role RBAC & Tier-1 Step-Up
- Add `platform_admins` (`super_admin`, `billing_ops`, `support`, `auditor`) and `platform_admin_step_ups` tables in `public`.
- Staff authenticate through Better Auth (`requireSession`) and MUST satisfy active MFA/passkey posture (`users.mfa_enabled` or a registered `auth.passkey`) on every `/api/v1/admin/*` request.
- Tier-1 actions (workspace suspend/unsuspend/soft-delete/restore, user ban/unban/MFA reset, manual billing overrides, AI credit / meeting minute grants, maintenance mode, and admin team edits) require a mandatory reason (`>= 8` chars), typed confirmation, 15-minute password/TOTP step-up verification, and an immutable `audit_log` entry.

### 3. Strictly Metadata-Only & Zero Impersonation
- `apps/admin` never reads customer content (`doc_pages`, `doc_state`, `tasks`, `chat_messages`, `mail_messages`, `files` blobs, or whiteboards) and provides zero user impersonation into `apps/platform`.

### 4. PostgreSQL Isolation via `withPlatformAdmin` + `SECURITY DEFINER`
- The API server continues to run exclusively as `huriro_app` (`NOBYPASSRLS`) with zero `BYPASSRLS` pools in the API process.
- `REVOKE ALL ON platform_admins, platform_admin_step_ups FROM huriro_app`.
- Cross-tenant metadata reads and mutations go solely through narrow `admin_*` `SECURITY DEFINER` SQL functions that verify `app.platform_admin_id` against `platform_admins` inside PostgreSQL.

### 5. Pure Vite+ SPA on Dedicated Origin
- `apps/admin` is a pure client-side SPA (Vite+ + React 19 + TanStack Router + TanStack Query + TanStack Table + Tailwind v4, zero Nitro/SSR) deployed on a dedicated subdomain (e.g. `admin.huriro.xyz`) behind edge Zero Trust, allowlisted via `HURIRO_ADMIN_ORIGIN`.
- Enforces `<= 200 KB` gzip initial JS entry budget, `dependency-cruiser` client isolation, and `vitest-axe` accessibility checks.

## Consequences

- Zero `BYPASSRLS` credentials in API memory and zero risk of customer content leakage through admin queries.
- Clean separation between public customer OpenAPI (`detail: { hide: true }` on admin routes, zero diff to `openapi.json` / `llms.txt`) and internal Cloud ops.
- Self-hosted operators retain a clean, minimal single-image footprint.

## Rollback Note (Migration `0043_cloud_admin_backoffice.sql`)

To roll back `0043`: drop all `admin_*` and `is_user_banned` functions; drop `manual_override_*` columns on `billing_subscriptions`, `banned_*` columns on `users`, and `suspended_*` / `allow_export_when_suspended` columns on `workspaces`; then drop `platform_admin_step_ups` and `platform_admins`.
