import type {
	BillingAddonSummaryDto,
	BillingAiAddonSummaryDto,
	BillingCheckoutItem,
	BillingLocalQuoteDto,
	BillingPlan,
	BillingPortalDto,
	BillingStatus,
	BillingSummaryResponse,
	CheckoutSessionDto,
	CreateBillingPortalBody,
	CreateCheckoutBody,
	FlutterwaveCountryDto,
	FlutterwavePaymentIntentDto,
	VerifyFlutterwaveIntentResponse
} from '@huriro/contracts'
import { isUuid, type Queryable, type Sql, withSystem, withWorkspace } from '@huriro/db'
import {
	type ActorContext,
	evaluateAiCreditQuota,
	evaluateMeetingQuota,
	getFlutterwaveCountrySpec,
	listFlutterwaveCountries,
	resolvePlanIncludedMeetingMinutes
} from '@huriro/domain'
import { withIdempotency } from '../../api/context'
import { getWorkspaceEntitlements, isWorkspaceLimitsExempt } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import {
	BILLING_DEFAULTS,
	type BillingModuleConfig,
	PLAN_LIMITS,
	resolveCheckoutItemFromPolarProductId,
	resolveCheckoutItemSpec
} from './catalog'
import { BILLING_EVENTS } from './events'
import {
	createFlutterwaveClient,
	type FlutterwaveApiClient,
	initiateFlutterwaveCheckout,
	stripIntentToDto,
	verifyAndSettleFlutterwaveIntent
} from './flutterwave'
import { MultiCurrencyFxConverter } from './fx'
import { authorizeBillingManage } from './policy'
import { createPolarBillingProvider, type PolarBillingProvider } from './provider'
import {
	computeWorkspaceBillingUsage,
	creditBillingAiTopup,
	creditBillingTopupMinutes,
	emitBillingOutbox,
	ensureBillingSubscriptionRow,
	getBillingAddonRow,
	getBillingAiRow,
	getPaymentIntent,
	insertBillingAudit,
	listActivePaymentIntents,
	markBillingWebhookProcessed,
	recordBillingWebhookEvent,
	recordPendingCheckoutInvoice,
	resolveWorkspaceByProviderIds,
	upsertBillingAddonFromSettlement,
	upsertBillingAiFromSettlement,
	upsertBillingSubscriptionFromSettlement,
	upsertBillingUsageSnapshotRow
} from './repo'

export type { BillingModuleConfig } from './catalog'

const converterCache = new WeakMap<BillingModuleConfig, MultiCurrencyFxConverter>()
const GRACE_PERIOD_DAYS = 5

function assertCloudMode(cfg: BillingModuleConfig): void {
	if (cfg.mode !== 'cloud') {
		throw new HttpError(404, 'billing_disabled', 'Billing is only enabled in Huriro Cloud mode')
	}
}

export function assertWebOnlyBillingClient(headers: {
	readonly clientName: string | null
	readonly platform: string | null
}): void {
	const client = headers.clientName?.toLowerCase().trim() ?? ''
	const platform = headers.platform?.toLowerCase().trim() ?? ''
	if (
		client.startsWith('huriro-mobile') ||
		client.includes('expo') ||
		platform === 'ios' ||
		platform === 'android'
	) {
		throw new HttpError(
			403,
			'web_only_billing',
			'Billing and checkout are web-only',
			'Please open the Huriro web app to upgrade or manage workspace billing.'
		)
	}
}

function getFxConverter(cfg: BillingModuleConfig): MultiCurrencyFxConverter {
	if (cfg.fxConverter) return cfg.fxConverter
	let cached = converterCache.get(cfg)
	if (!cached) {
		cached = new MultiCurrencyFxConverter({
			fxApiUrl: cfg.fxApiUrl,
			fallbackRate: cfg.usdToRwfFallback,
			fallbackRatesByCurrency: cfg.fallbackRatesByCurrency,
			fetchImpl: cfg.fetchImpl,
			resolver: cfg.resolver
		})
		converterCache.set(cfg, cached)
	}
	return cached
}

function resolvePolarProvider(cfg: BillingModuleConfig): PolarBillingProvider {
	return (
		cfg.polarProvider ??
		createPolarBillingProvider({
			apiUrl: cfg.polarApiUrl,
			accessToken: cfg.polarAccessToken,
			webhookSecret: cfg.polarWebhookSecret,
			fetchImpl: cfg.fetchImpl,
			resolver: cfg.resolver
		})
	)
}

function resolveFlutterwaveClient(cfg: BillingModuleConfig): FlutterwaveApiClient {
	return createFlutterwaveClient({
		apiUrl: cfg.flutterwaveApiUrl,
		secretKey: cfg.flutterwaveSecretKey,
		fetchImpl: cfg.fetchImpl,
		resolver: cfg.resolver
	})
}

function toMomoCountryDtos(cfg: BillingModuleConfig): FlutterwaveCountryDto[] {
	return listFlutterwaveCountries(cfg.flutterwaveEnabledCountries).map((c) => ({
		countryCode: c.countryCode,
		countryName: c.countryName,
		currency: c.currency,
		dialCode: c.dialCode,
		checkoutMode: c.checkoutMode,
		requiresNetwork: c.requiresNetwork,
		networks: [...c.networks]
	}))
}

