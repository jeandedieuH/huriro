// Cloud billing tables — owned by the `billing` module (HURIRO_MODE=cloud, §2.5, §23 M6).
import { sql } from 'drizzle-orm'
import {
	bigint,
	boolean,
	date,
	integer,
	jsonb,
	numeric,
	pgTable,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core'
import { users } from './identity'
import { workspaces } from './tenancy'

export const billingSubscriptions = pgTable(
	'billing_subscriptions',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		plan: text('plan', { enum: ['free', 'pro', 'business', 'enterprise'] })
			.notNull()
			.default('free'),
		status: text('status', { enum: ['active', 'trialing', 'past_due', 'canceled', 'incomplete'] })
			.notNull()
			.default('active'),
		provider: text('provider', { enum: ['polar', 'flutterwave', 'manual'] })
			.notNull()
			.default('polar'),
		providerCustomerId: text('provider_customer_id'),
		providerSubscriptionId: text('provider_subscription_id'),
		billingEmail: text('billing_email'),
		billingPhone: text('billing_phone'),
		currency: text('currency').notNull().default('USD'),
		amountCharged: integer('amount_charged').notNull().default(0),
		paymentMethod: text('payment_method'),
		billingInterval: text('billing_interval', { enum: ['monthly', 'annual'] })
			.notNull()
			.default('monthly'),
		seatLimit: integer('seat_limit').default(3),
		storageLimitBytes: bigint('storage_limit_bytes', { mode: 'number' }).notNull().default(1_073_741_824),
		currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
		currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
		gracePeriodEndsAt: timestamp('grace_period_ends_at', { withTimezone: true }),
		renewalReminderStage: text('renewal_reminder_stage'),
		cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
		manualOverrideExpiresAt: timestamp('manual_override_expires_at', { withTimezone: true }),
		manualSeatLimitOverride: integer('manual_seat_limit_override'),
		manualStorageLimitBytesOverride: bigint('manual_storage_limit_bytes_override', { mode: 'number' }),
		manualOverrideReason: text('manual_override_reason'),
		manualOverrideBy: uuid('manual_override_by').references(() => users.id, { onDelete: 'set null' }),
		metadata: jsonb('metadata').notNull().default({}),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_billing_subscriptions_ws_id').on(t.workspaceId, t.id),
		unique('uq_billing_subscriptions_ws').on(t.workspaceId)
	]
)

export const billingUsageSnapshots = pgTable(
	'billing_usage_snapshots',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		periodDate: date('period_date').notNull(),
		activeSeats: integer('active_seats').notNull().default(0),
		storageBytes: bigint('storage_bytes', { mode: 'number' }).notNull().default(0),
		aiTokensUsed: bigint('ai_tokens_used', { mode: 'number' }).notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_billing_usage_snapshots_ws_id').on(t.workspaceId, t.id),
		unique('uq_billing_usage_snapshots_ws_date').on(t.workspaceId, t.periodDate)
	]
)

export const billingAddonSubscriptions = pgTable(
	'billing_addon_subscriptions',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		addonTier: text('addon_tier', { enum: ['none', 'voice', 'video'] })
			.notNull()
			.default('none'),
		status: text('status', { enum: ['inactive', 'active', 'past_due', 'canceled'] })
			.notNull()
			.default('inactive'),
		provider: text('provider', { enum: ['polar', 'flutterwave', 'manual'] })
			.notNull()
			.default('polar'),
		providerSubscriptionId: text('provider_subscription_id'),
		billingInterval: text('billing_interval', { enum: ['monthly', 'annual'] })
			.notNull()
			.default('monthly'),
		currency: text('currency').notNull().default('USD'),
		monthlyIncludedMinutes: integer('monthly_included_minutes').notNull().default(0),
		periodMinutesUsed: integer('period_minutes_used').notNull().default(0),
		periodAudioMinutesUsed: integer('period_audio_minutes_used').notNull().default(0),
		periodVideoMinutesUsed: integer('period_video_minutes_used').notNull().default(0),
		topupMinutesBalance: integer('topup_minutes_balance').notNull().default(0),
		usagePeriodStart: timestamp('usage_period_start', { withTimezone: true }),
		warned80PctAt: timestamp('warned_80_pct_at', { withTimezone: true }),
		capped100PctAt: timestamp('capped_100_pct_at', { withTimezone: true }),
		currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
		currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
		gracePeriodEndsAt: timestamp('grace_period_ends_at', { withTimezone: true }),
		renewalReminderStage: text('renewal_reminder_stage'),
		cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_billing_addon_subscriptions_ws_id').on(t.workspaceId, t.id),
		unique('uq_billing_addon_subscriptions_ws').on(t.workspaceId)
	]
)

