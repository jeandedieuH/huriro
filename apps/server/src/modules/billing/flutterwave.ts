import { randomBytes } from 'node:crypto'
import type {
	BillingPaymentMethod,
	BillingPlan,
	CheckoutSessionDto,
	CreateCheckoutBody,
	FlutterwavePaymentIntentDto,
	VerifyFlutterwaveIntentResponse
} from '@huriro/contracts'
import { type Sql, withWorkspace } from '@huriro/db'
import {
	type ActorContext,
	computeNextVerifyDelayMs,
	computePassRenewalPeriod,
	getFlutterwaveCountrySpec,
	maskPhoneNumber,
	normalizeAfricaPhoneNumber
} from '@huriro/domain'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { HttpError } from '../../api/error'
import { type BillingModuleConfig, PLAN_LIMITS, resolveCheckoutItemSpec } from './catalog'
import { BILLING_EVENTS } from './events'
import type { MultiCurrencyFxConverter } from './fx'
import {
	countRecentFlutterwaveAttempts,
	creditBillingAiTopup,
	creditBillingTopupMinutes,
	emitBillingOutbox,
	getBillingAddonRow,
	getBillingAiRow,
	getBillingSubscriptionRow,
	getPaymentIntent,
	insertBillingAudit,
	insertFlutterwavePaymentIntent,
	insertPaymentAudit,
	lockPaymentIntentForUpdate,
	markIntentSucceededRow,
	type PaymentIntentFullRow,
	recordVerifyAttemptRow,
	updateFlutterwaveIntentInitiated,
	upsertBillingAddonFromSettlement,
	upsertBillingAiFromSettlement,
	upsertBillingSubscriptionFromSettlement
} from './repo'

const MAX_USSD_ATTEMPTS_PER_15M = 5
const FX_LOCK_TTL_MS = 15 * 60_000
const INTENT_EXPIRY_MS = 24 * 60 * 60_000

export interface FlutterwaveVerifyTxResult {
	readonly status: string
	readonly data?: {
		readonly id?: number | string
		readonly tx_ref?: string
		readonly flw_ref?: string
		readonly amount?: number | string
		readonly currency?: string
		readonly status?: string
		readonly processor_response?: string
	}
}

export interface FlutterwaveApiClient {
	initiateDirectCharge(args: {
		readonly chargeType: string
		readonly txRef: string
		readonly amount: number
		readonly currency: string
		readonly email: string
		readonly fullName: string
		readonly phoneNumber: string
		readonly redirectUrl: string
		readonly network?: string | undefined
		readonly countryCode?: string | undefined
		readonly includeOrderId?: boolean | undefined
	}): Promise<{
		readonly providerTxId: string | null
		readonly authMode: string
		readonly redirectUrl: string | null
		readonly instructions: string
		readonly rawStatus: string
	}>

	createHostedCheckout(args: {
		readonly txRef: string
		readonly amount: number
		readonly currency: string
		readonly email: string
		readonly fullName: string
		readonly phoneNumber?: string | null | undefined
		readonly redirectUrl: string
		readonly paymentOptions: string
		readonly title: string
		readonly description: string
	}): Promise<{ readonly link: string }>

	verifyByReference(txRef: string): Promise<FlutterwaveVerifyTxResult>
}

