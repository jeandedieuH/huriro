import type {
	RetentionHoldDto,
	RetentionHoldScopeType,
	WorkspaceExportDto,
	WorkspaceExportFormat,
	WorkspaceExportScopeType
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Download, Lock, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspace } from '@/lib/workspace'
import {
	SettingsCard,
	SettingsCardBody,
	SettingsCardHeader,
	SettingsEmptyState,
	SettingsNotice
} from './settings-primitives'

const EraseSchema = z.object({
	confirmEmail: z.email('Enter your account email to confirm erasure')
})

function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function GovernanceSettingsPanel() {
	const { api } = useWorkspace()

	const [exportsList, setExportsList] = useState<WorkspaceExportDto[]>([])
	const [holds, setHolds] = useState<RetentionHoldDto[]>([])
	const [loading, setLoading] = useState(true)
	const [exporting, setExporting] = useState(false)
	const [scopeType, setScopeType] = useState<WorkspaceExportScopeType>('workspace')
	const [scopeId, setScopeId] = useState('')
	const [exportFormat, setExportFormat] = useState<WorkspaceExportFormat>('json')

	const [holdName, setHoldName] = useState('')
	const [holdReason, setHoldReason] = useState('')
	const [holdScopeType, setHoldScopeType] = useState<RetentionHoldScopeType>('workspace')
	const [holdScopeId, setHoldScopeId] = useState('')
	const [savingHold, setSavingHold] = useState(false)

	const [erasing, setErasing] = useState(false)
	const [confirmEmail, setConfirmEmail] = useState('')
	const [erasedMessage, setErasedMessage] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		void Promise.all([api.listWorkspaceExports(), api.listRetentionHolds()])
			.then(([rows, holdRows]) => {
				if (cancelled) return
				setExportsList(rows)
				setHolds(holdRows)
				setLoading(false)
			})
			.catch((err) => {
				if (cancelled) return
				setError(err instanceof Error ? err.message : 'Failed to load governance exports')
				setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [api])

	async function handleCreateExport() {
		if (exporting) return
		setExporting(true)
		setError(null)
		try {
			const created = await api.createWorkspaceExport({
				scopeType,
				...(scopeType !== 'workspace' && scopeId.trim() ? { scopeId: scopeId.trim() } : {}),
				format: exportFormat
			})
			setExportsList((prev) => [created, ...prev])
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to export workspace data')
		} finally {
			setExporting(false)
		}
	}

	async function handleCreateHold(ev: React.FormEvent) {
		ev.preventDefault()
		if (savingHold || !holdName.trim()) return
		setSavingHold(true)
		setError(null)
		try {
			const created = await api.createRetentionHold({
				name: holdName.trim(),
				reason: holdReason.trim(),
				scopeType: holdScopeType,
				...(holdScopeType !== 'workspace' && holdScopeId.trim() ? { scopeId: holdScopeId.trim() } : {})
			})
			setHolds((prev) => [created, ...prev])
			setHoldName('')
			setHoldReason('')
			setHoldScopeId('')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to create retention hold')
		} finally {
			setSavingHold(false)
		}
	}

	async function handleReleaseHold(id: string) {
		setError(null)
		try {
			const released = await api.releaseRetentionHold(id)
			setHolds((prev) => prev.map((h) => (h.id === id ? released : h)))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to release retention hold')
		}
	}

	async function handleEraseAccount(ev: React.FormEvent) {
		ev.preventDefault()
		if (erasing) return
		const parsed = EraseSchema.safeParse({ confirmEmail: confirmEmail.trim() })
		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? 'Invalid email')
			return
		}
		setErasing(true)
		setError(null)
		try {
			await api.eraseMyAccount({ confirmEmail: parsed.data.confirmEmail })
			setErasedMessage(t('settings.governance.erase-done'))
			setConfirmEmail('')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Account erasure failed')
		} finally {
			setErasing(false)
		}
	}

	return (
		<div className="space-y-5">
			<SettingsCard labelledBy="settings-governance-heading">
				<SettingsCardHeader
					headingId="settings-governance-heading"
					icon={<ShieldCheck className="size-4" />}
					title={t('settings.governance.title')}
					description={t('settings.governance.desc')}
					action={
						<Button
							type="button"
							size="sm"
							disabled={exporting}
							loading={exporting}
							onClick={() => void handleCreateExport()}
						>
							<Download className="size-3.5" aria-hidden />
							<span>{t('settings.governance.export-btn')}</span>
						</Button>
					}
				/>
				<SettingsCardBody className="space-y-4">
					<div className="grid gap-3 sm:grid-cols-3">
						<div className="space-y-1">
							<label htmlFor="export-scope" className="text-xs font-medium text-foreground">
								{t('settings.governance.scope-label')}
							</label>
							<Select value={scopeType} onValueChange={(v) => setScopeType(v as WorkspaceExportScopeType)}>
								<SelectTrigger id="export-scope">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="workspace">Workspace</SelectItem>
									<SelectItem value="teamspace">Teamspace</SelectItem>
									<SelectItem value="mail_inbox">Mail Inbox</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<label htmlFor="export-format" className="text-xs font-medium text-foreground">
								{t('settings.governance.format-label')}
							</label>
							<Select value={exportFormat} onValueChange={(v) => setExportFormat(v as WorkspaceExportFormat)}>
								<SelectTrigger id="export-format">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="json">JSON</SelectItem>
									<SelectItem value="csv">CSV</SelectItem>
									<SelectItem value="eml">EML</SelectItem>
								</SelectContent>
							</Select>
						</div>
						{scopeType !== 'workspace' ? (
							<div className="space-y-1">
								<label htmlFor="export-scope-id" className="text-xs font-medium text-foreground">
									Scope UUID
								</label>
								<Input
									id="export-scope-id"
									value={scopeId}
									onChange={(e) => setScopeId(e.target.value)}
									placeholder="00000000-0000-7000-8000-..."
								/>
							</div>
						) : null}
					</div>

					{loading ? (
						<Skeleton className="h-16 w-full" />
					) : exportsList.length === 0 ? (
						<SettingsEmptyState
							icon={<Download className="size-4" />}
							message={t('settings.governance.export-empty')}
						/>
					) : (
						<div className="space-y-2.5">
							<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
								{t('settings.governance.exports-list')}
							</h3>
							<ul className="space-y-2">
								{exportsList.map((item) => (
									<li
										key={item.id}
										className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs"
									>
										<div className="flex flex-wrap items-center gap-2">
											<Badge tone={item.status === 'completed' ? 'success' : 'outline'}>{item.status}</Badge>
											<Badge tone="outline">{item.scopeType}</Badge>
											<Badge tone="secondary">{item.format.toUpperCase()}</Badge>
											<span className="font-mono text-foreground">{item.id.slice(0, 8)}</span>
											<span className="text-muted-foreground tnum">{formatBytes(item.byteSize)}</span>
										</div>
										{item.status === 'completed' ? (
											<a
												href={api.getWorkspaceExportDownloadUrl(item.id)}
												className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
											>
												<Download className="size-3.5" aria-hidden />
												<span>{t('settings.governance.export-download')}</span>
											</a>
										) : null}
									</li>
								))}
							</ul>
						</div>
					)}
				</SettingsCardBody>
			</SettingsCard>

			<SettingsCard labelledBy="settings-governance-holds-heading">
				<SettingsCardHeader
					headingId="settings-governance-holds-heading"
					icon={<Lock className="size-4" />}
					title={t('settings.governance.holds.title')}
					description={t('settings.governance.holds.desc')}
					badge={<Badge tone="secondary">{holds.filter((h) => h.active).length}</Badge>}
				/>
				<SettingsCardBody className="space-y-4">
					<form onSubmit={(e) => void handleCreateHold(e)} className="grid gap-3 sm:grid-cols-4">
						<Input
							aria-label="Hold name"
							placeholder="Q4 Legal Hold"
							value={holdName}
							onChange={(e) => setHoldName(e.target.value)}
							required
						/>
						<Input
							aria-label="Hold reason"
							placeholder="Reason"
							value={holdReason}
							onChange={(e) => setHoldReason(e.target.value)}
						/>
						<Select
							value={holdScopeType}
							onValueChange={(v) => setHoldScopeType(v as RetentionHoldScopeType)}
						>
							<SelectTrigger aria-label="Hold scope">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="workspace">Workspace</SelectItem>
								<SelectItem value="teamspace">Teamspace</SelectItem>
								<SelectItem value="mail_inbox">Mail Inbox</SelectItem>
								<SelectItem value="chat_channel">Chat Channel</SelectItem>
							</SelectContent>
						</Select>
						<div className="flex gap-2">
							{holdScopeType !== 'workspace' ? (
								<Input
									aria-label="Hold scope UUID"
									placeholder="Scope UUID"
									value={holdScopeId}
									onChange={(e) => setHoldScopeId(e.target.value)}
									required
								/>
							) : null}
							<Button type="submit" size="sm" disabled={savingHold} loading={savingHold}>
								{t('settings.governance.holds.create')}
							</Button>
						</div>
					</form>

					{holds.length === 0 ? (
						<SettingsEmptyState
							icon={<Lock className="size-4" />}
							message={t('settings.governance.holds.empty')}
						/>
					) : (
						<ul className="space-y-2">
							{holds.map((hold) => (
								<li
									key={hold.id}
									className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/40 px-3.5 py-2 text-xs"
								>
									<div className="flex flex-wrap items-center gap-2">
										<span className="font-semibold text-foreground">{hold.name}</span>
										<Badge tone="outline">{hold.scopeType}</Badge>
										<Badge tone={hold.active ? 'warning' : 'secondary'}>
											{hold.active ? 'active' : 'released'}
										</Badge>
									</div>
									{hold.active ? (
										<Button
											type="button"
											size="sm"
											tone="outline"
											onClick={() => void handleReleaseHold(hold.id)}
										>
											{t('settings.governance.holds.release')}
										</Button>
									) : null}
								</li>
							))}
						</ul>
					)}
				</SettingsCardBody>
			</SettingsCard>

			<SettingsCard tone="danger" labelledBy="settings-governance-erase-heading">
				<SettingsCardHeader
					headingId="settings-governance-erase-heading"
					tone="danger"
					icon={<ShieldAlert className="size-4" />}
					title={t('settings.governance.erase-title')}
					description={t('settings.governance.erase-warning')}
					badge={<Badge tone="danger">{t('settings.governance.danger-zone')}</Badge>}
				/>
				<SettingsCardBody>
					<form onSubmit={(e) => void handleEraseAccount(e)} className="space-y-3">
						<div className="flex flex-col gap-2 sm:flex-row sm:items-end">
							<div className="flex-1 space-y-1.5">
								<label htmlFor="governance-erase-email" className="text-xs font-medium text-foreground">
									{t('settings.governance.erase-confirm-label')}
								</label>
								<Input
									id="governance-erase-email"
									type="email"
									value={confirmEmail}
									onChange={(e) => setConfirmEmail(e.target.value)}
									placeholder="you@example.com"
								/>
							</div>
							<Button type="submit" size="sm" tone="destructive" disabled={erasing} loading={erasing}>
								{t('settings.governance.erase-btn')}
							</Button>
						</div>
						{erasedMessage ? <SettingsNotice tone="success">{erasedMessage}</SettingsNotice> : null}
						{error ? <SettingsNotice tone="danger">{error}</SettingsNotice> : null}
					</form>
				</SettingsCardBody>
			</SettingsCard>
		</div>
	)
}