export const billingAiSubscriptions = pgTable(
	'billing_ai_subscriptions',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		tier: text('tier', { enum: ['none', 'starter', 'pro'] })
			.notNull()
			.default('none'),
		status: text('status', { enum: ['inactive', 'active', 'past_due', 'canceled'] })
			.notNull()
			.default('inactive'),
		provider: text('provider', { enum: ['polar', 'flutterwave', 'manual'] })
			.notNull()
			.default('polar'),
		providerSubscriptionId: text('provider_subscription_id'),
		billingInterval: text('billing_interval', { enum: ['monthly', 'annual'] })
			.notNull()
			.default('monthly'),
		currency: text('currency').notNull().default('USD'),
		monthlyIncludedCredits: bigint('monthly_included_credits', { mode: 'number' }).notNull().default(0),
		periodCreditsUsed: bigint('period_credits_used', { mode: 'number' }).notNull().default(0),
		reservedCredits: bigint('reserved_credits', { mode: 'number' }).notNull().default(0),
		topupCreditsBalance: bigint('topup_credits_balance', { mode: 'number' }).notNull().default(0),
		defaultModelTier: text('default_model_tier', { enum: ['fast', 'balanced', 'deep'] })
			.notNull()
			.default('balanced'),
		warned80PctAt: timestamp('warned_80_pct_at', { withTimezone: true }),
		capped100PctAt: timestamp('capped_100_pct_at', { withTimezone: true }),
		currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
		currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
		gracePeriodEndsAt: timestamp('grace_period_ends_at', { withTimezone: true }),
		renewalReminderStage: text('renewal_reminder_stage'),
		cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_billing_ai_subscriptions_ws_id').on(t.workspaceId, t.id),
		unique('uq_billing_ai_subscriptions_ws').on(t.workspaceId)
	]
)

export const billingPaymentIntents = pgTable(
	'billing_payment_intents',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
		idempotencyKey: text('idempotency_key'),
		provider: text('provider', { enum: ['flutterwave', 'polar'] }).notNull(),
		txRef: text('tx_ref').notNull(),
		providerTxId: text('provider_tx_id'),
		item: text('item').notNull(),
		countryCode: text('country_code'),
		network: text('network'),
		paymentMethod: text('payment_method'),
		phoneNumberMasked: text('phone_number_masked'),
		checkoutMode: text('checkout_mode', { enum: ['direct_charge', 'hosted_checkout'] })
			.notNull()
			.default('direct_charge'),
		usdCents: integer('usd_cents').notNull(),
		expectedAmount: numeric('expected_amount', { precision: 18, scale: 2 }).notNull(),
		expectedCurrency: text('expected_currency').notNull(),
		fxRateSnapshot: numeric('fx_rate_snapshot', { precision: 18, scale: 6 }).notNull(),
		fxSource: text('fx_source').notNull(),
		fxLockedUntil: timestamp('fx_locked_until', { withTimezone: true }).notNull(),
		status: text('status', {
			enum: ['pending', 'processing', 'awaiting_action', 'succeeded', 'failed', 'expired', 'canceled']
		})
			.notNull()
			.default('pending'),
		authMode: text('auth_mode'),
		authRedirectUrl: text('auth_redirect_url'),
		authInstructions: text('auth_instructions'),
		verifyAttempts: integer('verify_attempts').notNull().default(0),
		lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
		nextVerifyAt: timestamp('next_verify_at', { withTimezone: true }),
		settledAt: timestamp('settled_at', { withTimezone: true }),
		failureReason: text('failure_reason'),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [unique('uq_billing_payment_intents_ws_id').on(t.workspaceId, t.id)]
)

export const billingPaymentAudit = pgTable(
	'billing_payment_audit',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		intentId: uuid('intent_id').notNull(),
		eventKind: text('event_kind', {
			enum: [
				'created',
				'charge_initiated',
				'verify_attempt',
				'settled',
				'rejected_invariant',
				'manual_reconcile',
				'expired'
			]
		}).notNull(),
		providerStatus: text('provider_status'),
		redactedPayload: jsonb('redacted_payload').notNull().default({}),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [unique('uq_billing_payment_audit_ws_id').on(t.workspaceId, t.id)]
)

// System table: Polar webhook deliveries arrive pre-tenant before routing (no Flutterwave webhooks).
export const billingWebhookEvents = pgTable('billing_webhook_events', {
	providerEventId: text('provider_event_id').primaryKey(),
	provider: text('provider', { enum: ['polar'] })
		.notNull()
		.default('polar'),
	eventType: text('event_type').notNull(),
	workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
	payload: jsonb('payload').notNull(),
	receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
	processedAt: timestamp('processed_at', { withTimezone: true }),
	lastError: text('last_error')
})