export function createFlutterwaveClient(opts: {
	readonly apiUrl?: string | undefined
	readonly secretKey?: string | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}): FlutterwaveApiClient {
	const apiUrl = (opts.apiUrl ?? 'https://api.flutterwave.com').replace(/\/$/, '')

	function requireKey(): string {
		if (!opts.secretKey) {
			throw new HttpError(503, 'not_implemented', 'Flutterwave secret key is not configured')
		}
		return opts.secretKey
	}

	return {
		async initiateDirectCharge(args) {
			const secretKey = requireKey()
			const payload: Record<string, unknown> = {
				tx_ref: args.txRef,
				amount: args.amount,
				currency: args.currency,
				email: args.email,
				fullname: args.fullName,
				phone_number: args.phoneNumber,
				redirect_url: args.redirectUrl
			}
			if (args.network) payload['network'] = args.network
			if (args.countryCode) payload['country'] = args.countryCode
			if (args.includeOrderId) payload['order_id'] = args.txRef

			const res = await safeEgressFetch(`${apiUrl}/v3/charges?type=${encodeURIComponent(args.chargeType)}`, {
				method: 'POST',
				headers: {
					authorization: `Bearer ${secretKey}`,
					'content-type': 'application/json'
				},
				body: JSON.stringify(payload),
				timeoutMs: 10_000,
				maxBytes: 131_072,
				...(opts.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
				...(opts.resolver ? { resolver: opts.resolver } : {})
			})
			const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
				status?: string
				message?: string
				data?: {
					id?: number | string
					status?: string
					processor_response?: string
				}
				meta?: {
					authorization?: {
						mode?: string
						redirect?: string
						note?: string
					}
				}
			}

			if (res.status < 200 || res.status >= 300 || body.status !== 'success') {
				throw new HttpError(
					502,
					'payment_verification_failed',
					'Failed to initiate Flutterwave mobile money payment',
					body.message ?? 'Upstream mobile money gateway rejected the charge request.'
				)
			}

			const auth = body.meta?.authorization
			const authMode = auth?.mode?.toLowerCase() ?? 'ussd'
			const redirectUrl = auth?.redirect ?? null
			const instructions =
				auth?.note ??
				(redirectUrl
					? `Complete your ${args.currency} ${args.amount.toLocaleString('en-US')} mobile money authorization via the confirmation link.`
					: `A mobile money prompt for ${args.amount.toLocaleString('en-US')} ${args.currency} was sent to your phone. Enter your PIN to approve.`)

			return {
				providerTxId: body.data?.id !== undefined ? String(body.data.id) : null,
				authMode,
				redirectUrl,
				instructions,
				rawStatus: body.data?.status ?? body.status ?? 'pending'
			}
		},

		async createHostedCheckout(args) {
			const secretKey = requireKey()
			const res = await safeEgressFetch(`${apiUrl}/v3/payments`, {
				method: 'POST',
				headers: {
					authorization: `Bearer ${secretKey}`,
					'content-type': 'application/json'
				},
				body: JSON.stringify({
					tx_ref: args.txRef,
					amount: args.amount,
					currency: args.currency,
					redirect_url: args.redirectUrl,
					payment_options: args.paymentOptions,
					customer: {
						email: args.email,
						name: args.fullName,
						...(args.phoneNumber ? { phonenumber: args.phoneNumber } : {})
					},
					customizations: {
						title: args.title,
						description: args.description
					}
				}),
				timeoutMs: 10_000,
				maxBytes: 131_072,
				...(opts.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
				...(opts.resolver ? { resolver: opts.resolver } : {})
			})
			const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
				status?: string
				message?: string
				data?: { link?: string }
			}
			if (res.status < 200 || res.status >= 300 || body.status !== 'success' || !body.data?.link) {
				throw new HttpError(
					502,
					'payment_verification_failed',
					'Failed to create Flutterwave mobile money checkout',
					body.message ?? 'Upstream checkout could not be initialized.'
				)
			}
			return { link: body.data.link }
		},

		async verifyByReference(txRef) {
			const secretKey = requireKey()
			const res = await safeEgressFetch(
				`${apiUrl}/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`,
				{
					method: 'GET',
					headers: {
						authorization: `Bearer ${secretKey}`,
						accept: 'application/json'
					},
					timeoutMs: 8_000,
					maxBytes: 131_072,
					...(opts.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
					...(opts.resolver ? { resolver: opts.resolver } : {})
				}
			)
			if (res.status < 200 || res.status >= 300) {
				return { status: 'error' }
			}
			return JSON.parse(new TextDecoder().decode(res.bodyBytes)) as FlutterwaveVerifyTxResult
		}
	}
}

export function stripIntentToDto(row: PaymentIntentFullRow): FlutterwavePaymentIntentDto {
	return {
		id: row.id,
		txRef: row.txRef,
		item: row.item,
		countryCode: row.countryCode,
		network: row.network,
		paymentMethod: row.paymentMethod,
		phoneNumberMasked: row.phoneNumberMasked,
		checkoutMode: row.checkoutMode,
		usdCents: row.usdCents,
		expectedAmount: row.expectedAmount,
		expectedCurrency: row.expectedCurrency,
		fxRateSnapshot: row.fxRateSnapshot,
		fxSource: row.fxSource,
		status: row.status,
		authMode: row.authMode,
		authRedirectUrl: row.authRedirectUrl,
		authInstructions: row.authInstructions,
		verifyAttempts: row.verifyAttempts,
		lastVerifiedAt: row.lastVerifiedAt,
		settledAt: row.settledAt,
		failureReason: row.failureReason,
		expiresAt: row.expiresAt,
		createdAt: row.createdAt
	}
}

export async function initiateFlutterwaveCheckout(
	sql: Sql,
	actor: ActorContext,
	body: CreateCheckoutBody,
	cfg: BillingModuleConfig,
	fx: MultiCurrencyFxConverter,
	client: FlutterwaveApiClient,
	idempotencyKey: string | null
): Promise<CheckoutSessionDto> {
	const spec = resolveCheckoutItemSpec(body.item, cfg)
	const countryCode = (body.countryCode ?? 'RW').trim().toUpperCase()
	const country = getFlutterwaveCountrySpec(countryCode)
	if (!country) {
		throw new HttpError(422, 'validation_failed', `Unsupported African mobile money country: ${countryCode}`)
	}

	const enabledList = cfg.flutterwaveEnabledCountries
	if (enabledList && enabledList.length > 0 && !enabledList.includes(country.countryCode)) {
		throw new HttpError(
			422,
			'validation_failed',
			`Mobile money country ${country.countryCode} is not enabled on this instance`
		)
	}

	const selectedNetwork =
		country.networks.find((n) => n.code.toUpperCase() === body.network?.trim().toUpperCase()) ??
		country.networks[0]
	if (!selectedNetwork) {
		throw new HttpError(
			422,
			'validation_failed',
			`No mobile money network configured for ${country.countryName}`
		)
	}

	let normalizedPhone: string | null = null
	if (country.checkoutMode === 'direct_charge') {
		if (!body.phoneNumber?.trim()) {
			throw new HttpError(
				422,
				'validation_failed',
				`A ${country.countryName} mobile money phone number is required`
			)
		}
		normalizedPhone = normalizeAfricaPhoneNumber(body.phoneNumber, country.countryCode)
		if (!normalizedPhone) {
			throw new HttpError(
				422,
				'validation_failed',
				`Invalid ${country.countryName} phone number`,
				`Enter a valid ${country.countryName} mobile number (+${country.dialCode} ...).`
			)
		}
	} else if (body.phoneNumber?.trim()) {
		normalizedPhone = normalizeAfricaPhoneNumber(body.phoneNumber, country.countryCode)
	}

	const maskedPhone = normalizedPhone ? maskPhoneNumber(normalizedPhone) : null
	const quote = await fx.quoteForCountry(spec.item, spec.usdCents, country)
	const nowMs = Date.now()
	const txRef = `hur_flw_${randomBytes(12).toString('hex')}`
	const fxLockedUntilIso = new Date(nowMs + FX_LOCK_TTL_MS).toISOString()
	const expiresAtIso = new Date(nowMs + INTENT_EXPIRY_MS).toISOString()
	const paymentMethod: BillingPaymentMethod = selectedNetwork.paymentMethod

	const intent = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		async (tx) => {
			const recentCount = await countRecentFlutterwaveAttempts(tx, actor.workspaceId, maskedPhone)
			if (recentCount >= MAX_USSD_ATTEMPTS_PER_15M) {
				throw new HttpError(
					429,
					'rate_limited',
					'Too many mobile money payment attempts',
					'Please wait a few minutes before initiating another mobile money prompt.',
					undefined,
					{ 'retry-after': '180' }
				)
			}
			const created = await insertFlutterwavePaymentIntent(tx, {
				workspaceId: actor.workspaceId,
				actorUserId: actor.userId,
				idempotencyKey,
				txRef,
				item: spec.item,
				countryCode: country.countryCode,
				network: selectedNetwork.code,
				paymentMethod,
				phoneNumberMasked: maskedPhone,
				checkoutMode: country.checkoutMode,
				usdCents: spec.usdCents,
				expectedAmount: quote.localAmount,
				expectedCurrency: country.currency,
				fxRateSnapshot: quote.exchangeRate,
				fxSource: quote.exchangeRateSource,
				fxLockedUntilIso,
				expiresAtIso
			})
			await insertPaymentAudit(tx, {
				workspaceId: actor.workspaceId,
				intentId: created.id,
				eventKind: 'created',
				redactedPayload: {
					txRef,
					item: spec.item,
					countryCode: country.countryCode,
					network: selectedNetwork.code,
					expectedAmount: quote.localAmount,
					expectedCurrency: country.currency
				}
			})
			return created
		}
	)

	const billingEmail = body.billingEmail?.trim() || 'billing@huriro.local'
	const billingName = body.billingName?.trim() || 'Huriro Workspace'

	let finalUrl: string | null = null
	let authMode: string | null = null
	let instructions: string
	let providerTxId: string | null = null
	let checkoutMode = country.checkoutMode

	try {
		if (country.checkoutMode === 'direct_charge' && normalizedPhone) {
			try {
				const charge = await client.initiateDirectCharge({
					chargeType: country.chargeType,
					txRef,
					amount: quote.localAmount,
					currency: country.currency,
					email: billingEmail,
					fullName: billingName,
					phoneNumber: normalizedPhone,
					redirectUrl: body.successUrl,
					network: country.requiresNetwork ? selectedNetwork.code : undefined,
					countryCode: country.requiresCountryInPayload ? country.countryCode : undefined,
					includeOrderId: country.countryCode === 'RW'
				})
				providerTxId = charge.providerTxId
				authMode = charge.authMode
				finalUrl = charge.redirectUrl
				instructions = charge.instructions
			} catch (err) {
				// Hybrid resilience: fall back cleanly to Flutterwave Hosted Checkout if direct charge fails.
				if (err instanceof HttpError && err.status === 503) throw err
				checkoutMode = 'hosted_checkout'
				const hosted = await client.createHostedCheckout({
					txRef,
					amount: quote.localAmount,
					currency: country.currency,
					email: billingEmail,
					fullName: billingName,
					phoneNumber: normalizedPhone,
					redirectUrl: body.successUrl,
					paymentOptions: country.hostedPaymentOptions,
					title: 'Huriro Cloud',
					description: `${spec.label} (${quote.localAmount.toLocaleString('en-US')} ${country.currency})`
				})
				finalUrl = hosted.link
				authMode = 'redirect'
				instructions = `Complete ${selectedNetwork.label} payment via Flutterwave secure mobile money checkout.`
			}
		} else {
			checkoutMode = 'hosted_checkout'
			const hosted = await client.createHostedCheckout({
				txRef,
				amount: quote.localAmount,
				currency: country.currency,
				email: billingEmail,
				fullName: billingName,
				phoneNumber: normalizedPhone,
				redirectUrl: body.successUrl,
				paymentOptions: country.hostedPaymentOptions,
				title: 'Huriro Cloud',
				description: `${spec.label} (${quote.localAmount.toLocaleString('en-US')} ${country.currency})`
			})
			finalUrl = hosted.link
			authMode = 'redirect'
			instructions = `Complete ${country.countryName} mobile money payment via Flutterwave checkout.`
		}
	} catch (err) {
		await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
			await updateFlutterwaveIntentInitiated(tx, {
				workspaceId: actor.workspaceId,
				intentId: intent.id,
				providerTxId: null,
				status: 'failed',
				authMode: null,
				authRedirectUrl: null,
				authInstructions: null,
				failureReason: err instanceof Error ? err.message : 'Flutterwave charge initiation failed'
			})
			await insertPaymentAudit(tx, {
				workspaceId: actor.workspaceId,
				intentId: intent.id,
				eventKind: 'rejected_invariant',
				providerStatus: 'initiation_failed',
				redactedPayload: { reason: err instanceof Error ? err.message : 'initiation_failed' }
			})
		})
		throw err
	}

	await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, async (tx) => {
		await updateFlutterwaveIntentInitiated(tx, {
			workspaceId: actor.workspaceId,
			intentId: intent.id,
			providerTxId,
			status: finalUrl ? 'awaiting_action' : 'processing',
			authMode,
			authRedirectUrl: finalUrl,
			authInstructions: instructions
		})
		await insertPaymentAudit(tx, {
			workspaceId: actor.workspaceId,
			intentId: intent.id,
			eventKind: 'charge_initiated',
			providerStatus: authMode,
			redactedPayload: { checkoutMode, authMode, hasRedirect: Boolean(finalUrl) }
		})
	})

	return {
		provider: 'flutterwave',
		sessionId: txRef,
		intentId: intent.id,
		url: finalUrl,
		currency: country.currency,
		amount: quote.localAmount,
		exchangeRateUsdToRwf: country.currency === 'RWF' ? quote.exchangeRate : null,
		exchangeRate: quote.exchangeRate,
		paymentMethod,
		checkoutMode,
		authMode,
		invoiceNumber: txRef,
		mobileMoneyPromptSent: checkoutMode === 'direct_charge' && !finalUrl,
		instructions
	}
}

