import type {
	BillingCheckoutItem,
	BillingLocalQuoteDto,
	BillingPaymentMethod,
	CheckoutSessionDto,
	FlutterwaveCountryDto,
	FlutterwavePaymentIntentDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, Smartphone } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { TaskApiBridge } from '@/lib/api-bridge'
import { SettingsNotice } from '../settings-primitives'

export interface MomoCheckoutDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly api: TaskApiBridge
	readonly item: BillingCheckoutItem
	readonly billingEmail: string
	readonly countries: readonly FlutterwaveCountryDto[]
	readonly initialPendingIntents?: readonly FlutterwavePaymentIntentDto[] | undefined
	readonly onSettled: () => void
}

const POLL_INTERVAL_MS = 4000
const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'expired', 'canceled'])

/**
 * Flutterwave zero-webhook African Mobile Money checkout dialog.
 * Supports country-specific local currency FX quotes, network selection, phone entry,
 * hosted-checkout fallback, and live pull-verification polling (`POST .../verify`).
 */
export function MomoCheckoutDialog({
	open,
	onOpenChange,
	api,
	item,
	billingEmail,
	countries,
	initialPendingIntents,
	onSettled
}: MomoCheckoutDialogProps) {
	const [countryCode, setCountryCode] = useState(() => countries[0]?.countryCode ?? 'RW')
	const selectedCountry = useMemo(
		() => countries.find((c) => c.countryCode === countryCode) ?? countries[0] ?? null,
		[countries, countryCode]
	)
	const [networkCode, setNetworkCode] = useState('')
	const [phoneNumber, setPhoneNumber] = useState('')
	const [quote, setQuote] = useState<BillingLocalQuoteDto | null>(null)
	const [quoteLoading, setQuoteLoading] = useState(false)
	const [submitting, setSubmitting] = useState(false)
	const [verifying, setVerifying] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [checkout, setCheckout] = useState<CheckoutSessionDto | null>(null)
	const [intent, setIntent] = useState<FlutterwavePaymentIntentDto | null>(null)

	// Sync default network whenever country changes
	useEffect(() => {
		if (!selectedCountry) return
		const firstNet = selectedCountry.networks[0]
		setNetworkCode(firstNet?.code ?? '')
	}, [selectedCountry])

	// Restore open intent if returning while awaiting confirmation
	useEffect(() => {
		if (!open) return
		const matchingPending = initialPendingIntents?.find((i) => !TERMINAL_STATUSES.has(i.status))
		if (matchingPending && !intent) {
			setIntent(matchingPending)
		}
	}, [initialPendingIntents, intent, open])

	// Fetch live local currency quote on open/country/item change
	useEffect(() => {
		if (!open || !api.getBillingQuote || !countryCode) return
		let cancelled = false
		setQuoteLoading(true)
		void api
			.getBillingQuote(item, countryCode)
			.then((q) => {
				if (!cancelled) setQuote(q)
			})
			.catch(() => {
				// Quote remains null if temporary network error
			})
			.finally(() => {
				if (!cancelled) setQuoteLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [api, countryCode, item, open])

	const runVerifyOnce = useCallback(
		async (intentId: string) => {
			if (!api.verifyFlutterwaveIntent) return
			setVerifying(true)
			try {
				const res = await api.verifyFlutterwaveIntent(intentId)
				setIntent(res.intent)
				if (res.settledNow || res.intent.status === 'succeeded') {
					onSettled()
				}
			} catch (err) {
				setError(err instanceof Error ? err.message : 'Verification check failed')
			} finally {
				setVerifying(false)
			}
		},
		[api, onSettled]
	)

	// Pull-verification timer: polls every 4s until terminal state or timeout
	useEffect(() => {
		if (!open || !intent || TERMINAL_STATUSES.has(intent.status)) return
		const startedAt = Date.now()
		const timer = setInterval(() => {
			if (Date.now() - startedAt > 15 * 60_000) {
				clearInterval(timer)
				return
			}
			void runVerifyOnce(intent.id)
		}, POLL_INTERVAL_MS)
		return () => clearInterval(timer)
	}, [intent, open, runVerifyOnce])

	async function handleInitiate(ev: React.FormEvent) {
		ev.preventDefault()
		if (submitting || !selectedCountry) return
		setSubmitting(true)
		setError(null)
		try {
			const selectedNetwork = selectedCountry.networks.find((n) => n.code === networkCode)
			const paymentMethod: BillingPaymentMethod =
				selectedCountry.checkoutMode === 'hosted_checkout'
					? 'flutterwave_hosted'
					: (selectedNetwork?.paymentMethod ?? 'flutterwave_hosted')

			const res = await api.createBillingCheckout({
				item,
				provider: 'flutterwave',
				countryCode: selectedCountry.countryCode,
				...(selectedNetwork ? { network: selectedNetwork.code } : {}),
				paymentMethod,
				...(phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
				...(billingEmail.trim() ? { billingEmail: billingEmail.trim() } : {}),
				successUrl: `${window.location.origin}/settings?billing=success`,
				cancelUrl: `${window.location.origin}/settings?billing=cancel`
			})
			setCheckout(res)
			if (res.intentId) {
				if (api.getFlutterwaveIntent) {
					const fresh = await api.getFlutterwaveIntent(res.intentId).catch(() => null)
					if (fresh) {
						setIntent(fresh)
					} else {
						void runVerifyOnce(res.intentId)
					}
				} else {
					void runVerifyOnce(res.intentId)
				}
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to initiate Mobile Money payment')
		} finally {
			setSubmitting(false)
		}
	}

	const isDirectCharge = selectedCountry?.checkoutMode === 'direct_charge'
	const isTerminal = intent ? TERMINAL_STATUSES.has(intent.status) : false

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-base">
						<Smartphone className="size-4 text-primary" aria-hidden />
						<span>{t('settings.billing.provider-flutterwave')}</span>
					</DialogTitle>
					<DialogDescription>
						Select your country and Mobile Money network. Payments settle automatically once verified via
						Flutterwave.
					</DialogDescription>
				</DialogHeader>

				{intent ? (
					<div className="space-y-3">
						<div className="rounded-lg border border-border bg-surface-2/40 p-3 text-xs space-y-1.5">
							<div className="flex items-center justify-between gap-2">
								<span className="font-mono text-[11px] text-muted-foreground">{intent.txRef}</span>
								<Badge
									tone={
										intent.status === 'succeeded'
											? 'success'
											: intent.status === 'failed' || intent.status === 'expired'
												? 'danger'
												: 'default'
									}
								>
									{intent.status}
								</Badge>
							</div>
							<p className="font-semibold text-foreground tnum">
								{intent.expectedAmount.toLocaleString('en-US')} {intent.expectedCurrency}
							</p>
							{(intent.authInstructions ?? checkout?.instructions) ? (
								<p className="text-muted-foreground">{intent.authInstructions ?? checkout?.instructions}</p>
							) : null}
							{(intent.authRedirectUrl ?? checkout?.url) ? (
								<a
									href={intent.authRedirectUrl ?? checkout?.url ?? '#'}
									target="_blank"
									rel="noopener noreferrer"
									className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
								>
									<span>Open Flutterwave authorization page</span>
									<ExternalLink className="size-3" aria-hidden />
								</a>
							) : null}
						</div>

						{intent.status === 'succeeded' ? (
							<SettingsNotice tone="success" title="Payment verified & activated">
								<div className="flex items-center gap-2">
									<CheckCircle2 className="size-4" aria-hidden />
									<span>Your workspace entitlement has been updated.</span>
								</div>
							</SettingsNotice>
						) : !isTerminal ? (
							<div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
								<span className="inline-flex items-center gap-1.5">
									<Loader2 className="size-3.5 animate-spin" aria-hidden />
									Waiting for Mobile Money approval on your phone…
								</span>
								<Button
									type="button"
									size="sm"
									tone="outline"
									disabled={verifying}
									onClick={() => void runVerifyOnce(intent.id)}
								>
									<RefreshCw className="mr-1 size-3" aria-hidden />
									Verify now
								</Button>
							</div>
						) : (
							<SettingsNotice tone="danger">
								{intent.failureReason ?? 'Payment did not complete. Please start a new attempt.'}
							</SettingsNotice>
						)}

						<DialogFooter>
							{isTerminal && intent.status !== 'succeeded' ? (
								<Button
									type="button"
									size="sm"
									tone="outline"
									onClick={() => {
										setIntent(null)
										setCheckout(null)
										setError(null)
									}}
								>
									Try again
								</Button>
							) : null}
							<Button type="button" size="sm" onClick={() => onOpenChange(false)}>
								Close
							</Button>
						</DialogFooter>
					</div>
				) : (
					<form onSubmit={(e) => void handleInitiate(e)} className="space-y-3">
						<div className="space-y-1.5">
							<label htmlFor="flw-country" className="text-xs font-medium text-foreground">
								{t('settings.billing.momo-country')}
							</label>
							<Select value={countryCode} onValueChange={setCountryCode}>
								<SelectTrigger id="flw-country">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{countries.map((c) => (
										<SelectItem key={c.countryCode} value={c.countryCode}>
											{c.countryName} ({c.currency})
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						{selectedCountry && selectedCountry.networks.length > 0 ? (
							<div className="space-y-1.5">
								<label htmlFor="flw-network" className="text-xs font-medium text-foreground">
									{t('settings.billing.momo-method')}
								</label>
								<Select value={networkCode} onValueChange={setNetworkCode}>
									<SelectTrigger id="flw-network">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{selectedCountry.networks.map((n) => (
											<SelectItem key={n.code} value={n.code}>
												{n.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						) : null}

						{isDirectCharge ? (
							<div className="space-y-1.5">
								<label htmlFor="flw-phone" className="text-xs font-medium text-foreground">
									{t('settings.billing.momo-phone')} ({selectedCountry?.dialCode})
								</label>
								<Input
									id="flw-phone"
									type="tel"
									value={phoneNumber}
									onChange={(e) => setPhoneNumber(e.target.value)}
									placeholder={`${selectedCountry?.dialCode ?? '+250'}788123456`}
									required
								/>
							</div>
						) : null}

						{quote ? (
							<div className="rounded-lg border border-border bg-surface-2/40 p-3 text-xs tnum">
								<p className="font-semibold text-foreground">
									Total: {quote.localAmount.toLocaleString('en-US')} {quote.currency}
								</p>
								<p className="mt-0.5 text-[11px] text-muted-foreground">
									Rate: 1 USD = {quote.exchangeRate.toFixed(2)} {quote.currency} ({quote.exchangeRateSource})
								</p>
							</div>
						) : quoteLoading ? (
							<p className="text-xs text-muted-foreground">Fetching live local currency quote…</p>
						) : null}

						{error ? <SettingsNotice tone="danger">{error}</SettingsNotice> : null}

						<DialogFooter>
							<Button type="button" size="sm" tone="outline" onClick={() => onOpenChange(false)}>
								{t('common.cancel')}
							</Button>
							<Button type="submit" size="sm" loading={submitting} disabled={submitting}>
								{quote
									? t('settings.billing.pay-momo', {
											amount: quote.localAmount.toLocaleString('en-US'),
											currency: quote.currency
										})
									: 'Pay via Mobile Money'}
							</Button>
						</DialogFooter>
					</form>
				)}
			</DialogContent>
		</Dialog>
	)
}
