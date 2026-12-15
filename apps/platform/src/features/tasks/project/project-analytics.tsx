import type { ProjectAnalyticsDto, ProjectDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { navigateToProject } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { memberDisplayName, useWorkspaceMembers } from './project-shared'

function localToday(): string {
	const d = new Date()
	const y = d.getFullYear()
	const m = String(d.getMonth() + 1).padStart(2, '0')
	const day = String(d.getDate()).padStart(2, '0')
	return `${y}-${m}-${day}`
}

function daysAgoYmd(days: number): string {
	const d = new Date()
	d.setDate(d.getDate() - days)
	const y = d.getFullYear()
	const m = String(d.getMonth() + 1).padStart(2, '0')
	const day = String(d.getDate()).padStart(2, '0')
	return `${y}-${m}-${day}`
}

export function ProjectAnalyticsPage({ project }: { readonly project: ProjectDto }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const { members } = useWorkspaceMembers(api)
	const cycles = useCollectionItems(engine.collections.cycles).filter((c) => c.projectId === project.id)
	const [from, setFrom] = useState(() => daysAgoYmd(29))
	const [to, setTo] = useState(() => localToday())
	const [cycleId, setCycleId] = useState<string>('all')
	const [data, setData] = useState<ProjectAnalyticsDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState(false)

	const load = useCallback(() => {
		setLoading(true)
		setError(false)
		return api
			.getProjectAnalytics(project.id, {
				from,
				to,
				...(cycleId !== 'all' ? { cycleId } : {})
			})
			.then((res) => setData(res))
			.catch(() => setError(true))
			.finally(() => setLoading(false))
	}, [api, cycleId, from, project.id, to])

	useEffect(() => {
		void load()
	}, [load])

	const maxTrend = useMemo(() => {
		if (!data) return 1
		return Math.max(
			1,
			...data.deliveryTrend.map((p) => Math.max(p.created, p.completed, p.scopeAdded, p.scopeRemoved))
		)
	}, [data])

	const drillLink = (filter: string) => navigateToProject(project.key, 'tasks', { search: { filter } })

	const workloadName = (row: ProjectAnalyticsDto['workload'][number]) =>
		row.assigneeId === null
			? t('projects.analytics.unassigned')
			: memberDisplayName(members, row.assigneeId, t('projects.member-unavailable'))

	if (loading && !data) {
		return (
			<div className="space-y-3 p-6">
				<Skeleton className="h-8 w-64" />
				<Skeleton className="h-48 w-full" />
			</div>
		)
	}
	if (error || !data) {
		return (
			<div className="p-6">
				<EmptyState
					title={t('projects.analytics.load-failed')}
					action={
						<Button type="button" size="sm" tone="outline" onClick={() => void load()}>
							{t('error.retry')}
						</Button>
					}
				/>
			</div>
		)
	}

	return (
		<div className="space-y-5 p-6">
			<header className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">{t('projects.analytics.title')}</h2>
					<p className="text-xs text-muted-foreground">
						{t('projects.analytics.as-of', { time: new Date(data.asOf).toLocaleString() })}
					</p>
				</div>
				<div className="flex flex-wrap items-end gap-2">
					<div className="space-y-1">
						<label htmlFor="analytics-from" className="text-xs text-muted-foreground">
							{t('projects.analytics.from')}
						</label>
						<Input
							id="analytics-from"
							type="date"
							value={from}
							onChange={(e) => setFrom(e.target.value)}
							className="h-8 w-36 text-xs"
						/>
					</div>
					<div className="space-y-1">
						<label htmlFor="analytics-to" className="text-xs text-muted-foreground">
							{t('projects.analytics.to')}
						</label>
						<Input
							id="analytics-to"
							type="date"
							value={to}
							onChange={(e) => setTo(e.target.value)}
							className="h-8 w-36 text-xs"
						/>
					</div>
					<Select value={cycleId} onValueChange={setCycleId}>
						<SelectTrigger aria-label={t('projects.analytics.cycle')} className="h-8 w-44 text-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">{t('projects.analytics.all-cycles')}</SelectItem>
							{cycles.map((cycle) => (
								<SelectItem key={cycle.id} value={cycle.id}>
									{cycle.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button type="button" size="sm" tone="outline" className="gap-1" onClick={() => void load()}>
						<RefreshCw className="size-3.5" aria-hidden />
						{t('projects.analytics.refresh')}
					</Button>
				</div>
			</header>

			{data.empty ? (
				<EmptyState title={t('projects.analytics.empty-title')} hint={t('projects.analytics.empty-hint')} />
			) : (
				<>
					{data.cached ? <Badge tone="warning">{t('projects.analytics.cached')}</Badge> : null}
					<section aria-label={t('projects.analytics.scope-title')} className="space-y-2">
						<h3 className="text-sm font-semibold">{t('projects.analytics.scope-title')}</h3>
						<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
							<button
								type="button"
								className="rounded-lg border border-border p-3 text-left hover:bg-accent/40"
								onClick={() => drillLink('open')}
							>
								<p className="text-xs text-muted-foreground">{t('projects.analytics.open')}</p>
								<p className="text-2xl font-semibold">{data.scope.open}</p>
							</button>
							<button
								type="button"
								className="rounded-lg border border-border p-3 text-left hover:bg-accent/40"
								onClick={() => drillLink('completed')}
							>
								<p className="text-xs text-muted-foreground">{t('projects.analytics.completed')}</p>
								<p className="text-2xl font-semibold">{data.scope.completed}</p>
								<p className="text-xs text-muted-foreground">
									{data.scope.percentCompleted === null
										? t('projects.analytics.no-denominator')
										: t('projects.analytics.percent', { value: data.scope.percentCompleted })}
								</p>
							</button>
							<button
								type="button"
								className="rounded-lg border border-border p-3 text-left hover:bg-accent/40"
								onClick={() => drillLink('overdue')}
							>
								<p className="text-xs text-muted-foreground">{t('projects.analytics.overdue')}</p>
								<p className="text-2xl font-semibold">{data.scope.overdue}</p>
							</button>
							<button
								type="button"
								className="rounded-lg border border-border p-3 text-left hover:bg-accent/40"
								onClick={() => drillLink('blocked')}
							>
								<p className="text-xs text-muted-foreground">{t('projects.analytics.blocked')}</p>
								<p className="text-2xl font-semibold">{data.scope.blocked}</p>
							</button>
							<button
								type="button"
								className="rounded-lg border border-border p-3 text-left hover:bg-accent/40"
								onClick={() => drillLink('cancelled')}
							>
								<p className="text-xs text-muted-foreground">{t('projects.analytics.cancelled')}</p>
								<p className="text-2xl font-semibold">{data.scope.cancelled}</p>
							</button>
							<button
								type="button"
								className="rounded-lg border border-border p-3 text-left hover:bg-accent/40"
								onClick={() => drillLink('unestimated')}
							>
								<p className="text-xs text-muted-foreground">{t('projects.analytics.unestimated')}</p>
								<p className="text-2xl font-semibold">{data.scope.unestimated}</p>
							</button>
							<div className="rounded-lg border border-border p-3">
								<p className="text-xs text-muted-foreground">{t('projects.analytics.estimate-progress')}</p>
								<p className="text-2xl font-semibold">
									{data.scope.estimatePercent === null ? '—' : `${data.scope.estimatePercent}%`}
								</p>
								<p className="text-xs text-muted-foreground">
									{data.scope.completedEstimate} / {data.scope.totalEstimate}
								</p>
							</div>
							<div className="rounded-lg border border-border p-3">
								<p className="text-xs text-muted-foreground">{t('projects.analytics.denominator')}</p>
								<p className="text-2xl font-semibold">{data.scope.denominator}</p>
								<p className="text-xs text-muted-foreground">{t('projects.analytics.cancelled-excluded')}</p>
							</div>
						</div>
					</section>

					<section aria-label={t('projects.analytics.workload-title')} className="space-y-2">
						<h3 className="text-sm font-semibold">{t('projects.analytics.workload-title')}</h3>
						<div className="overflow-x-auto rounded-lg border border-border">
							<table className="w-full text-left text-xs">
								<thead className="border-b border-border bg-muted/40 text-muted-foreground">
									<tr>
										<th className="px-3 py-2">{t('projects.analytics.person')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.open')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.completed')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.estimate')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.unestimated')}</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{data.workload.map((row) => {
										const key = `${row.assigneeType ?? 'none'}:${row.assigneeId ?? 'unassigned'}`
										return (
											<tr key={key}>
												<td className="px-3 py-2">
													<button
														type="button"
														className="hover:underline"
														onClick={() =>
															navigateToProject(project.key, 'tasks', {
																search: {
																	assignee: row.assigneeId ?? 'unassigned'
																}
															})
														}
													>
														{workloadName(row)}
													</button>
												</td>
												<td className="px-3 py-2 text-right tnum">{row.open}</td>
												<td className="px-3 py-2 text-right tnum">{row.completed}</td>
												<td className="px-3 py-2 text-right tnum">{row.totalEstimate}</td>
												<td className="px-3 py-2 text-right tnum">{row.unestimated}</td>
											</tr>
										)
									})}
								</tbody>
							</table>
						</div>
					</section>

					<section aria-label={t('projects.analytics.trend-title')} className="space-y-2">
						<h3 className="text-sm font-semibold">{t('projects.analytics.trend-title')}</h3>
						<div className="overflow-x-auto rounded-lg border border-border">
							<table className="w-full text-left text-xs">
								<thead className="border-b border-border bg-muted/40 text-muted-foreground">
									<tr>
										<th className="px-3 py-2">{t('projects.analytics.date')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.created')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.completed')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.completed-estimate')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.scope-added')}</th>
										<th className="px-3 py-2 text-right">{t('projects.analytics.scope-removed')}</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{data.deliveryTrend.map((point) => (
										<tr key={point.date}>
											<td className="px-3 py-2 tnum">{point.date}</td>
											<td className="px-3 py-2 text-right tnum">{point.created}</td>
											<td className="px-3 py-2 text-right tnum">
												<div className="flex items-center justify-end gap-2">
													<span
														aria-hidden
														className="inline-block h-1.5 rounded bg-primary"
														style={{
															width: `${Math.max(2, (point.completed / maxTrend) * 48)}px`
														}}
													/>
													{point.completed}
												</div>
											</td>
											<td className="px-3 py-2 text-right tnum">{point.completedEstimate}</td>
											<td className="px-3 py-2 text-right tnum">{point.scopeAdded}</td>
											<td className="px-3 py-2 text-right tnum">{point.scopeRemoved}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</section>

					<section aria-label={t('projects.analytics.cycle-scope-title')} className="space-y-2">
						<h3 className="text-sm font-semibold">{t('projects.analytics.cycle-scope-title')}</h3>
						{data.cycleScope.length === 0 ? (
							<p className="text-xs text-muted-foreground">{t('projects.analytics.no-cycle-scope')}</p>
						) : (
							<div className="overflow-x-auto rounded-lg border border-border">
								<table className="w-full text-left text-xs">
									<thead className="border-b border-border bg-muted/40 text-muted-foreground">
										<tr>
											<th className="px-3 py-2">{t('projects.analytics.cycle')}</th>
											<th className="px-3 py-2 text-right">{t('projects.analytics.scope-added')}</th>
											<th className="px-3 py-2 text-right">{t('projects.analytics.scope-removed')}</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border">
										{data.cycleScope.map((row) => (
											<tr key={row.cycleId}>
												<td className="px-3 py-2">{row.cycleName}</td>
												<td className="px-3 py-2 text-right tnum">{row.added}</td>
												<td className="px-3 py-2 text-right tnum">{row.removed}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
						<p className="text-xs text-muted-foreground">
							{data.historyBoundary
								? t('projects.analytics.history-boundary', {
										time: new Date(data.historyBoundary).toLocaleString()
									})
								: t('projects.analytics.history-from-deployment')}
						</p>
					</section>
				</>
			)}
		</div>
	)
}
