import type {
	BillingAddonStatus,
	BillingAddonTier,
	BillingAiTier,
	BillingCheckoutProvider,
	BillingCurrency,
	BillingInterval,
	BillingPaymentMethod,
	BillingPlan,
	BillingProviderKind,
	BillingStatus,
	BillingSubscriptionDto,
	BillingUsageDto,
	FlutterwavePaymentIntentDto,
	FlutterwavePaymentIntentStatus
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'

const SUB_SELECT = `
	id,
	workspace_id AS "workspaceId",
	plan,
	status,
	provider,
	provider_customer_id AS "providerCustomerId",
	provider_subscription_id AS "providerSubscriptionId",
	billing_email AS "billingEmail",
	billing_phone AS "billingPhone",
	currency,
	amount_charged::int AS "amountCharged",
	payment_method AS "paymentMethod",
	billing_interval AS "billingInterval",
	seat_limit AS "seatLimit",
	storage_limit_bytes::double precision AS "storageLimitBytes",
	current_period_start::text AS "currentPeriodStart",
	current_period_end::text AS "currentPeriodEnd",
	grace_period_ends_at::text AS "gracePeriodEndsAt",
	cancel_at_period_end AS "cancelAtPeriodEnd",
	created_at::text AS "createdAt",
	updated_at::text AS "updatedAt",
	version
`

export async function getBillingSubscriptionRow(
	tx: Queryable,
	workspaceId: string
): Promise<BillingSubscriptionDto | null> {
	const [row] = await tx.unsafe<BillingSubscriptionDto[]>(
		`SELECT ${SUB_SELECT} FROM billing_subscriptions WHERE workspace_id = $1`,
		[workspaceId]
	)
	return row ?? null
}

export async function ensureBillingSubscriptionRow(
	tx: Queryable,
	workspaceId: string,
	billingEmail?: string | null
): Promise<BillingSubscriptionDto> {
	const existing = await getBillingSubscriptionRow(tx, workspaceId)
	if (existing) return existing

	const [row] = await tx.unsafe<BillingSubscriptionDto[]>(
		`INSERT INTO billing_subscriptions (workspace_id, plan, status, provider, currency, billing_email)
		VALUES ($1, 'free', 'active', 'polar', 'USD', $2)
		ON CONFLICT (workspace_id) DO UPDATE SET workspace_id = EXCLUDED.workspace_id
		RETURNING ${SUB_SELECT}`,
		[workspaceId, billingEmail ?? null]
	)
	if (!row) throw new Error('Failed to initialize billing subscription')
	return row
}

export async function recordPendingCheckoutInvoice(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly provider: BillingCheckoutProvider
		readonly subscriptionOrInvoiceId: string
		readonly billingEmail: string | null
		readonly billingPhone: string | null
		readonly currency: BillingCurrency
		readonly amountCharged: number
		readonly paymentMethod: BillingPaymentMethod
		readonly billingInterval?: BillingInterval
	}
): Promise<BillingSubscriptionDto> {
	const [row] = await tx.unsafe<BillingSubscriptionDto[]>(
		`INSERT INTO billing_subscriptions (
			workspace_id, plan, status, provider, provider_subscription_id,
			billing_email, billing_phone, currency, amount_charged, payment_method, billing_interval
		)
		VALUES ($1, 'free', 'incomplete', $2, $3, $4, $5, $6, $7, $8, $9)
		ON CONFLICT (workspace_id) DO UPDATE
		SET
			provider = EXCLUDED.provider,
			provider_subscription_id = EXCLUDED.provider_subscription_id,
			billing_email = COALESCE(EXCLUDED.billing_email, billing_subscriptions.billing_email),
			billing_phone = COALESCE(EXCLUDED.billing_phone, billing_subscriptions.billing_phone),
			currency = EXCLUDED.currency,
			amount_charged = EXCLUDED.amount_charged,
			payment_method = EXCLUDED.payment_method,
			billing_interval = EXCLUDED.billing_interval,
			version = billing_subscriptions.version + 1
		RETURNING ${SUB_SELECT}`,
		[
			args.workspaceId,
			args.provider,
			args.subscriptionOrInvoiceId,
			args.billingEmail,
			args.billingPhone,
			args.currency,
			Math.round(args.amountCharged),
			args.paymentMethod,
			args.billingInterval ?? 'monthly'
		]
	)
	if (!row) throw new Error('Failed to record pending checkout')
	return row
}

