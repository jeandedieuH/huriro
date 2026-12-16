import type { AdminAiSettingItemDto, AdminAiSettingsDto } from '@huriro/contracts'
import { canPlatformAdmin } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { Input } from '@huriro/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { Skeleton } from '@huriro/ui/skeleton'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCcw, Save, ShieldAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatDateTime, formatNumber } from '@/lib/format'
import { useAdminPosture } from '@/lib/use-posture'
import { useAdminUiStore } from '@/stores/admin-ui-store'

type Tier = 'fast' | 'balanced' | 'deep'
type SettingKey =
	| 'ai_kill_switch'
	| 'ai_default_model_tier'
	| 'ai_cost_multiplier'
	| 'ai_embedding_monthly_char_cap'

type ConfirmTarget =
	| { readonly kind: 'kill'; readonly next: boolean }
	| { readonly kind: 'tier'; readonly value: Tier | null }
	| { readonly kind: 'multiplier'; readonly value: number | null }
	| { readonly kind: 'char_cap'; readonly value: number | null }
	| null

function findSetting(data: AdminAiSettingsDto | undefined, key: SettingKey): AdminAiSettingItemDto | null {
	return data?.data.find((item) => item.key === key) ?? null
}

function sourceLabel(item: AdminAiSettingItemDto | null): string {
	if (!item) return '—'
	return item.value === null ? 'Env default (no override)' : 'Admin override'
}

