import { createHmac, timingSafeEqual } from 'node:crypto'
import type { CheckoutSessionDto } from '@huriro/contracts'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { HttpError } from '../../api/error'

export interface PolarCheckoutArgs {
	readonly workspaceId: string
	readonly productId: string
	readonly successUrl: string
	readonly customerId?: string | null | undefined
	readonly billingEmail?: string | null | undefined
	readonly usdCents: number
	readonly plan?: 'pro' | 'business' | undefined
	readonly item?: string | undefined
}

export interface PolarPortalArgs {
	readonly workspaceId: string
	readonly customerId?: string | null | undefined
	readonly returnUrl: string
}

export interface PolarBillingProvider {
	createCheckoutSession(args: PolarCheckoutArgs): Promise<CheckoutSessionDto>
	createPortalSession(args: PolarPortalArgs): Promise<{ url: string }>
	verifyWebhookSignature(rawBody: string, headers: Headers): boolean
}

export interface PolarProviderOptions {
	readonly apiUrl?: string | undefined
	readonly accessToken?: string | undefined
	readonly webhookSecret?: string | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

function constantTimeEqualsBuf(a: Buffer, b: Buffer): boolean {
	return a.length > 0 && a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Verifies Polar webhooks implementing the Standard Webhooks HMAC-SHA256
 * specification (`webhook-id`, `webhook-timestamp`, `webhook-signature`).
 */
export function verifyPolarStandardWebhook(
	secret: string,
	rawBody: string,
	headers: Headers,
	maxSkewSec = 300,
	nowSec = Math.floor(Date.now() / 1000)
): boolean {
	if (!secret) return false
	const webhookId = headers.get('webhook-id')?.trim() ?? ''
	const webhookTsRaw = headers.get('webhook-timestamp')?.trim() ?? ''
	const webhookSigRaw = headers.get('webhook-signature')?.trim() ?? ''
	if (!webhookId || !webhookTsRaw || !webhookSigRaw) return false

	const ts = Number.parseInt(webhookTsRaw, 10)
	if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > maxSkewSec) return false

	const signedContent = `${webhookId}.${webhookTsRaw}.${rawBody}`
	const secretCandidates: Buffer[] = [Buffer.from(secret, 'utf8')]
	if (secret.startsWith('whsec_') || secret.startsWith('polar_whs_')) {
		const rawKey = secret.startsWith('whsec_')
			? secret.slice('whsec_'.length)
			: secret.slice('polar_whs_'.length)
		const decoded = Buffer.from(rawKey, 'base64')
		if (decoded.length > 0) secretCandidates.push(decoded)
	}

	const sigEntries = webhookSigRaw
		.split(/\s+/)
		.map((entry) => entry.trim())
		.filter((entry) => entry.startsWith('v1,'))
		.map((entry) => entry.slice(3))
	if (sigEntries.length === 0) return false

	for (const keyBuf of secretCandidates) {
		const expected = createHmac('sha256', keyBuf).update(signedContent, 'utf8').digest()
		for (const b64Sig of sigEntries) {
			const provided = Buffer.from(b64Sig, 'base64')
			if (constantTimeEqualsBuf(expected, provided)) return true
		}
	}
	return false
}

export function createPolarBillingProvider(opts: PolarProviderOptions): PolarBillingProvider {
	const apiUrl = (opts.apiUrl ?? 'https://api.polar.sh').replace(/\/$/, '')

	return {
		async createCheckoutSession(args) {
			if (!opts.accessToken) {
				throw new HttpError(503, 'not_implemented', 'Polar billing access token is not configured')
			}
			const payload: Record<string, unknown> = {
				products: [args.productId],
				external_customer_id: args.workspaceId,
				success_url: args.successUrl,
				metadata: {
					workspace_id: args.workspaceId,
					plan: args.plan ?? (args.item?.startsWith('business_') ? 'business' : 'pro'),
					item: args.item ?? 'pro_monthly'
				}
			}
			if (args.customerId) {
				payload['customer_id'] = args.customerId
			} else if (args.billingEmail) {
				payload['customer_email'] = args.billingEmail
			}

			const res = await safeEgressFetch(`${apiUrl}/v1/checkouts/`, {
				method: 'POST',
				headers: {
					authorization: `Bearer ${opts.accessToken}`,
					'content-type': 'application/json'
				},
				body: JSON.stringify(payload),
				timeoutMs: 8_000,
				maxBytes: 131_072,
				...(opts.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
				...(opts.resolver ? { resolver: opts.resolver } : {})
			})
			const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
				id?: string
				url?: string
			}
			if (res.status < 200 || res.status >= 300 || !body.id || !body.url) {
				throw new HttpError(502, 'internal', 'Failed to create Polar checkout session')
			}
			return {
				provider: 'polar',
				sessionId: body.id,
				url: body.url,
				currency: 'USD',
				amount: Number((args.usdCents / 100).toFixed(2)),
				exchangeRateUsdToRwf: null,
				exchangeRate: null,
				paymentMethod: 'card',
				invoiceNumber: null,
				mobileMoneyPromptSent: false,
				instructions: 'Complete card or international payment on Polar hosted checkout.'
			}
		},

		async createPortalSession(args) {
			if (!opts.accessToken) {
				throw new HttpError(503, 'not_implemented', 'Polar billing access token is not configured')
			}
			const payload = args.customerId
				? { customer_id: args.customerId, return_url: args.returnUrl }
				: { external_customer_id: args.workspaceId, return_url: args.returnUrl }

			const res = await safeEgressFetch(`${apiUrl}/v1/customer-sessions/`, {
				method: 'POST',
				headers: {
					authorization: `Bearer ${opts.accessToken}`,
					'content-type': 'application/json'
				},
				body: JSON.stringify(payload),
				timeoutMs: 8_000,
				maxBytes: 65_536,
				...(opts.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
				...(opts.resolver ? { resolver: opts.resolver } : {})
			})
			const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
				customer_portal_url?: string
			}
			if (res.status < 200 || res.status >= 300 || !body.customer_portal_url) {
				throw new HttpError(502, 'internal', 'Failed to create Polar customer portal session')
			}
			return { url: body.customer_portal_url }
		},

		verifyWebhookSignature(rawBody, headers) {
			if (!opts.webhookSecret) return false
			return verifyPolarStandardWebhook(opts.webhookSecret, rawBody, headers)
		}
	}
}
