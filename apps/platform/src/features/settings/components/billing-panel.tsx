import type {
	BillingCheckoutItem,
	BillingInterval,
	BillingSummaryResponse,
	CheckoutSessionDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { ExternalLink } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { SettingsNotice, SettingsSkeleton } from './settings-primitives'

const SoftFreezeBanner = lazy(() =>
	import('./billing/soft-freeze-banner').then((m) => ({ default: m.SoftFreezeBanner }))
)
const PlanCard = lazy(() => import('./billing/plan-card').then((m) => ({ default: m.PlanCard })))
const AddonsCard = lazy(() => import('./billing/addons-card').then((m) => ({ default: m.AddonsCard })))
const MomoCheckoutDialog = lazy(() =>
	import('./billing/momo-checkout-dialog').then((m) => ({ default: m.MomoCheckoutDialog }))
)

/**
 * Modular Workspace Billing shell (Cloud-only).
 * Child billing cards and the Flutterwave MoMo dialog are lazy-loaded so the
 * initial app shell stays well within the 200 KB gzip bundle ceiling.
 */
export function BillingSettingsPanel() {
	const { api, mode } = useWorkspace()
	const setSettingsSection = useUiStore((s) => s.setSettingsSection)

	const [summary, setSummary] = useState<BillingSummaryResponse | null>(null)
	const [loading, setLoading] = useState(true)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [checkout, setCheckout] = useState<CheckoutSessionDto | null>(null)

	const [interval, setInterval] = useState<BillingInterval>('monthly')
	const [billingEmail, setBillingEmail] = useState('')
	const [momoDialogOpen, setMomoDialogOpen] = useState(false)
	const [momoItem, setMomoItem] = useState<BillingCheckoutItem>('pro_monthly')

	const loadSummary = useCallback(() => {
		if (mode !== 'cloud') {
			setLoading(false)
			return
		}
		void api
			.getBillingSubscription()
			.then((data) => {
				setSummary(data)
				setLoading(false)
			})
			.catch((err) => {
				setError(err instanceof Error ? err.message : t('settings.billing.error'))
				setLoading(false)
			})
	}, [api, mode])

	useEffect(() => {
		loadSummary()
	}, [loadSummary])

	if (mode !== 'cloud') return null
	if (loading || !summary) return <SettingsSkeleton rows={4} />

	async function handlePolarCheckout(item: BillingCheckoutItem) {
		if (busy) return
		setBusy(true)
		setError(null)
		try {
			const res = await api.createBillingCheckout({
				plan: item.startsWith('business_') ? 'business' : 'pro',
				item,
				provider: 'polar',
				paymentMethod: 'card',
				successUrl: `${window.location.origin}/settings?billing=success`,
				cancelUrl: `${window.location.origin}/settings?billing=cancel`,
				...(billingEmail.trim() ? { billingEmail: billingEmail.trim() } : {})
			})
			setCheckout(res)
		} catch (err) {
			setError(err instanceof Error ? err.message : t('settings.billing.error'))
		} finally {
			setBusy(false)
		}
	}

	async function handleOpenPortal() {
		if (busy) return
		setBusy(true)
		setError(null)
		try {
			const res = await api.createBillingPortal({ returnUrl: window.location.href })
			window.open(res.url, '_blank', 'noopener,noreferrer')
		} catch (err) {
			setError(err instanceof Error ? err.message : t('settings.billing.error'))
		} finally {
			setBusy(false)
		}
	}

	function handleOpenMomo(item: BillingCheckoutItem) {
		setMomoItem(item)
		setMomoDialogOpen(true)
	}

	return (
		<Suspense fallback={<SettingsSkeleton rows={4} />}>
			<div className="space-y-5">
				<SoftFreezeBanner
					isSoftFrozen={summary.entitlements.isSoftFrozen}
					inGracePeriod={summary.entitlements.inGracePeriod}
					gracePeriodEndsAt={summary.subscription.gracePeriodEndsAt}
					onManageMembers={() => setSettingsSection('members')}
					onUpgradeClick={() => {
						const needsBusiness = summary.usage.occupiedSeats > 25
						const targetItem: BillingCheckoutItem = needsBusiness
							? interval === 'annual'
								? 'business_annual'
								: 'business_monthly'
							: interval === 'annual'
								? 'pro_annual'
								: 'pro_monthly'
						void handlePolarCheckout(targetItem)
					}}
				/>

				{error ? <SettingsNotice tone="danger">{error}</SettingsNotice> : null}

				{checkout ? (
					<SettingsNotice
						tone="success"
						title={`${t('settings.billing.checkout-ready')} — ${checkout.amount.toLocaleString('en-US')} ${checkout.currency}`}
					>
						{checkout.instructions ? <p>{checkout.instructions}</p> : null}
						{checkout.url ? (
							<a
								href={checkout.url}
								target="_blank"
								rel="noopener noreferrer"
								className="mt-1 inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
							>
								<span>{t('settings.billing.open-checkout')}</span>
								<ExternalLink className="size-3" aria-hidden />
							</a>
						) : null}
					</SettingsNotice>
				) : null}

				<PlanCard
					summary={summary}
					interval={interval}
					onIntervalChange={setInterval}
					billingEmail={billingEmail}
					onBillingEmailChange={setBillingEmail}
					busy={busy}
					onPolarCheckout={(item) => void handlePolarCheckout(item)}
					onOpenMomoDialog={handleOpenMomo}
					onOpenPortal={() => void handleOpenPortal()}
				/>

				<AddonsCard
					summary={summary}
					interval={interval}
					busy={busy}
					onPolarCheckout={(item) => void handlePolarCheckout(item)}
					onOpenMomoDialog={handleOpenMomo}
				/>

				<MomoCheckoutDialog
					open={momoDialogOpen}
					onOpenChange={setMomoDialogOpen}
					api={api}
					item={momoItem}
					billingEmail={billingEmail}
					countries={summary.momoCountries}
					initialPendingIntents={summary.activeIntents}
					onSettled={loadSummary}
				/>
			</div>
		</Suspense>
	)
}