export async function upsertBillingSubscriptionFromSettlement(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly provider: BillingProviderKind
		readonly plan: BillingPlan
		readonly status: BillingStatus
		readonly providerCustomerId: string | null
		readonly providerSubscriptionId: string | null
		readonly billingEmail: string | null
		readonly billingPhone: string | null
		readonly currency: BillingCurrency
		readonly amountCharged: number
		readonly paymentMethod: BillingPaymentMethod | null
		readonly billingInterval: BillingInterval
		readonly seatLimit: number | null
		readonly storageLimitBytes: number
		readonly currentPeriodStart: string | null
		readonly currentPeriodEnd: string | null
		readonly gracePeriodEndsAt?: string | null
		readonly cancelAtPeriodEnd: boolean
	}
): Promise<BillingSubscriptionDto> {
	const [row] = await tx.unsafe<BillingSubscriptionDto[]>(
		`INSERT INTO billing_subscriptions (
			workspace_id, plan, status, provider, provider_customer_id, provider_subscription_id,
			billing_email, billing_phone, currency, amount_charged, payment_method, billing_interval,
			seat_limit, storage_limit_bytes, current_period_start, current_period_end,
			grace_period_ends_at, renewal_reminder_stage, cancel_at_period_end
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::timestamptz, $16::timestamptz, $17::timestamptz, NULL, $18)
		ON CONFLICT (workspace_id) DO UPDATE
		SET
			plan = EXCLUDED.plan,
			status = EXCLUDED.status,
			provider = EXCLUDED.provider,
			provider_customer_id = COALESCE(EXCLUDED.provider_customer_id, billing_subscriptions.provider_customer_id),
			provider_subscription_id = COALESCE(EXCLUDED.provider_subscription_id, billing_subscriptions.provider_subscription_id),
			billing_email = COALESCE(EXCLUDED.billing_email, billing_subscriptions.billing_email),
			billing_phone = COALESCE(EXCLUDED.billing_phone, billing_subscriptions.billing_phone),
			currency = EXCLUDED.currency,
			amount_charged = EXCLUDED.amount_charged,
			payment_method = COALESCE(EXCLUDED.payment_method, billing_subscriptions.payment_method),
			billing_interval = EXCLUDED.billing_interval,
			seat_limit = EXCLUDED.seat_limit,
			storage_limit_bytes = EXCLUDED.storage_limit_bytes,
			current_period_start = COALESCE(EXCLUDED.current_period_start, billing_subscriptions.current_period_start),
			current_period_end = COALESCE(EXCLUDED.current_period_end, billing_subscriptions.current_period_end),
			grace_period_ends_at = EXCLUDED.grace_period_ends_at,
			renewal_reminder_stage = CASE WHEN EXCLUDED.status = 'active' THEN NULL ELSE billing_subscriptions.renewal_reminder_stage END,
			cancel_at_period_end = EXCLUDED.cancel_at_period_end,
			manual_override_expires_at = CASE WHEN EXCLUDED.provider <> 'manual' AND EXCLUDED.status = 'active' THEN NULL ELSE billing_subscriptions.manual_override_expires_at END,
			manual_seat_limit_override = CASE WHEN EXCLUDED.provider <> 'manual' AND EXCLUDED.status = 'active' THEN NULL ELSE billing_subscriptions.manual_seat_limit_override END,
			manual_storage_limit_bytes_override = CASE WHEN EXCLUDED.provider <> 'manual' AND EXCLUDED.status = 'active' THEN NULL ELSE billing_subscriptions.manual_storage_limit_bytes_override END,
			manual_override_reason = CASE WHEN EXCLUDED.provider <> 'manual' AND EXCLUDED.status = 'active' THEN NULL ELSE billing_subscriptions.manual_override_reason END,
			manual_override_by = CASE WHEN EXCLUDED.provider <> 'manual' AND EXCLUDED.status = 'active' THEN NULL ELSE billing_subscriptions.manual_override_by END,
			version = billing_subscriptions.version + 1
		RETURNING ${SUB_SELECT}`,
		[
			args.workspaceId,
			args.plan,
			args.status,
			args.provider,
			args.providerCustomerId,
			args.providerSubscriptionId,
			args.billingEmail,
			args.billingPhone,
			args.currency,
			Math.round(args.amountCharged),
			args.paymentMethod,
			args.billingInterval,
			args.seatLimit,
			args.storageLimitBytes,
			args.currentPeriodStart,
			args.currentPeriodEnd,
			args.gracePeriodEndsAt ?? null,
			args.cancelAtPeriodEnd
		]
	)
	if (!row) throw new Error('Failed to upsert billing subscription')

	await tx`
		UPDATE workspaces
		SET plan = ${args.plan}
		WHERE id = ${args.workspaceId}
	`

	// Reset plan-included calling usage when a paid base plan enters a new billing period
	// and no active standalone calling add-on manages a separate billing period.
	if (args.currentPeriodStart && args.status === 'active' && args.plan !== 'free') {
		await tx`
			UPDATE billing_addon_subscriptions
			SET
				period_minutes_used = 0,
				period_audio_minutes_used = 0,
				period_video_minutes_used = 0,
				warned_80_pct_at = NULL,
				capped_100_pct_at = NULL,
				usage_period_start = ${args.currentPeriodStart}::timestamptz,
				version = version + 1
			WHERE workspace_id = ${args.workspaceId}
				AND status <> 'active'
				AND usage_period_start IS DISTINCT FROM ${args.currentPeriodStart}::timestamptz
		`
	}
	return row
}