/**
 * Authenticates and pull-verifies a Flutterwave payment intent directly against Flutterwave's
 * `/v3/transactions/verify_by_reference` endpoint, enforcing 7 strict settlement invariants
 * with zero webhook exposure.
 */
export async function verifyAndSettleFlutterwaveIntent(
	sql: Sql,
	args: {
		readonly workspaceId: string
		readonly intentId: string
		readonly actorUserId: string | null
		readonly cfg: BillingModuleConfig
		readonly client: FlutterwaveApiClient
		readonly source: 'user_poll' | 'worker_reconcile' | 'cli_reconcile'
	}
): Promise<VerifyFlutterwaveIntentResponse> {
	// Read tx_ref first without holding a row lock across the external HTTP call.
	const snapshot = await withWorkspace(sql, { workspaceId: args.workspaceId }, async (tx) =>
		getPaymentIntent(tx, args.workspaceId, args.intentId)
	)
	if (!snapshot) {
		throw new HttpError(404, 'not_found', 'Payment intent not found')
	}
	if (snapshot.status === 'succeeded') {
		return { intent: stripIntentToDto(snapshot), settledNow: false }
	}
	if (snapshot.status === 'canceled' || snapshot.status === 'expired' || snapshot.status === 'failed') {
		return { intent: stripIntentToDto(snapshot), settledNow: false }
	}

	const nowMs = Date.now()
	const expiresAtMs = Date.parse(snapshot.expiresAt)
	if (Number.isFinite(expiresAtMs) && nowMs > expiresAtMs && args.source === 'worker_reconcile') {
		const expiredRow = await withWorkspace(sql, { workspaceId: args.workspaceId }, async (tx) => {
			const locked = await lockPaymentIntentForUpdate(tx, args.workspaceId, args.intentId)
			if (!locked || locked.status === 'succeeded') return locked
			const updated = await recordVerifyAttemptRow(tx, {
				workspaceId: args.workspaceId,
				intentId: args.intentId,
				nextVerifyAtIso: null,
				status: 'expired',
				failureReason: 'Payment intent expired after 24 hours without confirmation'
			})
			await insertPaymentAudit(tx, {
				workspaceId: args.workspaceId,
				intentId: args.intentId,
				eventKind: 'expired',
				redactedPayload: { source: args.source }
			})
			return updated
		})
		return { intent: stripIntentToDto(expiredRow ?? snapshot), settledNow: false }
	}

	let verifyRes: FlutterwaveVerifyTxResult
	try {
		verifyRes = await args.client.verifyByReference(snapshot.txRef)
	} catch {
		verifyRes = { status: 'error' }
	}

	const data = verifyRes.data
	const upstreamStatus = data?.status?.toLowerCase() ?? verifyRes.status?.toLowerCase() ?? 'unknown'

	// Pending or transient upstream status -> advance decaying schedule cleanly.
	if (
		verifyRes.status !== 'success' ||
		!data ||
		upstreamStatus === 'pending' ||
		upstreamStatus === 'new' ||
		upstreamStatus === 'error'
	) {
		const elapsedMs = Math.max(0, nowMs - Date.parse(snapshot.createdAt))
		const nextDelayMs = computeNextVerifyDelayMs(elapsedMs)
		const nextVerifyAtIso = nextDelayMs !== null ? new Date(nowMs + nextDelayMs).toISOString() : null
		const nextRow = await withWorkspace(sql, { workspaceId: args.workspaceId }, async (tx) => {
			const locked = await lockPaymentIntentForUpdate(tx, args.workspaceId, args.intentId)
			if (!locked || locked.status === 'succeeded') return locked
			const updated = await recordVerifyAttemptRow(tx, {
				workspaceId: args.workspaceId,
				intentId: args.intentId,
				nextVerifyAtIso,
				...(nextDelayMs === null ? { status: 'expired' as const } : {})
			})
			await insertPaymentAudit(tx, {
				workspaceId: args.workspaceId,
				intentId: args.intentId,
				eventKind: 'verify_attempt',
				providerStatus: upstreamStatus,
				redactedPayload: { source: args.source, nextVerifyAtIso }
			})
			return updated
		})
		return { intent: stripIntentToDto(nextRow ?? snapshot), settledNow: false }
	}

	// Failed explicitly upstream
	if (upstreamStatus === 'failed' || upstreamStatus === 'cancelled' || upstreamStatus === 'canceled') {
		const failedRow = await withWorkspace(sql, { workspaceId: args.workspaceId }, async (tx) => {
			const locked = await lockPaymentIntentForUpdate(tx, args.workspaceId, args.intentId)
			if (!locked || locked.status === 'succeeded') return locked
			const updated = await recordVerifyAttemptRow(tx, {
				workspaceId: args.workspaceId,
				intentId: args.intentId,
				nextVerifyAtIso: null,
				status: 'failed',
				failureReason: data.processor_response ?? 'Mobile money payment failed or was declined'
			})
			await insertPaymentAudit(tx, {
				workspaceId: args.workspaceId,
				intentId: args.intentId,
				eventKind: 'verify_attempt',
				providerStatus: upstreamStatus,
				redactedPayload: { source: args.source, reason: data.processor_response ?? upstreamStatus }
			})
			return updated
		})
		return { intent: stripIntentToDto(failedRow ?? snapshot), settledNow: false }
	}

	// Enforce strict 7 settlement invariants for 'successful'
	const providerTxId = data.id !== undefined && data.id !== null ? String(data.id).trim() : ''
	const returnedTxRef = data.tx_ref?.trim() ?? ''
	const returnedCurrency = data.currency?.trim().toUpperCase() ?? ''
	const returnedAmount = Number(data.amount ?? 0)

	const invariantFailure =
		upstreamStatus !== 'successful'
			? `Unexpected status: ${upstreamStatus}`
			: !providerTxId
				? 'Missing Flutterwave transaction ID'
				: returnedTxRef !== snapshot.txRef
					? `tx_ref mismatch: expected ${snapshot.txRef}, got ${returnedTxRef}`
					: returnedCurrency !== snapshot.expectedCurrency
						? `Currency mismatch: expected ${snapshot.expectedCurrency}, got ${returnedCurrency}`
						: !Number.isFinite(returnedAmount) || returnedAmount + 0.001 < snapshot.expectedAmount
							? `Underpayment rejected: expected ${snapshot.expectedAmount}, got ${returnedAmount}`
							: null

	if (invariantFailure) {
		const rejectedRow = await withWorkspace(sql, { workspaceId: args.workspaceId }, async (tx) => {
			const locked = await lockPaymentIntentForUpdate(tx, args.workspaceId, args.intentId)
			if (!locked || locked.status === 'succeeded') return locked
			const updated = await recordVerifyAttemptRow(tx, {
				workspaceId: args.workspaceId,
				intentId: args.intentId,
				nextVerifyAtIso: null,
				status: 'failed',
				failureReason: invariantFailure
			})
			await insertPaymentAudit(tx, {
				workspaceId: args.workspaceId,
				intentId: args.intentId,
				eventKind: 'rejected_invariant',
				providerStatus: upstreamStatus,
				redactedPayload: { source: args.source, invariantFailure }
			})
			return updated
		})
		return { intent: stripIntentToDto(rejectedRow ?? snapshot), settledNow: false }
	}

	// Atomic settlement inside ONE withWorkspace transaction with SELECT ... FOR UPDATE + global provider_tx_id anti-replay.
	try {
		return await withWorkspace(
			sql,
			{ workspaceId: args.workspaceId, ...(args.actorUserId ? { userId: args.actorUserId } : {}) },
			async (tx) => {
				const locked = await lockPaymentIntentForUpdate(tx, args.workspaceId, args.intentId)
				if (!locked) {
					throw new HttpError(404, 'not_found', 'Payment intent not found')
				}
				if (locked.status === 'succeeded') {
					return { intent: stripIntentToDto(locked), settledNow: false }
				}

				// Global anti-replay check on unique index (throw immediately so no SQL runs on an aborted tx).
				let settledIntent: PaymentIntentFullRow
				try {
					settledIntent = await markIntentSucceededRow(tx, {
						workspaceId: args.workspaceId,
						intentId: args.intentId,
						providerTxId
					})
				} catch (err) {
					const pgCode = (err as { code?: string } | null)?.code
					if (pgCode === '23505') {
						throw new HttpError(
							409,
							'payment_replay_detected',
							'Transaction ID has already been applied to another payment'
						)
					}
					throw err
				}

				const spec = resolveCheckoutItemSpec(locked.item, args.cfg)
				const nowIso = new Date().toISOString()
				const paymentMethod = (locked.paymentMethod ?? 'flutterwave_hosted') as BillingPaymentMethod
				const subRow = await getBillingSubscriptionRow(tx, args.workspaceId)

				if (
					spec.item === 'pro_monthly' ||
					spec.item === 'pro_annual' ||
					spec.item === 'business_monthly' ||
					spec.item === 'business_annual'
				) {
					const targetPlan: BillingPlan = spec.item.startsWith('business_') ? 'business' : 'pro'
					const { periodStartIso, periodEndIso } = computePassRenewalPeriod(
						nowIso,
						subRow?.plan === targetPlan ? subRow.currentPeriodEnd : null,
						spec.interval
					)
					const limits = PLAN_LIMITS[targetPlan]
					const updatedSub = await upsertBillingSubscriptionFromSettlement(tx, {
						workspaceId: args.workspaceId,
						provider: 'flutterwave',
						plan: targetPlan,
						status: 'active',
						providerCustomerId: null,
						providerSubscriptionId: locked.txRef,
						billingEmail: subRow?.billingEmail ?? null,
						billingPhone: locked.phoneNumberMasked ?? subRow?.billingPhone ?? null,
						currency: locked.expectedCurrency,
						amountCharged: Math.round(locked.expectedAmount),
						paymentMethod,
						billingInterval: spec.interval,
						seatLimit: limits.seatLimit,
						storageLimitBytes: limits.storageLimitBytes,
						currentPeriodStart: periodStartIso,
						currentPeriodEnd: periodEndIso,
						gracePeriodEndsAt: null,
						cancelAtPeriodEnd: false
					})
					await insertBillingAudit(tx, {
						workspaceId: args.workspaceId,
						actorType: args.actorUserId ? 'user' : 'system',
						actorId: args.actorUserId,
						action: 'billing.subscription.flutterwave_settled',
						targetId: updatedSub.id,
						metadata: {
							txRef: locked.txRef,
							providerTxId,
							item: spec.item,
							currency: locked.expectedCurrency,
							amount: locked.expectedAmount,
							source: args.source
						}
					})
					await emitBillingOutbox(tx, {
						workspaceId: args.workspaceId,
						aggregateId: updatedSub.id,
						eventType: BILLING_EVENTS.SubscriptionUpdated,
						payload: {
							workspaceId: args.workspaceId,
							provider: 'flutterwave',
							plan: targetPlan,
							status: 'active'
						}
					})
				} else if (
					spec.item === 'addon_voice_monthly' ||
					spec.item === 'addon_voice_annual' ||
					spec.item === 'addon_video_monthly' ||
					spec.item === 'addon_video_annual'
				) {
					const addonTier = spec.item.startsWith('addon_video') ? 'video' : 'voice'
					const existingAddon = await getBillingAddonRow(tx, args.workspaceId)
					const { periodStartIso, periodEndIso } = computePassRenewalPeriod(
						nowIso,
						existingAddon?.addonTier === addonTier ? existingAddon.currentPeriodEnd : null,
						spec.interval
					)
					const updatedAddon = await upsertBillingAddonFromSettlement(tx, {
						workspaceId: args.workspaceId,
						addonTier,
						status: 'active',
						provider: 'flutterwave',
						providerSubscriptionId: locked.txRef,
						billingInterval: spec.interval,
						currency: locked.expectedCurrency,
						monthlyIncludedMinutes: spec.allowance,
						currentPeriodStart: periodStartIso,
						currentPeriodEnd: periodEndIso,
						gracePeriodEndsAt: null,
						cancelAtPeriodEnd: false
					})
					await insertBillingAudit(tx, {
						workspaceId: args.workspaceId,
						actorType: args.actorUserId ? 'user' : 'system',
						actorId: args.actorUserId,
						action: 'billing.addon.flutterwave_settled',
						targetId: updatedAddon.id,
						metadata: { txRef: locked.txRef, providerTxId, addonTier, interval: spec.interval }
					})
					await emitBillingOutbox(tx, {
						workspaceId: args.workspaceId,
						aggregateId: updatedAddon.id,
						eventType: BILLING_EVENTS.AddonUpdated,
						payload: { workspaceId: args.workspaceId, provider: 'flutterwave', addonTier }
					})
				} else if (spec.item === 'topup_minutes') {
					const updatedAddon = await creditBillingTopupMinutes(tx, {
						workspaceId: args.workspaceId,
						minutes: spec.allowance,
						provider: 'flutterwave',
						currency: locked.expectedCurrency
					})
					await insertBillingAudit(tx, {
						workspaceId: args.workspaceId,
						actorType: args.actorUserId ? 'user' : 'system',
						actorId: args.actorUserId,
						action: 'billing.topup.flutterwave_settled',
						targetId: updatedAddon.id,
						metadata: { txRef: locked.txRef, providerTxId, minutesCredited: spec.allowance }
					})
					await emitBillingOutbox(tx, {
						workspaceId: args.workspaceId,
						aggregateId: updatedAddon.id,
						eventType: BILLING_EVENTS.TopupCredited,
						payload: {
							workspaceId: args.workspaceId,
							provider: 'flutterwave',
							minutesCredited: spec.allowance
						}
					})
				} else if (
					spec.item === 'addon_ai_starter_monthly' ||
					spec.item === 'addon_ai_starter_annual' ||
					spec.item === 'addon_ai_pro_monthly' ||
					spec.item === 'addon_ai_pro_annual'
				) {
					const aiTier = spec.item.startsWith('addon_ai_pro') ? 'pro' : 'starter'
					const existingAi = await getBillingAiRow(tx, args.workspaceId)
					const { periodStartIso, periodEndIso } = computePassRenewalPeriod(
						nowIso,
						existingAi?.tier === aiTier ? existingAi.currentPeriodEnd : null,
						spec.interval
					)
					const updatedAi = await upsertBillingAiFromSettlement(tx, {
						workspaceId: args.workspaceId,
						tier: aiTier,
						status: 'active',
						provider: 'flutterwave',
						providerSubscriptionId: locked.txRef,
						billingInterval: spec.interval,
						currency: locked.expectedCurrency,
						monthlyIncludedCredits: spec.allowance,
						currentPeriodStart: periodStartIso,
						currentPeriodEnd: periodEndIso,
						gracePeriodEndsAt: null,
						cancelAtPeriodEnd: false
					})
					await insertBillingAudit(tx, {
						workspaceId: args.workspaceId,
						actorType: args.actorUserId ? 'user' : 'system',
						actorId: args.actorUserId,
						action: 'billing.ai_addon.flutterwave_settled',
						targetId: updatedAi.id,
						metadata: { txRef: locked.txRef, providerTxId, aiTier, interval: spec.interval }
					})
					await emitBillingOutbox(tx, {
						workspaceId: args.workspaceId,
						aggregateId: updatedAi.id,
						eventType: BILLING_EVENTS.AiAddonUpdated,
						payload: { workspaceId: args.workspaceId, provider: 'flutterwave', aiTier }
					})
				} else if (spec.item === 'topup_ai_credits') {
					const updatedAi = await creditBillingAiTopup(tx, {
						workspaceId: args.workspaceId,
						credits: spec.allowance,
						provider: 'flutterwave',
						currency: locked.expectedCurrency
					})
					await insertBillingAudit(tx, {
						workspaceId: args.workspaceId,
						actorType: args.actorUserId ? 'user' : 'system',
						actorId: args.actorUserId,
						action: 'billing.ai_topup.flutterwave_settled',
						targetId: updatedAi.id,
						metadata: { txRef: locked.txRef, providerTxId, creditsCredited: spec.allowance }
					})
					await emitBillingOutbox(tx, {
						workspaceId: args.workspaceId,
						aggregateId: updatedAi.id,
						eventType: BILLING_EVENTS.AiTopupCredited,
						payload: {
							workspaceId: args.workspaceId,
							provider: 'flutterwave',
							creditsCredited: spec.allowance
						}
					})
				}

				await insertPaymentAudit(tx, {
					workspaceId: args.workspaceId,
					intentId: args.intentId,
					eventKind: args.source === 'cli_reconcile' ? 'manual_reconcile' : 'settled',
					providerStatus: 'successful',
					redactedPayload: {
						txRef: locked.txRef,
						providerTxId,
						item: spec.item,
						source: args.source
					}
				})
				await emitBillingOutbox(tx, {
					workspaceId: args.workspaceId,
					aggregateId: settledIntent.id,
					eventType: BILLING_EVENTS.FlutterwaveIntentSettled,
					payload: {
						workspaceId: args.workspaceId,
						intentId: settledIntent.id,
						txRef: locked.txRef,
						item: spec.item
					}
				})

				return { intent: stripIntentToDto(settledIntent), settledNow: true }
			}
		)
	} catch (err) {
		if (err instanceof HttpError && err.code === 'payment_replay_detected') {
			await withWorkspace(sql, { workspaceId: args.workspaceId }, async (tx) => {
				await recordVerifyAttemptRow(tx, {
					workspaceId: args.workspaceId,
					intentId: args.intentId,
					nextVerifyAtIso: null,
					status: 'failed',
					failureReason: 'Replay detected: Flutterwave transaction ID already settled'
				})
				await insertPaymentAudit(tx, {
					workspaceId: args.workspaceId,
					intentId: args.intentId,
					eventKind: 'rejected_invariant',
					providerStatus: 'replay_detected',
					redactedPayload: { source: args.source, providerTxId }
				})
			}).catch(() => {})
		}
		throw err
	}
}
