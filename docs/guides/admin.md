# Workspace & Instance Administration Guide

## 1. Workspace Onboarding & Access Control

- First boot creates a one-time setup token (`bun run setup-token` rotates an unused setup token before workspace setup completes).
- Promote an existing user to instance administrator:

  ```bash
  bun apps/server/src/index.ts create-admin --email admin@example.com --name "Instance Admin"
  ```
- Role hierarchy (`packages/domain`): `owner`, `admin`, `member`, and `guest`, enforced via PostgreSQL `FORCE ROW LEVEL SECURITY`, resource ACLs, and centralized `can()` checks.

## 1a. Multiple Workspaces per Instance

Huriro's tenant boundary **is** the workspace: every workspace is a fully isolated tenant with its own roles, memberships, sync cursors, and (in `cloud` mode) its own billing subscription. One user account can belong to many workspaces and switch between them in the web sidebar footer menu or the mobile Settings → Workspace screen. There is no organization layer above workspaces — use projects, teamspaces, and private channels/inboxes to segment departments *inside* one workspace so cross-linking and unified search keep working.

### Workspace creation policy

Any authenticated user can create a workspace by default (`open`). On a company self-host you usually want only the instance admin creating workspaces, so invited staff can't spin up shadow tenants:

```bash
# restrict creation to the instance admin
bun apps/server/src/index.ts settings set workspace_creation restricted

# restore the default
bun apps/server/src/index.ts settings set workspace_creation open

# inspect current settings
bun apps/server/src/index.ts settings list
```

- `open` (default): any signed-in user can create workspaces — the right default for `cloud` and homelab/agency self-hosts.
- `restricted`: only the user referenced by `instance_admin_user_id` can create them; everyone else gets `403 workspace_creation_restricted`, and the web/mobile workspace switchers hide or disable the create affordance up front (the server exposes a computed `capabilities.canCreateWorkspace` flag on `GET /api/v1/workspaces/current`).

## 2. Read-Only Maintenance Mode

During database maintenance, storage migrations, or disaster recovery rehearsals, set `HURIRO_READ_ONLY=true` to pause all mutating endpoints while keeping reads, exports, and health probes online:

- Reads (`GET`, `HEAD`, `OPTIONS`) continue returning `200 OK`.
- Mutations return HTTP `503` (`code: "read_only_mode"`, `Content-Type: application/problem+json`, `Retry-After: 60`), and the web UI automatically displays the maintenance banner.

## 3. Cloud Billing (`HURIRO_MODE=cloud`)

In `selfhost` mode (`HURIRO_MODE=selfhost`), billing endpoints return `404 billing_disabled` and no billing UI is shown.

In `HURIRO_MODE=cloud`, workspace owners (`workspace.billing`) manage a flat **$10.00 USD / workspace / month** plan on the **Huriro web app** using two payment rails:

- **International Cards (Polar)**: Card & digital-wallet checkouts in USD (`POLAR_ACCESS_TOKEN`, `POLAR_PRODUCT_ID`, `POLAR_WEBHOOK_SECRET`), plus self-service customer portal access.
- **Africa Mobile Money (Flutterwave)**: Converted dynamically into 17+ local African currencies (`UsdToLocalCurrencyConverter` using `BILLING_FX_API_URL`, 6h cache, or `BILLING_FX_FALLBACKS_JSON` / `BILLING_USD_TO_RWF_FALLBACK`), supporting direct charges (M-Pesa, MTN MoMo, Airtel Money, Orange Money, Wave, Moov, Telecel, etc.) and Flutterwave hosted checkout (`FLUTTERWAVE_SECRET_KEY`, zero webhooks — verified via authenticated pull verification + worker reconciliation).

### Web-Only Billing Boundary

Requests originating from mobile clients (`x-huriro-client: huriro-mobile*` or `x-huriro-platform: ios|android`) are rejected by the API with `403 web_only_billing`. The mobile app displays current plan/usage read-only and directs owners to the web settings billing tab.

## 4. Data Governance (GDPR Export & Erasure)

- **Workspace Export** (`POST /api/v1/governance/exports`): Owner-only asynchronous snapshot downloadable as JSON with `Content-Security-Policy: sandbox` and `X-Content-Type-Options: nosniff`.
- **Self-Service Identity Erasure** (`POST /api/v1/governance/erase-me`): Requires exact email confirmation (`confirmEmail`). Executes `erase_user_identity(user_id)` inside a transaction to anonymize `public.users`, suspend workspace memberships, revoke OAuth/passkey/session rows, revoke push tokens, and broadcast realtime disconnect signals.
