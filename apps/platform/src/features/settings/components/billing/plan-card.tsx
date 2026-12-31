import type { BillingCheckoutItem, BillingInterval, BillingSummaryResponse } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Check, CreditCard, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SettingsCard, SettingsCardBody, SettingsCardHeader } from '../settings-primitives'

export interface PlanCardProps {
	readonly summary: BillingSummaryResponse
	readonly interval: BillingInterval
	readonly onIntervalChange: (interval: BillingInterval) => void
	readonly billingEmail: string
	readonly onBillingEmailChange: (email: string) => void
	readonly busy: boolean
	readonly onPolarCheckout: (item: BillingCheckoutItem) => void
	readonly onOpenMomoDialog: (item: BillingCheckoutItem) => void
	readonly onOpenPortal: () => void
}

type PaidCheckoutTier = 'pro' | 'business'

function formatBytesGiB(bytes: number): string {
	if (bytes >= 1_073_741_824) {
		return `${(bytes / 1_073_741_824).toFixed(2)} GB`
	}
	return `${Math.max(0, Math.round(bytes / 1_048_576))} MB`
}

/**
 * Displays Free / Pro ($15/mo, 25 seats) / Business ($50/mo, unlimited seats) quotas,
 * annual/monthly savings toggle, Polar Card checkout, Customer Portal link,
 * and Flutterwave Mobile Money launch action.
 */
