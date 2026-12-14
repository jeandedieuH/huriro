import type { BillingCheckoutItem, BillingInterval, BillingSummaryResponse } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { CreditCard, Smartphone } from 'lucide-react'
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

function formatBytesGiB(bytes: number): string {
	if (bytes >= 1_073_741_824) {
		return `${(bytes / 1_073_741_824).toFixed(2)} GB`
	}
	return `${Math.max(0, Math.round(bytes / 1_048_576))} MB`
}

/**
 * Displays Free vs Pro tier quotas, annual/monthly savings toggle, Polar Card checkout,
 * Customer Portal link, and Flutterwave Mobile Money launch action.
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
	const seatLimit = ent.seatLimit ?? sub.seatLimit
	const occupiedSeats = usage.occupiedSeats ?? usage.activeSeats
	const seatRatio =
		!isExempt && seatLimit > 0 ? Math.min(100, Math.round((occupiedSeats / seatLimit) * 100)) : 0
	const storageLimit = ent.storageLimitBytes ?? sub.storageLimitBytes
	const storageRatio =
		!isExempt && storageLimit && storageLimit > 0
			? Math.min(100, Math.round((usage.storageBytes / storageLimit) * 100))
			: 0

	const proItem: BillingCheckoutItem = interval === 'annual' ? 'pro_annual' : 'pro_monthly'
	const proPriceDisplay =
		interval === 'annual'
			? `$${(quote.annualUsdCents / 100).toFixed(2)} USD / yr`
			: `$${quote.usdAmount.toFixed(2)} USD / mo`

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
							{isExempt ? 'Unlimited Plan' : proPriceDisplay}
						</p>
						<p className="mt-0.5 text-[11px] text-muted-foreground">
							{isExempt ? 'All features & quotas unlocked' : 'Free tier: 5 seats · 1 GB · 10 MB/file'}
						</p>
					</div>

					<div className="rounded-lg border border-border bg-surface-2/40 p-3.5">
						<p className="text-[11px] font-medium text-muted-foreground">{t('settings.billing.seats')}</p>
						<p className="mt-1 text-base font-semibold text-foreground tnum">
							{occupiedSeats} / {isExempt ? 'Unlimited' : seatLimit}
							{usage.pendingInvites > 0 ? ` (${usage.pendingInvites} invited)` : ''}
						</p>
						{!isExempt ? (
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
					</div>

					<div className="rounded-lg border border-border bg-surface-2/40 p-3.5">
						<p className="text-[11px] font-medium text-muted-foreground">{t('settings.billing.storage')}</p>
						<p className="mt-1 text-base font-semibold text-foreground tnum">
							{formatBytesGiB(usage.storageBytes)} /{' '}
							{isExempt ? 'Unlimited' : formatBytesGiB(storageLimit ?? 0)}
						</p>
						{!isExempt ? (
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
							<div className="flex items-center gap-2">
								<span className="text-xs font-medium text-foreground">Billing cadence:</span>
								<Button
									type="button"
									size="sm"
									tone={interval === 'monthly' ? 'default' : 'outline'}
									aria-pressed={interval === 'monthly'}
									onClick={() => onIntervalChange('monthly')}
								>
									Monthly ($10)
								</Button>
								<Button
									type="button"
									size="sm"
									tone={interval === 'annual' ? 'default' : 'outline'}
									aria-pressed={interval === 'annual'}
									onClick={() => onIntervalChange('annual')}
								>
									Annual ($100 · 2 months free)
								</Button>
							</div>
							<div className="text-[11px] text-muted-foreground">
								Pro unlocks 100 seats, 100 GB storage, 25 MB files, SSO/SCIM, Legal Holds & unlimited
								automations.
							</div>
						</div>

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
							disabled={busy}
							loading={busy}
							onClick={() => onPolarCheckout(proItem)}
						>
							<CreditCard className="mr-1.5 size-3.5" aria-hidden />
							Pay Card via Polar ({interval === 'annual' ? '$100/yr' : '$10/mo'})
						</Button>
					) : null}

					{!isExempt && providers.flutterwave ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							disabled={busy}
							onClick={() => onOpenMomoDialog(proItem)}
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