export async function computeWorkspaceBillingUsage(
	tx: Queryable,
	workspaceId: string
): Promise<BillingUsageDto> {
	const [row] = await tx<
		{
			activeSeats: number
			pendingInvites: number
			storageBytes: number
			aiTokensUsed: number
			activeAutomationRules: number
			automationRunsThisMonth: number
			mailInboxesCount: number
			mailAccountsCount: number
		}[]
	>`
		SELECT
			(
				SELECT count(*)::int
				FROM memberships m
				JOIN roles r ON r.workspace_id = m.workspace_id AND r.id = m.role_id
				WHERE m.workspace_id = ${workspaceId} AND m.status = 'active' AND r.key <> 'guest'
			) AS "activeSeats",
			(
				SELECT count(*)::int
				FROM invitations i
				JOIN roles r ON r.workspace_id = i.workspace_id AND r.id = i.role_id
				WHERE i.workspace_id = ${workspaceId}
					AND i.status = 'pending'
					AND i.expires_at > now()
					AND r.key <> 'guest'
			) AS "pendingInvites",
			(
				SELECT COALESCE(sum(byte_size), 0)::double precision
				FROM files
				WHERE workspace_id = ${workspaceId}
			) AS "storageBytes",
			(
				SELECT COALESCE(sum(COALESCE(tokens_in, 0) + COALESCE(tokens_out, 0)), 0)::double precision
				FROM ai_runs
				WHERE workspace_id = ${workspaceId}
			) AS "aiTokensUsed",
			(
				SELECT count(*)::int
				FROM automation_rules
				WHERE workspace_id = ${workspaceId} AND enabled = true
			) AS "activeAutomationRules",
			(
				SELECT count(*)::int
				FROM automation_runs
				WHERE workspace_id = ${workspaceId}
					AND started_at >= date_trunc('month', now())
			) AS "automationRunsThisMonth",
			(
				SELECT count(*)::int
				FROM mail_inboxes
				WHERE workspace_id = ${workspaceId}
			) AS "mailInboxesCount",
			(
				SELECT count(*)::int
				FROM mail_accounts
				WHERE workspace_id = ${workspaceId}
			) AS "mailAccountsCount"
	`

	const activeSeats = row?.activeSeats ?? 0
	const pendingInvites = row?.pendingInvites ?? 0
	return {
		activeSeats,
		pendingInvites,
		occupiedSeats: activeSeats + pendingInvites,
		storageBytes: Number(row?.storageBytes ?? 0),
		aiTokensUsed: Number(row?.aiTokensUsed ?? 0),
		automationRunsThisMonth: row?.automationRunsThisMonth ?? 0,
		activeAutomationRules: row?.activeAutomationRules ?? 0,
		mailInboxesCount: row?.mailInboxesCount ?? 0,
		mailAccountsCount: row?.mailAccountsCount ?? 0
	}
}

export async function upsertBillingUsageSnapshotRow(
	tx: Queryable,
	workspaceId: string,
	periodDate: string,
	usage: BillingUsageDto
): Promise<void> {
	await tx`
		INSERT INTO billing_usage_snapshots (
			workspace_id, period_date, active_seats, storage_bytes, ai_tokens_used
		)
		VALUES (
			${workspaceId}, ${periodDate}::date, ${usage.activeSeats},
			${usage.storageBytes}, ${usage.aiTokensUsed}
		)
		ON CONFLICT (workspace_id, period_date) DO UPDATE
		SET
			active_seats = EXCLUDED.active_seats,
			storage_bytes = EXCLUDED.storage_bytes,
			ai_tokens_used = EXCLUDED.ai_tokens_used
	`
}

export async function recordBillingWebhookEvent(
	tx: Queryable,
	args: {
		readonly providerEventId: string
		readonly provider: 'polar'
		readonly eventType: string
		readonly workspaceId: string | null
		readonly payload: Record<string, unknown>
	}
): Promise<boolean> {
	const rows = await tx<{ providerEventId: string }[]>`
		INSERT INTO billing_webhook_events (provider_event_id, provider, event_type, workspace_id, payload)
		VALUES (
			${args.providerEventId},
			${args.provider},
			${args.eventType},
			${args.workspaceId},
			${tx.json(args.payload as never)}
		)
		ON CONFLICT (provider_event_id) DO NOTHING
		RETURNING provider_event_id AS "providerEventId"
	`
	return rows.length > 0
}

export async function markBillingWebhookProcessed(
	tx: Queryable,
	providerEventId: string,
	workspaceId: string | null,
	errorDetail: string | null
): Promise<void> {
	await tx`
		UPDATE billing_webhook_events
		SET
			workspace_id = COALESCE(${workspaceId}, workspace_id),
			processed_at = now(),
			last_error = ${errorDetail}
		WHERE provider_event_id = ${providerEventId}
	`
}

export async function resolveWorkspaceByProviderIds(
	tx: Queryable,
	customerId: string | null,
	subscriptionOrInvoiceId: string | null
): Promise<string | null> {
	const [row] = await tx<{ workspaceId: string | null }[]>`
		SELECT resolve_billing_workspace(${customerId}, ${subscriptionOrInvoiceId}) AS "workspaceId"
	`
	return row?.workspaceId ?? null
}