export async function getWorkspaceBillingSummary(
	tx: Queryable,
	actor: ActorContext,
	cfg: BillingModuleConfig
): Promise<BillingSummaryResponse> {
	assertCloudMode(cfg)
	authorizeBillingManage(actor)
	const subscription = await ensureBillingSubscriptionRow(tx, actor.workspaceId)
	const addonRow = await getBillingAddonRow(tx, actor.workspaceId)
	const aiRow = await getBillingAiRow(tx, actor.workspaceId)
	const entitlements = await getWorkspaceEntitlements(tx, actor.workspaceId, cfg.mode)
	const usage = await computeWorkspaceBillingUsage(tx, actor.workspaceId)
	const activeIntents = await listActivePaymentIntents(tx, actor.workspaceId)
	const quote = await getFxConverter(cfg).quoteProPlan(
		cfg.workspacePriceUsdCents ?? BILLING_DEFAULTS.proMonthlyUsdCents,
		cfg.workspaceAnnualUsdCents ?? BILLING_DEFAULTS.proAnnualUsdCents,
		cfg.businessPriceUsdCents ?? BILLING_DEFAULTS.businessMonthlyUsdCents,
		cfg.businessAnnualUsdCents ?? BILLING_DEFAULTS.businessAnnualUsdCents
	)

	const currentMonthPrefix = new Date().toISOString().slice(0, 7)
	const stalePlanOnlyMonth =
		addonRow &&
		addonRow.status !== 'active' &&
		addonRow.usagePeriodStart &&
		addonRow.usagePeriodStart.slice(0, 7) !== currentMonthPrefix
	const effectiveAudioUsed = stalePlanOnlyMonth ? 0 : (addonRow?.periodAudioMinutesUsed ?? 0)
	const effectiveVideoUsed = stalePlanOnlyMonth ? 0 : (addonRow?.periodVideoMinutesUsed ?? 0)
	const effectivePeriodUsed = stalePlanOnlyMonth
		? 0
		: (addonRow?.periodMinutesUsed ?? effectiveAudioUsed + effectiveVideoUsed)
	const topupBalance = addonRow?.topupMinutesBalance ?? 0

	const quotaBase = {
		mode: 'cloud' as const,
		byokConfigured: false,
		limitsExempt: entitlements.limitsExempt,
		workspacePlan: subscription.plan,
		workspacePlanStatus: subscription.status,
		workspacePlanGracePeriodActive: entitlements.inGracePeriod,
		addonTier: addonRow?.addonTier ?? ('none' as const),
		addonStatus: addonRow?.status ?? ('inactive' as const),
		monthlyIncludedMinutes: addonRow?.monthlyIncludedMinutes ?? 0,
		periodMinutesUsed: effectivePeriodUsed,
		periodAudioMinutesUsed: effectiveAudioUsed,
		periodVideoMinutesUsed: effectiveVideoUsed,
		topupMinutesBalance: topupBalance
	}
	const voiceEval = evaluateMeetingQuota({ ...quotaBase, requestedTier: 'voice' })
	const videoEval = evaluateMeetingQuota({ ...quotaBase, requestedTier: 'video' })
	const totalIncludedMinutes = voiceEval.audioIncludedMinutes + videoEval.videoIncludedMinutes
	const dedicatedAudioMonthlyRem = Math.max(0, voiceEval.audioIncludedMinutes - voiceEval.audioMinutesUsed)
	const videoMonthlyRem = Math.max(0, videoEval.videoRemainingMinutes - topupBalance)
	const totalRemainingMinutes =
		voiceEval.allowed || videoEval.allowed ? dedicatedAudioMonthlyRem + videoMonthlyRem + topupBalance : 0

	const addon: BillingAddonSummaryDto = {
		addonTier: addonRow?.addonTier ?? 'none',
		status: addonRow?.status ?? 'inactive',
		provider: addonRow?.provider ?? 'polar',
		billingInterval: addonRow?.billingInterval ?? 'monthly',
		currency: addonRow?.currency ?? 'USD',
		monthlyIncludedMinutes: totalIncludedMinutes,
		periodMinutesUsed: effectivePeriodUsed,
		topupMinutesBalance: topupBalance,
		remainingMinutes: totalRemainingMinutes,
		planIncludedAudioMinutes: voiceEval.planIncludedAudioMinutes,
		planIncludedVideoMinutes: voiceEval.planIncludedVideoMinutes,
		audioIncludedMinutes: voiceEval.audioIncludedMinutes,
		audioMinutesUsed: voiceEval.audioMinutesUsed,
		audioRemainingMinutes: voiceEval.audioRemainingMinutes,
		videoIncludedMinutes: videoEval.videoIncludedMinutes,
		videoMinutesUsed: videoEval.videoMinutesUsed,
		videoRemainingMinutes: videoEval.videoRemainingMinutes,
		warn80Pct: voiceEval.warn80Pct || videoEval.warn80Pct,
		capped100Pct:
			(voiceEval.audioIncludedMinutes > 0 || videoEval.videoIncludedMinutes > 0) &&
			!voiceEval.allowed &&
			!videoEval.allowed,
		currentPeriodStart: addonRow?.currentPeriodStart ?? null,
		currentPeriodEnd: addonRow?.currentPeriodEnd ?? null,
		gracePeriodEndsAt: addonRow?.gracePeriodEndsAt ?? null,
		cancelAtPeriodEnd: addonRow?.cancelAtPeriodEnd ?? false,
		quotes: {
			voiceAddonUsdCents: cfg.voiceAddonUsdCents ?? BILLING_DEFAULTS.voiceMonthlyUsdCents,
			voiceAnnualUsdCents: cfg.voiceAnnualUsdCents ?? BILLING_DEFAULTS.voiceAnnualUsdCents,
			voiceIncludedMinutes: cfg.voiceIncludedMinutes ?? BILLING_DEFAULTS.voiceIncludedMinutes,
			videoAddonUsdCents: cfg.videoAddonUsdCents ?? BILLING_DEFAULTS.videoMonthlyUsdCents,
			videoAnnualUsdCents: cfg.videoAnnualUsdCents ?? BILLING_DEFAULTS.videoAnnualUsdCents,
			videoIncludedMinutes: cfg.videoIncludedMinutes ?? BILLING_DEFAULTS.videoIncludedMinutes,
			topupPackUsdCents: cfg.topupPackUsdCents ?? BILLING_DEFAULTS.topupMinutesUsdCents,
			topupPackMinutes: cfg.topupPackMinutes ?? BILLING_DEFAULTS.topupPackMinutes
		}
	}

	const aiQuotaEval = evaluateAiCreditQuota({
		mode: 'cloud',
		byokConfigured: false,
		limitsExempt: entitlements.limitsExempt,
		aiTier: aiRow?.tier ?? 'none',
		aiStatus: aiRow?.status ?? 'inactive',
		monthlyIncludedCredits: aiRow?.monthlyIncludedCredits ?? 0,
		periodCreditsUsed: aiRow?.periodCreditsUsed ?? 0,
		reservedCredits: aiRow?.reservedCredits ?? 0,
		topupCreditsBalance: aiRow?.topupCreditsBalance ?? 0
	})

	const aiAddon: BillingAiAddonSummaryDto = {
		tier: aiRow?.tier ?? 'none',
		status: aiRow?.status ?? 'inactive',
		provider: aiRow?.provider ?? 'polar',
		billingInterval: aiRow?.billingInterval ?? 'monthly',
		currency: aiRow?.currency ?? 'USD',
		monthlyIncludedCredits: aiRow?.monthlyIncludedCredits ?? 0,
		periodCreditsUsed: aiRow?.periodCreditsUsed ?? 0,
		reservedCredits: aiRow?.reservedCredits ?? 0,
		topupCreditsBalance: aiRow?.topupCreditsBalance ?? 0,
		remainingCredits: aiQuotaEval.totalRemainingCredits,
		defaultModelTier: aiRow?.defaultModelTier ?? 'balanced',
		warn80Pct: aiQuotaEval.warn80Pct,
		capped100Pct: aiQuotaEval.capped100Pct,
		currentPeriodStart: aiRow?.currentPeriodStart ?? null,
		currentPeriodEnd: aiRow?.currentPeriodEnd ?? null,
		gracePeriodEndsAt: aiRow?.gracePeriodEndsAt ?? null,
		cancelAtPeriodEnd: aiRow?.cancelAtPeriodEnd ?? false,
		quotes: {
			starterUsdCents: cfg.aiStarterUsdCents ?? BILLING_DEFAULTS.aiStarterMonthlyUsdCents,
			starterAnnualUsdCents: cfg.aiStarterAnnualUsdCents ?? BILLING_DEFAULTS.aiStarterAnnualUsdCents,
			starterIncludedCredits: cfg.aiStarterCredits ?? BILLING_DEFAULTS.aiStarterCredits,
			proUsdCents: cfg.aiProUsdCents ?? BILLING_DEFAULTS.aiProMonthlyUsdCents,
			proAnnualUsdCents: cfg.aiProAnnualUsdCents ?? BILLING_DEFAULTS.aiProAnnualUsdCents,
			proIncludedCredits: cfg.aiProCredits ?? BILLING_DEFAULTS.aiProCredits,
			topupUsdCents: cfg.aiTopupUsdCents ?? BILLING_DEFAULTS.aiTopupUsdCents,
			topupCredits: cfg.aiTopupCredits ?? BILLING_DEFAULTS.aiTopupCredits
		}
	}

	return {
		subscription,
		addon,
		aiAddon,
		entitlements: {
			effectivePlan: entitlements.effectivePlan,
			limitsExempt: entitlements.limitsExempt,
			isSoftFrozen: entitlements.isSoftFrozen,
			inGracePeriod: entitlements.inGracePeriod,
			seatLimit: entitlements.seatLimit,
			storageLimitBytes: entitlements.storageLimitBytes,
			maxFileBytes: entitlements.maxFileBytes,
			mailInboxesLimit: entitlements.mailInboxesLimit,
			mailAccountsLimit: entitlements.mailAccountsLimit,
			mailSlasAndMacros: entitlements.mailSlasAndMacros,
			automationRulesLimit: entitlements.automationRulesLimit,
			automationRunsPerMonth: entitlements.automationRunsPerMonth,
			webhooksLimit: entitlements.webhooksLimit,
			apiKeysLimit: entitlements.apiKeysLimit,
			agentPrincipalsLimit: entitlements.agentPrincipalsLimit,
			docHistoryDays: entitlements.docHistoryDays,
			auditLogDays: entitlements.auditLogDays,
			auditExport: entitlements.auditExport,
			ssoScim: entitlements.ssoScim,
			customRoles: entitlements.customRoles,
			legalHolds: entitlements.legalHolds,
			passwordPublicShares: entitlements.passwordPublicShares
		},
		usage,
		quote,
		webOnlyCheckout: true,
		providers: {
			polar: Boolean(cfg.polarProvider || cfg.polarAccessToken),
			flutterwave: Boolean(cfg.flutterwaveSecretKey)
		},
		momoCountries: toMomoCountryDtos(cfg),
		activeIntents
	}
}

