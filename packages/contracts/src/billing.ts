import { type Static, Type } from 'typebox'

export const BillingPlan = Type.Union([
	Type.Literal('free'),
	Type.Literal('pro'),
	Type.Literal('business'),
	Type.Literal('enterprise')
])
export type BillingPlan = Static<typeof BillingPlan>

export const BillingStatus = Type.Union([
	Type.Literal('active'),
	Type.Literal('trialing'),
	Type.Literal('past_due'),
	Type.Literal('canceled'),
	Type.Literal('incomplete')
])
export type BillingStatus = Static<typeof BillingStatus>

export const BillingInterval = Type.Union([Type.Literal('monthly'), Type.Literal('annual')])
export type BillingInterval = Static<typeof BillingInterval>

export const BillingProviderKind = Type.Union([
	Type.Literal('polar'),
	Type.Literal('flutterwave'),
	Type.Literal('manual')
])
export type BillingProviderKind = Static<typeof BillingProviderKind>

export const BillingCheckoutProvider = Type.Union([Type.Literal('polar'), Type.Literal('flutterwave')])
export type BillingCheckoutProvider = Static<typeof BillingCheckoutProvider>

export const BillingCurrency = Type.String({ minLength: 3, maxLength: 3, pattern: '^[A-Z]{3}$' })
export type BillingCurrency = Static<typeof BillingCurrency>

export const BillingPaymentMethod = Type.Union([
	Type.Literal('card'),
	Type.Literal('mpesa'),
	Type.Literal('mtn_momo'),
	Type.Literal('airtel_money'),
	Type.Literal('orange_money'),
	Type.Literal('wave'),
	Type.Literal('moov_money'),
	Type.Literal('telecel_cash'),
	Type.Literal('tigo_pesa'),
	Type.Literal('halopesa'),
	Type.Literal('zamtel_money'),
	Type.Literal('free_money'),
	Type.Literal('mobicash'),
	Type.Literal('flooz'),
	Type.Literal('tmoney'),
	Type.Literal('flutterwave_hosted')
])
export type BillingPaymentMethod = Static<typeof BillingPaymentMethod>

export const BillingPriceQuoteDto = Type.Object({
	plan: Type.Literal('pro'),
	usdCents: Type.Integer({ minimum: 100 }),
	annualUsdCents: Type.Integer({ minimum: 100 }),
	usdAmount: Type.Number({ minimum: 1 }),
	rwfAmount: Type.Integer({ minimum: 1 }),
	businessUsdCents: Type.Optional(Type.Integer({ minimum: 100 })),
	businessAnnualUsdCents: Type.Optional(Type.Integer({ minimum: 100 })),
	businessUsdAmount: Type.Optional(Type.Number({ minimum: 1 })),
	businessRwfAmount: Type.Optional(Type.Integer({ minimum: 1 })),
	exchangeRateUsdToRwf: Type.Number({ exclusiveMinimum: 0 }),
	exchangeRateSource: Type.Union([Type.Literal('live'), Type.Literal('cache'), Type.Literal('fallback')]),
	exchangeRateFetchedAt: Type.String()
})
export type BillingPriceQuoteDto = Static<typeof BillingPriceQuoteDto>

export const BillingLocalQuoteDto = Type.Object({
	item: Type.String(),
	countryCode: Type.String(),
	currency: BillingCurrency,
	usdCents: Type.Integer({ minimum: 100 }),
	localAmount: Type.Number({ exclusiveMinimum: 0 }),
	exchangeRate: Type.Number({ exclusiveMinimum: 0 }),
	exchangeRateSource: Type.Union([Type.Literal('live'), Type.Literal('cache'), Type.Literal('fallback')]),
	exchangeRateFetchedAt: Type.String(),
	checkoutMode: Type.Union([Type.Literal('direct_charge'), Type.Literal('hosted_checkout')])
})
export type BillingLocalQuoteDto = Static<typeof BillingLocalQuoteDto>

export const BillingEntitlementsDto = Type.Object({
	effectivePlan: Type.Union([BillingPlan, Type.Literal('selfhost')]),
	limitsExempt: Type.Optional(Type.Boolean()),
	isSoftFrozen: Type.Boolean(),
	inGracePeriod: Type.Boolean(),
	seatLimit: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
	storageLimitBytes: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
	maxFileBytes: Type.Number({ minimum: 0 }),
	mailInboxesLimit: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
	mailAccountsLimit: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
	mailSlasAndMacros: Type.Boolean(),
	automationRulesLimit: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
	automationRunsPerMonth: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
	webhooksLimit: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
	apiKeysLimit: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
	agentPrincipalsLimit: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
	docHistoryDays: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
	auditLogDays: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
	auditExport: Type.Boolean(),
	ssoScim: Type.Boolean(),
	customRoles: Type.Boolean(),
	legalHolds: Type.Boolean(),
	passwordPublicShares: Type.Boolean()
})
export type BillingEntitlementsDto = Static<typeof BillingEntitlementsDto>

