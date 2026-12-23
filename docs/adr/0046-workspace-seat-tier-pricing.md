# ADR-0046: Workspace Seat-Tiered Cloud Pricing & Guest Seat Exclusion

- **Status:** Accepted
- **Date:** 2026-12-23
- **Extends / Updates:** [ADR-0024](./0024-mobile-and-cloud-billing-boundary.md), [ADR-0040](./0040-cloud-payments-flutterwave-entitlements-ai-credits.md)

## Context

Huriro Cloud originally priced a single paid base plan (`pro`) at `$10/workspace/month` (`$100/year`) with a `100`-seat cap, counting guests alongside full members. Before public launch, we decided to keep simple per-workspace pricing while aligning seat bands with real infrastructure and support costs — offering a clear entry tier for small teams and a predictable unlimited-seat tier for larger organizations.

## Decision

1. **Four Cloud base tiers (`HURIRO_MODE=cloud`); Self-Hosted unchanged:**
   - **Self-Hosted (`selfhost`):** `$0` forever, 100% unlimited across seats, storage, and features.
   - **Cloud Free (`free`):** `$0/mo` — **5 non-guest seats**, `1 GiB` storage, `10 MiB` max file, 1 mail inbox / 1 mail account (no SLAs/macros), 3 automation rules / 250 runs/mo, 2 webhooks, 2 API keys, 1 agent, 14-day doc history, 7-day audit log (no export), no SSO/SCIM, custom roles, legal holds, or password-protected shares.
   - **Cloud Pro (`pro`):** **`$15/workspace/month`** (`$150/year`, 2 months free) — **25 non-guest seats**, `100 GiB` storage, `25 MiB` max file, unlimited mail/automations/API keys/agents/doc history, 10,000 automation runs/mo, 25 webhooks, 365-day audit log, **all platform features unlocked**.
   - **Cloud Business (`business`):** **`$50/workspace/month`** (`$500/year`, 2 months free) — **unlimited seats (`seatLimit = null`)**, `500 GiB` storage, `25 MiB` max file, unlimited mail/automations/API keys/agents/doc history/audit log, 50,000 automation runs/mo, 100 webhooks, **all platform features unlocked**.
   - **Cloud Enterprise (`enterprise`):** **Custom** (contact sales) — **unlimited seats (`seatLimit = null`)**, `10 TiB` storage, `25 MiB` max file, unlimited quotas, custom SLAs and procurement invoicing.

2. **Guests excluded from seat counts across ALL plans:**
   - Only active non-guest memberships (`roles.key <> 'guest'`) and unexpired pending non-guest invitations count toward `seatLimit`.
   - Inviting, accepting, or reactivating a guest bypasses seat limits on Free, Pro, Business, and Enterprise.
   - Promoting a pending guest invitation to a billable role (`member`/`admin`) or accepting a non-guest invite for an existing guest re-runs `checkSeatLimit`.

3. **Downgrade guard & Soft Freeze:**
   - Pre-launch clean cutover (no existing users to grandfather).
   - Self-serve checkout switching from `business` or `enterprise` down to `pro` is rejected with HTTP `409 seat_limit_exceeded` when occupied non-guest seats exceed `25`.
   - Polar product IDs (`POLAR_BUSINESS_PRODUCT_ID`, `POLAR_BUSINESS_ANNUAL_PRODUCT_ID`, `POLAR_PRODUCT_ID`, `POLAR_PRO_ANNUAL_PRODUCT_ID`) map directly back to canonical checkout items in webhook handling so Customer Portal plan changes settle accurately.
   - Existing 5-day grace period and Soft Freeze behavior on cancellation or MoMo pass expiry remain unchanged.

4. **Standalone add-ons unchanged:**
   - Voice Huddles (`$5/mo` / `$50/yr`), Meetings & Video (`$15/mo` / `$150/yr`), Minute Top-Ups (`$10`), AI Starter (`$10/mo` / `$100/yr`), AI Pro (`$25/mo` / `$250/yr`), and AI Credit Top-Ups (`$10`) remain independently purchasable on Free, Pro, and Business.

## Consequences

- `billing_subscriptions.seat_limit` is now nullable (`NULL` means unlimited). All SQL helpers (`admin_list_workspaces`, `admin_set_workspace_plan_override`) and UI layers treat `NULL` explicitly as `"Unlimited"` rather than coercing it to a fallback integer.
- `billing_subscriptions.plan` accepts `'free' | 'pro' | 'business' | 'enterprise'`.
- Cloud admin overview MRR computes Pro at `$15/mo` (`$12.50/mo` annual) and Business at `$50/mo` (`$41.67/mo` annual), and reports `businessWorkspaces`.
- Marketing site displays Self-Hosted (`$0`), Pro (`$15/mo`), and Business (`$50/mo`) directly in hero cards, lists all four Cloud tiers below, removes stale `"14-day free trial"` wording in favor of the Cloud Free tier, and auto-tiers the interactive cost calculator (`1–25` = Pro, `26+` = Business).

## Rollback Note (Migration `0055_workspace_seat_tier_pricing.sql`)

To roll back `0055`:
1. Restore `seat_limit = 100` for `plan = 'pro'` rows with `seat_limit = 25`, and `seat_limit = 10000` for `plan IN ('business', 'enterprise')` rows with `seat_limit IS NULL`.
2. Reassign `plan = 'enterprise'` where `plan = 'business'` on `billing_subscriptions` and `workspaces`.
3. Re-add `NOT NULL` on `billing_subscriptions.seat_limit` and restore `CHECK (plan IN ('free', 'pro', 'enterprise'))`.
4. Re-apply `admin_overview_kpis()`, `admin_list_workspaces(...)`, `admin_get_workspace_detail(uuid)`, and `admin_set_workspace_plan_override(...)` from migrations `0045` and `0043`.