export async function getLocalCurrencyQuote(
	actor: ActorContext,
	args: { readonly item: string | undefined; readonly countryCode: string },
	cfg: BillingModuleConfig
): Promise<BillingLocalQuoteDto> {
	assertCloudMode(cfg)
	authorizeBillingManage(actor)
	const spec = resolveCheckoutItemSpec(args.item, cfg)
	const country = getFlutterwaveCountrySpec(args.countryCode)
	if (!country) {
		throw new HttpError(422, 'validation_failed', `Unsupported country code: ${args.countryCode}`)
	}
	return getFxConverter(cfg).quoteForCountry(spec.item, spec.usdCents, country)
}

export async function getFlutterwaveIntentStatus(
	tx: Queryable,
	actor: ActorContext,
	intentId: string,
	cfg: BillingModuleConfig
): Promise<FlutterwavePaymentIntentDto> {
	assertCloudMode(cfg)
	authorizeBillingManage(actor)
	const row = await getPaymentIntent(tx, actor.workspaceId, intentId)
	if (!row) {
		throw new HttpError(404, 'not_found', 'Payment intent not found')
	}
	return stripIntentToDto(row)
}

export async function verifyFlutterwaveIntentForActor(
	sql: Sql,
	actor: ActorContext,
	intentId: string,
	cfg: BillingModuleConfig,
	requestMeta: { readonly clientName: string | null; readonly platform: string | null }
): Promise<VerifyFlutterwaveIntentResponse> {
	assertCloudMode(cfg)
	assertWebOnlyBillingClient(requestMeta)
	authorizeBillingManage(actor)
	return verifyAndSettleFlutterwaveIntent(sql, {
		workspaceId: actor.workspaceId,
		intentId,
		actorUserId: actor.userId,
		cfg,
		client: resolveFlutterwaveClient(cfg),
		source: 'user_poll'
	})
}

