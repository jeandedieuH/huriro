/**
 * Server environment contract (§7.5): zod schemas parsed via t3-env — boot
 * refuses to start on a missing/invalid variable and reports exactly which and
 * why. `apps/server/.env.example` is GENERATED from this file by `huriro
 * genenv`, and `apps/server/src/env.ts` layers `_FILE` secret indirection +
 * cross-field rules on top of `createServerEnv`.
 *
 * `.describe()` always goes LAST on a schema — the doc walker reads it for the
 * `.env.example` comments.
 */
import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

export const serverSchemas = {
	// ---- identity of the instance ----
	HURIRO_URL: z
		.url()
		.default('http://localhost:3000')
		.describe('Public base URL, e.g. https://app.example.com'),
	HURIRO_ADMIN_ORIGIN: z
		.url()
		.optional()
		.describe(
			'Cloud internal admin SPA origin allowed for CSRF/CORS/passkeys, e.g. https://admin.huriro.xyz'
		),
	HURIRO_DOMAIN: z.string().optional().describe('Public hostname (Caddyfile/ingress). Set by `huriro init`.'),
	HURIRO_ENV: z
		.enum(['development', 'production', 'test'])
		.default('development')
		.describe('development | production | test'),
	HURIRO_MODE: z
		.enum(['selfhost', 'cloud'])
		.default('selfhost')
		.describe('Cloud-only code paths (billing, abuse controls) require `cloud` (§2.5)'),

	// ---- data ----
	DATABASE_URL: z.url().optional().describe('postgres://… as role huriro_app (or use _FILE)'),
	DATABASE_URL_FILE: z.string().optional().describe('Path to file containing DATABASE_URL (Docker secret)'),
	DATABASE_ADMIN_URL: z.url().optional().describe('postgres://… privileged role for migrations/pg-boss/CLI'),
	DATABASE_ADMIN_URL_FILE: z.string().optional(),
	DATABASE_AUTH_URL: z
		.url()
		.optional()
		.describe('postgres://… as role huriro_auth — identity/session lookups only'),
	DATABASE_AUTH_URL_FILE: z.string().optional(),
	HURIRO_APP_DB_PASSWORD: z
		.string()
		.optional()
		.describe('Optional explicit password for huriro_app when auto-provisioning from DATABASE_ADMIN_URL'),
	HURIRO_APP_DB_PASSWORD_FILE: z
		.string()
		.optional()
		.describe('Path to file containing HURIRO_APP_DB_PASSWORD'),
	HURIRO_AUTH_DB_PASSWORD: z
		.string()
		.optional()
		.describe('Optional explicit password for huriro_auth when auto-provisioning from DATABASE_ADMIN_URL'),
	HURIRO_AUTH_DB_PASSWORD_FILE: z
		.string()
		.optional()
		.describe('Path to file containing HURIRO_AUTH_DB_PASSWORD'),

	// ---- auth (better-auth: email/password + passkey + TOTP, ADR-0003) ----
	BETTER_AUTH_SECRET: z
		.string()
		.min(32)
		.optional()
		.describe('Cookie/session signing secret (≥32 chars); falls back to HKDF of HURIRO_SECRET_KEY'),
	BETTER_AUTH_SECRET_FILE: z.string().optional(),
	PASSKEY_RP_ID: z
		.string()
		.optional()
		.describe('WebAuthn relying-party id — defaults to HURIRO_URL hostname'),
	PASSKEY_RP_NAME: z.string().default('Huriro').describe('Shown in the authenticator prompt'),
	PASSKEY_ORIGIN: z
		.string()
		.optional()
		.describe('Allowed passkey origin(s), comma-separated — defaults to HURIRO_URL'),

	// ---- social OAuth providers (optional — configured per provider pair) ----
	GOOGLE_CLIENT_ID: z
		.string()
		.optional()
		.describe('Google OAuth client ID (enables Sign in with Google when paired with secret)'),
	GOOGLE_CLIENT_SECRET: z.string().optional().describe('Google OAuth client secret (or use _FILE)'),
	GOOGLE_CLIENT_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing GOOGLE_CLIENT_SECRET (Docker secret)'),
	GITHUB_CLIENT_ID: z
		.string()
		.optional()
		.describe('GitHub OAuth app client ID (enables Sign in with GitHub when paired with secret)'),
	GITHUB_CLIENT_SECRET: z.string().optional().describe('GitHub OAuth app client secret (or use _FILE)'),
	GITHUB_CLIENT_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing GITHUB_CLIENT_SECRET (Docker secret)'),
	APPLE_CLIENT_ID: z
		.string()
		.optional()
		.describe('Apple Services ID (enables Sign in with Apple when paired with secret)'),
	APPLE_CLIENT_SECRET: z.string().optional().describe('Apple client secret JWT (or use _FILE)'),
	APPLE_CLIENT_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing APPLE_CLIENT_SECRET (Docker secret)'),
	APPLE_APP_BUNDLE_IDENTIFIER: z
		.string()
		.optional()
		.describe('Optional iOS/macOS bundle ID for native Sign in with Apple'),

	HURIRO_SECRET_KEY: z.string().min(32).optional().describe('Root key; per-purpose keys derived via HKDF'),
	HURIRO_SECRET_KEY_FILE: z.string().optional(),
	HURIRO_SETUP_TOKEN: z
		.string()
		.min(32)
		.optional()
		.describe(
			'Optional operator-supplied one-time first-run setup token (≥32 chars; hashed on boot, never logged; or use _FILE)'
		),
	HURIRO_SETUP_TOKEN_FILE: z
		.string()
		.optional()
		.describe('Path to file containing HURIRO_SETUP_TOKEN (Docker secret)'),
	HURIRO_SETUP_TOKEN_HASH: z
		.string()
		.regex(/^[0-9a-f]{64}$/i, 'must be a 64-character sha256 hex digest')
		.optional()
		.describe('Optional sha256 hex digest of the one-time setup token (never logged; or use _FILE)'),
	HURIRO_SETUP_TOKEN_HASH_FILE: z
		.string()
		.optional()
		.describe('Path to file containing HURIRO_SETUP_TOKEN_HASH (Docker secret)'),
	HURIRO_ADMIN_BOOTSTRAP_TOKEN: z
		.string()
		.min(32)
		.optional()
		.describe(
			'Optional operator-supplied one-time Cloud admin bootstrap token (≥32 chars; hashed on boot, never logged; or use _FILE)'
		),
	HURIRO_ADMIN_BOOTSTRAP_TOKEN_FILE: z
		.string()
		.optional()
		.describe('Path to file containing HURIRO_ADMIN_BOOTSTRAP_TOKEN (Docker secret)'),
	HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH: z
		.string()
		.regex(/^[0-9a-f]{64}$/i, 'must be a 64-character sha256 hex digest')
		.optional()
		.describe('Optional sha256 hex digest of the Cloud admin bootstrap token (never logged; or use _FILE)'),
	HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH_FILE: z
		.string()
		.optional()
		.describe('Path to file containing HURIRO_ADMIN_BOOTSTRAP_TOKEN_HASH (Docker secret)'),
	HURIRO_ADMIN_DEV_BYPASS_MFA: z
		.stringbool()
		.default(false)
		.describe('Allow bypassing mandatory MFA on /api/v1/admin/* strictly when HURIRO_ENV=development'),

	// ---- storage ----
	BLOB_STORE: z.enum(['fs', 's3']).default('fs').describe('fs (local volume) | s3'),
	BLOB_DIR: z.string().default('/var/lib/huriro/files').describe('Filesystem blob root when BLOB_STORE=fs'),
	S3_ENDPOINT: z.string().optional(),
	S3_BUCKET: z.string().optional(),
	S3_REGION: z
		.string()
		.default('auto')
		.describe('S3 region when BLOB_STORE=s3 (auto for R2, garage for Garage, or AWS region)'),
	S3_ACCESS_KEY: z.string().optional(),
	S3_SECRET_KEY: z.string().optional(),
	S3_SECRET_KEY_FILE: z.string().optional().describe('Path to file containing S3_SECRET_KEY (Docker secret)'),

	// ---- service ----
	PORT: z.coerce.number().int().min(1).max(65535).default(3001).describe('HTTP port for the api role'),
	WS_PORT: z.coerce
		.number()
		.int()
		.min(1)
		.max(65535)
		.default(3005)
		.describe('WebSocket port for the realtime role'),
	HURIRO_STATIC_DIR: z
		.string()
		.optional()
		.describe('Directory containing built apps/platform static SPA files served by api/all roles'),
	LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

	// ---- optional observability (ADR-0014: never required on self-host) ----
	OTEL_ENDPOINT: z.string().optional().describe('OTLP collector endpoint; unset = no tracing export'),
	ERROR_DSN: z.string().optional().describe('GlitchTip/Sentry DSN; unset = no error reporting'),
	HEARTBEAT_URL: z.url().optional().describe('Dead-man-switch URL the worker pings on job health'),

	// ---- M4: attachment scanning, email digests, Web Push, GitHub App ----
	CLAMAV_HOST: z
		.string()
		.optional()
		.describe('Optional ClamAV daemon host for attachment quarantine scanning'),
	CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310).describe('ClamAV daemon TCP port'),
	SMTP_URL: z
		.string()
		.optional()
		.describe('Optional SMTP relay URL for notification email digests (or use _FILE)'),
	SMTP_URL_FILE: z
		.string()
		.optional()
		.describe('Path to file containing SMTP_URL with credentials (Docker secret)'),
	SMTP_FROM: z
		.string()
		.default('noreply@huriro.local')
		.describe('Sender address for notification email digests'),
	EMAIL_PROVIDER: z
		.enum(['auto', 'resend', 'smtp', 'emailit', 'noop'])
		.default('auto')
		.describe('Email provider: auto (cloud→emailit, selfhost→resend/smtp) | resend | smtp | emailit | noop'),
	EMAIL_FROM: z
		.string()
		.optional()
		.describe(
			'Transactional & notification sender address, e.g. "Huriro <noreply@example.com>" (falls back to SMTP_FROM)'
		),
	EMAIL_REPLY_TO: z.string().optional().describe('Optional default Reply-To address for outgoing emails'),
	// z.stringbool() parses 'false'/'0' as false (z.coerce.boolean uses Boolean('false') === true).
	EMAIL_REQUIRE_VERIFICATION: z
		.stringbool()
		.default(false)
		.describe('Require verified email before credential sign-in when an email provider is configured'),
	RESEND_API_KEY: z
		.string()
		.optional()
		.describe('Resend API key for self-hosted email delivery (recommended; or use _FILE)'),
	RESEND_API_KEY_FILE: z
		.string()
		.optional()
		.describe('Path to file containing RESEND_API_KEY (Docker secret)'),
	SMTP_HOST: z.string().optional().describe('SMTP server hostname (alternative to SMTP_URL)'),
	SMTP_PORT: z.coerce
		.number()
		.int()
		.min(1)
		.max(65535)
		.optional()
		.describe('SMTP server port (defaults to 465 when SMTP_SECURE=true, else 587)'),
	SMTP_SECURE: z.stringbool().optional().describe('Use implicit TLS (SMTPS) for SMTP connections when true'),
	SMTP_USER: z
		.string()
		.optional()
		.describe('SMTP authentication username (alternative to embedding in SMTP_URL)'),
	SMTP_PASS: z.string().optional().describe('SMTP authentication password (or use _FILE)'),
	SMTP_PASS_FILE: z.string().optional().describe('Path to file containing SMTP_PASS (Docker secret)'),
	EMAILIT_API_KEY: z
		.string()
		.optional()
		.describe('Emailit API key for Huriro Cloud (HURIRO_MODE=cloud) email delivery (or use _FILE)'),
	EMAILIT_API_KEY_FILE: z
		.string()
		.optional()
		.describe('Path to file containing EMAILIT_API_KEY (Docker secret)'),
	EMAILIT_API_BASE: z.url().optional().describe('Optional Emailit API base URL override'),
	VAPID_PUBLIC_KEY: z.string().optional().describe('Web Push VAPID public key (base64url P-256)'),
	VAPID_PRIVATE_KEY: z.string().optional().describe('Web Push VAPID private key (or use _FILE)'),
	VAPID_PRIVATE_KEY_FILE: z
		.string()
		.optional()
		.describe('Path to file containing VAPID_PRIVATE_KEY (Docker secret)'),
	VAPID_SUBJECT: z
		.string()
		.default('mailto:admin@huriro.local')
		.describe('Web Push VAPID contact subject URI'),
	GITHUB_APP_ID: z.string().optional().describe('GitHub App numeric ID for two-way task sync'),
	GITHUB_APP_PRIVATE_KEY: z.string().optional().describe('GitHub App PEM private key (or use _FILE)'),
	GITHUB_APP_PRIVATE_KEY_FILE: z
		.string()
		.optional()
		.describe('Path to file containing GITHUB_APP_PRIVATE_KEY (Docker secret)'),
	GITHUB_APP_WEBHOOK_SECRET: z
		.string()
		.optional()
		.describe('GitHub App inbound webhook HMAC secret (or use _FILE)'),
	GITHUB_APP_WEBHOOK_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing GITHUB_APP_WEBHOOK_SECRET (Docker secret)'),

	// ---- M5: shared inbox (§14) ----
	MAIL_INBOUND_DOMAIN: z
		.string()
		.optional()
		.describe('Domain used for generated inbound-parse addresses, e.g. in.example.com'),
	MAIL_MAX_MESSAGE_BYTES: z.coerce
		.number()
		.int()
		.min(65_536)
		.default(52_428_800)
		.describe('Hard cap on raw MIME size accepted by inbound parse/provider sync'),
	MAIL_UNDO_SEND_SECONDS: z.coerce
		.number()
		.int()
		.min(0)
		.max(120)
		.default(10)
		.describe('Default undo-send window for outbound replies'),
	MAIL_PARSE_TIMEOUT_MS: z.coerce
		.number()
		.int()
		.min(100)
		.default(5_000)
		.describe('Worker-side MIME parse/sanitize time budget per message'),
	MAIL_SYNC_INTERVAL_SECONDS: z.coerce
		.number()
		.int()
		.min(15)
		.default(60)
		.describe('Poll interval for IMAP/Graph accounts and Gmail backstop sync'),
	GMAIL_CLIENT_ID: z
		.string()
		.optional()
		.describe('Google OAuth client ID for Gmail mail accounts (falls back to GOOGLE_CLIENT_ID)'),
	GMAIL_CLIENT_SECRET: z.string().optional().describe('Google OAuth client secret for mail (or use _FILE)'),
	GMAIL_CLIENT_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing GMAIL_CLIENT_SECRET (Docker secret)'),
	MICROSOFT_CLIENT_ID: z.string().optional().describe('Microsoft Entra app client ID for Graph mail'),
	MICROSOFT_CLIENT_SECRET: z.string().optional().describe('Microsoft Entra client secret (or use _FILE)'),
	MICROSOFT_CLIENT_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing MICROSOFT_CLIENT_SECRET (Docker secret)'),

	// ---- agent tool rate limiting (§13.6) ----
	AGENT_CALLS_PER_MINUTE: z.coerce
		.number()
		.int()
		.min(1)
		.max(10_000)
		.default(60)
		.describe('Per-principal tool calls per minute'),
	AGENT_MAX_CONCURRENT: z.coerce
		.number()
		.int()
		.min(1)
		.max(64)
		.default(4)
		.describe('Per-principal concurrent tool calls'),
	AGENT_READ_BYTES_PER_HOUR: z.coerce
		.number()
		.int()
		.min(1024)
		.default(5_242_880)
		.describe('Per-credential read result bytes per rolling hour'),

	// ---- M6: mobile push, Valkey HA, hardening & cloud billing (§18–§22) ----
	// z.stringbool() parses 'false'/'0' as false (z.coerce.boolean uses Boolean('false') === true).
	HURIRO_READ_ONLY: z
		.stringbool()
		.default(false)
		.describe('Global read-only maintenance mode (writes return 503, reads keep serving, §20.3)'),
	VALKEY_URL: z
		.string()
		.optional()
		.describe('Optional Valkey/Redis URL for multi-replica realtime signal + presence pub/sub'),
	API_RATE_LIMIT_PER_MINUTE: z.coerce
		.number()
		.int()
		.min(10)
		.max(100_000)
		.default(600)
		.describe('Per-actor/IP API request rate limit per rolling minute'),
	EXPO_PUSH_ENDPOINT: z
		.url()
		.default('https://exp.host/--/api/v2/push/send')
		.describe('Expo Push API endpoint for mobile notifications'),
	EXPO_PUSH_ACCESS_TOKEN: z.string().optional().describe('Optional Expo Push access token (or use _FILE)'),
	EXPO_PUSH_ACCESS_TOKEN_FILE: z
		.string()
		.optional()
		.describe('Path to file containing EXPO_PUSH_ACCESS_TOKEN (Docker secret)'),
	BILLING_WORKSPACE_PRICE_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(1_000_000)
		.default(1500)
		.describe('Monthly per-workspace Pro price in USD cents (default 1500 = $15/workspace, up to 25 seats)'),
	BILLING_WORKSPACE_ANNUAL_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(10_000_000)
		.default(15000)
		.describe('Annual per-workspace Pro price in USD cents (default 15000 = $150/year)'),
	BILLING_BUSINESS_PRICE_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(1_000_000)
		.default(5000)
		.describe(
			'Monthly per-workspace Business price in USD cents (default 5000 = $50/workspace, unlimited seats)'
		),
	BILLING_BUSINESS_ANNUAL_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(10_000_000)
		.default(50000)
		.describe('Annual per-workspace Business price in USD cents (default 50000 = $500/year)'),
	BILLING_FX_API_URL: z
		.url()
		.default('https://open.er-api.com/v6/latest/USD')
		.describe('Live USD base FX rate endpoint for African local currency conversion'),
	BILLING_USD_TO_RWF_FALLBACK: z.coerce
		.number()
		.positive()
		.default(1400)
		.describe('Fallback USD->RWF exchange rate used only when live FX fetch is unavailable'),
	BILLING_FX_FALLBACKS_JSON: z
		.string()
		.optional()
		.describe('Optional JSON map of currency->rate fallbacks when live FX fetch is unavailable'),
	POLAR_API_URL: z
		.url()
		.default('https://api.polar.sh')
		.describe('Polar REST API base URL for international card checkouts'),
	POLAR_ACCESS_TOKEN: z
		.string()
		.optional()
		.describe('Polar organization access token for HURIRO_MODE=cloud billing (or use _FILE)'),
	POLAR_ACCESS_TOKEN_FILE: z
		.string()
		.optional()
		.describe('Path to file containing POLAR_ACCESS_TOKEN (Docker secret)'),
	POLAR_WEBHOOK_SECRET: z
		.string()
		.optional()
		.describe('Polar Standard Webhooks signing secret for HURIRO_MODE=cloud (or use _FILE)'),
	POLAR_WEBHOOK_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing POLAR_WEBHOOK_SECRET (Docker secret)'),
	POLAR_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID representing the monthly Cloud Pro plan'),
	POLAR_PRO_ANNUAL_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID representing the annual Cloud Pro plan'),
	POLAR_BUSINESS_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID representing the monthly Cloud Business plan'),
	POLAR_BUSINESS_ANNUAL_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID representing the annual Cloud Business plan'),
	FLUTTERWAVE_API_URL: z
		.url()
		.default('https://api.flutterwave.com')
		.describe('Flutterwave REST API base URL for African Mobile Money payments (no webhooks)'),
	FLUTTERWAVE_SECRET_KEY: z
		.string()
		.optional()
		.describe('Flutterwave API secret key for HURIRO_MODE=cloud mobile money (or use _FILE)'),
	FLUTTERWAVE_SECRET_KEY_FILE: z
		.string()
		.optional()
		.describe('Path to file containing FLUTTERWAVE_SECRET_KEY (Docker secret)'),
	FLUTTERWAVE_PUBLIC_KEY: z
		.string()
		.optional()
		.describe('Flutterwave public key (optional metadata for hosted checkout)'),
	FLUTTERWAVE_ENABLED_COUNTRIES: z
		.string()
		.optional()
		.describe(
			'Comma-separated ISO country codes enabled for Flutterwave Mobile Money (defaults to all supported)'
		),
	// ---- GetStream Huddles, Video Meetings, Cloud Add-Ons & Calendar Sync (ADR-0039) ----
	STREAM_API_KEY: z
		.string()
		.optional()
		.describe('GetStream Video API key (Cloud managed app or self-host instance fallback)'),
	STREAM_API_SECRET: z
		.string()
		.optional()
		.describe('GetStream Video API secret (or use STREAM_API_SECRET_FILE)'),
	STREAM_API_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing STREAM_API_SECRET (Docker secret)'),
	STREAM_WEBHOOK_SECRET: z
		.string()
		.optional()
		.describe('GetStream webhook HMAC signing secret (mandatory on Cloud, optional on self-host)'),
	STREAM_WEBHOOK_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing STREAM_WEBHOOK_SECRET (Docker secret)'),
	BILLING_VOICE_ADDON_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(1_000_000)
		.default(500)
		.describe('Monthly Cloud Voice Huddles add-on price in USD cents (default 500 = $5/workspace)'),
	BILLING_VOICE_INCLUDED_MINUTES: z.coerce
		.number()
		.int()
		.min(1)
		.max(10_000_000)
		.default(2500)
		.describe('Monthly included participant-minutes for the Cloud Voice Huddles add-on'),
	BILLING_VOICE_ANNUAL_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(10_000_000)
		.default(5000)
		.describe('Annual Cloud Voice Huddles add-on price in USD cents (default 5000 = $50/yr)'),
	BILLING_VIDEO_ADDON_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(1_000_000)
		.default(1500)
		.describe('Monthly Cloud Meetings & Video add-on price in USD cents (default 1500 = $15/workspace)'),
	BILLING_VIDEO_ANNUAL_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(10_000_000)
		.default(15000)
		.describe('Annual Cloud Meetings & Video add-on price in USD cents (default 15000 = $150/yr)'),
	BILLING_VIDEO_INCLUDED_MINUTES: z.coerce
		.number()
		.int()
		.min(1)
		.max(10_000_000)
		.default(3000)
		.describe('Monthly included participant-minutes for the Cloud Meetings & Video add-on'),
	BILLING_TOPUP_PACK_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(1_000_000)
		.default(1000)
		.describe('One-time prepaid calling minute top-up pack price in USD cents (default 1000 = $10)'),
	BILLING_TOPUP_PACK_MINUTES: z.coerce
		.number()
		.int()
		.min(1)
		.max(10_000_000)
		.default(2500)
		.describe('Participant-minutes credited per prepaid top-up pack'),
	MEETINGS_CLOUD_MAX_PARTICIPANTS: z.coerce
		.number()
		.int()
		.min(2)
		.max(500)
		.default(25)
		.describe('Max concurrent participants per call enforced on Huriro Cloud'),
	POLAR_VOICE_ADDON_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for the monthly Cloud Voice Huddles add-on'),
	POLAR_VOICE_ANNUAL_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for the annual Cloud Voice Huddles add-on'),
	POLAR_VIDEO_ADDON_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for the monthly Cloud Meetings & Video add-on'),
	POLAR_VIDEO_ANNUAL_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for the annual Cloud Meetings & Video add-on'),
	POLAR_TOPUP_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for the prepaid participant-minute top-up pack'),
	// ---- Cloud AI Add-on & Vercel AI Gateway Smart Credits ----
	VERCEL_AI_GATEWAY_URL: z
		.url()
		.default('https://ai-gateway.vercel.sh/v4/ai')
		.describe('Vercel AI Gateway base URL for Huriro Cloud AI'),
	VERCEL_AI_GATEWAY_API_KEY: z
		.string()
		.optional()
		.describe('Vercel AI Gateway API key for HURIRO_MODE=cloud (or use _FILE)'),
	VERCEL_AI_GATEWAY_API_KEY_FILE: z
		.string()
		.optional()
		.describe('Path to file containing VERCEL_AI_GATEWAY_API_KEY (Docker secret)'),
	BILLING_AI_STARTER_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(1_000_000)
		.default(1000)
		.describe('Monthly Cloud AI Starter add-on price in USD cents (default 1000 = $10/mo)'),
	BILLING_AI_STARTER_ANNUAL_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(10_000_000)
		.default(10000)
		.describe('Annual Cloud AI Starter add-on price in USD cents (default 10000 = $100/yr)'),
	BILLING_AI_STARTER_CREDITS: z.coerce
		.number()
		.int()
		.min(100)
		.max(100_000_000)
		.default(10000)
		.describe('Monthly included AI credits for AI Starter'),
	BILLING_AI_PRO_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(1_000_000)
		.default(2500)
		.describe('Monthly Cloud AI Pro add-on price in USD cents (default 2500 = $25/mo)'),
	BILLING_AI_PRO_ANNUAL_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(10_000_000)
		.default(25000)
		.describe('Annual Cloud AI Pro add-on price in USD cents (default 25000 = $250/yr)'),
	BILLING_AI_PRO_CREDITS: z.coerce
		.number()
		.int()
		.min(100)
		.max(100_000_000)
		.default(28000)
		.describe('Monthly included AI credits for AI Pro'),
	BILLING_AI_TOPUP_USD_CENTS: z.coerce
		.number()
		.int()
		.min(100)
		.max(1_000_000)
		.default(1000)
		.describe('One-time AI credit top-up pack price in USD cents (default 1000 = $10)'),
	BILLING_AI_TOPUP_CREDITS: z.coerce
		.number()
		.int()
		.min(100)
		.max(100_000_000)
		.default(10000)
		.describe('AI credits granted per one-time top-up pack'),
	BILLING_AI_COST_MULTIPLIER: z.coerce
		.number()
		.positive()
		.min(1)
		.max(10)
		.default(1.5)
		.describe('Retail credit margin multiplier over Vercel AI Gateway USD cost (default 1.5x)'),
	AI_CLOUD_EMBEDDING_MONTHLY_CHAR_CAP: z.coerce
		.number()
		.int()
		.min(100_000)
		.max(1_000_000_000)
		.default(50_000_000)
		.describe('Monthly free embedding character cap per Cloud workspace to guard against indexing abuse'),
	POLAR_AI_STARTER_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for monthly Cloud AI Starter add-on'),
	POLAR_AI_STARTER_ANNUAL_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for annual Cloud AI Starter add-on'),
	POLAR_AI_PRO_PRODUCT_ID: z.string().optional().describe('Polar product ID for monthly Cloud AI Pro add-on'),
	POLAR_AI_PRO_ANNUAL_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for annual Cloud AI Pro add-on'),
	POLAR_AI_TOPUP_PRODUCT_ID: z
		.string()
		.optional()
		.describe('Polar product ID for one-time Cloud AI credit top-up pack'),
	GOOGLE_CALENDAR_CLIENT_ID: z
		.string()
		.optional()
		.describe('Google OAuth client ID for two-way Google Calendar sync'),
	GOOGLE_CALENDAR_CLIENT_SECRET: z
		.string()
		.optional()
		.describe('Google OAuth client secret for two-way Google Calendar sync (or use _FILE)'),
	GOOGLE_CALENDAR_CLIENT_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing GOOGLE_CALENDAR_CLIENT_SECRET (Docker secret)'),
	MICROSOFT_CALENDAR_CLIENT_ID: z
		.string()
		.optional()
		.describe('Microsoft Entra OAuth client ID for two-way Outlook Calendar sync'),
	MICROSOFT_CALENDAR_CLIENT_SECRET: z
		.string()
		.optional()
		.describe('Microsoft Entra OAuth client secret for two-way Outlook Calendar sync (or use _FILE)'),
	MICROSOFT_CALENDAR_CLIENT_SECRET_FILE: z
		.string()
		.optional()
		.describe('Path to file containing MICROSOFT_CALENDAR_CLIENT_SECRET (Docker secret)')
}