export function PlanCard({
	summary,
	interval,
	onIntervalChange,
	billingEmail,
	onBillingEmailChange,
	busy,
	onPolarCheckout,
	onOpenMomoDialog,
	onOpenPortal
}: PlanCardProps) {
	const { subscription: sub, entitlements: ent, usage, quote, providers } = summary
	const isExempt = Boolean(ent.limitsExempt)
	const seatLimit = ent.seatLimit
	const isUnlimitedSeats = isExempt || seatLimit === null
	const occupiedSeats = usage.occupiedSeats ?? usage.activeSeats
	const seatRatio =
		!isUnlimitedSeats && seatLimit > 0 ? Math.min(100, Math.round((occupiedSeats / seatLimit) * 100)) : 0
	const storageLimit = ent.storageLimitBytes
	const isUnlimitedStorage = isExempt || storageLimit === null
	const storageRatio =
		!isUnlimitedStorage && storageLimit > 0
			? Math.min(100, Math.round((usage.storageBytes / storageLimit) * 100))
			: 0

	const [selectedTier, setSelectedTier] = useState<PaidCheckoutTier>(() =>
		sub.plan === 'business' || sub.plan === 'enterprise' || occupiedSeats > 25 ? 'business' : 'pro'
	)

	const proMonthlyUsd = quote.usdAmount
	const proAnnualUsd = quote.annualUsdCents / 100
	const businessMonthlyUsd = quote.businessUsdAmount ?? 50
	const businessAnnualUsd = (quote.businessAnnualUsdCents ?? 50_000) / 100

	const selectedItem: BillingCheckoutItem =
		selectedTier === 'business'
			? interval === 'annual'
				? 'business_annual'
				: 'business_monthly'
			: interval === 'annual'
				? 'pro_annual'
				: 'pro_monthly'

	const selectedPriceLabel =
		selectedTier === 'business'
			? interval === 'annual'
				? `$${businessAnnualUsd}/yr`
				: `$${businessMonthlyUsd}/mo`
			: interval === 'annual'
				? `$${proAnnualUsd}/yr`
				: `$${proMonthlyUsd}/mo`

	const currentPriceDisplay =
		sub.plan === 'business'
			? interval === 'annual'
				? `$${businessAnnualUsd.toFixed(2)} USD / yr`
				: `$${businessMonthlyUsd.toFixed(2)} USD / mo`
			: interval === 'annual'
				? `$${proAnnualUsd.toFixed(2)} USD / yr`
				: `$${proMonthlyUsd.toFixed(2)} USD / mo`

	const isProDowngradeBlocked =
		selectedTier === 'pro' &&
		sub.status === 'active' &&
		(sub.plan === 'business' || sub.plan === 'enterprise') &&
		occupiedSeats > 25

	return (
		<SettingsCard labelledBy="settings-billing-heading">
			<SettingsCardHeader
				headingId="settings-billing-heading"
				icon={<CreditCard className="size-4" />}
				title={t('settings.billing.title')}
				description={t('settings.billing.desc')}
				action={
					<div className="flex items-center gap-1.5">
						{isExempt ? (
							<Badge tone="success">Unlimited</Badge>
						) : (
							<>
								<Badge tone="default">{sub.plan.toUpperCase()}</Badge>
								<Badge tone={sub.status === 'active' ? 'success' : 'danger'}>{sub.status}</Badge>
							</>
						)}
					</div>
				}
			/>
			<SettingsCardBody className="space-y-4">
				<div className="grid gap-3 sm:grid-cols-3">
					<div className="rounded-lg border border-border bg-surface-2/40 p-3.5">
						<p className="text-[11px] font-medium text-muted-foreground">
							{isExempt ? 'Plan tier' : t('settings.billing.price-usd')}
						</p>
						<p className="mt-1 text-base font-semibold text-foreground tnum">
							{isExempt ? 'Unlimited Plan' : currentPriceDisplay}
						</p>
						<p className="mt-0.5 text-[11px] text-muted-foreground">
							{isExempt
								? 'All features & quotas unlocked'
								: 'Free tier: 3 seats (incl. owner) · 1 GB · 10 MB/file'}
						</p>
					</div>

					<div className="rounded-lg border border-border bg-surface-2/40 p-3.5">
						<p className="text-[11px] font-medium text-muted-foreground">{t('settings.billing.seats')}</p>
						<p className="mt-1 text-base font-semibold text-foreground tnum">
							{occupiedSeats} / {isUnlimitedSeats ? 'Unlimited' : seatLimit}
							{usage.pendingInvites > 0 ? ` (${usage.pendingInvites} invited)` : ''}
						</p>
						{!isUnlimitedSeats ? (
							<div
								role="progressbar"
								aria-label={t('settings.billing.seats')}
								aria-valuenow={occupiedSeats}
								aria-valuemin={0}
								aria-valuemax={seatLimit}
								className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
							>
								<div className="h-full rounded-full bg-primary" style={{ width: `${seatRatio}%` }} />
							</div>
						) : null}
						<p className="mt-1 text-[11px] text-muted-foreground">
							Guests don&apos;t count toward seat limits
						</p>
					</div>

					<div className="rounded-lg border border-border bg-surface-2/40 p-3.5">
						<p className="text-[11px] font-medium text-muted-foreground">{t('settings.billing.storage')}</p>
						<p className="mt-1 text-base font-semibold text-foreground tnum">
							{formatBytesGiB(usage.storageBytes)} /{' '}
							{isUnlimitedStorage ? 'Unlimited' : formatBytesGiB(storageLimit)}
						</p>
						{!isUnlimitedStorage ? (
							<div
								role="progressbar"
								aria-label={t('settings.billing.storage')}
								aria-valuenow={storageRatio}
								aria-valuemin={0}
								aria-valuemax={100}
								className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
							>
								<div className="h-full rounded-full bg-primary" style={{ width: `${storageRatio}%` }} />
							</div>
						) : null}
					</div>
				</div>

				{!isExempt ? (
					<>
						<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/80 bg-surface-2/30 p-3">
							<div className="flex flex-wrap items-center gap-2">
								<span className="text-xs font-medium text-foreground">Billing cadence:</span>
								<Button
									type="button"
									size="sm"
									tone={interval === 'monthly' ? 'default' : 'outline'}
									aria-pressed={interval === 'monthly'}
									onClick={() => onIntervalChange('monthly')}
								>
									Monthly
								</Button>
								<Button
									type="button"
									size="sm"
									tone={interval === 'annual' ? 'default' : 'outline'}
									aria-pressed={interval === 'annual'}
									onClick={() => onIntervalChange('annual')}
								>
									Annual (2 months free)
								</Button>
							</div>
							<span className="text-[11px] text-muted-foreground">
								Guests are free on every workspace plan.
							</span>
						</div>

						<fieldset className="grid gap-3 sm:grid-cols-2" aria-label="Select paid plan">
							<button
								type="button"
								aria-pressed={selectedTier === 'pro'}
								onClick={() => setSelectedTier('pro')}
								className={`rounded-lg border p-3.5 text-left transition-colors ${
									selectedTier === 'pro'
										? 'border-primary bg-primary/5 ring-1 ring-primary/30'
										: 'border-border bg-surface-2/30 hover:bg-surface-2/60'
								}`}
							>
								<div className="flex items-center justify-between gap-2">
									<span className="text-sm font-semibold text-foreground">Pro</span>
									{sub.plan === 'pro' ? <Badge tone="success">Current</Badge> : null}
								</div>
								<p className="mt-1 text-lg font-semibold text-foreground tnum">
									{interval === 'annual' ? `$${proAnnualUsd}/yr` : `$${proMonthlyUsd}/mo`}
								</p>
								<ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										Up to 25 team seats (guests free)
									</li>
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										100 GB storage · 25 MB files
									</li>
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										3,000 audio-only calling mins/mo included free
									</li>
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										10k automation runs/mo · 25 webhooks · 365d audit
									</li>
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										All features unlocked
									</li>
								</ul>
							</button>

							<button
								type="button"
								aria-pressed={selectedTier === 'business'}
								onClick={() => setSelectedTier('business')}
								className={`rounded-lg border p-3.5 text-left transition-colors ${
									selectedTier === 'business'
										? 'border-primary bg-primary/5 ring-1 ring-primary/30'
										: 'border-border bg-surface-2/30 hover:bg-surface-2/60'
								}`}
							>
								<div className="flex items-center justify-between gap-2">
									<span className="text-sm font-semibold text-foreground">Business</span>
									{sub.plan === 'business' ? (
										<Badge tone="success">Current</Badge>
									) : (
										<Badge tone="default">Unlimited seats</Badge>
									)}
								</div>
								<p className="mt-1 text-lg font-semibold text-foreground tnum">
									{interval === 'annual' ? `$${businessAnnualUsd}/yr` : `$${businessMonthlyUsd}/mo`}
								</p>
								<ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										Unlimited team seats &amp; guests
									</li>
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										500 GB storage · 25 MB files
									</li>
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										10,000 audio + 2,500 video calling mins/mo included free
									</li>
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										50k automation runs/mo · 100 webhooks · Unlimited audit
									</li>
									<li className="flex items-center gap-1.5">
										<Check className="size-3 text-primary" aria-hidden />
										All features unlocked
									</li>
								</ul>
							</button>
						</fieldset>

						{isProDowngradeBlocked ? (
							<p role="alert" className="text-xs font-medium text-destructive">
								Reduce active members to 25 or fewer before switching to Pro.
							</p>
						) : null}

						<div className="space-y-1.5">
							<label htmlFor="billing-receipt-email" className="text-xs font-medium text-foreground">
								{t('settings.billing.receipt-email')}
							</label>
							<Input
								id="billing-receipt-email"
								type="email"
								value={billingEmail}
								onChange={(e) => onBillingEmailChange(e.target.value)}
								placeholder="billing@company.com"
							/>
						</div>
					</>
				) : null}

				<div className="flex flex-wrap gap-2">
					{!isExempt && providers.polar ? (
						<Button
							type="button"
							size="sm"
							disabled={busy || isProDowngradeBlocked}
							loading={busy}
							onClick={() => onPolarCheckout(selectedItem)}
						>
							<CreditCard className="mr-1.5 size-3.5" aria-hidden />
							Pay Card via Polar ({selectedTier === 'business' ? 'Business' : 'Pro'} · {selectedPriceLabel})
						</Button>
					) : null}

					{!isExempt && providers.flutterwave ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							disabled={busy || isProDowngradeBlocked}
							onClick={() => onOpenMomoDialog(selectedItem)}
						>
							<Smartphone className="mr-1.5 size-3.5" aria-hidden />
							Africa Mobile Money (Flutterwave)
						</Button>
					) : null}

					{sub.provider === 'polar' && sub.providerCustomerId ? (
						<Button type="button" size="sm" tone="outline" disabled={busy} onClick={onOpenPortal}>
							{t('settings.billing.manage-portal')}
						</Button>
					) : null}
				</div>
			</SettingsCardBody>
		</SettingsCard>
	)
}