export async function createBillingCheckout(
	sql: Sql,
	actor: ActorContext,
	body: CreateCheckoutBody,
	cfg: BillingModuleConfig,
	requestMeta: {
		readonly idempotencyKey?: string | null | undefined
		readonly clientName: string | null
		readonly platform: string | null
	}
): Promise<{ readonly status: number; readonly body: CheckoutSessionDto }> {
	assertCloudMode(cfg)
	assertWebOnlyBillingClient(requestMeta)
	authorizeBillingManage(actor)

	const isExempt = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		isWorkspaceLimitsExempt(tx, actor.workspaceId)
	)
	if (isExempt) {
		throw new HttpError(
			409,
			'workspace_limits_exempt',
			'This workspace is exempt from plan and add-on limitations',
			'No checkout is required while limit exemption is active.'
		)
	}

	const requestedItem = body.item ?? (body.plan === 'business' ? 'business_monthly' : 'pro_monthly')
	const spec = resolveCheckoutItemSpec(requestedItem, cfg)
	const existing = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		ensureBillingSubscriptionRow(tx, actor.workspaceId, body.billingEmail ?? null)
	)

	// Block self-serve downgrades from Business/Enterprise to Pro while > 25 non-guest seats are occupied.
	if (
		(spec.item === 'pro_monthly' || spec.item === 'pro_annual') &&
		existing.status === 'active' &&
		(existing.plan === 'business' || existing.plan === 'enterprise')
	) {
		const usage = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
			computeWorkspaceBillingUsage(tx, actor.workspaceId)
		)
		const proSeatLimit = PLAN_LIMITS.pro.seatLimit ?? 25
		if (usage.occupiedSeats > proSeatLimit) {
			throw new HttpError(
				409,
				'seat_limit_exceeded',
				`Reduce active non-guest members and pending invites to ${proSeatLimit} or fewer before switching to Pro.`,
				'Guests do not count toward seat limits.',
				{ limit: proSeatLimit, current: usage.occupiedSeats }
			)
		}
	}

	// Top-up minute packs require active calling access (Pro/Business included calling OR an active Meetings add-on).
	if (spec.item === 'topup_minutes') {
		const addon = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
			getBillingAddonRow(tx, actor.workspaceId)
		)
		const graceEndsMs = existing.gracePeriodEndsAt ? Date.parse(existing.gracePeriodEndsAt) : Number.NaN
		const planIncluded = resolvePlanIncludedMeetingMinutes(
			existing.plan,
			existing.status,
			Number.isFinite(graceEndsMs) && graceEndsMs > Date.now()
		)
		const hasPlanCalling = planIncluded.audioMinutes > 0 || planIncluded.videoMinutes > 0
		const hasActiveAddon = Boolean(addon && addon.status === 'active' && addon.addonTier !== 'none')
		if (!hasPlanCalling && !hasActiveAddon) {
			throw new HttpError(
				409,
				'conflict',
				'Upgrade to Pro/Business or activate a Voice Huddles / Meetings & Video add-on before buying extra minutes.'
			)
		}
	}

	if (body.provider === 'flutterwave') {
		return withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
			withIdempotency(tx, {
				workspaceId: actor.workspaceId,
				key: requestMeta.idempotencyKey,
				endpoint: 'POST /billing/checkout:flutterwave',
				requestBody: body,
				successStatus: 201,
				execute: async () =>
					initiateFlutterwaveCheckout(
						sql,
						actor,
						body,
						cfg,
						getFxConverter(cfg),
						resolveFlutterwaveClient(cfg),
						requestMeta.idempotencyKey ?? null
					)
			})
		)
	}

	if (body.paymentMethod && body.paymentMethod !== 'card') {
		throw new HttpError(422, 'validation_failed', 'Polar checkout supports international card payments')
	}

	const polar = resolvePolarProvider(cfg)
	const session = await polar.createCheckoutSession({
		workspaceId: actor.workspaceId,
		productId: spec.polarProductId,
		successUrl: body.successUrl,
		customerId: existing.provider === 'polar' ? existing.providerCustomerId : null,
		billingEmail: body.billingEmail ?? existing.billingEmail,
		usdCents: spec.usdCents,
		plan: spec.item.startsWith('business_') ? 'business' : 'pro',
		item: spec.item
	})

	return withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		withIdempotency(tx, {
			workspaceId: actor.workspaceId,
			key: requestMeta.idempotencyKey,
			endpoint: 'POST /billing/checkout',
			requestBody: body,
			successStatus: 201,
			execute: async () => {
				let targetId = existing.id
				if (
					spec.item === 'pro_monthly' ||
					spec.item === 'pro_annual' ||
					spec.item === 'business_monthly' ||
					spec.item === 'business_annual'
				) {
					const recorded = await recordPendingCheckoutInvoice(tx, {
						workspaceId: actor.workspaceId,
						provider: 'polar',
						subscriptionOrInvoiceId: session.sessionId,
						billingEmail: body.billingEmail ?? existing.billingEmail,
						billingPhone: null,
						currency: 'USD',
						amountCharged: spec.usdCents,
						paymentMethod: 'card',
						billingInterval: spec.interval
					})
					targetId = recorded.id
				}
				await insertBillingAudit(tx, {
					workspaceId: actor.workspaceId,
					actorType: 'user',
					actorId: actor.userId,
					action: 'billing.checkout.created',
					targetId,
					metadata: {
						item: spec.item,
						provider: 'polar',
						paymentMethod: 'card',
						currency: 'USD',
						amount: session.amount,
						sessionId: session.sessionId
					}
				})
				await emitBillingOutbox(tx, {
					workspaceId: actor.workspaceId,
					aggregateId: targetId,
					eventType: BILLING_EVENTS.CheckoutCreated,
					payload: {
						workspaceId: actor.workspaceId,
						item: spec.item,
						provider: 'polar',
						currency: 'USD',
						amount: session.amount,
						sessionId: session.sessionId
					}
				})
				return session
			}
		})
	)
}

