import { canPlatformAdmin } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { Checkbox } from '@huriro/ui/checkbox'
import { Input } from '@huriro/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { Slider } from '@huriro/ui/slider'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Flag, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { useAdminPosture } from '@/lib/use-posture'
import { useAdminUiStore } from '@/stores/admin-ui-store'

type PendingFlagOrSetting =
	| {
			readonly kind: 'flag'
			readonly key: string
			readonly description: string
			readonly enabled: boolean
			readonly rollout: number
	  }
	| {
			readonly kind: 'override_add'
			readonly flagKey: string
			readonly scopeType: 'workspace' | 'user'
			readonly scopeId: string
			readonly enabled: boolean
	  }
	| {
			readonly kind: 'override_del'
			readonly flagKey: string
			readonly scopeType: 'workspace' | 'user'
			readonly scopeId: string
	  }
	| {
			readonly kind: 'setting'
			readonly key: 'workspace_creation' | 'maintenance_read_only' | 'global_announcement_banner'
			readonly value: unknown
			readonly isTier1: boolean
			readonly confirmPhrase?: string | undefined
	  }
	| null

export default function FlagsPage() {
	const { data: posture } = useAdminPosture()
	const role = posture?.role
	const queryClient = useQueryClient()
	const pushToast = useAdminUiStore((s) => s.pushToast)

	const flagsQuery = useQuery({ queryKey: ['admin', 'flags'], queryFn: () => adminApi.listFlags() })
	const settingsQuery = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => adminApi.listSettings() })

	const [newFlagKey, setNewFlagKey] = useState('')
	const [newFlagDesc, setNewFlagDesc] = useState('')
	const [newFlagEnabled, setNewFlagEnabled] = useState(true)
	const [newFlagRollout, setNewFlagRollout] = useState(100)

	const [overrideFlagKey, setOverrideFlagKey] = useState('')
	const [overrideScope, setOverrideScope] = useState<'workspace' | 'user'>('workspace')
	const [overrideId, setOverrideId] = useState('')
	const [overrideEnabled, setOverrideEnabled] = useState(true)

	const [bannerText, setBannerText] = useState('')
	const [bannerTone, setBannerTone] = useState<'info' | 'warning'>('info')

	const [confirm, setConfirm] = useState<PendingFlagOrSetting>(null)
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const canWriteFlags = canPlatformAdmin(role, 'flags.write')
	const canWriteSettings = canPlatformAdmin(role, 'settings.write')

	const settingsMap = new Map((settingsQuery.data?.data ?? []).map((s) => [s.key, s.value]))
	const maintenanceOn = settingsMap.get('maintenance_read_only') === true
	const creationPolicy = settingsMap.get('workspace_creation') === 'restricted' ? 'restricted' : 'open'

	async function executeConfirm(reason: string) {
		if (!confirm) return
		setPending(true)
		setError(null)
		try {
			switch (confirm.kind) {
				case 'flag':
					await adminApi.upsertFlag(confirm.key, {
						description: confirm.description,
						enabled: confirm.enabled,
						rollout: confirm.rollout,
						reason
					})
					await queryClient.invalidateQueries({ queryKey: ['admin', 'flags'] })
					setNewFlagKey('')
					setNewFlagDesc('')
					break
				case 'override_add':
					await adminApi.setFlagOverride(confirm.flagKey, {
						scopeType: confirm.scopeType,
						scopeId: confirm.scopeId,
						enabled: confirm.enabled,
						reason
					})
					await queryClient.invalidateQueries({ queryKey: ['admin', 'flags'] })
					setOverrideId('')
					break
				case 'override_del':
					await adminApi.deleteFlagOverride(confirm.flagKey, confirm.scopeType, confirm.scopeId, { reason })
					await queryClient.invalidateQueries({ queryKey: ['admin', 'flags'] })
					break
				case 'setting':
					await adminApi.updateSetting(confirm.key, { value: confirm.value, reason })
					await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] })
					break
			}
			pushToast({ title: 'Configuration saved', tone: 'success' })
			setConfirm(null)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Save failed')
		} finally {
			setPending(false)
		}
	}

	return (
		<div className="space-y-6">
			<div>
				<h1 className="text-xl font-semibold tracking-tight">Feature Flags &amp; Instance Settings</h1>
				<p className="text-sm text-muted-foreground">
					Manage global rollout percentages, tenant/user overrides, and Cloud instance-wide controls.
				</p>
			</div>

			<div className="grid gap-4 lg:grid-cols-3">
				<Card className={maintenanceOn ? 'border-destructive/60 bg-destructive/5' : ''}>
					<CardHeader>
						<CardTitle className="text-sm">Maintenance Read-Only Mode</CardTitle>
						<CardDescription>
							Rejects all non-admin state-changing requests with HTTP 503 <code>read_only_mode</code>.
						</CardDescription>
					</CardHeader>
					<CardContent className="flex items-center justify-between">
						<Badge tone={maintenanceOn ? 'danger' : 'success'}>
							{maintenanceOn ? 'ENABLED (Read-Only)' : 'Normal (Read/Write)'}
						</Badge>
						{canWriteSettings ? (
							<Button
								size="sm"
								tone={maintenanceOn ? 'outline' : 'destructive'}
								onClick={() =>
									setConfirm({
										kind: 'setting',
										key: 'maintenance_read_only',
										value: !maintenanceOn,
										isTier1: true,
										confirmPhrase: maintenanceOn ? 'RESUME WRITES' : 'MAINTENANCE'
									})
								}
							>
								{maintenanceOn ? 'Disable Maintenance' : 'Enable Maintenance'}
							</Button>
						) : null}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle className="text-sm">Workspace Creation Policy</CardTitle>
						<CardDescription>
							Controls whether any Cloud user may create workspaces (<code>open</code> vs{' '}
							<code>restricted</code>).
						</CardDescription>
					</CardHeader>
					<CardContent className="flex items-center justify-between">
						<Badge tone={creationPolicy === 'restricted' ? 'warning' : 'secondary'}>{creationPolicy}</Badge>
						{canWriteSettings ? (
							<Button
								size="sm"
								tone="outline"
								onClick={() =>
									setConfirm({
										kind: 'setting',
										key: 'workspace_creation',
										value: creationPolicy === 'open' ? 'restricted' : 'open',
										isTier1: true
									})
								}
							>
								Switch to {creationPolicy === 'open' ? 'restricted' : 'open'}
							</Button>
						) : null}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle className="text-sm">Global Announcement Banner</CardTitle>
						<CardDescription>Broadcasts an operator status banner across Cloud sessions.</CardDescription>
					</CardHeader>
					<CardContent className="space-y-2">
						<div className="flex gap-2">
							<Input
								placeholder="Scheduled maintenance Sunday 02:00 UTC..."
								aria-label="Announcement message"
								value={bannerText}
								onChange={(e) => setBannerText(e.target.value)}
							/>
							<Select value={bannerTone} onValueChange={(v) => setBannerTone(v as 'info' | 'warning')}>
								<SelectTrigger className="w-28" aria-label="Banner tone">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="info">Info</SelectItem>
									<SelectItem value="warning">Warning</SelectItem>
								</SelectContent>
							</Select>
						</div>
						{canWriteSettings ? (
							<div className="flex gap-2">
								<Button
									size="sm"
									disabled={!bannerText.trim()}
									onClick={() =>
										setConfirm({
											kind: 'setting',
											key: 'global_announcement_banner',
											value: { message: bannerText.trim(), tone: bannerTone },
											isTier1: true
										})
									}
								>
									Publish Banner
								</Button>
								<Button
									size="sm"
									tone="outline"
									onClick={() =>
										setConfirm({
											kind: 'setting',
											key: 'global_announcement_banner',
											value: null,
											isTier1: true
										})
									}
								>
									Clear
								</Button>
							</div>
						) : null}
					</CardContent>
				</Card>
			</div>

			{canWriteFlags ? (
				<Card>
					<CardHeader>
						<CardTitle className="text-sm">Create or Update Feature Flag</CardTitle>
					</CardHeader>
					<CardContent className="grid gap-3 md:grid-cols-5">
						<Input
							placeholder="flag_key (e.g. ai_v3)"
							aria-label="Flag key"
							value={newFlagKey}
							onChange={(e) => setNewFlagKey(e.target.value)}
						/>
						<Input
							placeholder="Description"
							aria-label="Flag description"
							value={newFlagDesc}
							onChange={(e) => setNewFlagDesc(e.target.value)}
							className="md:col-span-2"
						/>
						<div className="flex items-center gap-3">
							<label htmlFor="new-flag-enabled" className="flex items-center gap-1.5 text-xs">
								<Checkbox
									id="new-flag-enabled"
									checked={newFlagEnabled}
									onCheckedChange={(c) => setNewFlagEnabled(c === true)}
								/>
								Enabled
							</label>
							<div className="flex-1 space-y-1">
								<span className="tnum text-[11px] text-muted-foreground">Rollout {newFlagRollout}%</span>
								<Slider
									value={[newFlagRollout]}
									min={0}
									max={100}
									step={5}
									onValueChange={(v) => setNewFlagRollout(v[0] ?? 0)}
								/>
							</div>
						</div>
						<Button
							size="sm"
							disabled={!newFlagKey.trim()}
							onClick={() =>
								setConfirm({
									kind: 'flag',
									key: newFlagKey.trim(),
									description: newFlagDesc.trim(),
									enabled: newFlagEnabled,
									rollout: newFlagRollout
								})
							}
						>
							<Plus className="size-3.5" aria-hidden />
							Save Flag
						</Button>
					</CardContent>
				</Card>
			) : null}

			<div className="space-y-3">
				{(flagsQuery.data?.data ?? []).map((flag) => (
					<Card key={flag.key}>
						<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
							<div className="flex items-center gap-2">
								<Flag className="size-4 text-primary" aria-hidden />
								<CardTitle className="font-mono text-sm">{flag.key}</CardTitle>
								<Badge tone={flag.enabled ? 'success' : 'secondary'}>
									{flag.enabled ? `ON · ${flag.rollout}%` : 'OFF'}
								</Badge>
							</div>
							{canWriteFlags ? (
								<Button
									size="sm"
									tone="outline"
									onClick={() =>
										setConfirm({
											kind: 'flag',
											key: flag.key,
											description: flag.description,
											enabled: !flag.enabled,
											rollout: flag.rollout
										})
									}
								>
									Toggle {flag.enabled ? 'Off' : 'On'}
								</Button>
							) : null}
						</CardHeader>
						<CardContent className="space-y-3 text-xs">
							{flag.description ? <p className="text-muted-foreground">{flag.description}</p> : null}
							{flag.overrides.length > 0 ? (
								<div className="flex flex-wrap gap-2">
									{flag.overrides.map((ov) => (
										<div
											key={`${ov.scopeType}:${ov.scopeId}`}
											className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1"
										>
											<Badge tone={ov.enabled ? 'success' : 'danger'} className="text-[10px]">
												{ov.scopeType}: {ov.scopeId.slice(0, 8)} → {ov.enabled ? 'ON' : 'OFF'}
											</Badge>
											{canWriteFlags ? (
												<button
													type="button"
													aria-label={`Remove override ${ov.scopeId}`}
													onClick={() =>
														setConfirm({
															kind: 'override_del',
															flagKey: flag.key,
															scopeType: ov.scopeType,
															scopeId: ov.scopeId
														})
													}
													className="text-muted-foreground hover:text-destructive"
												>
													<Trash2 className="size-3" aria-hidden />
												</button>
											) : null}
										</div>
									))}
								</div>
							) : null}
							{canWriteFlags ? (
								<div className="flex flex-wrap items-center gap-2 pt-1">
									<Select
										value={overrideFlagKey === flag.key ? overrideScope : 'workspace'}
										onValueChange={(v) => {
											setOverrideFlagKey(flag.key)
											setOverrideScope(v as 'workspace' | 'user')
										}}
									>
										<SelectTrigger className="h-8 w-32" aria-label="Override scope">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="workspace">Workspace</SelectItem>
											<SelectItem value="user">User</SelectItem>
										</SelectContent>
									</Select>
									<Input
										placeholder="Target UUID"
										aria-label={`Override target UUID for ${flag.key}`}
										value={overrideFlagKey === flag.key ? overrideId : ''}
										onChange={(e) => {
											setOverrideFlagKey(flag.key)
											setOverrideId(e.target.value)
										}}
										className="h-8 max-w-xs font-mono text-xs"
									/>
									<label htmlFor={`ov-enabled-${flag.key}`} className="flex items-center gap-1.5">
										<Checkbox
											id={`ov-enabled-${flag.key}`}
											checked={overrideFlagKey === flag.key ? overrideEnabled : true}
											onCheckedChange={(c) => {
												setOverrideFlagKey(flag.key)
												setOverrideEnabled(c === true)
											}}
										/>
										Enabled
									</label>
									<Button
										size="sm"
										tone="secondary"
										disabled={overrideFlagKey !== flag.key || !overrideId.trim()}
										onClick={() =>
											setConfirm({
												kind: 'override_add',
												flagKey: flag.key,
												scopeType: overrideScope,
												scopeId: overrideId.trim(),
												enabled: overrideEnabled
											})
										}
									>
										Add Override
									</Button>
								</div>
							) : null}
						</CardContent>
					</Card>
				))}
			</div>

			<ConfirmActionDialog
				open={Boolean(confirm)}
				onOpenChange={(o) => {
					if (!o) {
						setConfirm(null)
						setError(null)
					}
				}}
				title={
					confirm?.kind === 'setting'
						? `Update instance setting: ${confirm.key}`
						: confirm?.kind === 'flag'
							? `Update feature flag: ${confirm.key}`
							: 'Update feature flag override'
				}
				description="Flag and instance-level mutations are recorded in the immutable Cloud audit log."
				confirmLabel="Apply Change"
				isTier1={confirm?.kind === 'setting' ? confirm.isTier1 : false}
				confirmPhrase={confirm?.kind === 'setting' ? confirm.confirmPhrase : undefined}
				tone={confirm?.kind === 'setting' ? 'destructive' : 'default'}
				pending={pending}
				error={error}
				onConfirm={executeConfirm}
			/>
		</div>
	)
}
