import type { AdminWorkspaceListItemDto } from '@huriro/contracts'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Input } from '@huriro/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { type AdminColumnDef, DataTable } from '@/components/data/data-table'
import { adminApi } from '@/lib/api'
import { formatBytes, formatDateTime } from '@/lib/format'
import { useAdminUiStore } from '@/stores/admin-ui-store'

export default function WorkspacesPage() {
	const openInspector = useAdminUiStore((s) => s.openInspector)
	const [search, setSearch] = useState('')
	const [plan, setPlan] = useState('all')
	const [suspended, setSuspended] = useState('all')
	const [limitsExempt, setLimitsExempt] = useState('all')
	const [offset, setOffset] = useState(0)
	const limit = 50

	const wsQuery = useQuery({
		queryKey: ['admin', 'workspaces', search, plan, suspended, limitsExempt, offset],
		queryFn: () =>
			adminApi.listWorkspaces({
				...(search.trim() ? { q: search.trim() } : {}),
				...(plan !== 'all' ? { plan } : {}),
				...(suspended !== 'all' ? { suspended } : {}),
				...(limitsExempt !== 'all' ? { limitsExempt } : {}),
				limit,
				offset
			})
	})

	const columns = useMemo<AdminColumnDef<AdminWorkspaceListItemDto>[]>(
		() => [
			{
				accessorKey: 'name',
				header: 'Workspace',
				cell: ({ row }) => (
					<div>
						<p className="font-medium">{row.original.name}</p>
						<p className="font-mono text-xs text-muted-foreground">{row.original.slug}</p>
					</div>
				)
			},
			{
				accessorKey: 'plan',
				header: 'Plan',
				cell: ({ row }) => (
					<div className="flex flex-wrap items-center gap-1.5">
						{row.original.limitsExempt ? (
							<>
								<Badge tone="success">Unlimited</Badge>
								<Badge tone="outline" className="text-[10px]">
									base: {row.original.plan}
								</Badge>
							</>
						) : (
							<>
								<Badge tone="secondary">{row.original.plan}</Badge>
								<Badge
									tone={row.original.provider === 'manual' ? 'warning' : 'outline'}
									className="text-[10px]"
								>
									{row.original.provider}
								</Badge>
							</>
						)}
					</div>
				)
			},
			{
				accessorKey: 'subscriptionStatus',
				header: 'Status',
				cell: ({ row }) => {
					if (row.original.deletedAt) return <Badge tone="danger">Deleted</Badge>
					if (row.original.suspendedAt) return <Badge tone="danger">Suspended</Badge>
					return (
						<Badge tone={row.original.subscriptionStatus === 'past_due' ? 'warning' : 'success'}>
							{row.original.subscriptionStatus}
						</Badge>
					)
				}
			},
			{
				accessorKey: 'seatCount',
				header: 'Seats',
				cell: ({ row }) => (
					<span className="tnum">
						{row.original.seatCount} /{' '}
						{row.original.limitsExempt || row.original.seatLimit === null
							? 'Unlimited'
							: row.original.seatLimit}
					</span>
				)
			},
			{
				accessorKey: 'storageBytes',
				header: 'Storage',
				cell: ({ row }) => (
					<span className="tnum text-xs">
						{formatBytes(row.original.storageBytes)} /{' '}
						{row.original.limitsExempt ? 'Unlimited' : formatBytes(row.original.storageLimitBytes)}
					</span>
				)
			},
			{
				accessorKey: 'createdAt',
				header: 'Created',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">{formatDateTime(row.original.createdAt)}</span>
				)
			}
		],
		[]
	)

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold tracking-tight">Workspaces &amp; Tenants</h1>
					<p className="text-sm text-muted-foreground">
						Metadata-only tenant directory. Click a row to inspect quotas, comps, credits, or suspension.
					</p>
				</div>
				<Button tone="outline" size="sm" onClick={() => void wsQuery.refetch()} loading={wsQuery.isFetching}>
					<RefreshCw className="size-3.5" aria-hidden />
					Refresh
				</Button>
			</div>

			<div className="flex flex-wrap gap-2">
				<Input
					placeholder="Search slug, name, or UUID..."
					aria-label="Search workspaces"
					value={search}
					onChange={(e) => {
						setSearch(e.target.value)
						setOffset(0)
					}}
					className="max-w-xs"
				/>
				<Select
					value={plan}
					onValueChange={(v) => {
						setPlan(v)
						setOffset(0)
					}}
				>
					<SelectTrigger className="w-36" aria-label="Filter by plan">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All plans</SelectItem>
						<SelectItem value="free">Free</SelectItem>
						<SelectItem value="pro">Pro</SelectItem>
						<SelectItem value="business">Business</SelectItem>
						<SelectItem value="enterprise">Enterprise</SelectItem>
					</SelectContent>
				</Select>
				<Select
					value={suspended}
					onValueChange={(v) => {
						setSuspended(v)
						setOffset(0)
					}}
				>
					<SelectTrigger className="w-40" aria-label="Filter by suspension">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All states</SelectItem>
						<SelectItem value="false">Active only</SelectItem>
						<SelectItem value="true">Suspended only</SelectItem>
					</SelectContent>
				</Select>
				<Select
					value={limitsExempt}
					onValueChange={(v) => {
						setLimitsExempt(v)
						setOffset(0)
					}}
				>
					<SelectTrigger className="w-44" aria-label="Filter by limit exemption">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All limits</SelectItem>
						<SelectItem value="true">Limit-exempt only</SelectItem>
						<SelectItem value="false">Standard limits</SelectItem>
					</SelectContent>
				</Select>
			</div>

			<DataTable
				data={wsQuery.data?.data ?? []}
				columns={columns}
				isLoading={wsQuery.isLoading}
				error={wsQuery.error ? (wsQuery.error as Error).message : null}
				total={wsQuery.data?.total}
				limit={limit}
				offset={offset}
				onOffsetChange={setOffset}
				onRowClick={(row) => openInspector({ kind: 'workspace', id: row.id })}
			/>
		</div>
	)
}