export async function createBillingPortal(
	sql: Sql,
	actor: ActorContext,
	body: CreateBillingPortalBody,
	cfg: BillingModuleConfig,
	requestMeta: { readonly clientName: string | null; readonly platform: string | null }
): Promise<BillingPortalDto> {
	assertCloudMode(cfg)
	assertWebOnlyBillingClient(requestMeta)
	authorizeBillingManage(actor)

	const sub = await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		ensureBillingSubscriptionRow(tx, actor.workspaceId)
	)
	if (sub.provider === 'flutterwave') {
		throw new HttpError(
			409,
			'conflict',
			'Mobile Money passes do not use an external portal — renew directly in Web Billing.'
		)
	}
	if (!sub.providerCustomerId) {
		throw new HttpError(409, 'conflict', 'Workspace has no active Polar customer account yet')
	}

	const polar = resolvePolarProvider(cfg)
	const portal = await polar.createPortalSession({
		workspaceId: actor.workspaceId,
		customerId: sub.providerCustomerId,
		returnUrl: body.returnUrl
	})

	await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		insertBillingAudit(tx, {
			workspaceId: actor.workspaceId,
			actorType: 'user',
			actorId: actor.userId,
			action: 'billing.portal.opened',
			targetId: sub.id
		})
	)
	return portal
}

interface PolarWebhookPayload {
	readonly type?: string
	readonly data?: {
		readonly id?: string
		readonly status?: string
		readonly amount?: number
		readonly currency?: string
		readonly customer_id?: string
		readonly customer?: {
			readonly id?: string
			readonly email?: string
			readonly external_id?: string | null
		}
		readonly external_customer_id?: string | null
		readonly subscription_id?: string
		readonly product_id?: string
		readonly product?: { readonly id?: string }
		readonly current_period_start?: string | null
		readonly current_period_end?: string | null
		readonly cancel_at_period_end?: boolean
		readonly metadata?: Record<string, unknown>
	}
}

export async function ingestPolarWebhook(
	sql: Sql,
	args: {
		readonly rawBody: string
		readonly headers: Headers
		readonly cfg: BillingModuleConfig
	}
): Promise<{ readonly accepted: boolean; readonly deduplicated: boolean }> {
	assertCloudMode(args.cfg)
	const polar = resolvePolarProvider(args.cfg)
	if (!polar.verifyWebhookSignature(args.rawBody, args.headers)) {
		throw new HttpError(401, 'webhook_signature_invalid', 'Invalid Polar webhook signature')
	}

	let parsed: PolarWebhookPayload
	try {
		parsed = JSON.parse(args.rawBody) as PolarWebhookPayload
	} catch {
		throw new HttpError(400, 'validation_failed', 'Malformed Polar webhook payload')
	}

	const eventType = parsed.type?.trim()
	const obj = parsed.data
	if (!eventType || !obj) {
		throw new HttpError(400, 'validation_failed', 'Polar webhook missing type or data')
	}
	const webhookMsgId = args.headers.get('webhook-id')?.trim()
	const eventId = webhookMsgId || `polar:${eventType}:${obj.id ?? 'unknown'}`

	const metaWs =
		typeof obj.metadata?.['workspace_id'] === 'string' && isUuid(obj.metadata['workspace_id'])
			? obj.metadata['workspace_id']
			: typeof obj.external_customer_id === 'string' && isUuid(obj.external_customer_id)
				? obj.external_customer_id
				: typeof obj.customer?.external_id === 'string' && isUuid(obj.customer.external_id)
					? obj.customer.external_id
					: null

	const customerId = obj.customer_id ?? obj.customer?.id ?? null
	const subscriptionId =
		eventType.startsWith('subscription.') && typeof obj.id === 'string'
			? obj.id
			: typeof obj.subscription_id === 'string'
				? obj.subscription_id
				: null

	const resolvedWsId =
		metaWs ?? (await withSystem(sql, (tx) => resolveWorkspaceByProviderIds(tx, customerId, subscriptionId)))

	const inserted = await withSystem(sql, (tx) =>
		recordBillingWebhookEvent(tx, {
			providerEventId: eventId,
			provider: 'polar',
			eventType,
			workspaceId: resolvedWsId,
			payload: parsed as unknown as Record<string, unknown>
		})
	)
	if (!inserted) {
		return { accepted: true, deduplicated: true }
	}

	if (!resolvedWsId) {
		await withSystem(sql, (tx) =>
			markBillingWebhookProcessed(tx, eventId, null, 'No matching workspace found')
		)
		return { accepted: true, deduplicated: false }
	}

	await applyPolarWebhookPayload(sql, { eventId, parsed, resolvedWsId, cfg: args.cfg })
	return { accepted: true, deduplicated: false }
}

