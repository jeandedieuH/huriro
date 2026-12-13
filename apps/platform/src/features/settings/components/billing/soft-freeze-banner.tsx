import { t } from '@huriro/i18n'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SettingsNotice } from '../settings-primitives'

export interface SoftFreezeBannerProps {
	readonly isSoftFrozen: boolean
	readonly inGracePeriod: boolean
	readonly gracePeriodEndsAt: string | null
	readonly onManageMembers?: (() => void) | undefined
	readonly onUpgradeClick?: (() => void) | undefined
}

/**
 * Surfaces Soft Freeze / MoMo 5-day grace warnings without deleting data or
 * auto-removing members. Guides workspace owners to renew or trim seats/files.
 */
export function SoftFreezeBanner({
	isSoftFrozen,
	inGracePeriod,
	gracePeriodEndsAt,
	onManageMembers,
	onUpgradeClick
}: SoftFreezeBannerProps) {
	if (!isSoftFrozen && !inGracePeriod) return null

	const graceDateLabel = gracePeriodEndsAt ? new Date(gracePeriodEndsAt).toLocaleDateString() : null

	return (
		<SettingsNotice
			tone={isSoftFrozen ? 'danger' : 'warning'}
			title={
				isSoftFrozen ? t('settings.billing.soft-freeze-title') : 'Mobile Money renewal grace period active'
			}
			action={
				<div className="flex flex-wrap gap-2">
					{onManageMembers ? (
						<Button type="button" size="sm" tone="outline" onClick={onManageMembers}>
							Manage members
						</Button>
					) : null}
					{onUpgradeClick ? (
						<Button type="button" size="sm" onClick={onUpgradeClick}>
							Renew Pro
						</Button>
					) : null}
				</div>
			}
		>
			<div className="flex items-start gap-2">
				<AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
				<p>
					{isSoftFrozen
						? t('settings.billing.soft-freeze-desc')
						: `Your prepaid pass expired. New uploads and invitations remain available until ${graceDateLabel ?? 'the end of your 5-day grace window'} before Soft Freeze takes effect.`}
				</p>
			</div>
		</SettingsNotice>
	)
}