export async function insertBillingAudit(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly actorType: 'user' | 'system'
		readonly actorId?: string | null
		readonly action: string
		readonly targetId?: string | null
		readonly metadata?: Record<string, unknown>
	}
): Promise<void> {
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (
			${args.workspaceId},
			${args.actorType},
			${args.actorId ?? null},
			${args.action},
			'billing_subscription',
			${args.targetId ?? null},
			${tx.json((args.metadata ?? {}) as never)}
		)
	`
}

export interface BillingAddonRow {
	readonly id: string
	readonly workspaceId: string
	readonly addonTier: BillingAddonTier
	readonly status: BillingAddonStatus
	readonly provider: BillingProviderKind
	readonly providerSubscriptionId: string | null
	readonly billingInterval: BillingInterval
	readonly currency: BillingCurrency
	readonly monthlyIncludedMinutes: number
	readonly periodMinutesUsed: number
	readonly periodAudioMinutesUsed: number
	readonly periodVideoMinutesUsed: number
	readonly topupMinutesBalance: number
	readonly usagePeriodStart: string | null
	readonly currentPeriodStart: string | null
	readonly currentPeriodEnd: string | null
	readonly gracePeriodEndsAt: string | null
	readonly cancelAtPeriodEnd: boolean
}

export async function getBillingAddonRow(
	tx: Queryable,
	workspaceId: string
): Promise<BillingAddonRow | null> {
	const [row] = await tx<BillingAddonRow[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			addon_tier AS "addonTier",
			status,
			provider,
			provider_subscription_id AS "providerSubscriptionId",
			billing_interval AS "billingInterval",
			currency,
			monthly_included_minutes AS "monthlyIncludedMinutes",
			period_minutes_used AS "periodMinutesUsed",
			period_audio_minutes_used AS "periodAudioMinutesUsed",
			period_video_minutes_used AS "periodVideoMinutesUsed",
			topup_minutes_balance AS "topupMinutesBalance",
			usage_period_start::text AS "usagePeriodStart",
			current_period_start::text AS "currentPeriodStart",
			current_period_end::text AS "currentPeriodEnd",
			grace_period_ends_at::text AS "gracePeriodEndsAt",
			cancel_at_period_end AS "cancelAtPeriodEnd"
		FROM billing_addon_subscriptions
		WHERE workspace_id = ${workspaceId}
	`
	return row ?? null
}

export async function upsertBillingAddonFromSettlement(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly addonTier: BillingAddonTier
		readonly status: BillingAddonStatus
		readonly provider: BillingProviderKind
		readonly providerSubscriptionId: string | null
		readonly billingInterval: BillingInterval
		readonly currency: BillingCurrency
		readonly monthlyIncludedMinutes: number
		readonly currentPeriodStart: string | null
		readonly currentPeriodEnd: string | null
		readonly gracePeriodEndsAt?: string | null
		readonly cancelAtPeriodEnd: boolean
	}
): Promise<BillingAddonRow> {
	const [row] = await tx<BillingAddonRow[]>`
		INSERT INTO billing_addon_subscriptions (
			workspace_id, addon_tier, status, provider, provider_subscription_id,
			billing_interval, currency, monthly_included_minutes, current_period_start,
			current_period_end, grace_period_ends_at, renewal_reminder_stage, cancel_at_period_end,
			usage_period_start
		)
		VALUES (
			${args.workspaceId}, ${args.addonTier}, ${args.status}, ${args.provider},
			${args.providerSubscriptionId}, ${args.billingInterval}, ${args.currency},
			${args.monthlyIncludedMinutes}, ${args.currentPeriodStart}::timestamptz,
			${args.currentPeriodEnd}::timestamptz, ${args.gracePeriodEndsAt ?? null}::timestamptz,
			NULL, ${args.cancelAtPeriodEnd},
			COALESCE(${args.currentPeriodStart}::timestamptz, date_trunc('month', now()))
		)
		ON CONFLICT (workspace_id) DO UPDATE
		SET
			addon_tier = EXCLUDED.addon_tier,
			status = EXCLUDED.status,
			provider = EXCLUDED.provider,
			provider_subscription_id = COALESCE(EXCLUDED.provider_subscription_id, billing_addon_subscriptions.provider_subscription_id),
			billing_interval = EXCLUDED.billing_interval,
			currency = EXCLUDED.currency,
			monthly_included_minutes = EXCLUDED.monthly_included_minutes,
			period_minutes_used = CASE
				WHEN EXCLUDED.current_period_start IS NOT NULL
					AND EXCLUDED.current_period_start IS DISTINCT FROM billing_addon_subscriptions.current_period_start
				THEN 0
				ELSE billing_addon_subscriptions.period_minutes_used
			END,
			period_audio_minutes_used = CASE
				WHEN EXCLUDED.current_period_start IS NOT NULL
					AND EXCLUDED.current_period_start IS DISTINCT FROM billing_addon_subscriptions.current_period_start
				THEN 0
				ELSE billing_addon_subscriptions.period_audio_minutes_used
			END,
			period_video_minutes_used = CASE
				WHEN EXCLUDED.current_period_start IS NOT NULL
					AND EXCLUDED.current_period_start IS DISTINCT FROM billing_addon_subscriptions.current_period_start
				THEN 0
				ELSE billing_addon_subscriptions.period_video_minutes_used
			END,
			warned_80_pct_at = CASE
				WHEN EXCLUDED.current_period_start IS NOT NULL
					AND EXCLUDED.current_period_start IS DISTINCT FROM billing_addon_subscriptions.current_period_start
				THEN NULL
				ELSE billing_addon_subscriptions.warned_80_pct_at
			END,
			capped_100_pct_at = CASE
				WHEN EXCLUDED.current_period_start IS NOT NULL
					AND EXCLUDED.current_period_start IS DISTINCT FROM billing_addon_subscriptions.current_period_start
				THEN NULL
				ELSE billing_addon_subscriptions.capped_100_pct_at
			END,
			usage_period_start = COALESCE(EXCLUDED.current_period_start, billing_addon_subscriptions.usage_period_start),
			current_period_start = COALESCE(EXCLUDED.current_period_start, billing_addon_subscriptions.current_period_start),
			current_period_end = COALESCE(EXCLUDED.current_period_end, billing_addon_subscriptions.current_period_end),
			grace_period_ends_at = EXCLUDED.grace_period_ends_at,
			renewal_reminder_stage = CASE WHEN EXCLUDED.status = 'active' THEN NULL ELSE billing_addon_subscriptions.renewal_reminder_stage END,
			cancel_at_period_end = EXCLUDED.cancel_at_period_end,
			version = billing_addon_subscriptions.version + 1
		RETURNING
			id,
			workspace_id AS "workspaceId",
			addon_tier AS "addonTier",
			status,
			provider,
			provider_subscription_id AS "providerSubscriptionId",
			billing_interval AS "billingInterval",
			currency,
			monthly_included_minutes AS "monthlyIncludedMinutes",
			period_minutes_used AS "periodMinutesUsed",
			period_audio_minutes_used AS "periodAudioMinutesUsed",
			period_video_minutes_used AS "periodVideoMinutesUsed",
			topup_minutes_balance AS "topupMinutesBalance",
			usage_period_start::text AS "usagePeriodStart",
			current_period_start::text AS "currentPeriodStart",
			current_period_end::text AS "currentPeriodEnd",
			grace_period_ends_at::text AS "gracePeriodEndsAt",
			cancel_at_period_end AS "cancelAtPeriodEnd"
	`
	if (!row) throw new Error('Failed to upsert billing addon subscription')
	return row
}