export async function replayPolarWebhookEvent(
	sql: Sql,
	args: {
		readonly eventId: string
		readonly payload: Record<string, unknown>
		readonly workspaceId: string | null
		readonly cfg: BillingModuleConfig
	}
): Promise<{ readonly replayed: boolean; readonly workspaceId: string }> {
	assertCloudMode(args.cfg)
	const parsed = args.payload as unknown as PolarWebhookPayload
	const obj = parsed.data
	if (!parsed.type || !obj) {
		throw new HttpError(400, 'validation_failed', 'Stored webhook payload missing type or data')
	}
	const customerId = obj.customer_id ?? obj.customer?.id ?? null
	const subscriptionId =
		parsed.type.startsWith('subscription.') && typeof obj.id === 'string'
			? obj.id
			: typeof obj.subscription_id === 'string'
				? obj.subscription_id
				: null
	const resolvedWsId =
		args.workspaceId ??
		(typeof obj.metadata?.['workspace_id'] === 'string' && isUuid(obj.metadata['workspace_id'])
			? obj.metadata['workspace_id']
			: null) ??
		(await withSystem(sql, (tx) => resolveWorkspaceByProviderIds(tx, customerId, subscriptionId)))

	if (!resolvedWsId) {
		throw new HttpError(422, 'validation_failed', 'Unable to resolve workspace for Polar webhook event')
	}

	await applyPolarWebhookPayload(sql, {
		eventId: args.eventId,
		parsed,
		resolvedWsId,
		cfg: args.cfg
	})
	return { replayed: true, workspaceId: resolvedWsId }
}

async function applyPolarWebhookPayload(
	sql: Sql,
	args: {
		readonly eventId: string
		readonly parsed: PolarWebhookPayload
		readonly resolvedWsId: string
		readonly cfg: BillingModuleConfig
	}
): Promise<void> {
	const { eventId, parsed, resolvedWsId, cfg } = args
	const eventType = parsed.type!.trim()
	const obj = parsed.data!
	const customerId = obj.customer_id ?? obj.customer?.id ?? null
	const subscriptionId =
		eventType.startsWith('subscription.') && typeof obj.id === 'string'
			? obj.id
			: typeof obj.subscription_id === 'string'
				? obj.subscription_id
				: null

	const isRevoked = eventType === 'subscription.revoked' || eventType === 'subscription.canceled'
	const productMatchedItem = resolveCheckoutItemFromPolarProductId(obj.product_id ?? obj.product?.id, cfg)
	const rawItemMeta =
		productMatchedItem ?? (typeof obj.metadata?.['item'] === 'string' ? obj.metadata['item'] : 'pro_monthly')
	const spec = resolveCheckoutItemSpec(rawItemMeta as BillingCheckoutItem, cfg)
	const plan: BillingPlan = isRevoked ? 'free' : spec.item.startsWith('business_') ? 'business' : 'pro'
	const status: BillingStatus = isRevoked
		? 'canceled'
		: obj.status === 'trialing'
			? 'trialing'
			: obj.status === 'past_due'
				? 'past_due'
				: 'active'
	const limits = PLAN_LIMITS[plan]
	const amountCharged =
		typeof obj.amount === 'number' && Number.isFinite(obj.amount)
			? Math.max(0, Math.round(obj.amount))
			: spec.usdCents

	await withWorkspace(sql, { workspaceId: resolvedWsId }, async (tx) => {
		if (
			spec.item === 'addon_voice_monthly' ||
			spec.item === 'addon_voice_annual' ||
			spec.item === 'addon_video_monthly' ||
			spec.item === 'addon_video_annual'
		) {
			const addonTier = isRevoked ? 'none' : spec.item.startsWith('addon_video') ? 'video' : 'voice'
			const updatedAddon = await upsertBillingAddonFromSettlement(tx, {
				workspaceId: resolvedWsId,
				addonTier,
				status: isRevoked ? 'canceled' : obj.status === 'past_due' ? 'past_due' : 'active',
				provider: 'polar',
				providerSubscriptionId: subscriptionId,
				billingInterval: spec.interval,
				currency: 'USD',
				monthlyIncludedMinutes: isRevoked ? 0 : spec.allowance,
				currentPeriodStart: obj.current_period_start ?? null,
				currentPeriodEnd: obj.current_period_end ?? null,
				gracePeriodEndsAt: null,
				cancelAtPeriodEnd: obj.cancel_at_period_end === true
			})
			await insertBillingAudit(tx, {
				workspaceId: resolvedWsId,
				actorType: 'system',
				action: 'billing.addon.webhook_updated',
				targetId: updatedAddon.id,
				metadata: { provider: 'polar', eventId, eventType, addonTier }
			})
			await emitBillingOutbox(tx, {
				workspaceId: resolvedWsId,
				aggregateId: updatedAddon.id,
				eventType: BILLING_EVENTS.AddonUpdated,
				payload: { workspaceId: resolvedWsId, provider: 'polar', addonTier, eventId }
			})
			return
		}

		if (spec.item === 'topup_minutes') {
			const updatedAddon = await creditBillingTopupMinutes(tx, {
				workspaceId: resolvedWsId,
				minutes: spec.allowance,
				provider: 'polar',
				currency: 'USD'
			})
			await insertBillingAudit(tx, {
				workspaceId: resolvedWsId,
				actorType: 'system',
				action: 'billing.topup.credited',
				targetId: updatedAddon.id,
				metadata: { provider: 'polar', eventId, minutesCredited: spec.allowance }
			})
			await emitBillingOutbox(tx, {
				workspaceId: resolvedWsId,
				aggregateId: updatedAddon.id,
				eventType: BILLING_EVENTS.TopupCredited,
				payload: { workspaceId: resolvedWsId, provider: 'polar', minutesCredited: spec.allowance, eventId }
			})
			return
		}

		if (
			spec.item === 'addon_ai_starter_monthly' ||
			spec.item === 'addon_ai_starter_annual' ||
			spec.item === 'addon_ai_pro_monthly' ||
			spec.item === 'addon_ai_pro_annual'
		) {
			const aiTier = isRevoked ? 'none' : spec.item.startsWith('addon_ai_pro') ? 'pro' : 'starter'
			const updatedAi = await upsertBillingAiFromSettlement(tx, {
				workspaceId: resolvedWsId,
				tier: aiTier,
				status: isRevoked ? 'canceled' : obj.status === 'past_due' ? 'past_due' : 'active',
				provider: 'polar',
				providerSubscriptionId: subscriptionId,
				billingInterval: spec.interval,
				currency: 'USD',
				monthlyIncludedCredits: isRevoked ? 0 : spec.allowance,
				currentPeriodStart: obj.current_period_start ?? null,
				currentPeriodEnd: obj.current_period_end ?? null,
				gracePeriodEndsAt: null,
				cancelAtPeriodEnd: obj.cancel_at_period_end === true
			})
			await insertBillingAudit(tx, {
				workspaceId: resolvedWsId,
				actorType: 'system',
				action: 'billing.ai_addon.webhook_updated',
				targetId: updatedAi.id,
				metadata: { provider: 'polar', eventId, eventType, aiTier }
			})
			await emitBillingOutbox(tx, {
				workspaceId: resolvedWsId,
				aggregateId: updatedAi.id,
				eventType: BILLING_EVENTS.AiAddonUpdated,
				payload: { workspaceId: resolvedWsId, provider: 'polar', aiTier, eventId }
			})
			return
		}

		if (spec.item === 'topup_ai_credits') {
			const updatedAi = await creditBillingAiTopup(tx, {
				workspaceId: resolvedWsId,
				credits: spec.allowance,
				provider: 'polar',
				currency: 'USD'
			})
			await insertBillingAudit(tx, {
				workspaceId: resolvedWsId,
				actorType: 'system',
				action: 'billing.ai_topup.credited',
				targetId: updatedAi.id,
				metadata: { provider: 'polar', eventId, creditsCredited: spec.allowance }
			})
			await emitBillingOutbox(tx, {
				workspaceId: resolvedWsId,
				aggregateId: updatedAi.id,
				eventType: BILLING_EVENTS.AiTopupCredited,
				payload: { workspaceId: resolvedWsId, provider: 'polar', creditsCredited: spec.allowance, eventId }
			})
			return
		}

		if (isRevoked || status === 'past_due') {
			const [manual] = await tx<{ provider: string; expiresAt: string | null }[]>`
				SELECT provider, manual_override_expires_at::text AS "expiresAt"
				FROM billing_subscriptions
				WHERE workspace_id = ${resolvedWsId}
			`
			const manualActive =
				manual?.provider === 'manual' &&
				(manual.expiresAt === null || Date.parse(manual.expiresAt) > Date.now())
			if (manualActive) {
				await insertBillingAudit(tx, {
					workspaceId: resolvedWsId,
					actorType: 'system',
					action: 'billing.subscription.webhook_skipped_manual_override',
					targetId: resolvedWsId,
					metadata: { provider: 'polar', eventId, eventType }
				})
				return
			}
		}

		const updated = await upsertBillingSubscriptionFromSettlement(tx, {
			workspaceId: resolvedWsId,
			provider: 'polar',
			plan,
			status,
			providerCustomerId: customerId,
			providerSubscriptionId: subscriptionId,
			billingEmail: obj.customer?.email ?? null,
			billingPhone: null,
			currency: 'USD',
			amountCharged,
			paymentMethod: 'card',
			billingInterval: spec.interval,
			seatLimit: limits.seatLimit,
			storageLimitBytes: limits.storageLimitBytes,
			currentPeriodStart: obj.current_period_start ?? null,
			currentPeriodEnd: obj.current_period_end ?? null,
			gracePeriodEndsAt: null,
			cancelAtPeriodEnd: obj.cancel_at_period_end === true
		})

		await insertBillingAudit(tx, {
			workspaceId: resolvedWsId,
			actorType: 'system',
			action: 'billing.subscription.webhook_updated',
			targetId: updated.id,
			metadata: { provider: 'polar', eventId, eventType, plan, status }
		})

		await emitBillingOutbox(tx, {
			workspaceId: resolvedWsId,
			aggregateId: updated.id,
			eventType: BILLING_EVENTS.SubscriptionUpdated,
			payload: { workspaceId: resolvedWsId, provider: 'polar', plan, status, eventId }
		})
	})

	await withSystem(sql, (tx) => markBillingWebhookProcessed(tx, eventId, resolvedWsId, null))
}

