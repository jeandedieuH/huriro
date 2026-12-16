import type { AdminAiRunDto } from '@huriro/contracts'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { Input } from '@huriro/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@huriro/ui/sheet'
import { Skeleton } from '@huriro/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@huriro/ui/table'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw, Sparkles } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { MiniBarChart } from '@/components/charts/bar-chart'
import { type AdminColumnDef, DataTable } from '@/components/data/data-table'
import { adminApi } from '@/lib/api'
import { formatDateTime, formatNumber } from '@/lib/format'
import { useAdminUiStore } from '@/stores/admin-ui-store'

type Range = '24h' | '7d' | '30d' | '90d'
type Tier = 'fast' | 'balanced' | 'deep'
type OutcomeFilter = 'ok' | 'error' | 'cached'
type RunTypeFilter = 'chat' | 'embedding' | 'summary'

interface Filters {
	readonly range: Range
	readonly workspaceId: string
	readonly model: string
	readonly modelTier: '' | Tier
	readonly outcome: '' | OutcomeFilter
	readonly runType: '' | RunTypeFilter
	readonly userId: string
}

function formatUsdMicros(micros: number): string {
	return new Intl.NumberFormat('en-US', {
		style: 'currency',
		currency: 'USD',
		maximumFractionDigits: 4
	}).format(micros / 1_000_000)
}

function formatRate(rate: number): string {
	return `${(rate * 100).toFixed(1)}%`
}

function toQuery(filters: Filters) {
	const workspaceId = filters.workspaceId.trim()
	const model = filters.model.trim()
	const userId = filters.userId.trim()
	return {
		range: filters.range,
		...(workspaceId ? { workspaceId } : {}),
		...(model ? { model } : {}),
		...(filters.modelTier ? { modelTier: filters.modelTier } : {}),
		...(filters.outcome ? { outcome: filters.outcome } : {}),
		...(filters.runType ? { runType: filters.runType } : {}),
		...(userId ? { userId } : {})
	}
}

function outcomeTone(outcome: string): 'success' | 'danger' | 'secondary' {
	return outcome === 'ok' ? 'success' : outcome === 'error' ? 'danger' : 'secondary'
}

