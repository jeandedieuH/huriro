import type { AgentApprovalDto, DecideApprovalResult } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useSyncInvalidation } from '@huriro/sync-client'
import { ArrowLeft, CheckCheck, ExternalLink, ShieldAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { TaskApiBridge } from '@/lib/api-bridge'

function approvalTone(status: string): 'success' | 'danger' | 'warning' | 'secondary' {
	if (status === 'executed' || status === 'approved') return 'success'
	if (status === 'failed' || status === 'denied') return 'danger'
	if (status === 'pending' || status === 'executing') return 'warning'
	return 'secondary'
}

function failureDetail(result: DecideApprovalResult): string {
	const raw = result.executionResult
	if (typeof raw === 'string') return raw
	if (raw === undefined) return 'unknown'
	return JSON.stringify(raw).slice(0, 160)
}

function ApprovalCard({
	approval,
	busy,
	reason,
	onReasonChange,
	onDecide,
	showDetailLink
}: {
	readonly approval: AgentApprovalDto
	readonly busy: boolean
	readonly reason: string
	readonly onReasonChange: (value: string) => void
	readonly onDecide: (decision: 'approve' | 'deny') => void
	readonly showDetailLink: boolean
}) {
	return (
		<div className="space-y-3 rounded-lg border border-border bg-surface-2/40 p-4 text-xs">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-center gap-2">
					<span className="text-sm font-semibold text-foreground">
						{approval.agentName || approval.agentId}
					</span>
					<Badge tone="warning">{approval.tier}</Badge>
					<Badge tone="outline" className="font-mono">
						{approval.tool}
					</Badge>
					<Badge tone={approvalTone(approval.status)}>{approval.status}</Badge>
				</div>
				<span className="text-muted-foreground tnum">
					{t('settings.approvals.expires')}: {new Date(approval.expiresAt).toLocaleString()}
				</span>
			</div>
			<pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">
				{approval.previewMd}
			</pre>
			{approval.errorCode ? (
				<p className="text-destructive">
					{t('approvals.error-code')}: <span className="font-mono">{approval.errorCode}</span>
				</p>
			) : null}
			{approval.status === 'pending' ? (
				<div className="flex flex-wrap items-center gap-2">
					<Input
						value={reason}
						onChange={(ev) => onReasonChange(ev.target.value)}
						placeholder={t('settings.approvals.reason')}
						aria-label={t('settings.approvals.reason')}
						className="h-8 max-w-64 text-xs"
					/>
					<Button size="sm" type="button" loading={busy} onClick={() => onDecide('approve')}>
						{t('settings.approvals.approve')}
					</Button>
					<Button size="sm" tone="outline" type="button" disabled={busy} onClick={() => onDecide('deny')}>
						{t('settings.approvals.deny')}
					</Button>
				</div>
			) : null}
			{showDetailLink ? (
				<a
					href={`/approvals/${encodeURIComponent(approval.id)}`}
					className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
				>
					<ExternalLink className="size-3" aria-hidden />
					{t('approvals.open-detail')}
				</a>
			) : null}
		</div>
	)
}

export function ApprovalsQueueView({ api }: { readonly api: TaskApiBridge }) {
	const [pending, setPending] = useState<AgentApprovalDto[]>([])
	const [history, setHistory] = useState<AgentApprovalDto[] | null>(null)
	const [reasons, setReasons] = useState<Record<string, string>>({})
	const [loading, setLoading] = useState(true)
	const [denied, setDenied] = useState(false)
	const [busyId, setBusyId] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)

	const loadPending = useCallback(() => {
		void api
			.listApprovals('pending')
			.then((res) => {
				setPending([...res.data])
				setDenied(false)
			})
			.catch((err) => {
				const status = (err as { status?: number } | null)?.status
				if (status === 403) setDenied(true)
			})
			.finally(() => setLoading(false))
	}, [api])

	useEffect(() => {
		loadPending()
	}, [loadPending])

	useSyncInvalidation(
		(change) => change.entity === 'agent_approval',
		() => {
			loadPending()
			setHistory(null)
		}
	)

	function loadHistory() {
		if (history !== null) return
		void api
			.listApprovals()
			.then((res) => setHistory(res.data.filter((a) => a.status !== 'pending')))
			.catch(() => setHistory([]))
	}

	async function decide(approval: AgentApprovalDto, decision: 'approve' | 'deny') {
		setBusyId(approval.id)
		setError(null)
		const reason = reasons[approval.id]?.trim()
		try {
			const result = await api.decideApproval(approval.id, {
				decision,
				...(reason ? { reason } : {})
			})
			setPending((prev) => prev.filter((a) => a.id !== approval.id))
			setHistory(null)
			if (result.status === 'failed') {
				setError(t('settings.approvals.failed', { code: failureDetail(result) }))
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to record decision')
		} finally {
			setBusyId(null)
		}
	}

	return (
		<div className="mx-auto w-full max-w-4xl space-y-4 px-5 py-6 md:px-8">
			<header className="space-y-1">
				<h1 className="text-xl font-semibold tracking-tight text-foreground">{t('approvals.title')}</h1>
				<p className="text-sm text-muted-foreground">{t('approvals.desc')}</p>
			</header>
			{loading ? (
				<p className="text-sm text-muted-foreground">{t('approvals.loading')}</p>
			) : denied ? (
				<div className="rounded-lg border border-border bg-surface-2/40 p-4 text-sm text-muted-foreground">
					{t('settings.approvals.denied')}
				</div>
			) : (
				<section className="rounded-xl border border-border bg-background p-4 shadow-(--shadow-1)">
					{error ? (
						<div className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
							{error}
						</div>
					) : null}
					<Tabs defaultValue="pending" onValueChange={(v) => v === 'history' && loadHistory()}>
						<TabsList aria-label={t('approvals.tabs-label')}>
							<TabsTrigger value="pending">
								{t('settings.approvals.tab-pending')}
								{pending.length > 0 ? (
									<Badge tone="secondary" className="ml-1.5 tnum">
										{pending.length}
									</Badge>
								) : null}
							</TabsTrigger>
							<TabsTrigger value="history">{t('approvals.tab-history')}</TabsTrigger>
						</TabsList>
						<TabsContent value="pending" className="space-y-3 pt-3">
							{pending.length === 0 ? (
								<p className="flex items-center gap-2 rounded-lg border border-border bg-surface-2/40 p-4 text-sm text-muted-foreground">
									<CheckCheck className="size-4" aria-hidden />
									{t('approvals.no-pending')}
								</p>
							) : (
								pending.map((approval) => (
									<ApprovalCard
										key={approval.id}
										approval={approval}
										busy={busyId === approval.id}
										reason={reasons[approval.id] ?? ''}
										onReasonChange={(value) => setReasons((prev) => ({ ...prev, [approval.id]: value }))}
										onDecide={(decision) => void decide(approval, decision)}
										showDetailLink
									/>
								))
							)}
						</TabsContent>
						<TabsContent value="history" className="space-y-3 pt-3">
							{history === null ? (
								<p className="text-sm text-muted-foreground">{t('approvals.loading')}</p>
							) : history.length === 0 ? (
								<p className="text-sm text-muted-foreground">{t('approvals.history-empty')}</p>
							) : (
								history.map((approval) => (
									<ApprovalCard
										key={approval.id}
										approval={approval}
										busy={false}
										reason=""
										onReasonChange={() => {}}
										onDecide={() => {}}
										showDetailLink
									/>
								))
							)}
						</TabsContent>
					</Tabs>
				</section>
			)}
		</div>
	)
}

export function ApprovalDetailView({
	api,
	approvalId
}: {
	readonly api: TaskApiBridge
	readonly approvalId: string
}) {
	const [approval, setApproval] = useState<AgentApprovalDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [reason, setReason] = useState('')
	const [busy, setBusy] = useState(false)
	const [outcome, setOutcome] = useState<DecideApprovalResult | null>(null)

	const reload = useCallback(() => {
		void api
			.getApproval(approvalId)
			.then((res) => {
				setApproval(res)
				setError(null)
			})
			.catch((err) => {
				const status = (err as { status?: number } | null)?.status
				setError(
					status === 404
						? t('approvals.not-found')
						: err instanceof Error
							? err.message
							: t('approvals.not-found')
				)
			})
			.finally(() => setLoading(false))
	}, [api, approvalId])

	useEffect(() => {
		reload()
	}, [reload])

	useSyncInvalidation(
		(change) => change.entity === 'agent_approval' && change.id === approvalId,
		() => reload()
	)

	async function decide(decision: 'approve' | 'deny') {
		setBusy(true)
		setError(null)
		const trimmed = reason.trim()
		try {
			const result = await api.decideApproval(approvalId, {
				decision,
				...(trimmed ? { reason: trimmed } : {})
			})
			setOutcome(result)
			if (result.status === 'failed') {
				setError(t('settings.approvals.failed', { code: failureDetail(result) }))
			}
			reload()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to record decision')
		} finally {
			setBusy(false)
		}
	}

	return (
		<div className="mx-auto w-full max-w-3xl space-y-4 px-5 py-6 md:px-8">
			<a
				href="/approvals"
				className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft className="size-3.5" aria-hidden />
				{t('approvals.back')}
			</a>
			<header className="space-y-1">
				<h1 className="text-xl font-semibold tracking-tight text-foreground">
					{t('approvals.detail-title')}
				</h1>
				<p className="text-sm text-muted-foreground">{t('approvals.detail-desc')}</p>
			</header>
			{loading ? (
				<p className="text-sm text-muted-foreground">{t('approvals.loading')}</p>
			) : approval ? (
				<section className="space-y-4 rounded-xl border border-border bg-background p-5 shadow-(--shadow-1)">
					{error ? (
						<div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
							{error}
						</div>
					) : null}
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-base font-semibold text-foreground">
							{approval.agentName || approval.agentId}
						</span>
						<Badge tone="warning">{approval.tier}</Badge>
						<Badge tone="outline" className="font-mono">
							{approval.tool}
						</Badge>
						<Badge tone={approvalTone(approval.status)}>{approval.status}</Badge>
					</div>
					<pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-surface-2/40 p-3 font-mono text-xs text-foreground">
						{approval.previewMd}
					</pre>
					<dl className="grid gap-2 text-xs sm:grid-cols-2">
						<div>
							<dt className="text-muted-foreground">{t('approvals.status')}</dt>
							<dd className="font-medium text-foreground">{approval.status}</dd>
						</div>
						<div>
							<dt className="text-muted-foreground">{t('settings.approvals.expires')}</dt>
							<dd className="font-medium text-foreground">{new Date(approval.expiresAt).toLocaleString()}</dd>
						</div>
						<div>
							<dt className="text-muted-foreground">{t('settings.approvals.decided')}</dt>
							<dd className="font-medium text-foreground">
								{approval.decidedAt ? new Date(approval.decidedAt).toLocaleString() : '—'}
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground">{t('approvals.error-code')}</dt>
							<dd className="font-mono font-medium text-foreground">{approval.errorCode ?? '—'}</dd>
						</div>
					</dl>
					{approval.status === 'pending' ? (
						<div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
							<Input
								value={reason}
								onChange={(ev) => setReason(ev.target.value)}
								placeholder={t('settings.approvals.reason')}
								aria-label={t('settings.approvals.reason')}
								className="h-8 max-w-64 text-xs"
							/>
							<Button size="sm" type="button" loading={busy} onClick={() => void decide('approve')}>
								<ShieldAlert className="size-3.5" aria-hidden />
								{t('settings.approvals.approve')}
							</Button>
							<Button
								size="sm"
								tone="outline"
								type="button"
								disabled={busy}
								onClick={() => void decide('deny')}
							>
								{t('settings.approvals.deny')}
							</Button>
						</div>
					) : outcome ? (
						<p className="text-xs text-muted-foreground">
							{t('approvals.status')}: {outcome.status}
							{outcome.status === 'executed' && outcome.executionResult !== undefined
								? ` — ${t('approvals.executed-result')}`
								: ''}
						</p>
					) : null}
				</section>
			) : (
				<p className="text-sm text-muted-foreground">{error ?? t('approvals.not-found')}</p>
			)}
		</div>
	)
}