/** Daily metering snapshot across active workspaces (worker job in HURIRO_MODE=cloud). */
export async function captureDailyBillingUsageOnce(
	app: Sql,
	periodDate = new Date().toISOString().slice(0, 10)
): Promise<number> {
	const workspaces = await withSystem(
		app,
		(tx) => tx<{ id: string }[]>`SELECT id FROM list_active_workspaces_for_worker()`
	)
	for (const ws of workspaces) {
		await withWorkspace(app, { workspaceId: ws.id }, async (tx) => {
			const usage = await computeWorkspaceBillingUsage(tx, ws.id)
			await upsertBillingUsageSnapshotRow(tx, ws.id, periodDate, usage)
		})
	}
	return workspaces.length
}

/** Cloud worker sweep: pull-verifies pending Flutterwave payment intents with decaying cadence. */
export async function reconcileFlutterwaveIntentsOnce(app: Sql, cfg: BillingModuleConfig): Promise<number> {
	if (cfg.mode !== 'cloud' || !cfg.flutterwaveSecretKey) return 0
	const due = await withSystem(
		app,
		(tx) =>
			tx<{ id: string; workspaceId: string }[]>`
			SELECT id, workspace_id AS "workspaceId"
			FROM list_flw_intents_due_for_verify(100)
		`
	)
	const client = resolveFlutterwaveClient(cfg)
	let settledCount = 0
	for (const row of due) {
		const res = await verifyAndSettleFlutterwaveIntent(app, {
			workspaceId: row.workspaceId,
			intentId: row.id,
			actorUserId: null,
			cfg,
			client,
			source: 'worker_reconcile'
		}).catch(() => null)
		if (res?.settledNow) settledCount += 1
	}
	return settledCount
}

