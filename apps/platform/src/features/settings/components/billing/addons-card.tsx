import type { BillingCheckoutItem, BillingInterval, BillingSummaryResponse } from '@huriro/contracts'
import { CreditCard, Smartphone, Sparkles, Video } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SettingsCard, SettingsCardBody, SettingsCardHeader } from '../settings-primitives'

export interface AddonsCardProps {
	readonly summary: BillingSummaryResponse
	readonly interval: BillingInterval
	readonly busy: boolean
	readonly onPolarCheckout: (item: BillingCheckoutItem) => void
	readonly onOpenMomoDialog: (item: BillingCheckoutItem) => void
}

/**
 * Standalone Meetings/Huddles and Cloud AI add-ons + non-expiring top-up packs.
 * Both add-ons are buyable independently on Free and Pro workspaces.
 */
export function AddonsCard({ summary, interval, busy, onPolarCheckout, onOpenMomoDialog }: AddonsCardProps) {
	const addon = summary.addon
	const aiAddon = summary.aiAddon
	const isExempt = Boolean(summary.entitlements.limitsExempt)

	const meetingOffers: readonly {
		readonly item: BillingCheckoutItem
		readonly title: string
		readonly detail: string
	}[] = [
		{
			item: interval === 'annual' ? 'addon_voice_annual' : 'addon_voice_monthly',
			title: 'Additional Voice Huddles',
			detail:
				interval === 'annual'
					? `$${((addon?.quotes.voiceAnnualUsdCents ?? 2000) / 100).toFixed(2)}/yr · ${(addon?.quotes.voiceIncludedMinutes ?? 2500).toLocaleString()} participant-mins/mo`
					: `$${((addon?.quotes.voiceAddonUsdCents ?? 200) / 100).toFixed(2)}/mo · ${(addon?.quotes.voiceIncludedMinutes ?? 2500).toLocaleString()} participant-mins`
		},
		{
			item: interval === 'annual' ? 'addon_video_annual' : 'addon_video_monthly',
			title: 'Meetings & Video',
			detail:
				interval === 'annual'
					? `$${((addon?.quotes.videoAnnualUsdCents ?? 10000) / 100).toFixed(2)}/yr · ${(addon?.quotes.videoIncludedMinutes ?? 3000).toLocaleString()} participant-mins/mo + screenshare & guests`
					: `$${((addon?.quotes.videoAddonUsdCents ?? 1000) / 100).toFixed(2)}/mo · ${(addon?.quotes.videoIncludedMinutes ?? 3000).toLocaleString()} participant-mins + screenshare & guests`
		},
		{
			item: 'topup_minutes',
			title: 'Minute Top-Up Pack',
			detail: `$${((addon?.quotes.topupPackUsdCents ?? 1000) / 100).toFixed(2)} one-time · +${(addon?.quotes.topupPackMinutes ?? 2500).toLocaleString()} non-expiring mins`
		}
	]

	const aiOffers: readonly {
		readonly item: BillingCheckoutItem
		readonly title: string
		readonly detail: string
	}[] = [
		{
			item: interval === 'annual' ? 'addon_ai_starter_annual' : 'addon_ai_starter_monthly',
			title: 'AI Starter',
			detail:
				interval === 'annual'
					? `$${((aiAddon?.quotes.starterAnnualUsdCents ?? 10000) / 100).toFixed(2)}/yr · ${(aiAddon?.quotes.starterIncludedCredits ?? 10000).toLocaleString()} credits/mo`
					: `$${((aiAddon?.quotes.starterUsdCents ?? 1000) / 100).toFixed(2)}/mo · ${(aiAddon?.quotes.starterIncludedCredits ?? 10000).toLocaleString()} smart credits`
		},
		{
			item: interval === 'annual' ? 'addon_ai_pro_annual' : 'addon_ai_pro_monthly',
			title: 'AI Pro',
			detail:
				interval === 'annual'
					? `$${((aiAddon?.quotes.proAnnualUsdCents ?? 25000) / 100).toFixed(2)}/yr · ${(aiAddon?.quotes.proIncludedCredits ?? 28000).toLocaleString()} credits/mo`
					: `$${((aiAddon?.quotes.proUsdCents ?? 2500) / 100).toFixed(2)}/mo · ${(aiAddon?.quotes.proIncludedCredits ?? 28000).toLocaleString()} smart credits`
		},
		{
			item: 'topup_ai_credits',
			title: 'AI Credit Top-Up',
			detail: `$${((aiAddon?.quotes.topupUsdCents ?? 1000) / 100).toFixed(2)} one-time · +${(aiAddon?.quotes.topupCredits ?? 10000).toLocaleString()} non-expiring credits`
		}
	]

	return (
		<div className="space-y-5">
			<SettingsCard labelledBy="settings-addons-meetings-heading">
				<SettingsCardHeader
					headingId="settings-addons-meetings-heading"
					icon={<Video className="size-4" />}
					title="Meetings & Huddles Add-On (GetStream)"
					description="Pro includes 3,000 audio mins/mo and Business includes 10,000 audio + 2,500 video mins/mo free. Add standalone pools on Free, Pro, or Business."
					badge={
						isExempt ? (
							<Badge tone="success">Unlimited</Badge>
						) : (
							<Badge
								tone={
									addon?.status === 'active' ||
									(addon?.planIncludedAudioMinutes ?? 0) > 0 ||
									(addon?.planIncludedVideoMinutes ?? 0) > 0
										? 'success'
										: 'secondary'
								}
							>
								{addon?.addonTier && addon.addonTier !== 'none'
									? `${addon.addonTier} (${addon.status})`
									: (addon?.planIncludedVideoMinutes ?? 0) > 0
										? 'Plan included (Audio + Video)'
										: (addon?.planIncludedAudioMinutes ?? 0) > 0
											? 'Plan included (Audio)'
											: 'Inactive'}
							</Badge>
						)
					}
				/>
				<SettingsCardBody className="space-y-4">
					{isExempt ? (
						<div className="rounded-lg border border-border bg-surface-2/40 p-3 text-xs">
							<p className="font-medium text-foreground tnum">
								Unlimited calling (Voice &amp; Video enabled) · Participant-minutes used:{' '}
								{(addon?.periodMinutesUsed ?? 0).toLocaleString()}
							</p>
						</div>
					) : (
						<>
							{addon ? (
								<div className="rounded-lg border border-border bg-surface-2/40 p-3 text-xs">
									{(addon.audioIncludedMinutes ?? 0) > 0 && (addon.videoIncludedMinutes ?? 0) > 0 ? (
										<p className="font-medium text-foreground tnum">
											Audio: {(addon.audioMinutesUsed ?? 0).toLocaleString()} /{' '}
											{(addon.audioIncludedMinutes ?? 0).toLocaleString()} mins · Video:{' '}
											{(addon.videoMinutesUsed ?? 0).toLocaleString()} /{' '}
											{(addon.videoIncludedMinutes ?? 0).toLocaleString()} mins
										</p>
									) : (
										<p className="font-medium text-foreground tnum">
											Participant-minutes used: {addon.periodMinutesUsed.toLocaleString()} /{' '}
											{(addon.monthlyIncludedMinutes + addon.topupMinutesBalance).toLocaleString()}
										</p>
									)}
									<p className="mt-1 text-muted-foreground tnum">
										Remaining: {addon.remainingMinutes.toLocaleString()} mins (Top-up:{' '}
										{addon.topupMinutesBalance.toLocaleString()})
										{addon.warn80Pct ? ' · 80%+ usage warning' : ''}
										{addon.capped100Pct ? ' · 100% hard cap reached' : ''}
									</p>
								</div>
							) : null}

							<div className="grid gap-3 md:grid-cols-3">
								{meetingOffers.map((offer) => (
									<div
										key={offer.item}
										className="flex flex-col justify-between gap-3 rounded-xl border border-border p-3"
									>
										<div>
											<p className="text-xs font-semibold text-foreground">{offer.title}</p>
											<p className="mt-1 text-[11px] text-muted-foreground">{offer.detail}</p>
										</div>
										<div className="flex flex-wrap gap-1.5">
											{summary.providers.polar ? (
												<Button
													type="button"
													size="sm"
													tone="outline"
													disabled={busy}
													onClick={() => onPolarCheckout(offer.item)}
												>
													<CreditCard className="mr-1 size-3" aria-hidden />
													Card
												</Button>
											) : null}
											{summary.providers.flutterwave ? (
												<Button
													type="button"
													size="sm"
													tone="outline"
													disabled={busy}
													onClick={() => onOpenMomoDialog(offer.item)}
												>
													<Smartphone className="mr-1 size-3" aria-hidden />
													MoMo
												</Button>
											) : null}
										</div>
									</div>
								))}
							</div>
						</>
					)}
				</SettingsCardBody>
			</SettingsCard>

			<SettingsCard labelledBy="settings-addons-ai-heading">
				<SettingsCardHeader
					headingId="settings-addons-ai-heading"
					icon={<Sparkles className="size-4" />}
					title="Cloud AI Add-On (Smart Credits via Vercel AI Gateway)"
					description="Available to both Free and Pro workspaces. Cache hits and workspace embeddings are free; 1 credit = $0.001 Retail."
					badge={
						isExempt ? (
							<Badge tone="success">Unlimited</Badge>
						) : (
							<Badge tone={aiAddon?.status === 'active' ? 'success' : 'secondary'}>
								{aiAddon?.tier && aiAddon.tier !== 'none'
									? `${aiAddon.tier} (${aiAddon.status})`
									: 'Inactive'}
							</Badge>
						)
					}
				/>
				<SettingsCardBody className="space-y-4">
					{isExempt ? (
						<div className="rounded-lg border border-border bg-surface-2/40 p-3 text-xs">
							<p className="font-medium text-foreground">
								Unlimited Smart Credits · Default tier:{' '}
								<strong>{aiAddon?.defaultModelTier ?? 'balanced'}</strong>
							</p>
						</div>
					) : (
						<>
							{aiAddon ? (
								<div className="rounded-lg border border-border bg-surface-2/40 p-3 text-xs">
									<p className="font-medium text-foreground tnum">
										Credits remaining: {aiAddon.remainingCredits.toLocaleString()} (Monthly used:{' '}
										{aiAddon.periodCreditsUsed.toLocaleString()} /{' '}
										{aiAddon.monthlyIncludedCredits.toLocaleString()}, Top-up:{' '}
										{aiAddon.topupCreditsBalance.toLocaleString()})
									</p>
									<p className="mt-1 text-muted-foreground">
										Default tier: <strong>{aiAddon.defaultModelTier}</strong>
										{aiAddon.warn80Pct ? ' · 80%+ monthly threshold warning' : ''}
										{aiAddon.capped100Pct ? ' · Pool exhausted' : ''}
									</p>
								</div>
							) : null}

							<div className="grid gap-3 md:grid-cols-3">
								{aiOffers.map((offer) => (
									<div
										key={offer.item}
										className="flex flex-col justify-between gap-3 rounded-xl border border-border p-3"
									>
										<div>
											<p className="text-xs font-semibold text-foreground">{offer.title}</p>
											<p className="mt-1 text-[11px] text-muted-foreground">{offer.detail}</p>
										</div>
										<div className="flex flex-wrap gap-1.5">
											{summary.providers.polar ? (
												<Button
													type="button"
													size="sm"
													tone="outline"
													disabled={busy}
													onClick={() => onPolarCheckout(offer.item)}
												>
													<CreditCard className="mr-1 size-3" aria-hidden />
													Card
												</Button>
											) : null}
											{summary.providers.flutterwave ? (
												<Button
													type="button"
													size="sm"
													tone="outline"
													disabled={busy}
													onClick={() => onOpenMomoDialog(offer.item)}
												>
													<Smartphone className="mr-1 size-3" aria-hidden />
													MoMo
												</Button>
											) : null}
										</div>
									</div>
								))}
							</div>
						</>
					)}
				</SettingsCardBody>
			</SettingsCard>
		</div>
	)
}