export async function creditBillingTopupMinutes(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly minutes: number
		readonly provider: BillingProviderKind
		readonly currency: BillingCurrency
	}
): Promise<BillingAddonRow> {
	const [row] = await tx<BillingAddonRow[]>`
		INSERT INTO billing_addon_subscriptions (
			workspace_id, addon_tier, status, provider, currency, topup_minutes_balance
		)
		VALUES (${args.workspaceId}, 'none', 'inactive', ${args.provider}, ${args.currency}, ${args.minutes})
		ON CONFLICT (workspace_id) DO UPDATE
		SET
			topup_minutes_balance = billing_addon_subscriptions.topup_minutes_balance + EXCLUDED.topup_minutes_balance,
			capped_100_pct_at = NULL,
			version = billing_addon_subscriptions.version + 1
		RETURNING
			id,
			workspace_id AS "workspaceId",
			addon_tier AS "addonTier",
			status,
			provider,
			provider_subscription_id AS "providerSubscriptionId",
			billing_interval AS "billingInterval",
			currency,
			monthly_included_minutes AS "monthlyIncludedMinutes",
			period_minutes_used AS "periodMinutesUsed",
			period_audio_minutes_used AS "periodAudioMinutesUsed",
			period_video_minutes_used AS "periodVideoMinutesUsed",
			topup_minutes_balance AS "topupMinutesBalance",
			usage_period_start::text AS "usagePeriodStart",
			current_period_start::text AS "currentPeriodStart",
			current_period_end::text AS "currentPeriodEnd",
			grace_period_ends_at::text AS "gracePeriodEndsAt",
			cancel_at_period_end AS "cancelAtPeriodEnd"
	`
	if (!row) throw new Error('Failed to credit top-up minutes')
	return row
}

// ---------- Cloud AI Add-on Subscriptions & Credit Grants ----------

export interface BillingAiRow {
	readonly id: string
	readonly workspaceId: string
	readonly tier: BillingAiTier
	readonly status: BillingAddonStatus
	readonly provider: BillingProviderKind
	readonly providerSubscriptionId: string | null
	readonly billingInterval: BillingInterval
	readonly currency: BillingCurrency
	readonly monthlyIncludedCredits: number
	readonly periodCreditsUsed: number
	readonly reservedCredits: number
	readonly topupCreditsBalance: number
	readonly defaultModelTier: 'fast' | 'balanced' | 'deep'
	readonly currentPeriodStart: string | null
	readonly currentPeriodEnd: string | null
	readonly gracePeriodEndsAt: string | null
	readonly cancelAtPeriodEnd: boolean
}