export default function AiSettingsPage() {
	const { data: posture } = useAdminPosture()
	const role = posture?.role
	const canWrite = canPlatformAdmin(role, 'ai.write')
	const queryClient = useQueryClient()
	const pushToast = useAdminUiStore((s) => s.pushToast)

	const settingsQuery = useQuery({
		queryKey: ['admin', 'ai', 'settings'],
		queryFn: () => adminApi.getAiSettings()
	})
	const modelsQuery = useQuery({
		queryKey: ['admin', 'ai', 'models'],
		queryFn: () => adminApi.getAiModels()
	})

	const [confirm, setConfirm] = useState<ConfirmTarget>(null)
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const killItem = findSetting(settingsQuery.data, 'ai_kill_switch')
	const tierItem = findSetting(settingsQuery.data, 'ai_default_model_tier')
	const multiplierItem = findSetting(settingsQuery.data, 'ai_cost_multiplier')
	const capItem = findSetting(settingsQuery.data, 'ai_embedding_monthly_char_cap')

	const [tierDraft, setTierDraft] = useState<Tier>('balanced')
	const [multiplierDraft, setMultiplierDraft] = useState('')
	const [capDraft, setCapDraft] = useState('')

	useEffect(() => {
		if (tierItem) setTierDraft(tierItem.effective as Tier)
	}, [tierItem])
	useEffect(() => {
		if (multiplierItem) setMultiplierDraft(String(multiplierItem.effective))
	}, [multiplierItem])
	useEffect(() => {
		if (capItem) setCapDraft(String(capItem.effective))
	}, [capItem])

	const parsedMultiplier = Number(multiplierDraft)
	const multiplierValid =
		Number.isFinite(parsedMultiplier) && parsedMultiplier >= 0.1 && parsedMultiplier <= 100
	const parsedCap = Number(capDraft)
	const capValid =
		Number.isFinite(parsedCap) && parsedCap >= 0 && parsedCap <= 10_000_000_000 && Number.isInteger(parsedCap)

	const activeModels = (modelsQuery.data?.chatModels ?? []).filter((m) => m.active)

	async function executeConfirm(reason: string) {
		if (!confirm) return
		setPending(true)
		setError(null)
		try {
			let key: SettingKey
			let value: unknown
			if (confirm.kind === 'kill') {
				key = 'ai_kill_switch'
				value = confirm.next
			} else if (confirm.kind === 'tier') {
				key = 'ai_default_model_tier'
				value = confirm.value
			} else if (confirm.kind === 'multiplier') {
				key = 'ai_cost_multiplier'
				value = confirm.value
			} else {
				key = 'ai_embedding_monthly_char_cap'
				value = confirm.value
			}
			await adminApi.updateAiSetting(key, { value, reason })
			await queryClient.invalidateQueries({ queryKey: ['admin', 'ai', 'settings'] })
			pushToast({ title: 'AI control saved', tone: 'success' })
			setConfirm(null)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Save failed')
		} finally {
			setPending(false)
		}
	}

	const killEffective = killItem?.effective === true
	const confirmTitle =
		confirm?.kind === 'kill'
			? confirm.next
				? 'Enable global AI kill switch'
				: 'Disable global AI kill switch'
			: confirm?.kind === 'tier'
				? confirm.value === null
					? 'Reset global default model tier to built-in default'
					: `Set global default model tier to ${confirm.value}`
				: confirm?.kind === 'multiplier'
					? confirm.value === null
						? 'Reset margin multiplier to env default'
						: `Set margin multiplier to ${String(confirm.value)}`
					: confirm?.kind === 'char_cap'
						? confirm.value === null
							? 'Reset embedding char cap to env default'
							: `Set embedding char cap to ${formatNumber(Number(confirm.value))}`
						: ''
	const confirmDescription =
		confirm?.kind === 'kill' && confirm.next
			? 'Every Cloud AI entry point will fail fast with 503 ai_unavailable before credit reservation or provider calls. In-flight streams may finish; background embeddings defer. Takes effect for new requests without restart (≤ 30s across processes).'
			: 'Runtime AI controls override environment defaults and are recorded in the immutable Cloud audit log.'

	return (
		<div className="space-y-6">
			<div>
				<h1 className="text-xl font-semibold tracking-tight">AI Controls</h1>
				<p className="text-sm text-muted-foreground">
					Global Cloud AI kill switch, default model tier, margin multiplier, and monthly embedding character
					cap. DB overrides win over env defaults; clearing an override restores the env value.
				</p>
			</div>

			<h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
				Runtime Controls
			</h2>

			{settingsQuery.isLoading ? (
				<div className="space-y-3">
					<Skeleton className="h-28 w-full" />
					<Skeleton className="h-28 w-full" />
				</div>
			) : settingsQuery.error ? (
				<p role="alert" className="text-sm text-destructive">
					{(settingsQuery.error as Error).message}
				</p>
			) : (
				<div className="grid gap-4 lg:grid-cols-2">
					<Card className={killEffective ? 'border-destructive/60 bg-destructive/5' : undefined}>
						<CardHeader>
							<div className="flex items-center justify-between gap-2">
								<CardTitle className="flex items-center gap-2 text-sm">
									<ShieldAlert className="size-4 text-destructive" aria-hidden />
									Global AI Kill Switch
								</CardTitle>
								<Badge tone={killEffective ? 'danger' : 'success'}>
									{killEffective ? 'ON — AI BLOCKED' : 'OFF — AI AVAILABLE'}
								</Badge>
							</div>
							<CardDescription>
								Fails all Cloud AI entry points with 503 <code>ai_unavailable</code> before reservation or
								provider calls. Plain boolean, manual off only. {sourceLabel(killItem)}
								{killItem?.updatedAt ? ` · updated ${formatDateTime(killItem.updatedAt)}` : ''}
							</CardDescription>
						</CardHeader>
						<CardContent>
							{canWrite ? (
								<Button
									size="sm"
									tone={killEffective ? 'outline' : 'destructive'}
									onClick={() => {
										setError(null)
										setConfirm({ kind: 'kill', next: !killEffective })
									}}
								>
									{killEffective ? 'Disable Kill Switch' : 'Enable Kill Switch'}
								</Button>
							) : (
								<p className="text-xs text-muted-foreground">Super-admin role required to change controls.</p>
							)}
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle className="text-sm">Global Default Model Tier</CardTitle>
							<CardDescription>
								Fallback tier when a workspace default is unavailable or unset. Current effective:{' '}
								<strong>{String(tierItem?.effective ?? 'balanced')}</strong> · {sourceLabel(tierItem)}
								{tierItem?.updatedAt ? ` · updated ${formatDateTime(tierItem.updatedAt)}` : ''}
							</CardDescription>
						</CardHeader>
						<CardContent className="flex flex-wrap items-center gap-2">
							<Select value={tierDraft} onValueChange={(v) => setTierDraft(v as Tier)} disabled={!canWrite}>
								<SelectTrigger aria-label="Global default model tier" className="w-44">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{(activeModels.length > 0
										? activeModels
										: [
												{ tier: 'fast' as const, label: 'Fast' },
												{ tier: 'balanced' as const, label: 'Balanced' },
												{ tier: 'deep' as const, label: 'Deep' }
											]
									).map((m) => (
										<SelectItem key={m.tier} value={m.tier}>
											{m.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{canWrite ? (
								<>
									<Button
										size="sm"
										onClick={() => {
											setError(null)
											setConfirm({ kind: 'tier', value: tierDraft })
										}}
									>
										<Save className="size-3.5" aria-hidden />
										Save
									</Button>
									{tierItem && tierItem.value !== null ? (
										<Button
											size="sm"
											tone="outline"
											onClick={() => {
												setError(null)
												setConfirm({ kind: 'tier', value: null })
											}}
										>
											<RotateCcw className="size-3.5" aria-hidden />
											Reset to default
										</Button>
									) : null}
								</>
							) : null}
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle className="text-sm">AI Credit Margin Multiplier</CardTitle>
							<CardDescription>
								Retail credits = provider cost × multiplier (1 credit = $0.001). Env default:{' '}
								<strong>{String(multiplierItem?.envDefault ?? '1.5')}</strong> · effective{' '}
								<strong>{String(multiplierItem?.effective ?? '1.5')}</strong> · {sourceLabel(multiplierItem)}
								{multiplierItem?.updatedAt ? ` · updated ${formatDateTime(multiplierItem.updatedAt)}` : ''}
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-2">
							<div className="flex flex-wrap items-center gap-2">
								<Input
									aria-label="AI cost multiplier"
									type="number"
									step="0.05"
									min={0.1}
									max={100}
									value={multiplierDraft}
									onChange={(e) => setMultiplierDraft(e.target.value)}
									disabled={!canWrite}
									invalid={!multiplierValid}
									className="w-36"
								/>
								{canWrite ? (
									<>
										<Button
											size="sm"
											disabled={!multiplierValid}
											onClick={() => {
												setError(null)
												setConfirm({ kind: 'multiplier', value: parsedMultiplier })
											}}
										>
											<Save className="size-3.5" aria-hidden />
											Save
										</Button>
										{multiplierItem && multiplierItem.value !== null ? (
											<Button
												size="sm"
												tone="outline"
												onClick={() => {
													setError(null)
													setConfirm({ kind: 'multiplier', value: null })
												}}
											>
												<RotateCcw className="size-3.5" aria-hidden />
												Reset to env default
											</Button>
										) : null}
									</>
								) : null}
							</div>
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle className="text-sm">Monthly Embedding Char Cap</CardTitle>
							<CardDescription>
								Per-workspace free Cloud embedding characters per month. Env default:{' '}
								<strong>{formatNumber(Number(capItem?.envDefault ?? 0))}</strong> · effective{' '}
								<strong>{formatNumber(Number(capItem?.effective ?? 0))}</strong> · {sourceLabel(capItem)}
								{capItem?.updatedAt ? ` · updated ${formatDateTime(capItem.updatedAt)}` : ''}
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-2">
							<div className="flex flex-wrap items-center gap-2">
								<Input
									aria-label="Monthly embedding character cap"
									type="number"
									min={0}
									step={1}
									value={capDraft}
									onChange={(e) => setCapDraft(e.target.value)}
									disabled={!canWrite}
									invalid={!capValid}
									className="w-44"
								/>
								{canWrite ? (
									<>
										<Button
											size="sm"
											disabled={!capValid}
											onClick={() => {
												setError(null)
												setConfirm({ kind: 'char_cap', value: parsedCap })
											}}
										>
											<Save className="size-3.5" aria-hidden />
											Save
										</Button>
										{capItem && capItem.value !== null ? (
											<Button
												size="sm"
												tone="outline"
												onClick={() => {
													setError(null)
													setConfirm({ kind: 'char_cap', value: null })
												}}
											>
												<RotateCcw className="size-3.5" aria-hidden />
												Reset to env default
											</Button>
										) : null}
									</>
								) : null}
							</div>
						</CardContent>
					</Card>
				</div>
			)}

			<ConfirmActionDialog
				open={Boolean(confirm)}
				onOpenChange={(open) => {
					if (!open) {
						setConfirm(null)
						setError(null)
					}
				}}
				title={confirmTitle}
				description={confirmDescription}
				confirmLabel="Apply Change"
				isTier1
				tone={confirm?.kind === 'kill' && confirm.next ? 'destructive' : 'default'}
				confirmPhrase={confirm?.kind === 'kill' && confirm.next ? 'KILL AI' : undefined}
				pending={pending}
				error={error}
				onConfirm={executeConfirm}
			/>
		</div>
	)
}