export const BillingSubscriptionDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	plan: BillingPlan,
	status: BillingStatus,
	provider: BillingProviderKind,
	providerCustomerId: Type.Union([Type.String(), Type.Null()]),
	providerSubscriptionId: Type.Union([Type.String(), Type.Null()]),
	billingEmail: Type.Union([Type.String(), Type.Null()]),
	billingPhone: Type.Union([Type.String(), Type.Null()]),
	currency: BillingCurrency,
	amountCharged: Type.Integer({ minimum: 0 }),
	paymentMethod: Type.Union([BillingPaymentMethod, Type.Null()]),
	billingInterval: BillingInterval,
	seatLimit: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
	storageLimitBytes: Type.Number({ minimum: 0 }),
	currentPeriodStart: Type.Union([Type.String(), Type.Null()]),
	currentPeriodEnd: Type.Union([Type.String(), Type.Null()]),
	gracePeriodEndsAt: Type.Union([Type.String(), Type.Null()]),
	cancelAtPeriodEnd: Type.Boolean(),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer({ minimum: 1 })
})
export type BillingSubscriptionDto = Static<typeof BillingSubscriptionDto>

export const BillingUsageDto = Type.Object({
	activeSeats: Type.Integer({ minimum: 0 }),
	pendingInvites: Type.Integer({ minimum: 0 }),
	occupiedSeats: Type.Integer({ minimum: 0 }),
	storageBytes: Type.Number({ minimum: 0 }),
	aiTokensUsed: Type.Number({ minimum: 0 }),
	automationRunsThisMonth: Type.Integer({ minimum: 0 }),
	activeAutomationRules: Type.Integer({ minimum: 0 }),
	mailInboxesCount: Type.Integer({ minimum: 0 }),
	mailAccountsCount: Type.Integer({ minimum: 0 })
})
export type BillingUsageDto = Static<typeof BillingUsageDto>

export const BillingAddonTier = Type.Union([
	Type.Literal('none'),
	Type.Literal('voice'),
	Type.Literal('video')
])
export type BillingAddonTier = Static<typeof BillingAddonTier>

export const BillingAddonStatus = Type.Union([
	Type.Literal('inactive'),
	Type.Literal('active'),
	Type.Literal('past_due'),
	Type.Literal('canceled')
])
export type BillingAddonStatus = Static<typeof BillingAddonStatus>

export const BillingAiTier = Type.Union([Type.Literal('none'), Type.Literal('starter'), Type.Literal('pro')])
export type BillingAiTier = Static<typeof BillingAiTier>

export const BillingCheckoutItem = Type.Union([
	Type.Literal('pro_plan'),
	Type.Literal('pro_monthly'),
	Type.Literal('pro_annual'),
	Type.Literal('business_plan'),
	Type.Literal('business_monthly'),
	Type.Literal('business_annual'),
	Type.Literal('addon_voice'),
	Type.Literal('addon_voice_monthly'),
	Type.Literal('addon_voice_annual'),
	Type.Literal('addon_video'),
	Type.Literal('addon_video_monthly'),
	Type.Literal('addon_video_annual'),
	Type.Literal('topup_minutes'),
	Type.Literal('addon_ai_starter_monthly'),
	Type.Literal('addon_ai_starter_annual'),
	Type.Literal('addon_ai_pro_monthly'),
	Type.Literal('addon_ai_pro_annual'),
	Type.Literal('topup_ai_credits')
])
export type BillingCheckoutItem = Static<typeof BillingCheckoutItem>