const DB_URL_KEYS = ['DATABASE_URL', 'DATABASE_ADMIN_URL', 'DATABASE_AUTH_URL'] as const

const RAW_PG_URL_PATTERN = /^(postgres(?:ql)?:\/\/)([^:@/\s]+):(.+)@([^@/?#\s]+(?::\d+)?)(\/[^\s]*)?$/

/**
 * Percent-encode raw passwords in `postgres://` / `postgresql://` URLs when
 * `POSTGRES_PASSWORD` contains URL-reserved characters (e.g. `/`, `@`, `?`, `#`
 * from `openssl rand -base64 32`). Already-valid URLs are returned untouched.
 */
export function normalizePostgresUrl(raw: string): string {
	try {
		new URL(raw)
		return raw
	} catch {
		const match = RAW_PG_URL_PATTERN.exec(raw)
		if (!match) return raw
		const [, scheme, user, password, hostPort, pathAndQuery = ''] = match
		if (!scheme || !user || password === undefined || !hostPort) return raw
		const candidate = `${scheme}${user}:${encodeURIComponent(password)}@${hostPort}${pathAndQuery}`
		try {
			new URL(candidate)
			return candidate
		} catch {
			return raw
		}
	}
}

/**
 * Validate `runtimeEnv` against the server contract. Throws listing every bad
 * variable — that's the desired fail-fast boot (§7.5).
 */
export function createServerEnv(runtimeEnv: Record<string, string | undefined> = process.env) {
	const normalizedEnv: Record<string, string | undefined> = { ...runtimeEnv }
	for (const key of DB_URL_KEYS) {
		const val = normalizedEnv[key]
		if (typeof val === 'string' && val.length > 0) {
			normalizedEnv[key] = normalizePostgresUrl(val)
		}
	}

	return createEnv({
		server: serverSchemas,
		runtimeEnv: normalizedEnv,
		// `.env` files carry `KEY=` blanks for unset optionals — treat as unset.
		emptyStringAsUndefined: true,
		// Escape hatch for image builds where runtime env doesn't exist yet.
		skipValidation: !!normalizedEnv['SKIP_ENV_VALIDATION']
	})
}

export type ServerEnv = ReturnType<typeof createServerEnv>
