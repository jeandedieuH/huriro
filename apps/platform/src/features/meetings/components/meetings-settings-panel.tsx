import type { MeetingProviderConfigDto, MeetingQuotaDto } from '@huriro/contracts'
import { Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
	SettingsCard,
	SettingsCardBody,
	SettingsCardHeader,
	SettingsNotice,
	SettingsSkeleton
} from '@/features/settings/components/settings-primitives'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

/**
 * Meetings & Huddles settings:
 * - Cloud: displays managed Voice/Video add-on quota & links to Billing (zero BYOK UI; `/meetings/provider` returns 404 on Cloud).
 * - Self-host: manages workspace-encrypted GetStream Video BYOK credentials.
 */
export function MeetingsSettingsPanel() {
	const { api, mode } = useWorkspace()
	const setSettingsSection = useUiStore((s) => s.setSettingsSection)

	const [config, setConfig] = useState<MeetingProviderConfigDto | null>(null)
	const [quota, setQuota] = useState<MeetingQuotaDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [savedMsg, setSavedMsg] = useState<string | null>(null)

	const [apiKey, setApiKey] = useState('')
	const [apiSecret, setApiSecret] = useState('')
	const [webhookSecret, setWebhookSecret] = useState('')

	useEffect(() => {
		let cancelled = false
		if (mode === 'cloud') {
			void api
				.getMeetingsQuota()
				.then((q) => {
					if (cancelled) return
					setQuota(q)
					setLoading(false)
				})
				.catch((err) => {
					if (cancelled) return
					setError(err instanceof Error ? err.message : 'Unable to load meeting settings')
					setLoading(false)
				})
			return () => {
				cancelled = true
			}
		}

		void Promise.all([api.getMeetingProviderConfig(), api.getMeetingsQuota()])
			.then(([cfg, q]) => {
				if (cancelled) return
				setConfig(cfg)
				setQuota(q)
				setLoading(false)
			})
			.catch((err) => {
				if (cancelled) return
				setError(err instanceof Error ? err.message : 'Unable to load meeting settings')
				setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [api, mode])

	async function handleSaveByok(ev: React.FormEvent) {
		ev.preventDefault()
		if (saving || !apiKey.trim()) return
		setSaving(true)
		setError(null)
		setSavedMsg(null)
		try {
			const updated = await api.upsertMeetingProviderConfig({
				apiKey: apiKey.trim(),
				...(apiSecret.trim() ? { apiSecret: apiSecret.trim() } : {}),
				...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
				enabled: true
			})
			setConfig(updated)
			setApiSecret('')
			setWebhookSecret('')
			setSavedMsg('GetStream BYOK credentials saved and encrypted.')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to save BYOK configuration')
		} finally {
			setSaving(false)
		}
	}

	if (loading) return <SettingsSkeleton rows={4} />

	const isCloud = mode === 'cloud' || quota?.mode === 'cloud'

	return (
		<div className="space-y-4">
			<SettingsCard>
				<SettingsCardHeader
					title={isCloud ? 'Huddles & Meetings (Managed Cloud)' : 'GetStream Video & Huddles'}
					description={
						isCloud
							? 'Huriro Cloud runs calling on managed infrastructure. Pro includes 3,000 audio mins/mo, Business includes 10,000 audio + 2,500 video mins/mo, and standalone add-ons work on any plan.'
							: 'Self-hosted instances use BYOK GetStream Video credentials (encrypted at rest; $100/mo free credits on GetStream).'
					}
					badge={
						isCloud ? (
							<Badge
								tone={
									quota?.addonStatus === 'active' || quota?.canStartVoice || quota?.canStartVideo
										? 'success'
										: 'secondary'
								}
							>
								{quota?.addonTier && quota.addonTier !== 'none'
									? `${quota.addonTier} (${quota.addonStatus})`
									: quota?.canStartVideo
										? 'Plan included (Audio + Video)'
										: quota?.canStartVoice
											? 'Plan included (Audio)'
											: 'No active add-on'}
							</Badge>
						) : (
							<Badge tone={config?.enabled ? 'default' : 'secondary'}>
								{config?.enabled ? `Configured (${config.source})` : 'Not configured'}
							</Badge>
						)
					}
				/>
				<SettingsCardBody className="space-y-4">
					{isCloud ? (
						<div className="space-y-3 text-xs">
							<div className="flex items-center gap-2 text-foreground">
								<Video className="size-4 text-primary" aria-hidden />
								<span>
									{quota?.limitsExempt ? (
										<strong>Unlimited (Voice &amp; Video enabled)</strong>
									) : quota?.addonTier && quota.addonTier !== 'none' ? (
										<>
											Active add-on: <strong>{quota.addonTier}</strong> ({quota.addonStatus})
										</>
									) : quota?.canStartVideo ? (
										<strong>Plan included (Audio + Video enabled)</strong>
									) : quota?.canStartVoice ? (
										<strong>Plan included (Audio-only enabled)</strong>
									) : (
										<>
											Active add-on: <strong>none</strong> (inactive)
										</>
									)}
								</span>
							</div>
							<p className="text-muted-foreground tnum">
								{quota?.limitsExempt
									? `Usage this period: ${(quota.periodMinutesUsed ?? 0).toLocaleString()} participant-minutes (Unlimited).`
									: (quota?.audioIncludedMinutes ?? 0) > 0 && (quota?.videoIncludedMinutes ?? 0) > 0
										? `Audio: ${(quota?.audioMinutesUsed ?? 0).toLocaleString()} / ${(quota?.audioIncludedMinutes ?? 0).toLocaleString()} mins · Video: ${(quota?.videoMinutesUsed ?? 0).toLocaleString()} / ${(quota?.videoIncludedMinutes ?? 0).toLocaleString()} mins${(quota?.topupMinutesBalance ?? 0) > 0 ? ` · Top-up: ${(quota?.topupMinutesBalance ?? 0).toLocaleString()} mins` : ''}.`
										: `Usage this period: ${(quota?.periodMinutesUsed ?? 0).toLocaleString()} / ${((quota?.monthlyIncludedMinutes ?? 0) + (quota?.topupMinutesBalance ?? 0)).toLocaleString()} participant-minutes. Remaining: ${(quota?.remainingMinutes ?? 0).toLocaleString()} mins.`}
							</p>
							{!quota?.limitsExempt ? (
								<Button type="button" size="sm" onClick={() => setSettingsSection('billing')}>
									Manage Calling Add-Ons & Top-Ups in Billing
								</Button>
							) : null}
						</div>
					) : (
						<form onSubmit={(e) => void handleSaveByok(e)} className="space-y-3">
							<div className="space-y-1">
								<label htmlFor="stream-api-key" className="text-xs font-medium text-foreground">
									GetStream API Key {config?.apiKeyPreview ? `(current: ${config.apiKeyPreview})` : ''}
								</label>
								<Input
									id="stream-api-key"
									value={apiKey}
									onChange={(e) => setApiKey(e.target.value)}
									placeholder="Paste GetStream API key"
									required
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="stream-api-secret" className="text-xs font-medium text-foreground">
									GetStream API Secret {config?.hasApiSecret ? '(stored — leave blank to keep)' : ''}
								</label>
								<Input
									id="stream-api-secret"
									type="password"
									value={apiSecret}
									onChange={(e) => setApiSecret(e.target.value)}
									placeholder="Paste GetStream API secret"
									required={!config?.hasApiSecret}
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="stream-webhook-secret" className="text-xs font-medium text-foreground">
									Webhook Secret (optional on self-host)
								</label>
								<Input
									id="stream-webhook-secret"
									type="password"
									value={webhookSecret}
									onChange={(e) => setWebhookSecret(e.target.value)}
									placeholder="Optional Stream webhook signing secret"
								/>
							</div>
							<Button type="submit" size="sm" loading={saving} disabled={saving}>
								Save GetStream BYOK Keys
							</Button>
						</form>
					)}

					{savedMsg ? <SettingsNotice tone="success">{savedMsg}</SettingsNotice> : null}
					{error ? <SettingsNotice tone="danger">{error}</SettingsNotice> : null}
				</SettingsCardBody>
			</SettingsCard>
		</div>
	)
}