const AI_SUB_SELECT = `
	id,
	workspace_id AS "workspaceId",
	tier,
	status,
	provider,
	provider_subscription_id AS "providerSubscriptionId",
	billing_interval AS "billingInterval",
	currency,
	monthly_included_credits::double precision AS "monthlyIncludedCredits",
	period_credits_used::double precision AS "periodCreditsUsed",
	reserved_credits::double precision AS "reservedCredits",
	topup_credits_balance::double precision AS "topupCreditsBalance",
	default_model_tier AS "defaultModelTier",
	current_period_start::text AS "currentPeriodStart",
	current_period_end::text AS "currentPeriodEnd",
	grace_period_ends_at::text AS "gracePeriodEndsAt",
	cancel_at_period_end AS "cancelAtPeriodEnd"
`

export async function getBillingAiRow(tx: Queryable, workspaceId: string): Promise<BillingAiRow | null> {
	const [row] = await tx.unsafe<BillingAiRow[]>(
		`SELECT ${AI_SUB_SELECT} FROM billing_ai_subscriptions WHERE workspace_id = $1`,
		[workspaceId]
	)
	return row ?? null
}

export async function upsertBillingAiFromSettlement(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly tier: BillingAiTier
		readonly status: BillingAddonStatus
		readonly provider: BillingProviderKind
		readonly providerSubscriptionId: string | null
		readonly billingInterval: BillingInterval
		readonly currency: BillingCurrency
		readonly monthlyIncludedCredits: number
		readonly currentPeriodStart: string | null
		readonly currentPeriodEnd: string | null
		readonly gracePeriodEndsAt?: string | null
		readonly cancelAtPeriodEnd: boolean
	}
): Promise<BillingAiRow> {
	const [row] = await tx.unsafe<BillingAiRow[]>(
		`INSERT INTO billing_ai_subscriptions (
			workspace_id, tier, status, provider, provider_subscription_id,
			billing_interval, currency, monthly_included_credits, current_period_start,
			current_period_end, grace_period_ends_at, renewal_reminder_stage, cancel_at_period_end
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz, $11::timestamptz, NULL, $12)
		ON CONFLICT (workspace_id) DO UPDATE
		SET
			tier = EXCLUDED.tier,
			status = EXCLUDED.status,
			provider = EXCLUDED.provider,
			provider_subscription_id = COALESCE(EXCLUDED.provider_subscription_id, billing_ai_subscriptions.provider_subscription_id),
			billing_interval = EXCLUDED.billing_interval,
			currency = EXCLUDED.currency,
			monthly_included_credits = EXCLUDED.monthly_included_credits,
			period_credits_used = CASE
				WHEN EXCLUDED.current_period_start IS NOT NULL
					AND EXCLUDED.current_period_start IS DISTINCT FROM billing_ai_subscriptions.current_period_start
				THEN 0
				ELSE billing_ai_subscriptions.period_credits_used
			END,
			warned_80_pct_at = CASE
				WHEN EXCLUDED.current_period_start IS NOT NULL
					AND EXCLUDED.current_period_start IS DISTINCT FROM billing_ai_subscriptions.current_period_start
				THEN NULL
				ELSE billing_ai_subscriptions.warned_80_pct_at
			END,
			capped_100_pct_at = CASE
				WHEN EXCLUDED.current_period_start IS NOT NULL
					AND EXCLUDED.current_period_start IS DISTINCT FROM billing_ai_subscriptions.current_period_start
				THEN NULL
				ELSE billing_ai_subscriptions.capped_100_pct_at
			END,
			current_period_start = COALESCE(EXCLUDED.current_period_start, billing_ai_subscriptions.current_period_start),
			current_period_end = COALESCE(EXCLUDED.current_period_end, billing_ai_subscriptions.current_period_end),
			grace_period_ends_at = EXCLUDED.grace_period_ends_at,
			renewal_reminder_stage = CASE WHEN EXCLUDED.status = 'active' THEN NULL ELSE billing_ai_subscriptions.renewal_reminder_stage END,
			cancel_at_period_end = EXCLUDED.cancel_at_period_end,
			version = billing_ai_subscriptions.version + 1
		RETURNING ${AI_SUB_SELECT}`,
		[
			args.workspaceId,
			args.tier,
			args.status,
			args.provider,
			args.providerSubscriptionId,
			args.billingInterval,
			args.currency,
			args.monthlyIncludedCredits,
			args.currentPeriodStart,
			args.currentPeriodEnd,
			args.gracePeriodEndsAt ?? null,
			args.cancelAtPeriodEnd
		]
	)
	if (!row) throw new Error('Failed to upsert billing AI subscription')

	if (args.status === 'active' && args.monthlyIncludedCredits > 0) {
		await tx`
			INSERT INTO ai_credit_ledger (workspace_id, entry_type, credits_delta, metadata)
			VALUES (
				${args.workspaceId},
				'grant_monthly',
				${args.monthlyIncludedCredits},
				${tx.json({ tier: args.tier, provider: args.provider } as never)}
			)
		`
	}
	return row
}