/** Operator CLI recovery: reconcile a specific Flutterwave `tx_ref` directly against Flutterwave. */
export async function reconcileFlutterwaveTxRefManual(
	app: Sql,
	txRef: string,
	cfg: BillingModuleConfig
): Promise<VerifyFlutterwaveIntentResponse> {
	const [found] = await withSystem(
		app,
		(tx) =>
			tx<{ id: string; workspaceId: string }[]>`
			SELECT id, workspace_id AS "workspaceId"
			FROM resolve_flw_intent_by_tx_ref(${txRef.trim()})
		`
	)
	if (!found) {
		throw new HttpError(404, 'not_found', `No payment intent found for tx_ref=${txRef}`)
	}
	return verifyAndSettleFlutterwaveIntent(app, {
		workspaceId: found.workspaceId,
		intentId: found.id,
		actorUserId: null,
		cfg,
		client: resolveFlutterwaveClient(cfg),
		source: 'cli_reconcile'
	})
}

/**
 * Hourly Cloud worker sweep for Flutterwave prepaid Mobile Money passes:
 * - T-7d, T-3d, T-1d reminders
 * - Expiry -> 5-day `past_due` grace period
 * - Post-grace -> Soft Freeze (`free` / `inactive`, preserving all data)
 */
export async function runMomoPassLifecycleOnce(app: Sql, nowMs = Date.now()): Promise<number> {
	const passes = await withSystem(
		app,
		(tx) =>
			tx<
				{
					workspaceId: string
					kind: 'base_plan' | 'meetings_addon' | 'ai_addon'
					status: string
					currentPeriodEnd: string
					gracePeriodEndsAt: string | null
					renewalReminderStage: string | null
				}[]
			>`
			SELECT
				workspace_id AS "workspaceId",
				kind,
				status,
				current_period_end::text AS "currentPeriodEnd",
				grace_period_ends_at::text AS "gracePeriodEndsAt",
				renewal_reminder_stage AS "renewalReminderStage"
			FROM list_momo_passes_needing_lifecycle(250)
		`
	)

	let touched = 0
	for (const p of passes) {
		const endMs = Date.parse(p.currentPeriodEnd)
		if (!Number.isFinite(endMs)) continue
		const remainingDays = (endMs - nowMs) / (24 * 60 * 60_000)

		await withWorkspace(app, { workspaceId: p.workspaceId }, async (tx) => {
			if (p.status === 'active' && remainingDays > 0) {
				const stage =
					remainingDays <= 1 ? 't_1d' : remainingDays <= 3 ? 't_3d' : remainingDays <= 7 ? 't_7d' : null
				if (!stage || stage === p.renewalReminderStage) return
				const table =
					p.kind === 'base_plan'
						? 'billing_subscriptions'
						: p.kind === 'meetings_addon'
							? 'billing_addon_subscriptions'
							: 'billing_ai_subscriptions'
				await tx.unsafe(`UPDATE ${table} SET renewal_reminder_stage = $2 WHERE workspace_id = $1`, [
					p.workspaceId,
					stage
				])
				await emitBillingOutbox(tx, {
					workspaceId: p.workspaceId,
					aggregateId: p.workspaceId,
					eventType: BILLING_EVENTS.PassExpiringReminder,
					payload: { workspaceId: p.workspaceId, kind: p.kind, stage, currentPeriodEnd: p.currentPeriodEnd }
				})
				touched += 1
				return
			}

			if (p.status === 'active' && remainingDays <= 0) {
				const graceEndIso = new Date(nowMs + GRACE_PERIOD_DAYS * 24 * 60 * 60_000).toISOString()
				const table =
					p.kind === 'base_plan'
						? 'billing_subscriptions'
						: p.kind === 'meetings_addon'
							? 'billing_addon_subscriptions'
							: 'billing_ai_subscriptions'
				await tx.unsafe(
					`UPDATE ${table}
					SET status = 'past_due', grace_period_ends_at = $2::timestamptz, renewal_reminder_stage = 'expired'
					WHERE workspace_id = $1`,
					[p.workspaceId, graceEndIso]
				)
				await emitBillingOutbox(tx, {
					workspaceId: p.workspaceId,
					aggregateId: p.workspaceId,
					eventType: BILLING_EVENTS.PassGraceEntered,
					payload: { workspaceId: p.workspaceId, kind: p.kind, gracePeriodEndsAt: graceEndIso }
				})
				touched += 1
				return
			}

			if (p.status === 'past_due') {
				const graceEndMs = p.gracePeriodEndsAt ? Date.parse(p.gracePeriodEndsAt) : endMs
				if (nowMs <= graceEndMs) return

				if (p.kind === 'base_plan') {
					await tx`
						UPDATE billing_subscriptions
						SET plan = 'free', status = 'canceled', seat_limit = ${PLAN_LIMITS.free.seatLimit},
							storage_limit_bytes = ${PLAN_LIMITS.free.storageLimitBytes}, grace_period_ends_at = NULL
						WHERE workspace_id = ${p.workspaceId}
					`
					await tx`UPDATE workspaces SET plan = 'free' WHERE id = ${p.workspaceId}`
				} else if (p.kind === 'meetings_addon') {
					await tx`
						UPDATE billing_addon_subscriptions
						SET addon_tier = 'none', status = 'inactive', monthly_included_minutes = 0, grace_period_ends_at = NULL
						WHERE workspace_id = ${p.workspaceId}
					`
				} else {
					await tx`
						UPDATE billing_ai_subscriptions
						SET tier = 'none', status = 'inactive', monthly_included_credits = 0, grace_period_ends_at = NULL
						WHERE workspace_id = ${p.workspaceId}
					`
				}
				await insertBillingAudit(tx, {
					workspaceId: p.workspaceId,
					actorType: 'system',
					action: 'billing.pass.soft_freeze_downgraded',
					targetId: p.workspaceId,
					metadata: { kind: p.kind }
				})
				await emitBillingOutbox(tx, {
					workspaceId: p.workspaceId,
					aggregateId: p.workspaceId,
					eventType: BILLING_EVENTS.PassDowngradedSoftFreeze,
					payload: { workspaceId: p.workspaceId, kind: p.kind }
				})
				touched += 1
			}
		})
	}
	return touched
}
