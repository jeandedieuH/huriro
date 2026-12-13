import type { AdminDeadLetterDto } from '@huriro/contracts'
import { canPlatformAdmin } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { RefreshCw, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DataTable } from '@/components/data/data-table'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatBytes, formatDateTime } from '@/lib/format'
import { useAdminPosture } from '@/lib/use-posture'
import { useAdminUiStore } from '@/stores/admin-ui-store'

export default function OpsPage() {
	const { data: posture } = useAdminPosture()
	const role = posture?.role
	const livePolling = useAdminUiStore((s) => s.livePolling)
	const openInspector = useAdminUiStore((s) => s.openInspector)
	const pushToast = useAdminUiStore((s) => s.pushToast)
	const queryClient = useQueryClient()

	const [offset, setOffset] = useState(0)
	const [replayAllOpen, setReplayAllOpen] = useState(false)
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const healthQuery = useQuery({
		queryKey: ['admin', 'health'],
		queryFn: () => adminApi.getHealth(),
		refetchInterval: livePolling ? 15_000 : false
	})
	const dlqQuery = useQuery({
		queryKey: ['admin', 'dead-letters', offset],
		queryFn: () => adminApi.listDeadLetters({ limit: 50, offset }),
		refetchInterval: livePolling ? 20_000 : false
	})
	const jobsQuery = useQuery({
		queryKey: ['admin', 'stuck-jobs'],
		queryFn: () => adminApi.listStuckJobs(),
		refetchInterval: livePolling ? 20_000 : false
	})

	async function handleReplayAll(reason: string) {
		setPending(true)
		setError(null)
		try {
			const res = await adminApi.replayDeadLetters({ reason })
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ['admin', 'dead-letters'] }),
				queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] })
			])
			pushToast({ title: `Re-armed ${res.replayed} dead-letter event(s)`, tone: 'success' })
			setReplayAllOpen(false)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Replay failed')
		} finally {
			setPending(false)
		}
	}

	const dlqColumns = useMemo<ColumnDef<AdminDeadLetterDto, unknown>[]>(
		() => [
			{
				accessorKey: 'eventType',
				header: 'Event',
				cell: ({ row }) => (
					<div>
						<p className="font-mono text-xs font-medium">{row.original.eventType}</p>
						<p className="text-xs text-muted-foreground">{row.original.aggregate}</p>
					</div>
				)
			},
			{
				accessorKey: 'attempts',
				header: 'Attempts',
				cell: ({ row }) => <Badge tone="danger">{row.original.attempts}</Badge>
			},
			{
				accessorKey: 'lastError',
				header: 'Last Error',
				cell: ({ row }) => (
					<span className="line-clamp-1 max-w-md text-xs text-destructive">
						{row.original.lastError ?? '—'}
					</span>
				)
			},
			{
				accessorKey: 'deadLetteredAt',
				header: 'Parked At',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">
						{formatDateTime(row.original.deadLetteredAt)}
					</span>
				)
			}
		],
		[]
	)

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold tracking-tight">Operations, Queues &amp; Health</h1>
					<p className="text-sm text-muted-foreground">
						Live dependency checks, outbox dead-letter replay, and stuck export/import job telemetry.
					</p>
				</div>
				<Button
					tone="outline"
					size="sm"
					onClick={() => {
						void healthQuery.refetch()
						void dlqQuery.refetch()
						void jobsQuery.refetch()
					}}
				>
					<RefreshCw className="size-3.5" aria-hidden />
					Refresh
				</Button>
			</div>

			<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
				{healthQuery.data?.data.map((dep) => (
					<Card key={dep.name}>
						<CardHeader className="pb-2">
							<div className="flex items-center justify-between">
								<CardTitle className="text-sm">{dep.name}</CardTitle>
								<Badge
									tone={
										dep.status === 'healthy' ? 'success' : dep.status === 'degraded' ? 'danger' : 'secondary'
									}
								>
									{dep.status}
								</Badge>
							</div>
							<CardDescription className="text-xs">{dep.detail}</CardDescription>
						</CardHeader>
						{dep.latencyMs !== null ? (
							<CardContent className="tnum text-xs text-muted-foreground">
								Latency: {dep.latencyMs} ms
							</CardContent>
						) : null}
					</Card>
				))}
			</div>

			<div className="space-y-3">
				<div className="flex items-center justify-between">
					<h2 className="text-base font-semibold">Outbox Dead-Letter Queue</h2>
					{canPlatformAdmin(role, 'ops.replay_dead_letters') && (dlqQuery.data?.total ?? 0) > 0 ? (
						<Button size="sm" onClick={() => setReplayAllOpen(true)}>
							<RotateCcw className="size-3.5" aria-hidden />
							Replay All ({dlqQuery.data?.total})
						</Button>
					) : null}
				</div>
				<DataTable
					data={dlqQuery.data?.data ?? []}
					columns={dlqColumns}
					isLoading={dlqQuery.isLoading}
					error={dlqQuery.error ? (dlqQuery.error as Error).message : null}
					total={dlqQuery.data?.total}
					offset={offset}
					onOffsetChange={setOffset}
					emptyMessage="Dead-letter queue is empty."
					onRowClick={(row) => openInspector({ kind: 'dead_letter', id: row.id })}
				/>
			</div>

			<div className="grid gap-4 lg:grid-cols-2">
				<Card>
					<CardHeader>
						<CardTitle className="text-sm">Pending / Failed Workspace Exports</CardTitle>
					</CardHeader>
					<CardContent className="space-y-2 text-xs">
						{(jobsQuery.data?.exports ?? []).length === 0 ? (
							<p className="text-muted-foreground">No pending or failed exports.</p>
						) : (
							jobsQuery.data?.exports.map((ex) => (
								<div
									key={ex.id}
									className="flex items-center justify-between rounded border border-border p-2.5"
								>
									<div>
										<p className="font-mono font-medium">
											{ex.workspaceSlug} ({ex.format})
										</p>
										<p className="text-muted-foreground">
											{formatBytes(ex.byteSize)} · {ex.errorDetail ?? formatDateTime(ex.updatedAt)}
										</p>
									</div>
									<Badge tone={ex.status === 'failed' ? 'danger' : 'warning'}>{ex.status}</Badge>
								</div>
							))
						)}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle className="text-sm">Pending / Failed Import Jobs</CardTitle>
					</CardHeader>
					<CardContent className="space-y-2 text-xs">
						{(jobsQuery.data?.imports ?? []).length === 0 ? (
							<p className="text-muted-foreground">No pending or failed imports.</p>
						) : (
							jobsQuery.data?.imports.map((imp) => (
								<div
									key={imp.id}
									className="flex items-center justify-between rounded border border-border p-2.5"
								>
									<div>
										<p className="font-mono font-medium">
											{imp.workspaceSlug} · {imp.source}
										</p>
										<p className="text-muted-foreground">{formatDateTime(imp.updatedAt)}</p>
									</div>
									<Badge tone={imp.status === 'failed' ? 'danger' : 'warning'}>{imp.status}</Badge>
								</div>
							))
						)}
					</CardContent>
				</Card>
			</div>

			<ConfirmActionDialog
				open={replayAllOpen}
				onOpenChange={setReplayAllOpen}
				title="Replay all dead-lettered outbox events"
				description="Re-arms every dead-lettered row so the worker drains them with a fresh retry budget."
				confirmLabel="Replay All"
				tone="default"
				pending={pending}
				error={error}
				onConfirm={handleReplayAll}
			/>
		</div>
	)
}