export async function creditBillingAiTopup(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly credits: number
		readonly provider: BillingProviderKind
		readonly currency: BillingCurrency
	}
): Promise<BillingAiRow> {
	const [row] = await tx.unsafe<BillingAiRow[]>(
		`INSERT INTO billing_ai_subscriptions (
			workspace_id, tier, status, provider, currency, topup_credits_balance
		)
		VALUES ($1, 'none', 'inactive', $2, $3, $4)
		ON CONFLICT (workspace_id) DO UPDATE
		SET
			topup_credits_balance = billing_ai_subscriptions.topup_credits_balance + EXCLUDED.topup_credits_balance,
			capped_100_pct_at = NULL,
			version = billing_ai_subscriptions.version + 1
		RETURNING ${AI_SUB_SELECT}`,
		[args.workspaceId, args.provider, args.currency, args.credits]
	)
	if (!row) throw new Error('Failed to credit AI top-up credits')

	await tx`
		INSERT INTO ai_credit_ledger (workspace_id, entry_type, credits_delta, metadata)
		VALUES (
			${args.workspaceId},
			'grant_topup',
			${args.credits},
			${tx.json({ provider: args.provider } as never)}
		)
	`
	return row
}

// ---------- Webhook-less Flutterwave Payment Intents & Audit ----------

const INTENT_SELECT = `
	id,
	tx_ref AS "txRef",
	item,
	country_code AS "countryCode",
	network,
	payment_method AS "paymentMethod",
	phone_number_masked AS "phoneNumberMasked",
	checkout_mode AS "checkoutMode",
	usd_cents::int AS "usdCents",
	expected_amount::double precision AS "expectedAmount",
	expected_currency AS "expectedCurrency",
	fx_rate_snapshot::double precision AS "fxRateSnapshot",
	fx_source AS "fxSource",
	status,
	auth_mode AS "authMode",
	auth_redirect_url AS "authRedirectUrl",
	auth_instructions AS "authInstructions",
	verify_attempts::int AS "verifyAttempts",
	last_verified_at::text AS "lastVerifiedAt",
	settled_at::text AS "settledAt",
	failure_reason AS "failureReason",
	expires_at::text AS "expiresAt",
	created_at::text AS "createdAt"
`

export interface PaymentIntentFullRow extends FlutterwavePaymentIntentDto {
	readonly workspaceId: string
	readonly actorUserId: string | null
	readonly provider: 'flutterwave' | 'polar'
	readonly providerTxId: string | null
	readonly fxLockedUntil: string
	readonly nextVerifyAt: string | null
}

const INTENT_FULL_SELECT = `
	${INTENT_SELECT},
	workspace_id AS "workspaceId",
	actor_user_id AS "actorUserId",
	provider,
	provider_tx_id AS "providerTxId",
	fx_locked_until::text AS "fxLockedUntil",
	next_verify_at::text AS "nextVerifyAt"
`

