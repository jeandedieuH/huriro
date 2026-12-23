import { canPlatformAdmin, type PlatformAdminRole } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Checkbox } from '@huriro/ui/checkbox'
import { Input } from '@huriro/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@huriro/ui/sheet'
import { Skeleton } from '@huriro/ui/skeleton'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { DatePicker, type DatePreset } from '@/components/ui/date-picker'
import {
	addDays,
	addMonths,
	formatIsoDate,
	getTodayIso,
	parseIsoDate
} from '@/components/ui/date-picker-utils'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatBytes, formatDateTime, formatNumber } from '@/lib/format'
import { useAdminUiStore } from '@/stores/admin-ui-store'

interface WorkspaceDrawerProps {
	readonly workspaceId: string | null
	readonly role: PlatformAdminRole
	readonly onClose: () => void
}

type ConfirmKind =
	| { readonly kind: 'suspend'; readonly suspended: boolean }
	| { readonly kind: 'delete'; readonly deleted: boolean }
	| { readonly kind: 'limits-exemption'; readonly exempt: boolean }
	| { readonly kind: 'plan' }
	| { readonly kind: 'grace' }
	| { readonly kind: 'credits' }
	| { readonly kind: 'minutes' }
	| null

export function WorkspaceDrawer({ workspaceId, role, onClose }: WorkspaceDrawerProps) {
	const queryClient = useQueryClient()
	const pushToast = useAdminUiStore((s) => s.pushToast)

	const [confirmAction, setConfirmAction] = useState<ConfirmKind>(null)
	const [pending, setPending] = useState(false)
	const [actionError, setActionError] = useState<string | null>(null)
	const [allowExport, setAllowExport] = useState(false)

	const [plan, setPlan] = useState<'free' | 'pro' | 'business' | 'enterprise'>('pro')
	const [seatOverride, setSeatOverride] = useState('')
	const [storageGbOverride, setStorageGbOverride] = useState('')
	const [expiresDate, setExpiresDate] = useState('')
	const [exemptExpiresDate, setExemptExpiresDate] = useState('')
	const [graceDate, setGraceDate] = useState('')
	const [creditsDelta, setCreditsDelta] = useState('5000')
	const [minutesDelta, setMinutesDelta] = useState('1000')

	const todayIso = getTodayIso()
	const expiryPresets = useMemo<readonly DatePreset[]>(() => {
		const base = parseIsoDate(todayIso) ?? new Date()
		return [
			{ label: '+7d', value: formatIsoDate(addDays(base, 7)) },
			{ label: '+30d', value: formatIsoDate(addDays(base, 30)) },
			{ label: '+90d', value: formatIsoDate(addDays(base, 90)) },
			{ label: '+1y', value: formatIsoDate(addMonths(base, 12)) }
		]
	}, [todayIso])

	const gracePresets = useMemo<readonly DatePreset[]>(() => {
		const base = parseIsoDate(todayIso) ?? new Date()
		return [
			{ label: '+7d', value: formatIsoDate(addDays(base, 7)) },
			{ label: '+14d', value: formatIsoDate(addDays(base, 14)) },
			{ label: '+30d', value: formatIsoDate(addDays(base, 30)) }
		]
	}, [todayIso])

	const detailQuery = useQuery({
		queryKey: ['admin', 'workspace', workspaceId],
		queryFn: () => {
			if (!workspaceId) throw new Error('Missing workspace id')
			return adminApi.getWorkspace(workspaceId)
		},
		enabled: Boolean(workspaceId)
	})

	async function runConfirmedAction(reason: string) {
		if (!workspaceId || !confirmAction) return
		setPending(true)
		setActionError(null)
		try {
			switch (confirmAction.kind) {
				case 'suspend':
					if (confirmAction.suspended) {
						await adminApi.suspendWorkspace(workspaceId, { reason, allowExportWhenSuspended: allowExport })
					} else {
						await adminApi.unsuspendWorkspace(workspaceId, { reason })
					}
					break
				case 'delete':
					if (confirmAction.deleted) {
						await adminApi.softDeleteWorkspace(workspaceId, { reason })
					} else {
						await adminApi.restoreWorkspace(workspaceId, { reason })
					}
					break
				case 'limits-exemption':
					await adminApi.setWorkspaceLimitsExemption(workspaceId, {
						exempt: confirmAction.exempt,
						expiresAt:
							confirmAction.exempt && exemptExpiresDate
								? new Date(`${exemptExpiresDate}T23:59:59Z`).toISOString()
								: null,
						reason
					})
					break
				case 'plan':
					await adminApi.overrideWorkspacePlan(workspaceId, {
						plan,
						expiresAt: expiresDate ? new Date(`${expiresDate}T23:59:59Z`).toISOString() : null,
						seatLimitOverride: seatOverride ? Number.parseInt(seatOverride, 10) : null,
						storageLimitBytesOverride: storageGbOverride
							? Number.parseInt(storageGbOverride, 10) * 1_073_741_824
							: null,
						reason
					})
					break
				case 'grace':
					await adminApi.extendGrace(workspaceId, {
						gracePeriodEndsAt: new Date(`${graceDate}T23:59:59Z`).toISOString(),
						reason
					})
					break
				case 'credits':
					await adminApi.grantAiCredits(workspaceId, {
						creditsDelta: Number.parseInt(creditsDelta, 10),
						reason
					})
					break
				case 'minutes':
					await adminApi.grantMeetingMinutes(workspaceId, {
						minutesDelta: Number.parseInt(minutesDelta, 10),
						reason
					})
					break
			}
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ['admin', 'workspace', workspaceId] }),
				queryClient.invalidateQueries({ queryKey: ['admin', 'workspaces'] }),
				queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] })
			])
			pushToast({ title: 'Workspace updated', tone: 'success' })
			setConfirmAction(null)
		} catch (err) {
			setActionError(err instanceof AdminApiError ? err.message : 'Action failed')
		} finally {
			setPending(false)
		}
	}

	const ws = detailQuery.data
	const seatLimit = ws?.subscription
		? (ws.subscription.manualSeatLimitOverride ?? ws.subscription.seatLimit)
		: 5
	const storageLimit =
		ws?.subscription?.manualStorageLimitBytesOverride ?? ws?.subscription?.storageLimitBytes ?? 1_073_741_824

	return (
		<>
			<Sheet open={Boolean(workspaceId)} onOpenChange={(open) => !open && onClose()}>
				<SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
					<SheetHeader className="border-b border-border px-6 py-4 pr-12">
						<SheetTitle>{ws ? ws.name : 'Workspace Inspector'}</SheetTitle>
						<SheetDescription className="font-mono text-xs">
							{ws ? `${ws.slug} · ${ws.id}` : 'Loading tenant metadata...'}
						</SheetDescription>
					</SheetHeader>

					<div className="px-6 py-5 pb-8">
						{detailQuery.isLoading ? (
							<div className="space-y-3">
								<Skeleton className="h-20 w-full" />
								<Skeleton className="h-32 w-full" />
							</div>
						) : detailQuery.error ? (
							<p role="alert" className="text-sm text-destructive">
								{(detailQuery.error as Error).message}
							</p>
						) : ws ? (
							<div className="space-y-5 text-sm">
								<div className="flex flex-wrap gap-2">
									{ws.limitsExempt ? (
										<>
											<Badge tone="success">
												Unlimited
												{ws.limitsExemptExpiresAt
													? ` (until ${formatDateTime(ws.limitsExemptExpiresAt)})`
													: ' (Permanent)'}
											</Badge>
											<Badge tone="outline">Base: {ws.plan}</Badge>
										</>
									) : (
										<>
											<Badge tone="secondary">{ws.plan.toUpperCase()}</Badge>
											<Badge tone={ws.subscription?.provider === 'manual' ? 'warning' : 'outline'}>
												{ws.subscription?.provider ?? 'polar'} · {ws.subscription?.status ?? 'active'}
											</Badge>
										</>
									)}
									{ws.suspendedAt ? <Badge tone="danger">Suspended</Badge> : null}
									{ws.deletedAt ? <Badge tone="danger">Soft-Deleted</Badge> : null}
									{ws.activeRetentionHoldsCount > 0 ? (
										<Badge tone="warning">{ws.activeRetentionHoldsCount} Legal Hold(s)</Badge>
									) : null}
								</div>

								<div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/20 p-4 text-xs">
									<div>
										<p className="text-muted-foreground">Seats Occupied</p>
										<p className="tnum mt-0.5 text-sm font-semibold">
											{ws.seatCount} / {ws.limitsExempt || seatLimit === null ? 'Unlimited' : seatLimit} (+
											{ws.pendingInvitesCount} pending)
										</p>
									</div>
									<div>
										<p className="text-muted-foreground">Storage Used</p>
										<p className="tnum mt-0.5 text-sm font-semibold">
											{formatBytes(ws.storageBytes)} /{' '}
											{ws.limitsExempt ? 'Unlimited' : formatBytes(storageLimit)}
										</p>
									</div>
									<div>
										<p className="text-muted-foreground">AI Credits Balance</p>
										<p className="tnum mt-0.5 text-sm font-semibold">
											{ws.limitsExempt
												? 'Unlimited'
												: ws.aiAddon
													? `${formatNumber(
															Math.max(0, ws.aiAddon.monthlyIncludedCredits - ws.aiAddon.periodCreditsUsed) +
																ws.aiAddon.topupCreditsBalance
														)} (${ws.aiAddon.tier})`
													: 'None'}
										</p>
									</div>
									<div>
										<p className="text-muted-foreground">Meetings Minutes</p>
										<p className="tnum mt-0.5 text-sm font-semibold">
											{ws.limitsExempt
												? 'Unlimited'
												: ws.meetingsAddon
													? `${formatNumber(
															Math.max(
																0,
																ws.meetingsAddon.monthlyIncludedMinutes - ws.meetingsAddon.periodMinutesUsed
															) + ws.meetingsAddon.topupMinutesBalance
														)} (${ws.meetingsAddon.addonTier})`
													: 'None'}
										</p>
									</div>
								</div>

								{ws.aiUsage ? (
									<div className="space-y-2 rounded-lg border border-border p-4">
										<div className="flex items-center justify-between gap-2">
											<h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
												AI Usage (30d · metadata-only)
											</h4>
											<a
												href={`/ai?workspaceId=${encodeURIComponent(ws.id)}`}
												className="text-xs font-medium text-primary hover:underline"
											>
												View in AI Usage
											</a>
										</div>
										<div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
											<div>
												<p className="text-muted-foreground">Runs</p>
												<p className="tnum font-semibold">{formatNumber(ws.aiUsage.runs30d)}</p>
											</div>
											<div>
												<p className="text-muted-foreground">Tokens (in/out)</p>
												<p className="tnum font-semibold">
													{formatNumber(ws.aiUsage.tokensIn30d)} / {formatNumber(ws.aiUsage.tokensOut30d)}
												</p>
											</div>
											<div>
												<p className="text-muted-foreground">Credits charged</p>
												<p className="tnum font-semibold">{formatNumber(ws.aiUsage.creditsCharged30d)}</p>
											</div>
											<div>
												<p className="text-muted-foreground">Last run</p>
												<p className="font-semibold">
													{ws.aiUsage.lastRunAt ? formatDateTime(ws.aiUsage.lastRunAt) : '—'}
												</p>
											</div>
										</div>
									</div>
								) : null}

								<div>
									<h4 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
										Owners &amp; Workspace Admins ({ws.owners.length})
									</h4>
									<div className="space-y-1.5">
										{ws.owners.map((o) => (
											<div
												key={o.userId}
												className="flex items-center justify-between rounded-md border border-border/70 px-2.5 py-1.5 text-xs"
											>
												<div>
													<p className="font-medium">{o.displayName}</p>
													<p className="text-muted-foreground">{o.email}</p>
												</div>
												<div className="flex items-center gap-1.5">
													<Badge tone="outline" className="text-[10px]">
														{o.roleKey}
													</Badge>
													{o.mfaEnabled ? (
														<Badge tone="success" className="text-[10px]">
															MFA
														</Badge>
													) : null}
												</div>
											</div>
										))}
									</div>
								</div>

								{ws.limitsExempt || canPlatformAdmin(role, 'workspaces.exempt_limits') ? (
									<div className="space-y-3 rounded-lg border border-border p-4">
										<div className="flex items-center justify-between gap-2">
											<h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
												Limit Exemption (Super-Admin)
											</h4>
											{ws.limitsExempt ? <Badge tone="success">Active</Badge> : null}
										</div>
										{ws.limitsExempt ? (
											<div className="space-y-1 text-xs text-muted-foreground">
												<p>
													Granted: {ws.limitsExemptAt ? formatDateTime(ws.limitsExemptAt) : 'Active'} ·
													Expiry:{' '}
													{ws.limitsExemptExpiresAt ? formatDateTime(ws.limitsExemptExpiresAt) : 'Permanent'}
												</p>
												{ws.limitsExemptReason ? <p>Reason: {ws.limitsExemptReason}</p> : null}
											</div>
										) : (
											<p className="text-xs text-muted-foreground">
												Exempts this workspace from plan entitlements, Cloud AI Smart Credits, and Cloud
												Meetings limits while preserving rate limits and safety guardrails.
											</p>
										)}
										{canPlatformAdmin(role, 'workspaces.exempt_limits') ? (
											<div className="space-y-2">
												<div className="flex flex-wrap items-center gap-2">
													<DatePicker
														ariaLabel="Limit exemption expiry date"
														value={exemptExpiresDate}
														onChange={setExemptExpiresDate}
														placeholder="Permanent (no expiry)"
														minDate={todayIso}
														presets={expiryPresets}
														className="max-w-xs"
													/>
													<span className="text-xs text-muted-foreground">
														Optional expiry (blank = permanent)
													</span>
												</div>
												<div className="flex flex-wrap gap-2">
													<Button
														size="sm"
														onClick={() => setConfirmAction({ kind: 'limits-exemption', exempt: true })}
													>
														{ws.limitsExempt ? 'Update Exemption Expiry' : 'Grant Limit Exemption'}
													</Button>
													{ws.limitsExempt ? (
														<Button
															size="sm"
															tone="destructive"
															onClick={() => setConfirmAction({ kind: 'limits-exemption', exempt: false })}
														>
															Revoke Limit Exemption
														</Button>
													) : null}
												</div>
											</div>
										) : null}
									</div>
								) : null}

								{canPlatformAdmin(role, 'billing.override') ? (
									<div className="space-y-3 rounded-lg border border-border p-4">
										<h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
											Manual Plan Comp / Quota Override
										</h4>
										<div className="grid grid-cols-2 gap-2">
											<Select
												value={plan}
												onValueChange={(v) => setPlan(v as 'free' | 'pro' | 'business' | 'enterprise')}
											>
												<SelectTrigger aria-label="Override plan">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="free">Free</SelectItem>
													<SelectItem value="pro">Pro</SelectItem>
													<SelectItem value="business">Business</SelectItem>
													<SelectItem value="enterprise">Enterprise</SelectItem>
												</SelectContent>
											</Select>
											<DatePicker
												ariaLabel="Override expiry date"
												value={expiresDate}
												onChange={setExpiresDate}
												placeholder="No expiry"
												minDate={todayIso}
												presets={expiryPresets}
											/>
											<Input
												type="number"
												placeholder="Seat override (optional)"
												value={seatOverride}
												onChange={(e) => setSeatOverride(e.target.value)}
											/>
											<Input
												type="number"
												placeholder="Storage GB override"
												value={storageGbOverride}
												onChange={(e) => setStorageGbOverride(e.target.value)}
											/>
										</div>
										<Button size="sm" onClick={() => setConfirmAction({ kind: 'plan' })}>
											Apply Plan Override
										</Button>
									</div>
								) : null}

								{canPlatformAdmin(role, 'billing.extend_grace') ? (
									<div className="space-y-2 rounded-lg border border-border p-4">
										<h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
											Extend Grace Period
										</h4>
										<div className="flex items-center gap-2">
											<DatePicker
												ariaLabel="Grace period end date"
												value={graceDate}
												onChange={setGraceDate}
												placeholder="Select grace end date"
												minDate={todayIso}
												presets={gracePresets}
												className="flex-1"
											/>
											<Button
												size="sm"
												tone="outline"
												disabled={!graceDate}
												onClick={() => setConfirmAction({ kind: 'grace' })}
											>
												Extend
											</Button>
										</div>
									</div>
								) : null}

								{canPlatformAdmin(role, 'billing.grant_credits') ||
								canPlatformAdmin(role, 'billing.grant_minutes') ? (
									<div className="grid gap-3 sm:grid-cols-2">
										{canPlatformAdmin(role, 'billing.grant_credits') ? (
											<div className="space-y-2 rounded-lg border border-border p-4">
												<p className="text-xs font-semibold">AI Credits Adjustment</p>
												<Input
													type="number"
													aria-label="AI credits delta"
													value={creditsDelta}
													onChange={(e) => setCreditsDelta(e.target.value)}
												/>
												<Button
													size="sm"
													tone="secondary"
													onClick={() => setConfirmAction({ kind: 'credits' })}
												>
													Grant Credits
												</Button>
											</div>
										) : null}
										{canPlatformAdmin(role, 'billing.grant_minutes') ? (
											<div className="space-y-2 rounded-lg border border-border p-4">
												<p className="text-xs font-semibold">Meeting Minutes Adjustment</p>
												<Input
													type="number"
													aria-label="Meeting minutes delta"
													value={minutesDelta}
													onChange={(e) => setMinutesDelta(e.target.value)}
												/>
												<Button
													size="sm"
													tone="secondary"
													onClick={() => setConfirmAction({ kind: 'minutes' })}
												>
													Grant Minutes
												</Button>
											</div>
										) : null}
									</div>
								) : null}

								{canPlatformAdmin(role, 'workspaces.suspend') ||
								canPlatformAdmin(role, 'workspaces.delete') ? (
									<div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
										<h4 className="text-xs font-semibold tracking-wide text-destructive uppercase">
											Danger Zone
										</h4>
										{canPlatformAdmin(role, 'workspaces.suspend') ? (
											<div className="space-y-2">
												{!ws.suspendedAt ? (
													<label
														htmlFor="ws-allow-export-suspended"
														className="flex items-center gap-2 text-xs"
													>
														<Checkbox
															id="ws-allow-export-suspended"
															checked={allowExport}
															onCheckedChange={(c) => setAllowExport(c === true)}
														/>
														Allow owner GDPR exports &amp; billing portal while suspended
													</label>
												) : (
													<p className="text-xs text-muted-foreground">
														Suspended {formatDateTime(ws.suspendedAt)}: {ws.suspendedReason}
													</p>
												)}
												<Button
													size="sm"
													tone={ws.suspendedAt ? 'outline' : 'destructive'}
													onClick={() => setConfirmAction({ kind: 'suspend', suspended: !ws.suspendedAt })}
												>
													{ws.suspendedAt ? 'Unsuspend Workspace' : 'Suspend Workspace'}
												</Button>
											</div>
										) : null}

										{canPlatformAdmin(role, 'workspaces.delete') ? (
											<div>
												<Button
													size="sm"
													tone={ws.deletedAt ? 'outline' : 'destructive'}
													onClick={() => setConfirmAction({ kind: 'delete', deleted: !ws.deletedAt })}
												>
													{ws.deletedAt ? 'Restore Workspace' : 'Soft-Delete Workspace'}
												</Button>
											</div>
										) : null}
									</div>
								) : null}
							</div>
						) : null}
					</div>
				</SheetContent>
			</Sheet>

			<ConfirmActionDialog
				open={Boolean(confirmAction)}
				onOpenChange={(o) => {
					if (!o) {
						setConfirmAction(null)
						setActionError(null)
					}
				}}
				title={
					confirmAction?.kind === 'suspend'
						? confirmAction.suspended
							? `Suspend ${ws?.slug ?? 'workspace'}`
							: `Unsuspend ${ws?.slug ?? 'workspace'}`
						: confirmAction?.kind === 'delete'
							? confirmAction.deleted
								? `Soft-delete ${ws?.slug ?? 'workspace'}`
								: `Restore ${ws?.slug ?? 'workspace'}`
							: confirmAction?.kind === 'limits-exemption'
								? confirmAction.exempt
									? `Exempt ${ws?.slug ?? 'workspace'} from limits`
									: `Revoke limit exemption for ${ws?.slug ?? 'workspace'}`
								: confirmAction?.kind === 'plan'
									? `Override plan to ${plan.toUpperCase()}`
									: confirmAction?.kind === 'grace'
										? 'Extend billing grace period'
										: confirmAction?.kind === 'credits'
											? `Adjust AI credits (${creditsDelta})`
											: `Adjust meeting minutes (${minutesDelta})`
				}
				description="Every workspace state change is logged immutably to the Cloud audit trail."
				confirmLabel="Execute"
				isTier1={confirmAction?.kind !== 'grace'}
				tone={
					confirmAction?.kind === 'suspend' ||
					confirmAction?.kind === 'delete' ||
					(confirmAction?.kind === 'limits-exemption' && !confirmAction.exempt)
						? 'destructive'
						: 'default'
				}
				confirmPhrase={
					confirmAction?.kind === 'suspend' ||
					confirmAction?.kind === 'delete' ||
					confirmAction?.kind === 'limits-exemption'
						? ws?.slug
						: undefined
				}
				pending={pending}
				error={actionError}
				onConfirm={runConfirmedAction}
			/>
		</>
	)
}
