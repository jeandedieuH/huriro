# ADR-0048: Cloud Free 3-Seat Cap, Included Calling Allowances & Updated Calling Add-On Pricing

- **Status:** Accepted
- **Date:** 2026-12-31
- **Extends / Updates:** [ADR-0039](./0039-getstream-huddles-meetings-billing-calendar.md), [ADR-0046](./0046-workspace-seat-tier-pricing.md)

## Context

Following the workspace seat-tier pricing structure established in ADR-0046, we refined the Cloud Free seat cap, bundled baseline calling participant-minutes directly into paid plans (`Pro` and `Business`), and lowered standalone calling add-on pricing so teams can start huddles and meetings immediately upon upgrading while scaling calling volume affordably.

## Decision

1. **Cloud Free seat cap tightened to 3 non-guest seats (including the owner):**
   - `CLOUD_FREE_LIMITS.seatLimit` and `PLAN_LIMITS.free.seatLimit` are reduced from `5` to `3`.
   - Active non-guest memberships (owner, admins, members) plus unexpired pending non-guest invites count toward the 3-seat cap; guests remain excluded on all plans.
   - `billing_subscriptions.seat_limit` default is updated from `5` to `3` via migration `0064_free_seats_and_included_calling.sql`.

2. **Included monthly calling minutes on paid Cloud plans (free of charge):**
   - **Cloud Free (`$0/mo`):** `0` included audio mins, `0` included video mins (calling requires a standalone add-on or plan upgrade).
   - **Cloud Pro (`$15/mo` / `$150/yr`):** **`3,000` audio-only participant-minutes/month** included free (`0` video mins — video, screenshare, and external guests require the Meetings & Video add-on or Business plan).
   - **Cloud Business (`$50/mo` / `$500/yr`) & Enterprise:** **`10,000` audio participant-minutes/month + `2,500` video participant-minutes/month** included free (video includes camera, screenshare, and external guests).
   - Audio and video monthly usage are tracked independently (`period_audio_minutes_used` and `period_video_minutes_used` on `billing_addon_subscriptions`) so audio consumption never drains the dedicated video allowance on Business.
   - Workspaces on paid plans with included calling minutes may purchase prepaid Minute Top-Up packs (`$10` / `+2,500` non-expiring mins) directly without needing a separate monthly calling add-on.

3. **Standalone calling add-ons updated and stackable:**
   - **Additional Voice Huddles:** **`$2/mo`** (`$20/yr`) per **`2,500` participant-minutes** (stacks on top of any plan-included audio allowance).
   - **Meetings & Video:** **`$10/mo`** (`$100/yr`) per **`3,000` participant-minutes** + screenshare & external guests (stacks on top of any plan-included video allowance; unused add-on minutes can also cover audio overflow).
   - Minute Top-Ups remain `$10` one-time for `+2,500` non-expiring participant-minutes.

## Rollback Note (Migration `0064_free_seats_and_included_calling.sql`)

To roll back `0064`:
1. Restore `billing_subscriptions.seat_limit` default to `5` and update `plan = 'free'` rows back from `3` to `5`.
2. Drop `period_audio_minutes_used`, `period_video_minutes_used`, and `usage_period_start` from `billing_addon_subscriptions`.
3. Re-apply `admin_overview_kpis()`, `admin_list_workspaces(...)`, `admin_set_workspace_plan_override(...)` from `0055_workspace_seat_tier_pricing.sql`, and `admin_list_active_meetings(integer)` from `0043_cloud_admin_backoffice.sql`.
