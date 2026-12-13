import type { Sql } from '@huriro/db'
import { Elysia } from 'elysia'
import type { Auth } from '../identity'
import { workspaceDerive } from '../tenancy'
import { BillingIntentParams, BillingQuoteQuery, CreateBillingPortalBody, CreateCheckoutBody } from './schema'
import {
	type BillingModuleConfig,
	captureDailyBillingUsageOnce,
	createBillingCheckout,
	createBillingPortal,
	getFlutterwaveIntentStatus,
	getLocalCurrencyQuote,
	getWorkspaceBillingSummary,
	ingestPolarWebhook,
	reconcileFlutterwaveIntentsOnce,
	reconcileFlutterwaveTxRefManual,
	replayPolarWebhookEvent,
	runMomoPassLifecycleOnce,
	verifyFlutterwaveIntentForActor
} from './service'

export { assertEntitlement, getWorkspaceEntitlements } from '../../api/entitlements'
export { MultiCurrencyFxConverter, UsdToRwfConverter } from './fx'
export { createPolarBillingProvider, type PolarBillingProvider } from './provider'
export {
	type BillingModuleConfig,
	captureDailyBillingUsageOnce,
	reconcileFlutterwaveIntentsOnce,
	reconcileFlutterwaveTxRefManual,
	replayPolarWebhookEvent,
	runMomoPassLifecycleOnce
}

export function billingWebhookPublicModule(sql: Sql, cfg: BillingModuleConfig) {
	return new Elysia({ name: 'huriro.billingWebhook' }).post(
		'/billing/webhooks/polar',
		{ parse: 'text' },
		async ({ body, request, set }) => {
			const rawBody = typeof body === 'string' ? body : await request.text()
			const res = await ingestPolarWebhook(sql, { rawBody, headers: request.headers, cfg })
			set.status = 200
			return res
		}
	)
}

export function billingModule(sql: Sql, auth: Auth | null, cfg: BillingModuleConfig) {
	return new Elysia({ name: 'huriro.billing' })
		.derive(workspaceDerive(sql, auth))
		.get('/billing/subscription', ({ inWorkspace }) =>
			inWorkspace((tx, actor) => getWorkspaceBillingSummary(tx, actor, cfg))
		)
		.get('/billing/quote', { query: BillingQuoteQuery }, ({ query, inWorkspace }) =>
			inWorkspace((_tx, actor) =>
				getLocalCurrencyQuote(actor, { item: query.item, countryCode: query.country ?? 'RW' }, cfg)
			)
		)
		.post('/billing/checkout', { body: CreateCheckoutBody }, async ({ body, request, inWorkspace, set }) => {
			const actor = await inWorkspace(async (_tx, resolved) => resolved)
			const res = await createBillingCheckout(sql, actor, body, cfg, {
				idempotencyKey: request.headers.get('idempotency-key'),
				clientName: request.headers.get('x-huriro-client'),
				platform: request.headers.get('x-huriro-platform')
			})
			set.status = res.status
			return res.body
		})
		.get('/billing/flutterwave/intents/:id', { params: BillingIntentParams }, ({ params, inWorkspace }) =>
			inWorkspace((tx, actor) => getFlutterwaveIntentStatus(tx, actor, params.id, cfg))
		)
		.post(
			'/billing/flutterwave/intents/:id/verify',
			{ params: BillingIntentParams },
			async ({ params, request, inWorkspace }) => {
				const actor = await inWorkspace(async (_tx, resolved) => resolved)
				return verifyFlutterwaveIntentForActor(sql, actor, params.id, cfg, {
					clientName: request.headers.get('x-huriro-client'),
					platform: request.headers.get('x-huriro-platform')
				})
			}
		)
		.post('/billing/portal', { body: CreateBillingPortalBody }, async ({ body, request, inWorkspace }) => {
			const actor = await inWorkspace(async (_tx, resolved) => resolved)
			return createBillingPortal(sql, actor, body, cfg, {
				clientName: request.headers.get('x-huriro-client'),
				platform: request.headers.get('x-huriro-platform')
			})
		})
}