export const BillingAddonSummaryDto = Type.Object({
	addonTier: BillingAddonTier,
	status: BillingAddonStatus,
	provider: BillingProviderKind,
	billingInterval: BillingInterval,
	currency: BillingCurrency,
	monthlyIncludedMinutes: Type.Integer({ minimum: 0 }),
	periodMinutesUsed: Type.Integer({ minimum: 0 }),
	topupMinutesBalance: Type.Integer({ minimum: 0 }),
	remainingMinutes: Type.Integer({ minimum: 0 }),
	planIncludedAudioMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	planIncludedVideoMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	audioIncludedMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	audioMinutesUsed: Type.Optional(Type.Integer({ minimum: 0 })),
	audioRemainingMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	videoIncludedMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	videoMinutesUsed: Type.Optional(Type.Integer({ minimum: 0 })),
	videoRemainingMinutes: Type.Optional(Type.Integer({ minimum: 0 })),
	warn80Pct: Type.Boolean(),
	capped100Pct: Type.Boolean(),
	currentPeriodStart: Type.Union([Type.String(), Type.Null()]),
	currentPeriodEnd: Type.Union([Type.String(), Type.Null()]),
	gracePeriodEndsAt: Type.Union([Type.String(), Type.Null()]),
	cancelAtPeriodEnd: Type.Boolean(),
	quotes: Type.Object({
		voiceAddonUsdCents: Type.Integer({ minimum: 0 }),
		voiceAnnualUsdCents: Type.Integer({ minimum: 0 }),
		voiceIncludedMinutes: Type.Integer({ minimum: 0 }),
		videoAddonUsdCents: Type.Integer({ minimum: 0 }),
		videoAnnualUsdCents: Type.Integer({ minimum: 0 }),
		videoIncludedMinutes: Type.Integer({ minimum: 0 }),
		topupPackUsdCents: Type.Integer({ minimum: 0 }),
		topupPackMinutes: Type.Integer({ minimum: 0 })
	})
})
export type BillingAddonSummaryDto = Static<typeof BillingAddonSummaryDto>

export const BillingAiAddonSummaryDto = Type.Object({
	tier: BillingAiTier,
	status: BillingAddonStatus,
	provider: BillingProviderKind,
	billingInterval: BillingInterval,
	currency: BillingCurrency,
	monthlyIncludedCredits: Type.Number({ minimum: 0 }),
	periodCreditsUsed: Type.Number({ minimum: 0 }),
	reservedCredits: Type.Number({ minimum: 0 }),
	topupCreditsBalance: Type.Number({ minimum: 0 }),
	remainingCredits: Type.Number({ minimum: 0 }),
	defaultModelTier: Type.Union([Type.Literal('fast'), Type.Literal('balanced'), Type.Literal('deep')]),
	warn80Pct: Type.Boolean(),
	capped100Pct: Type.Boolean(),
	currentPeriodStart: Type.Union([Type.String(), Type.Null()]),
	currentPeriodEnd: Type.Union([Type.String(), Type.Null()]),
	gracePeriodEndsAt: Type.Union([Type.String(), Type.Null()]),
	cancelAtPeriodEnd: Type.Boolean(),
	quotes: Type.Object({
		starterUsdCents: Type.Integer({ minimum: 0 }),
		starterAnnualUsdCents: Type.Integer({ minimum: 0 }),
		starterIncludedCredits: Type.Integer({ minimum: 0 }),
		proUsdCents: Type.Integer({ minimum: 0 }),
		proAnnualUsdCents: Type.Integer({ minimum: 0 }),
		proIncludedCredits: Type.Integer({ minimum: 0 }),
		topupUsdCents: Type.Integer({ minimum: 0 }),
		topupCredits: Type.Integer({ minimum: 0 })
	})
})
export type BillingAiAddonSummaryDto = Static<typeof BillingAiAddonSummaryDto>

export const FlutterwaveNetworkDto = Type.Object({
	code: Type.String(),
	label: Type.String(),
	paymentMethod: BillingPaymentMethod
})
export type FlutterwaveNetworkDto = Static<typeof FlutterwaveNetworkDto>

export const FlutterwaveCountryDto = Type.Object({
	countryCode: Type.String(),
	countryName: Type.String(),
	currency: BillingCurrency,
	dialCode: Type.String(),
	checkoutMode: Type.Union([Type.Literal('direct_charge'), Type.Literal('hosted_checkout')]),
	requiresNetwork: Type.Boolean(),
	networks: Type.Array(FlutterwaveNetworkDto)
})
export type FlutterwaveCountryDto = Static<typeof FlutterwaveCountryDto>

export const FlutterwavePaymentIntentStatus = Type.Union([
	Type.Literal('pending'),
	Type.Literal('processing'),
	Type.Literal('awaiting_action'),
	Type.Literal('succeeded'),
	Type.Literal('failed'),
	Type.Literal('expired'),
	Type.Literal('canceled')
])
export type FlutterwavePaymentIntentStatus = Static<typeof FlutterwavePaymentIntentStatus>

export const FlutterwavePaymentIntentDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	txRef: Type.String(),
	item: Type.String(),
	countryCode: Type.Union([Type.String(), Type.Null()]),
	network: Type.Union([Type.String(), Type.Null()]),
	paymentMethod: Type.Union([Type.String(), Type.Null()]),
	phoneNumberMasked: Type.Union([Type.String(), Type.Null()]),
	checkoutMode: Type.Union([Type.Literal('direct_charge'), Type.Literal('hosted_checkout')]),
	usdCents: Type.Integer({ minimum: 0 }),
	expectedAmount: Type.Number({ minimum: 0 }),
	expectedCurrency: BillingCurrency,
	fxRateSnapshot: Type.Number({ exclusiveMinimum: 0 }),
	fxSource: Type.String(),
	status: FlutterwavePaymentIntentStatus,
	authMode: Type.Union([Type.String(), Type.Null()]),
	authRedirectUrl: Type.Union([Type.String(), Type.Null()]),
	authInstructions: Type.Union([Type.String(), Type.Null()]),
	verifyAttempts: Type.Integer({ minimum: 0 }),
	lastVerifiedAt: Type.Union([Type.String(), Type.Null()]),
	settledAt: Type.Union([Type.String(), Type.Null()]),
	failureReason: Type.Union([Type.String(), Type.Null()]),
	expiresAt: Type.String(),
	createdAt: Type.String()
})
export type FlutterwavePaymentIntentDto = Static<typeof FlutterwavePaymentIntentDto>

export const VerifyFlutterwaveIntentResponse = Type.Object({
	intent: FlutterwavePaymentIntentDto,
	settledNow: Type.Boolean()
})
export type VerifyFlutterwaveIntentResponse = Static<typeof VerifyFlutterwaveIntentResponse>

export const BillingSummaryResponse = Type.Object({
	subscription: BillingSubscriptionDto,
	addon: Type.Optional(BillingAddonSummaryDto),
	aiAddon: Type.Optional(BillingAiAddonSummaryDto),
	entitlements: BillingEntitlementsDto,
	usage: BillingUsageDto,
	quote: BillingPriceQuoteDto,
	webOnlyCheckout: Type.Literal(true),
	providers: Type.Object({
		polar: Type.Boolean(),
		flutterwave: Type.Boolean()
	}),
	momoCountries: Type.Array(FlutterwaveCountryDto),
	activeIntents: Type.Array(FlutterwavePaymentIntentDto)
})
export type BillingSummaryResponse = Static<typeof BillingSummaryResponse>

export const CreateCheckoutBody = Type.Object({
	plan: Type.Optional(Type.Union([Type.Literal('pro'), Type.Literal('business')])),
	item: Type.Optional(BillingCheckoutItem),
	provider: BillingCheckoutProvider,
	successUrl: Type.String({ minLength: 1, maxLength: 2048 }),
	cancelUrl: Type.String({ minLength: 1, maxLength: 2048 }),
	billingEmail: Type.Optional(Type.String({ format: 'email' })),
	billingName: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
	paymentMethod: Type.Optional(BillingPaymentMethod),
	countryCode: Type.Optional(Type.String({ minLength: 2, maxLength: 2 })),
	network: Type.Optional(Type.String({ minLength: 1, maxLength: 40 })),
	phoneNumber: Type.Optional(Type.String({ minLength: 7, maxLength: 24 }))
})
export type CreateCheckoutBody = Static<typeof CreateCheckoutBody>

export const CheckoutSessionDto = Type.Object({
	provider: BillingCheckoutProvider,
	sessionId: Type.String(),
	intentId: Type.Optional(Type.String({ format: 'uuid' })),
	url: Type.Union([Type.String(), Type.Null()]),
	currency: BillingCurrency,
	amount: Type.Number({ minimum: 0 }),
	exchangeRateUsdToRwf: Type.Union([Type.Number({ exclusiveMinimum: 0 }), Type.Null()]),
	exchangeRate: Type.Union([Type.Number({ exclusiveMinimum: 0 }), Type.Null()]),
	paymentMethod: BillingPaymentMethod,
	checkoutMode: Type.Optional(Type.Union([Type.Literal('direct_charge'), Type.Literal('hosted_checkout')])),
	authMode: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	invoiceNumber: Type.Union([Type.String(), Type.Null()]),
	mobileMoneyPromptSent: Type.Boolean(),
	instructions: Type.Union([Type.String(), Type.Null()])
})
export type CheckoutSessionDto = Static<typeof CheckoutSessionDto>

export const CreateBillingPortalBody = Type.Object({
	returnUrl: Type.String({ minLength: 1, maxLength: 2048 })
})
export type CreateBillingPortalBody = Static<typeof CreateBillingPortalBody>

export const BillingPortalDto = Type.Object({
	url: Type.String()
})
export type BillingPortalDto = Static<typeof BillingPortalDto>
