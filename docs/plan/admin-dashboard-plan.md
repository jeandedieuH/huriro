# Cloud Internal Admin Dashboard (`apps/admin`)

**Status:** Approved & In Implementation  
**Scope:** `HURIRO_MODE=cloud` only (SaaS internal operations backoffice). Self-hosted deployments (`HURIRO_MODE=selfhost`) do not mount `/api/v1/admin/*` and do not ship `apps/admin`.  
**ADR:** [ADR-0041](file:///d:/1-Projects/Personal-projects/app-development/huriro/docs/adr/0041-cloud-admin-backoffice.md)

---

## 1. Purpose & Privacy Invariant

`apps/admin` is Huriro Cloud's internal operations console for managing tenants, identities, Cloud billing (Polar + Flutterwave Mobile Money), Cloud AI Smart Credits, GetStream Meetings quotas, feature flags, instance settings, dead-letter queues, and audit logs.

### Hard Privacy & Security Boundaries

1. **Strictly Metadata-Only:** Staff can inspect workspace metadata (slug, name, plan, seat occupancy, aggregate storage bytes, subscription/add-on state, billing intent audit, AI credit ledger totals, active meeting metadata, retention hold counts, audit log metadata), **never** customer content (`doc_pages`, `doc_state`, `tasks`, `chat_messages`, `mail_messages`, `files` blobs, or whiteboards).
2. **Zero Impersonation:** `apps/admin` provides no user impersonation into `apps/platform`.
3. **Cloud-Only Mount:** `adminModule` is mounted under `/api/v1/admin/*` only when `mode === 'cloud'`. Self-hosted instances return `404` on admin routes.
4. **Dedicated Network Origin:** Hosted as a pure static SPA on a dedicated subdomain (e.g. `admin.huriro.xyz`) behind edge Zero Trust (Cloudflare Access), with `HURIRO_ADMIN_ORIGIN` explicitly allowlisted on the API server for CSRF, Better Auth `trustedOrigins`, and WebAuthn passkeys.

---

## 2. Authentication, RBAC & Step-Up Safeguards

### 2.1 `platform_admins` & 4 Internal Roles

Staff identities reuse `public.users` + Better Auth sessions (`requireSession`) and require an active (`revoked_at IS NULL`) row in `platform_admins` plus mandatory MFA/passkey posture (`users.mfa_enabled = true` or `>= 1` registered passkey in `auth.passkey`) on **every** `/api/v1/admin/*` request:

| Role | Intended Staff | Capabilities |
| --- | --- | --- |
| `super_admin` | Founders / SRE leads | Full read/write across all pillars + `platform_admins` team management + maintenance mode + soft-delete/restore |
| `billing_ops` | Finance / Billing ops | Overview, workspace/user read, Polar webhook replay, Flutterwave pull-verify/reconcile, manual plan/comp overrides, grace extensions, AI credit & meeting minute grants, AI ledger, audit read |
| `support` | Customer support | Overview, workspace/user read, workspace suspend/unsuspend, grace extensions, revoke user sessions, trigger password reset, MFA recovery reset, user ban/unban, force-end active calls, audit read |
| `auditor` | Security / Compliance | Read-only access across overview, workspaces metadata, users metadata, billing/AI/meetings telemetry, flags/settings/ops health, and full audit log query + export |

### 2.2 Tier-1 Action Safeguards

High-risk mutations (workspace suspend/unsuspend, workspace soft-delete/restore, user ban/unban, user MFA reset, manual billing plan override/comp, manual AI credit or meeting minute grant, maintenance/read-only mode toggle, platform admin role grant/change/revoke) require:

1. **Mandatory reason** (`reason.trim().length >= 8`).
2. **Typed confirmation** in `apps/admin` UI.
3. **15-minute MFA/password step-up** (`POST /api/v1/admin/auth/step-up`), recorded in `platform_admin_step_ups(user_id, session_id)` and checked server-side before execution (`403 mfa_step_up_required` when absent or expired).
4. **Immutable audit entry** written to `audit_log` capturing `adminRole`, `reason`, `before`, `after`, and `requestId`.

---

## 3. PostgreSQL Isolation (`withPlatformAdmin` + `SECURITY DEFINER`)

The API process continues to run strictly as `huriro_app` (`NOBYPASSRLS`) with zero `BYPASSRLS` pools:

- `withPlatformAdmin(sql, { adminUserId, requestId }, fn)` opens a transaction and sets transaction-local `app.platform_admin_id` and `app.request_id`.
- `platform_admins` and `platform_admin_step_ups` have `REVOKE ALL ... FROM huriro_app`.
- Every cross-tenant admin query and mutation calls an explicit `admin_*` `SECURITY DEFINER` function (`SET search_path = public, auth, pg_temp`) that executes `admin_assert_role(allowed_roles)` against `app.platform_admin_id` before returning strictly allowlisted metadata columns or aggregates.

---

## 4. Runtime Enforcement Semantics

### 4.1 Workspace Suspension
- `workspaces.suspended_at`, `workspaces.suspended_reason`, `workspaces.suspended_by`, `workspaces.allow_export_when_suspended`.
- Checked inside `workspaceDerive` (`apps/server/src/modules/tenancy/workspace.ts`): rejects requests with HTTP `403` (`code: 'workspace_suspended'`).
- When `allow_export_when_suspended = true`, owner GDPR export (`/api/v1/governance/exports*`) and billing portal (`/api/v1/billing/portal`) routes remain reachable.

### 4.2 User Ban
- `users.banned_at`, `users.ban_reason`, `users.banned_by`.
- Banning immediately deletes `auth.session` rows and revokes `auth.oauth_access_token` / `auth.oauth_refresh_token` rows via `admin_set_user_ban(...)`.
- `requireSession` checks `is_user_banned(userId)` and rejects banned sessions with HTTP `403` (`code: 'account_suspended'`).

### 4.3 Manual Billing Overrides & Grants
- `billing_subscriptions` adds `manual_override_expires_at`, `manual_seat_limit_override`, `manual_storage_limit_bytes_override`, `manual_override_reason`, `manual_override_by`.
- Polar webhook revocation/downgrade events respect active non-expired `provider = 'manual'` overrides and do not silently clobber comped workspaces.
- `getWorkspaceEntitlements` honors non-expired `manual_seat_limit_override` and `manual_storage_limit_bytes_override`.
- Manual AI credit grants append `entry_type = 'adjustment'` to `ai_credit_ledger` and increment `billing_ai_subscriptions.topup_credits_balance`.
- Manual meeting minute grants increment `billing_addon_subscriptions.topup_minutes_balance`.

### 4.4 Runtime Maintenance Read-Only Mode
- `instance_settings['maintenance_read_only']` is checked (short-TTL cached, invalidated immediately on admin toggle) alongside `HURIRO_READ_ONLY` in `apps/server/src/api/app.ts`.
- `/api/v1/admin/*` routes are exempted from the `503 read_only_mode` block so operators can turn maintenance mode back off from the console.

---

## 5. V1 Operational Pillars (`apps/admin`)

1. **Overview & SaaS KPIs (`/`)**: Workspace breakdown by plan/status/soft-freeze/suspended, user totals & signups, MRR/ARR cents, 30-day AI credits & provider margin, meeting minutes & active calls, 14-day SVG trend charts, live dependency health strip, actionable queue badges.
2. **Workspaces & Tenants (`/workspaces`)**: Searchable/filterable table + slide-over detail drawer with quota bars, owners list, manual plan/comp overrides, grace extension, AI credit/minute grants, suspend/unsuspend, and soft-delete/restore.
3. **Users & Identity (`/users`)**: Searchable table + slide-over detail drawer with verification/MFA/passkey posture, active sessions, workspace memberships, revoke sessions, trigger password reset, MFA recovery reset, and ban/unban.
4. **Cloud Billing, Flutterwave MoMo & AI/Meetings Ops (`/billing`)**: Tabbed console for Flutterwave MoMo intents + audit log + manual pull-verify/reconcile, Polar webhook failures + payload viewer + replay, AI Smart Credits ledger, and active Cloud meetings monitor + force-terminate.
5. **Feature Flags & Instance Settings (`/flags`)**: Feature flag CRUD + rollout % slider + workspace/user overrides, plus `workspace_creation`, `maintenance_read_only`, and `global_announcement_banner` controls.
6. **Operations, Queues & Health (`/ops`)**: Live dependency health grid (PostgreSQL, Valkey, Blob storage, Polar, Flutterwave, Vercel AI Gateway, GetStream, Email), outbox dead-letter browser + single/bulk replay, and stuck export/import jobs monitor.
7. **Audit Log & Admin Team (`/audit`)**: Cross-tenant & platform-admin audit log explorer with before/after diff viewer and CSV/JSON export, plus `super_admin` team management (`platform_admins` CRUD with last-super-admin protection).

---

## 6. Frontend & Verification Gates

- **Stack**: Vite+ (`vp`) + React 19 + TanStack Router (code-split SPA routes, no Nitro/SSR) + TanStack Query + TanStack Table + Tailwind v4 + `@huriro/design-tokens` + `@huriro/ui` + `@huriro/contracts` + `@huriro/domain` + `@huriro/env/admin` + Zustand.
- **English-only**: No `@huriro/i18n` Lingui catalog overhead for internal staff UI.
- **CI Enrollment**: `bun run verify` runs Biome lint, TypeScript `tsc --noEmit`, Vitest + `vitest-axe`, `dependency-cruiser` (`no-server-only-in-clients` & `admin-allowed-deps`), `check:licenses`, `gen:check`, and `<= 200 KB` gzip initial entry bundle budget in `scripts/check-bundles.ts`.
