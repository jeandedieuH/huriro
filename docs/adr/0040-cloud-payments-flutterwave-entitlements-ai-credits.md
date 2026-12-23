# ADR-0040: Cloud Payments (Polar + Flutterwave), Free-Tier Entitlements, Standalone Meetings & Cloud AI Smart Credits

- **Status:** Accepted (base plan pricing & guest seat counting updated by [ADR-0046](./0046-workspace-seat-tier-pricing.md))
- **Date:** 2026-12-13
- **Supersedes / Extends:** [ADR-0024](file:///d:/1-Projects/Personal-projects/app-development/huriro/docs/adr/0024-mobile-and-cloud-billing-boundary.md) (replaces IremboPay with Flutterwave), [ADR-0039](file:///d:/1-Projects/Personal-projects/app-development/huriro/docs/adr/0039-getstream-huddles-meetings-billing-calendar.md) (makes Meetings standalone for Free/Pro, removes Cloud BYOK, enforces `max_duration_seconds` cutoff)

## Context

Huriro Cloud runs in SaaS mode (`HURIRO_MODE=cloud`), while self-hosted operators run `HURIRO_MODE=selfhost`. We needed:

1. A global card/wallet rail (**Polar**, monthly + annual) alongside an Africa-wide Mobile Money rail (**Flutterwave**, replacing legacy Rwanda-only IremboPay) — without relying on Flutterwave inbound webhooks.
2. A genuine Cloud **Free tier** (5 seats, 1 GB storage, bounded workspace capabilities) while keeping `selfhost` 100% uncapped.
3. Standalone monetization for **Meetings & Huddles (GetStream)** and **Cloud AI (Vercel AI Gateway Smart Credits)** buyable by both Free and Pro workspaces, while removing Cloud BYOK for both and expanding self-hosted AI BYOK to OpenRouter, Gemini, Claude, OpenAI, and Ollama.

## Decisions

### 1. Dual Payment Rails & Zero-Webhook Flutterwave Hardening

- **Polar:** Global cards and digital wallets via Checkout Sessions, Customer Portal, and verified Standard Webhooks for base plans (monthly/annual), Meetings add-ons, AI add-ons, and one-time packs.
- **Flutterwave (Africa Mobile Money):** Covers Kenya (`mpesa`), Rwanda, Ghana, Uganda, Tanzania, Zambia, Senegal, Côte d'Ivoire, Cameroon, Burkina Faso, Benin, Togo, Mali, Gabon, Congo-Brazzaville, Malawi, and Ethiopia via Direct Charge (`POST /v3/charges?type=...`) with Hosted Checkout (`POST /v3/payments`, `payment_options: 'mobilemoney*'`) fallback.
- **Zero-Webhook Pull Verification & 7 Invariants:** Huriro exposes NO Flutterwave webhook endpoint. Every checkout mints a server-side `billing_payment_intents` row with a 15-minute FX snapshot (`fx_rate_snapshot`, `expected_amount`, `expected_currency`, random `tx_ref`). Settlement happens exclusively through authenticated pull verification (`POST /api/v1/billing/flutterwave/intents/:id/verify`), the Cloud-only `pg-boss` worker (`billing-flw-reconcile`, every 30s with decaying backoff up to 24h), or `huriro billing reconcile --tx-ref <ref>`, enforcing 7 invariants:
  1. Upstream `status === 'successful'`.
  2. Exact `tx_ref` match against `billing_payment_intents`.
  3. Exact ISO-4217 `currency` match.
  4. Numeric `amount >= expected_amount` (never trust client amounts).
  5. Global anti-replay `UNIQUE (provider_tx_id)` (`uq_billing_payment_intents_provider_tx_id`).
  6. Atomic row lock (`SELECT ... FOR UPDATE`) guaranteeing single settlement under concurrent UI + worker polls.
  7. Rate limit of 5 USSD/STK charge initiations per workspace per 15 minutes.
- **Prepaid Passes & Soft Freeze:** Flutterwave MoMo creates 30-day or 365-day prepaid passes (early renewals extend `current_period_end`), dispatches reminders at T-7d, T-3d, T-1d, and expiry, grants a **5-day `past_due` grace period**, and transitions to **Soft Freeze** afterward (data and memberships stay intact; new invites, uploads, and excess automations/mailboxes pause with HTTP `402`). Workspace owners can suspend/remove members and revoke pending invitations to return under Free limits.

### 2. Cloud Free Tier vs. Pro & Self-Host Uncapped

- **Self-Host:** 100% uncapped across every feature.
- **Cloud Free Tier:** 5 seats (active members + guests + unexpired pending invites), 1 GB storage, 10 MB max file upload, 1 mail inbox / 1 mail account (no SLAs/macros), 3 enabled automation rules / 250 runs/mo, 2 webhooks, 2 API keys, 1 non-builtin agent, 14-day doc version history window, 7-day audit log view (no export), and paid-only gates for SSO/SCIM, Legal Holds, and password-protected public shares.
- **Cloud Pro Tier ($10/workspace/mo or $100/yr):** 100 seats, 100 GB storage, 25 MB/file, and full platform features.

### 3. Standalone Meetings & Huddles (GetStream)

- Both Free and Pro Cloud workspaces can purchase **Voice Huddles** ($5/mo, 2,500 participant-mins), **Meetings & Video** ($15/mo, 3,000 participant-mins + 720p cam / 1080p screenshare / guest links), or **$10 Minute Top-Ups** (+2,500 non-expiring mins).
- Cloud GetStream BYOK is completely removed (`GET|PUT /api/v1/meetings/provider` returns `404 meetings_byok_disabled_cloud`).
- Dynamic `settings_override.limits.max_duration_seconds` (`computeSafeMaxDurationSeconds`) is pushed to GetStream at call creation/join, and `runIdleMeetingsSweepOnce` terminates active Cloud calls whose minutes reach `<= 0` past a 2-minute grace window.

### 4. Cloud AI Smart Credits & Self-Hosted 5-Provider BYOK

- **Cloud AI (`HURIRO_MODE=cloud`):** BYOK is disabled (`404 ai_byok_disabled_cloud`). Workspaces subscribe to **AI Starter** ($10/mo, 10,000 credits), **AI Pro** ($25/mo, 28,000 credits), or buy **$10 Credit Top-Ups** (+10,000 non-expiring credits).
- **Atomic Reserve → Stream → Settle:** `1 credit = $0.001` retail (`cost * 1.5` default multiplier). Exact `ai_cache` hits cost `0` credits; background embeddings (`openai/text-embedding-3-small`) are free up to `AI_CLOUD_EMBEDDING_MONTHLY_CHAR_CAP`. Live streaming uses `@ai-sdk/gateway` `streamText` outside database transactions, settling actual USD micros in `ai_credit_ledger` (`reserve` / `settle` / `refund` on error), supporting optional per-member monthly caps (`ai_member_credit_caps`) and 80%/100% owner threshold alerts.
- **Self-Hosted AI (`HURIRO_MODE=selfhost`):** Unified Vercel AI SDK adapter supporting **OpenRouter**, **Google Gemini**, **Claude (Anthropic)**, **OpenAI**, and **Ollama** (`allowPrivate: true`) plus custom OpenAI-compatible endpoints, with separate Chat vs. Embedding default selectors, PostgreSQL FTS fallback for chat-only providers like Claude, and `POST /api/v1/ai/providers/test`.

### 5. Web-Only Billing Boundary

Preserved from ADR-0024: iOS/Android mobile clients remain strictly read-only on billing (`403 web_only_billing` enforced server-side) and show no checkout or IAP controls.

## Consequences

- Zero Flutterwave webhook secret management or callback-forgery attack surface in SaaS deployments.
- Cloud AI and Meetings scale with predictable margin protection and no silent database lock contention across LLM streaming calls.
- Self-hosted operators gain first-class multi-provider AI ergonomics without any SaaS gating or telemetry lock-in.

## Rollback Note (Migration `0042_cloud_billing_flutterwave_ai_credits.sql`)

If rolling back `0042` before Cloud MoMo/AI billing goes live: drop `list_active_cloud_meetings_past_grace`, `resolve_flw_intent_by_tx_ref`, `list_momo_passes_needing_lifecycle`, `resolve_billing_workspace`, `list_flw_intents_due_for_verify`; drop `ai_member_credit_caps`, `ai_credit_ledger`, `billing_ai_subscriptions`, `billing_payment_audit`, `billing_payment_intents`; drop `is_default_chat` / `is_default_embedding` / `credits_charged` / `provider_cost_usd_micros` / `gateway_generation_id` / `model_tier` columns; and restore legacy constraints from a pre-upgrade `pgBackRest` snapshot or forward contract migration.
