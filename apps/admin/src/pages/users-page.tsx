import type { AdminUserListItemDto } from '@huriro/contracts'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Input } from '@huriro/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { useQuery } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DataTable } from '@/components/data/data-table'
import { adminApi } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useAdminUiStore } from '@/stores/admin-ui-store'

export default function UsersPage() {
	const openInspector = useAdminUiStore((s) => s.openInspector)
	const [search, setSearch] = useState('')
	const [banned, setBanned] = useState('all')
	const [mfaOnly, setMfaOnly] = useState('all')
	const [offset, setOffset] = useState(0)
	const limit = 50

	const usersQuery = useQuery({
		queryKey: ['admin', 'users', search, banned, mfaOnly, offset],
		queryFn: () =>
			adminApi.listUsers({
				...(search.trim() ? { q: search.trim() } : {}),
				...(banned !== 'all' ? { banned } : {}),
				...(mfaOnly !== 'all' ? { mfaOnly } : {}),
				limit,
				offset
			})
	})

	const columns = useMemo<ColumnDef<AdminUserListItemDto, unknown>[]>(
		() => [
			{
				accessorKey: 'email',
				header: 'User',
				cell: ({ row }) => (
					<div>
						<p className="font-medium">{row.original.displayName}</p>
						<p className="text-xs text-muted-foreground">{row.original.email}</p>
					</div>
				)
			},
			{
				accessorKey: 'mfaEnabled',
				header: 'MFA Posture',
				cell: ({ row }) => (
					<div className="flex items-center gap-1.5">
						<Badge tone={row.original.mfaEnabled || row.original.passkeyCount > 0 ? 'success' : 'secondary'}>
							{row.original.mfaEnabled ? 'TOTP' : row.original.passkeyCount > 0 ? 'Passkey' : 'None'}
						</Badge>
						{!row.original.emailVerified ? <Badge tone="warning">Unverified</Badge> : null}
					</div>
				)
			},
			{
				accessorKey: 'activeSessionCount',
				header: 'Sessions',
				cell: ({ row }) => <span className="tnum">{row.original.activeSessionCount}</span>
			},
			{
				accessorKey: 'workspaceCount',
				header: 'Workspaces',
				cell: ({ row }) => <span className="tnum">{row.original.workspaceCount}</span>
			},
			{
				accessorKey: 'bannedAt',
				header: 'Status',
				cell: ({ row }) =>
					row.original.deletedAt ? (
						<Badge tone="danger">Deleted</Badge>
					) : row.original.bannedAt ? (
						<Badge tone="danger">Banned</Badge>
					) : (
						<Badge tone="success">Active</Badge>
					)
			},
			{
				accessorKey: 'createdAt',
				header: 'Joined',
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
					<h1 className="text-xl font-semibold tracking-tight">Users &amp; Identity</h1>
					<p className="text-sm text-muted-foreground">
						Inspect verification, MFA posture, sessions, and workspace memberships. Click a row for actions.
					</p>
				</div>
				<Button
					tone="outline"
					size="sm"
					onClick={() => void usersQuery.refetch()}
					loading={usersQuery.isFetching}
				>
					<RefreshCw className="size-3.5" aria-hidden />
					Refresh
				</Button>
			</div>

			<div className="flex flex-wrap gap-2">
				<Input
					placeholder="Search email, name, or UUID..."
					aria-label="Search users"
					value={search}
					onChange={(e) => {
						setSearch(e.target.value)
						setOffset(0)
					}}
					className="max-w-xs"
				/>
				<Select
					value={banned}
					onValueChange={(v) => {
						setBanned(v)
						setOffset(0)
					}}
				>
					<SelectTrigger className="w-36" aria-label="Filter by ban status">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All accounts</SelectItem>
						<SelectItem value="false">Active</SelectItem>
						<SelectItem value="true">Banned</SelectItem>
					</SelectContent>
				</Select>
				<Select
					value={mfaOnly}
					onValueChange={(v) => {
						setMfaOnly(v)
						setOffset(0)
					}}
				>
					<SelectTrigger className="w-40" aria-label="Filter by MFA">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">Any MFA</SelectItem>
						<SelectItem value="true">MFA enrolled</SelectItem>
						<SelectItem value="false">No MFA</SelectItem>
					</SelectContent>
				</Select>
			</div>

			<DataTable
				data={usersQuery.data?.data ?? []}
				columns={columns}
				isLoading={usersQuery.isLoading}
				error={usersQuery.error ? (usersQuery.error as Error).message : null}
				total={usersQuery.data?.total}
				limit={limit}
				offset={offset}
				onOffsetChange={setOffset}
				onRowClick={(row) => openInspector({ kind: 'user', id: row.id })}
			/>
		</div>
	)
}
