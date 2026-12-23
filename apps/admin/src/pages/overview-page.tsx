import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { Skeleton } from '@huriro/ui/skeleton'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { RefreshCw } from 'lucide-react'
import { MiniBarChart } from '@/components/charts/bar-chart'
import { Sparkline } from '@/components/charts/sparkline'
import { adminApi } from '@/lib/api'
import { formatBytes, formatNumber, formatUsdCents } from '@/lib/format'
import { useAdminUiStore } from '@/stores/admin-ui-store'

export default function OverviewPage() {
	const livePolling = useAdminUiStore((s) => s.livePolling)

	const overviewQuery = useQuery({
		queryKey: ['admin', 'overview'],
		queryFn: () => adminApi.getOverview(),
		refetchInterval: livePolling ? 30_000 : false
	})

	const healthQuery = useQuery({
		queryKey: ['admin', 'health'],
		queryFn: () => adminApi.getHealth(),
		refetchInterval: livePolling ? 30_000 : false
	})

	const d = overviewQuery.data

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold tracking-tight">Cloud Overview &amp; SaaS KPIs</h1>
					<p className="text-sm text-muted-foreground">
						Cross-tenant metadata health, subscription revenue, AI Smart Credit margin, and active queues.
					</p>
				</div>
				<Button
					tone="outline"
					size="sm"
					onClick={() => {
						void overviewQuery.refetch()
						void healthQuery.refetch()
					}}
					loading={overviewQuery.isFetching}
				>
					<RefreshCw className="size-3.5" aria-hidden />
					Refresh
				</Button>
			</div>

			{overviewQuery.isLoading ? (
				<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
					{Array.from({ length: 4 }).map((_, i) => (
						<Skeleton key={`kpi-sk-${String(i)}`} className="h-32 w-full rounded-lg" />
					))}
				</div>
			) : overviewQuery.error ? (
				<div
					role="alert"
					className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
				>
					{(overviewQuery.error as Error).message}
				</div>
			) : d ? (
				<>
					<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
						<Card>
							<CardHeader className="pb-2">
								<CardDescription>Total MRR (Active Paid)</CardDescription>
								<CardTitle className="tnum text-2xl">{formatUsdCents(d.billing.totalMrrCents)}</CardTitle>
							</CardHeader>
							<CardContent className="space-y-2 text-xs text-muted-foreground">
								<div className="flex justify-between">
									<span>Base Plans</span>
									<span className="tnum font-medium text-foreground">
										{formatUsdCents(d.billing.baseMrrCents)}
									</span>
								</div>
								<div className="flex justify-between">
									<span>AI + Meetings Add-ons</span>
									<span className="tnum font-medium text-foreground">
										{formatUsdCents(d.billing.aiMrrCents + d.billing.meetingsMrrCents)}
									</span>
								</div>
							</CardContent>
						</Card>

						<Card>
							<CardHeader className="pb-2">
								<CardDescription>Workspaces ({d.workspaces.newWorkspaces7d} new / 7d)</CardDescription>
								<CardTitle className="tnum text-2xl">{formatNumber(d.workspaces.totalWorkspaces)}</CardTitle>
							</CardHeader>
							<CardContent className="space-y-2">
								<Sparkline
									data={d.series14d.map((p) => p.newWorkspaces)}
									label="14-day new workspaces trend"
								/>
								<p className="tnum text-xs text-muted-foreground">
									Free {d.workspaces.freeWorkspaces} · Pro {d.workspaces.proWorkspaces} · Biz{' '}
									{d.workspaces.businessWorkspaces} · Ent {d.workspaces.enterpriseWorkspaces} · Exempt{' '}
									{d.workspaces.limitsExemptWorkspaces}
								</p>
							</CardContent>
						</Card>

						<Card>
							<CardHeader className="pb-2">
								<CardDescription>Users ({d.users.signups24h} / 24h)</CardDescription>
								<CardTitle className="tnum text-2xl">{formatNumber(d.users.totalUsers)}</CardTitle>
							</CardHeader>
							<CardContent className="space-y-2">
								<Sparkline
									data={d.series14d.map((p) => p.newUsers)}
									label="14-day new users trend"
									strokeClassName="stroke-info"
									fillClassName="fill-info/15"
								/>
								<p className="tnum text-xs text-muted-foreground">
									MFA enabled: {formatNumber(d.users.mfaEnabledUsers)} · Banned: {d.users.bannedUsers}
								</p>
							</CardContent>
						</Card>

						<Card>
							<CardHeader className="pb-2">
								<CardDescription>AI Smart Credits (30d Margin)</CardDescription>
								<CardTitle className="tnum text-2xl">{d.ai30d.grossMarginPct}%</CardTitle>
							</CardHeader>
							<CardContent className="space-y-1.5 text-xs text-muted-foreground">
								<div className="flex justify-between">
									<span>Consumed</span>
									<span className="tnum font-medium text-foreground">
										{formatNumber(d.ai30d.creditsConsumed30d)} cr
									</span>
								</div>
								<div className="flex justify-between">
									<span>Gateway Cost</span>
									<span className="tnum font-medium text-foreground">
										${(d.ai30d.providerCostMicros30d / 1_000_000).toFixed(2)}
									</span>
								</div>
								<div className="flex justify-between">
									<span>Active Calls / Mins</span>
									<span className="tnum font-medium text-foreground">
										{d.meetings.activeCloudMeetings} live · {formatNumber(d.meetings.periodMinutesUsed)}m
									</span>
								</div>
							</CardContent>
						</Card>
					</div>

					<div className="grid gap-4 lg:grid-cols-3">
						<Card className="lg:col-span-2">
							<CardHeader>
								<CardTitle className="text-sm">14-Day Acquisition Trend</CardTitle>
								<CardDescription>Daily new workspaces vs. new user sign-ups</CardDescription>
							</CardHeader>
							<CardContent>
								<MiniBarChart
									data={d.series14d.map((p) => ({
										label: p.day,
										primary: p.newUsers,
										secondary: p.newWorkspaces
									}))}
									ariaLabel="14-day acquisition trend"
									primaryLabel="New Users"
									secondaryLabel="New Workspaces"
								/>
							</CardContent>
						</Card>

						<Card>
							<CardHeader>
								<CardTitle className="text-sm">Actionable Queues &amp; Alerts</CardTitle>
								<CardDescription>Operational items requiring triage</CardDescription>
							</CardHeader>
							<CardContent className="space-y-2.5 text-sm">
								<Link
									to="/ops"
									className="flex items-center justify-between rounded-md border border-border px-3 py-2 hover:bg-accent"
								>
									<span>Outbox Dead-Letters</span>
									<Badge tone={d.queues.deadLetterCount > 0 ? 'danger' : 'success'}>
										{d.queues.deadLetterCount}
									</Badge>
								</Link>
								<Link
									to="/billing"
									className="flex items-center justify-between rounded-md border border-border px-3 py-2 hover:bg-accent"
								>
									<span>Failed Polar Webhooks</span>
									<Badge tone={d.queues.failedWebhookCount > 0 ? 'danger' : 'success'}>
										{d.queues.failedWebhookCount}
									</Badge>
								</Link>
								<Link
									to="/billing"
									className="flex items-center justify-between rounded-md border border-border px-3 py-2 hover:bg-accent"
								>
									<span>Pending MoMo Intents</span>
									<Badge tone={d.queues.pendingMomoIntents > 0 ? 'warning' : 'secondary'}>
										{d.queues.pendingMomoIntents}
									</Badge>
								</Link>
								<Link
									to="/workspaces"
									className="flex items-center justify-between rounded-md border border-border px-3 py-2 hover:bg-accent"
								>
									<span>Past-Due / Suspended</span>
									<Badge tone="secondary">
										{d.billing.pastDueWorkspaces} / {d.workspaces.suspendedWorkspaces}
									</Badge>
								</Link>
								<div className="flex items-center justify-between px-1 pt-1 text-xs text-muted-foreground">
									<span>Total Cloud File Storage</span>
									<span className="tnum font-medium text-foreground">
										{formatBytes(d.queues.totalStorageBytes)}
									</span>
								</div>
							</CardContent>
						</Card>
					</div>
				</>
			) : null}

			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="text-sm">Live Cloud Dependencies</CardTitle>
				</CardHeader>
				<CardContent>
					<div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
						{healthQuery.data?.data.map((dep) => (
							<div
								key={dep.name}
								className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs"
							>
								<div className="min-w-0">
									<p className="font-medium">{dep.name}</p>
									<p className="truncate text-muted-foreground">{dep.detail}</p>
								</div>
								<Badge
									tone={
										dep.status === 'healthy' ? 'success' : dep.status === 'degraded' ? 'danger' : 'secondary'
									}
									className="shrink-0"
								>
									{dep.status}
								</Badge>
							</div>
						))}
					</div>
				</CardContent>
			</Card>
		</div>
	)
}