function KpiTile({
	label,
	value,
	hint
}: {
	readonly label: string
	readonly value: string
	readonly hint?: string
}) {
	return (
		<div className="rounded-lg border border-border bg-card p-3">
			<p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
			<p className="tnum mt-1 text-lg font-semibold">{value}</p>
			{hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
		</div>
	)
}

export default function AiOverviewPage() {
	const livePolling = useAdminUiStore((s) => s.livePolling)

	const initialWorkspaceId =
		typeof window !== 'undefined'
			? (new URLSearchParams(window.location.search).get('workspaceId') ?? '')
			: ''
	const initialFilters: Filters = {
		range: '7d',
		workspaceId: initialWorkspaceId,
		model: '',
		modelTier: '',
		outcome: '',
		runType: '',
		userId: ''
	}

	const [draft, setDraft] = useState<Filters>(initialFilters)
	const [filters, setFilters] = useState<Filters>(initialFilters)
	const [offset, setOffset] = useState(0)
	const [selectedRun, setSelectedRun] = useState<AdminAiRunDto | null>(null)

	const summaryQuery = useQuery({
		queryKey: ['admin', 'ai', 'usage-summary', filters],
		queryFn: () => adminApi.getAiUsageSummary(toQuery(filters)),
		refetchInterval: livePolling ? 20_000 : false
	})

	const runsQuery = useQuery({
		queryKey: ['admin', 'ai', 'usage-runs', filters, offset],
		queryFn: () => adminApi.listAiRuns({ ...toQuery(filters), limit: 50, offset }),
		refetchInterval: livePolling ? 20_000 : false
	})

	const summary = summaryQuery.data

	function applyFilters(e: FormEvent) {
		e.preventDefault()
		setFilters(draft)
		setOffset(0)
	}

	function resetFilters() {
		const next: Filters = {
			range: '7d',
			workspaceId: '',
			model: '',
			modelTier: '',
			outcome: '',
			runType: '',
			userId: ''
		}
		setDraft(next)
		setFilters(next)
		setOffset(0)
	}

	const runColumns = useMemo<AdminColumnDef<AdminAiRunDto>[]>(
		() => [
			{
				accessorKey: 'createdAt',
				header: 'Time',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">{formatDateTime(row.original.createdAt)}</span>
				)
			},
			{
				accessorKey: 'workspaceSlug',
				header: 'Workspace',
				cell: ({ row }) => (
					<div>
						<p className="font-mono text-xs font-medium">{row.original.workspaceSlug}</p>
						<p className="truncate text-[11px] text-muted-foreground">{row.original.workspaceName}</p>
					</div>
				)
			},
			{
				accessorKey: 'runType',
				header: 'Type',
				cell: ({ row }) => <Badge tone="secondary">{row.original.runType}</Badge>
			},
			{
				accessorKey: 'model',
				header: 'Model',
				cell: ({ row }) => (
					<div>
						<p className="font-mono text-[11px]">{row.original.model ?? '—'}</p>
						<p className="text-[11px] text-muted-foreground">
							{row.original.modelTier ? `tier: ${row.original.modelTier}` : 'no tier'}
						</p>
					</div>
				)
			},
			{
				id: 'tokens',
				header: 'Tokens (in/out)',
				enableSorting: false,
				cell: ({ row }) => (
					<span className="tnum text-xs">
						{row.original.tokensIn ?? '—'} / {row.original.tokensOut ?? '—'}
					</span>
				)
			},
			{
				accessorKey: 'latencyMs',
				header: 'Latency',
				cell: ({ row }) => (
					<span className="tnum text-xs">
						{row.original.latencyMs !== null ? `${formatNumber(row.original.latencyMs)} ms` : '—'}
					</span>
				)
			},
			{
				accessorKey: 'outcome',
				header: 'Outcome',
				cell: ({ row }) => (
					<Badge tone={outcomeTone(row.original.outcome)}>
						{row.original.outcome}
						{row.original.errorCode ? ` · ${row.original.errorCode}` : ''}
					</Badge>
				)
			},
			{
				accessorKey: 'creditsCharged',
				header: 'Credits',
				cell: ({ row }) => (
					<span className="tnum text-xs">
						{row.original.creditsCharged !== null ? formatNumber(row.original.creditsCharged) : '—'}
					</span>
				)
			},
			{
				accessorKey: 'providerCostUsdMicros',
				header: 'Provider cost',
				cell: ({ row }) => (
					<span className="tnum text-xs">
						{row.original.providerCostUsdMicros !== null
							? formatUsdMicros(row.original.providerCostUsdMicros)
							: '—'}
					</span>
				)
			},
			{
				accessorKey: 'userId',
				header: 'User',
				cell: ({ row }) => (
					<span className="font-mono text-[11px] text-muted-foreground">
						{row.original.userId ? row.original.userId.slice(0, 8) : '—'}
					</span>
				)
			}
		],
		[]
	)

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
						<Sparkles className="size-5 text-primary" aria-hidden />
						AI Usage &amp; Spend
					</h1>
					<p className="text-sm text-muted-foreground">
						Metadata-only Cloud AI observability: tokens, latency, outcomes, credits, and provider cost.
						Prompt and response content is never exposed.
					</p>
				</div>
				<Button
					size="sm"
					tone="outline"
					onClick={() => {
						void summaryQuery.refetch()
						void runsQuery.refetch()
					}}
				>
					<RefreshCw className="size-3.5" aria-hidden />
					Refresh
				</Button>
			</div>

			<Card>
				<CardContent className="p-4">
					<form onSubmit={applyFilters} className="grid gap-3 md:grid-cols-4 xl:grid-cols-7">
						<div className="space-y-1">
							<label htmlFor="ai-usage-range" className="text-xs font-medium text-muted-foreground">
								Range
							</label>
							<Select
								value={draft.range}
								onValueChange={(v) => setDraft((d) => ({ ...d, range: v as Range }))}
							>
								<SelectTrigger id="ai-usage-range">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="24h">Last 24 hours</SelectItem>
									<SelectItem value="7d">Last 7 days</SelectItem>
									<SelectItem value="30d">Last 30 days</SelectItem>
									<SelectItem value="90d">Last 90 days</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1 md:col-span-2">
							<label htmlFor="ai-usage-workspace" className="text-xs font-medium text-muted-foreground">
								Workspace ID
							</label>
							<Input
								id="ai-usage-workspace"
								placeholder="UUID"
								value={draft.workspaceId}
								onChange={(e) => setDraft((d) => ({ ...d, workspaceId: e.target.value }))}
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="ai-usage-tier" className="text-xs font-medium text-muted-foreground">
								Tier
							</label>
							<Select
								value={draft.modelTier || 'all'}
								onValueChange={(v) => setDraft((d) => ({ ...d, modelTier: v === 'all' ? '' : (v as Tier) }))}
							>
								<SelectTrigger id="ai-usage-tier">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="all">All tiers</SelectItem>
									<SelectItem value="fast">fast</SelectItem>
									<SelectItem value="balanced">balanced</SelectItem>
									<SelectItem value="deep">deep</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<label htmlFor="ai-usage-model" className="text-xs font-medium text-muted-foreground">
								Model
							</label>
							<Input
								id="ai-usage-model"
								placeholder="provider/model"
								value={draft.model}
								onChange={(e) => setDraft((d) => ({ ...d, model: e.target.value }))}
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="ai-usage-outcome" className="text-xs font-medium text-muted-foreground">
								Outcome
							</label>
							<Select
								value={draft.outcome || 'all'}
								onValueChange={(v) =>
									setDraft((d) => ({ ...d, outcome: v === 'all' ? '' : (v as OutcomeFilter) }))
								}
							>
								<SelectTrigger id="ai-usage-outcome">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="all">All</SelectItem>
									<SelectItem value="ok">ok</SelectItem>
									<SelectItem value="error">error</SelectItem>
									<SelectItem value="cached">cached</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<label htmlFor="ai-usage-run-type" className="text-xs font-medium text-muted-foreground">
								Run type
							</label>
							<Select
								value={draft.runType || 'all'}
								onValueChange={(v) =>
									setDraft((d) => ({ ...d, runType: v === 'all' ? '' : (v as RunTypeFilter) }))
								}
							>
								<SelectTrigger id="ai-usage-run-type">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="all">All</SelectItem>
									<SelectItem value="chat">chat</SelectItem>
									<SelectItem value="embedding">embedding</SelectItem>
									<SelectItem value="summary">summary</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1 md:col-span-2">
							<label htmlFor="ai-usage-user" className="text-xs font-medium text-muted-foreground">
								User ID
							</label>
							<Input
								id="ai-usage-user"
								placeholder="Opaque user UUID"
								value={draft.userId}
								onChange={(e) => setDraft((d) => ({ ...d, userId: e.target.value }))}
								className="font-mono text-xs"
							/>
						</div>
						<div className="flex items-end gap-2 md:col-span-2">
							<Button type="submit" size="sm">
								Apply Filters
							</Button>
							<Button type="button" size="sm" tone="outline" onClick={resetFilters}>
								Reset
							</Button>
						</div>
					</form>
				</CardContent>
			</Card>

			{summaryQuery.isLoading ? (
				<Skeleton className="h-28 w-full" />
			) : summaryQuery.error ? (
				<p role="alert" className="text-sm text-destructive">
					{(summaryQuery.error as Error).message}
				</p>
			) : summary ? (
				<>
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
						<KpiTile label="Runs" value={formatNumber(summary.totals.runs)} />
						<KpiTile
							label="Tokens"
							value={`${formatNumber(summary.totals.tokensIn)} / ${formatNumber(summary.totals.tokensOut)}`}
							hint="in / out"
						/>
						<KpiTile label="Credits charged" value={formatNumber(summary.totals.creditsCharged)} />
						<KpiTile label="Provider cost" value={formatUsdMicros(summary.totals.providerCostMicros)} />
						<KpiTile
							label="Error rate"
							value={formatRate(summary.totals.errorRate)}
							hint={`${formatNumber(summary.totals.errors)} errors`}
						/>
						<KpiTile
							label="Cache-hit rate"
							value={formatRate(summary.totals.cacheHitRate)}
							hint={`${formatNumber(summary.totals.cached)} cached`}
						/>
					</div>

					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-sm">Usage Over Time</CardTitle>
							<CardDescription>
								Bucketed by {summary.range.bucket}
								{summary.range.bucket === 'hour' ? ' (24h window)' : ' (UTC day)'} · {summary.range.since} →{' '}
								{summary.range.until}
							</CardDescription>
						</CardHeader>
						<CardContent>
							<MiniBarChart
								data={summary.series.map((point) => ({
									label: point.bucket,
									primary: point.runs,
									secondary: point.creditsCharged
								}))}
								primaryLabel="Runs"
								secondaryLabel="Credits"
								ariaLabel="AI runs and credits charged over time"
							/>
						</CardContent>
					</Card>

					<div className="grid gap-4 lg:grid-cols-2">
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm">Breakdown by Model / Tier</CardTitle>
							</CardHeader>
							<CardContent className="p-0">
								<Table>
									<TableHeader>
										<TableRow className="hover:bg-transparent">
											<TableHead>Model</TableHead>
											<TableHead>Tier</TableHead>
											<TableHead className="text-right">Runs</TableHead>
											<TableHead className="text-right">Tokens</TableHead>
											<TableHead className="text-right">Credits</TableHead>
											<TableHead className="text-right">Cost</TableHead>
											<TableHead className="text-right">Errors</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{summary.byModel.length === 0 ? (
											<TableRow>
												<TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
													No AI runs in this window.
												</TableCell>
											</TableRow>
										) : (
											summary.byModel.map((m) => (
												<TableRow key={`${m.model}:${m.modelTier ?? 'none'}`}>
													<TableCell className="font-mono text-[11px]">{m.model}</TableCell>
													<TableCell>{m.modelTier ?? '—'}</TableCell>
													<TableCell className="tnum text-right">{formatNumber(m.runs)}</TableCell>
													<TableCell className="tnum text-right">
														{formatNumber(m.tokensIn)} / {formatNumber(m.tokensOut)}
													</TableCell>
													<TableCell className="tnum text-right">{formatNumber(m.creditsCharged)}</TableCell>
													<TableCell className="tnum text-right">
														{formatUsdMicros(m.providerCostMicros)}
													</TableCell>
													<TableCell className="tnum text-right">{formatNumber(m.errors)}</TableCell>
												</TableRow>
											))
										)}
									</TableBody>
								</Table>
							</CardContent>
						</Card>

						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm">Top Workspaces by Credits</CardTitle>
							</CardHeader>
							<CardContent className="space-y-1.5">
								{summary.topWorkspaces.length === 0 ? (
									<p className="py-6 text-center text-xs text-muted-foreground">
										No workspace activity in this window.
									</p>
								) : (
									summary.topWorkspaces.map((ws) => (
										<button
											key={ws.workspaceId}
											type="button"
											onClick={() => {
												const next = { ...filters, workspaceId: ws.workspaceId }
												setDraft(next)
												setFilters(next)
												setOffset(0)
											}}
											className="flex w-full items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-left text-xs hover:bg-accent"
										>
											<span className="min-w-0">
												<span className="block truncate font-medium">{ws.workspaceName}</span>
												<span className="block font-mono text-[11px] text-muted-foreground">
													{ws.workspaceSlug}
												</span>
											</span>
											<span className="tnum shrink-0 text-right">
												<span className="block font-medium">{formatNumber(ws.creditsCharged)} credits</span>
												<span className="block text-[11px] text-muted-foreground">
													{formatNumber(ws.runs)} runs · {formatUsdMicros(ws.providerCostMicros)}
												</span>
											</span>
										</button>
									))
								)}
							</CardContent>
						</Card>
					</div>
				</>
			) : null}

			<section className="space-y-3">
				<h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
					Recent AI Runs
				</h2>
				<DataTable
					data={runsQuery.data?.data ?? []}
					columns={runColumns}
					isLoading={runsQuery.isLoading}
					error={runsQuery.error ? (runsQuery.error as Error).message : null}
					emptyMessage="No AI runs match the current filters."
					total={runsQuery.data?.total}
					limit={50}
					offset={offset}
					onOffsetChange={setOffset}
					onRowClick={(run) => setSelectedRun(run)}
				/>
			</section>

			<Sheet open={Boolean(selectedRun)} onOpenChange={(open) => !open && setSelectedRun(null)}>
				<SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
					<SheetHeader className="border-b border-border px-6 py-4 pr-12">
						<SheetTitle>AI Run Metadata</SheetTitle>
						<SheetDescription>
							Metadata-only view — prompt and response content is never exposed in the admin console.
						</SheetDescription>
					</SheetHeader>
					{selectedRun ? (
						<div className="space-y-3 px-6 py-5 text-xs">
							<div className="flex items-center gap-2">
								<Badge tone={outcomeTone(selectedRun.outcome)}>{selectedRun.outcome}</Badge>
								<Badge tone="secondary">{selectedRun.runType}</Badge>
								{selectedRun.modelTier ? <Badge tone="outline">{selectedRun.modelTier}</Badge> : null}
							</div>
							<dl className="space-y-2">
								{(
									[
										['Run ID', selectedRun.id],
										['Workspace', `${selectedRun.workspaceName} (${selectedRun.workspaceSlug})`],
										['Workspace ID', selectedRun.workspaceId],
										['Model', selectedRun.model ?? '—'],
										['Model tier', selectedRun.modelTier ?? '—'],
										['User ID (opaque)', selectedRun.userId ?? '—'],
										['Tokens in', selectedRun.tokensIn !== null ? formatNumber(selectedRun.tokensIn) : '—'],
										[
											'Tokens out',
											selectedRun.tokensOut !== null ? formatNumber(selectedRun.tokensOut) : '—'
										],
										[
											'Latency',
											selectedRun.latencyMs !== null ? `${formatNumber(selectedRun.latencyMs)} ms` : '—'
										],
										['Error code', selectedRun.errorCode ?? '—'],
										[
											'Credits charged',
											selectedRun.creditsCharged !== null ? formatNumber(selectedRun.creditsCharged) : '—'
										],
										[
											'Provider cost',
											selectedRun.providerCostUsdMicros !== null
												? formatUsdMicros(selectedRun.providerCostUsdMicros)
												: '—'
										],
										['Created', formatDateTime(selectedRun.createdAt)]
									] as const
								).map(([label, value]) => (
									<div key={label} className="grid grid-cols-[130px_1fr] gap-2">
										<dt className="text-muted-foreground">{label}</dt>
										<dd className="break-all font-mono text-[11px]">{value}</dd>
									</div>
								))}
							</dl>
						</div>
					) : null}
				</SheetContent>
			</Sheet>
		</div>
	)
}