export async function countRecentFlutterwaveAttempts(
	tx: Queryable,
	workspaceId: string,
	phoneMasked: string | null
): Promise<number> {
	const [row] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n
		FROM billing_payment_intents
		WHERE workspace_id = ${workspaceId}
			AND provider = 'flutterwave'
			AND created_at >= now() - interval '15 minutes'
			AND (${phoneMasked}::text IS NULL OR phone_number_masked = ${phoneMasked})
	`
	return row?.n ?? 0
}

export async function insertFlutterwavePaymentIntent(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly actorUserId: string | null
		readonly idempotencyKey: string | null
		readonly txRef: string
		readonly item: string
		readonly countryCode: string
		readonly network: string
		readonly paymentMethod: BillingPaymentMethod
		readonly phoneNumberMasked: string | null
		readonly checkoutMode: 'direct_charge' | 'hosted_checkout'
		readonly usdCents: number
		readonly expectedAmount: number
		readonly expectedCurrency: string
		readonly fxRateSnapshot: number
		readonly fxSource: string
		readonly fxLockedUntilIso: string
		readonly expiresAtIso: string
	}
): Promise<PaymentIntentFullRow> {
	const [row] = await tx.unsafe<PaymentIntentFullRow[]>(
		`INSERT INTO billing_payment_intents (
			workspace_id, actor_user_id, idempotency_key, provider, tx_ref, item,
			country_code, network, payment_method, phone_number_masked, checkout_mode,
			usd_cents, expected_amount, expected_currency, fx_rate_snapshot, fx_source,
			fx_locked_until, status, next_verify_at, expires_at
		)
		VALUES (
			$1, $2, $3, 'flutterwave', $4, $5,
			$6, $7, $8, $9, $10,
			$11, $12, $13, $14, $15,
			$16::timestamptz, 'pending', now() + interval '30 seconds', $17::timestamptz
		)
		RETURNING ${INTENT_FULL_SELECT}`,
		[
			args.workspaceId,
			args.actorUserId,
			args.idempotencyKey,
			args.txRef,
			args.item,
			args.countryCode,
			args.network,
			args.paymentMethod,
			args.phoneNumberMasked,
			args.checkoutMode,
			args.usdCents,
			args.expectedAmount,
			args.expectedCurrency,
			args.fxRateSnapshot,
			args.fxSource,
			args.fxLockedUntilIso,
			args.expiresAtIso
		]
	)
	if (!row) throw new Error('Failed to create payment intent')
	return row
}

export async function updateFlutterwaveIntentInitiated(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly intentId: string
		readonly providerTxId: string | null
		readonly status: FlutterwavePaymentIntentStatus
		readonly authMode: string | null
		readonly authRedirectUrl: string | null
		readonly authInstructions: string | null
		readonly failureReason?: string | null
	}
): Promise<PaymentIntentFullRow> {
	const [row] = await tx.unsafe<PaymentIntentFullRow[]>(
		`UPDATE billing_payment_intents
		SET
			provider_tx_id = COALESCE($3, provider_tx_id),
			status = $4,
			auth_mode = $5,
			auth_redirect_url = $6,
			auth_instructions = $7,
			failure_reason = $8,
			version = version + 1
		WHERE workspace_id = $1 AND id = $2
		RETURNING ${INTENT_FULL_SELECT}`,
		[
			args.workspaceId,
			args.intentId,
			args.providerTxId,
			args.status,
			args.authMode,
			args.authRedirectUrl,
			args.authInstructions,
			args.failureReason ?? null
		]
	)
	if (!row) throw new Error('Failed to update payment intent')
	return row
}

export async function getPaymentIntent(
	tx: Queryable,
	workspaceId: string,
	intentId: string
): Promise<PaymentIntentFullRow | null> {
	const [row] = await tx.unsafe<PaymentIntentFullRow[]>(
		`SELECT ${INTENT_FULL_SELECT}
		FROM billing_payment_intents
		WHERE workspace_id = $1 AND id = $2`,
		[workspaceId, intentId]
	)
	return row ?? null
}

export async function lockPaymentIntentForUpdate(
	tx: Queryable,
	workspaceId: string,
	intentId: string
): Promise<PaymentIntentFullRow | null> {
	const [row] = await tx.unsafe<PaymentIntentFullRow[]>(
		`SELECT ${INTENT_FULL_SELECT}
		FROM billing_payment_intents
		WHERE workspace_id = $1 AND id = $2
		FOR UPDATE`,
		[workspaceId, intentId]
	)
	return row ?? null
}

export async function listActivePaymentIntents(
	tx: Queryable,
	workspaceId: string
): Promise<FlutterwavePaymentIntentDto[]> {
	return tx.unsafe<FlutterwavePaymentIntentDto[]>(
		`SELECT ${INTENT_SELECT}
		FROM billing_payment_intents
		WHERE workspace_id = $1
			AND created_at >= now() - interval '24 hours'
		ORDER BY created_at DESC
		LIMIT 10`,
		[workspaceId]
	)
}

export async function recordVerifyAttemptRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly intentId: string
		readonly nextVerifyAtIso: string | null
		readonly status?: FlutterwavePaymentIntentStatus
		readonly failureReason?: string | null
	}
): Promise<PaymentIntentFullRow> {
	const [row] = await tx.unsafe<PaymentIntentFullRow[]>(
		`UPDATE billing_payment_intents
		SET
			verify_attempts = verify_attempts + 1,
			last_verified_at = now(),
			next_verify_at = $3::timestamptz,
			status = COALESCE($4, status),
			failure_reason = COALESCE($5, failure_reason),
			version = version + 1
		WHERE workspace_id = $1 AND id = $2
		RETURNING ${INTENT_FULL_SELECT}`,
		[args.workspaceId, args.intentId, args.nextVerifyAtIso, args.status ?? null, args.failureReason ?? null]
	)
	if (!row) throw new Error('Failed to record verification attempt')
	return row
}

export async function markIntentSucceededRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly intentId: string
		readonly providerTxId: string
	}
): Promise<PaymentIntentFullRow> {
	const [row] = await tx.unsafe<PaymentIntentFullRow[]>(
		`UPDATE billing_payment_intents
		SET
			provider_tx_id = $3,
			status = 'succeeded',
			verify_attempts = verify_attempts + 1,
			last_verified_at = now(),
			next_verify_at = NULL,
			settled_at = now(),
			failure_reason = NULL,
			version = version + 1
		WHERE workspace_id = $1 AND id = $2
		RETURNING ${INTENT_FULL_SELECT}`,
		[args.workspaceId, args.intentId, args.providerTxId]
	)
	if (!row) throw new Error('Failed to mark payment intent succeeded')
	return row
}

export async function insertPaymentAudit(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly intentId: string
		readonly eventKind:
			| 'created'
			| 'charge_initiated'
			| 'verify_attempt'
			| 'settled'
			| 'rejected_invariant'
			| 'manual_reconcile'
			| 'expired'
		readonly providerStatus?: string | null
		readonly redactedPayload?: Record<string, unknown>
	}
): Promise<void> {
	await tx`
		INSERT INTO billing_payment_audit (workspace_id, intent_id, event_kind, provider_status, redacted_payload)
		VALUES (
			${args.workspaceId},
			${args.intentId},
			${args.eventKind},
			${args.providerStatus ?? null},
			${tx.json((args.redactedPayload ?? {}) as never)}
		)
	`
}

export async function emitBillingOutbox(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly aggregateId: string
		readonly eventType: string
		readonly payload: Record<string, unknown>
	}
): Promise<void> {
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${args.workspaceId},
			'billing',
			${args.aggregateId},
			${args.eventType},
			${tx.json(args.payload as never)}
		)
	`
}
