import type { AdminAuditLogDto, AdminTeamMemberDto } from '@huriro/contracts'
import { canPlatformAdmin, PLATFORM_ADMIN_ROLES, type PlatformAdminRole } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@huriro/ui/card'
import { Input } from '@huriro/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@huriro/ui/tabs'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { Download, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DataTable } from '@/components/data/data-table'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useAdminPosture } from '@/lib/use-posture'
import { useAdminUiStore } from '@/stores/admin-ui-store'

type TeamAction =
	| { readonly kind: 'add'; readonly email: string; readonly role: PlatformAdminRole }
	| {
			readonly kind: 'update'
			readonly userId: string
			readonly email: string
			readonly role: PlatformAdminRole
	  }
	| { readonly kind: 'revoke'; readonly userId: string; readonly email: string }
	| null

export default function AuditPage() {
	const { data: posture } = useAdminPosture()
	const role = posture?.role
	const queryClient = useQueryClient()
	const pushToast = useAdminUiStore((s) => s.pushToast)

	const [tab, setTab] = useState('audit')
	const [actionFilter, setActionFilter] = useState('')
	const [workspaceFilter, setWorkspaceFilter] = useState('')
	const [offset, setOffset] = useState(0)

	const [newEmail, setNewEmail] = useState('')
	const [newRole, setNewRole] = useState<PlatformAdminRole>('support')
	const [teamAction, setTeamAction] = useState<TeamAction>(null)
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const canViewTeam = canPlatformAdmin(role, 'team.read')
	const canEditTeam = canPlatformAdmin(role, 'team.write')
	const canExportAudit = canPlatformAdmin(role, 'audit.export')

	const auditQuery = useQuery({
		queryKey: ['admin', 'audit', actionFilter, workspaceFilter, offset],
		queryFn: () =>
			adminApi.queryAudit({
				...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
				...(workspaceFilter.trim() ? { workspaceId: workspaceFilter.trim() } : {}),
				limit: 50,
				offset
			})
	})

	const teamQuery = useQuery({
		queryKey: ['admin', 'team'],
		queryFn: () => adminApi.listTeam(),
		enabled: canViewTeam && tab === 'team'
	})

	async function executeTeamAction(reason: string) {
		if (!teamAction) return
		setPending(true)
		setError(null)
		try {
			if (teamAction.kind === 'add') {
				await adminApi.addTeamMember({ email: teamAction.email, role: teamAction.role, reason })
				setNewEmail('')
			} else if (teamAction.kind === 'update') {
				await adminApi.updateTeamMember(teamAction.userId, { role: teamAction.role, reason })
			} else {
				await adminApi.revokeTeamMember(teamAction.userId, { reason })
			}
			await queryClient.invalidateQueries({ queryKey: ['admin', 'team'] })
			pushToast({ title: 'Admin team updated', tone: 'success' })
			setTeamAction(null)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Team update failed')
		} finally {
			setPending(false)
		}
	}

	const auditColumns = useMemo<ColumnDef<AdminAuditLogDto, unknown>[]>(
		() => [
			{
				accessorKey: 'createdAt',
				header: 'Time',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">{formatDateTime(row.original.createdAt)}</span>
				)
			},
			{
				accessorKey: 'action',
				header: 'Action',
				cell: ({ row }) => (
					<Badge tone="secondary" className="font-mono text-[11px]">
						{row.original.action}
					</Badge>
				)
			},
			{
				accessorKey: 'actorEmail',
				header: 'Actor',
				cell: ({ row }) => (
					<div className="text-xs">
						<p>{row.original.actorEmail ?? row.original.actorType}</p>
						<p className="font-mono text-[11px] text-muted-foreground">{row.original.actorId ?? '—'}</p>
					</div>
				)
			},
			{
				accessorKey: 'workspaceId',
				header: 'Workspace',
				cell: ({ row }) => (
					<span className="font-mono text-xs text-muted-foreground">
						{row.original.workspaceId ? row.original.workspaceId.slice(0, 12) : 'instance'}
					</span>
				)
			},
			{
				accessorKey: 'metadata',
				header: 'Metadata',
				enableSorting: false,
				cell: ({ row }) => (
					<code className="line-clamp-1 max-w-md font-mono text-[11px] text-muted-foreground">
						{JSON.stringify(row.original.metadata)}
					</code>
				)
			}
		],
		[]
	)

	const teamColumns = useMemo<ColumnDef<AdminTeamMemberDto, unknown>[]>(
		() => [
			{
				accessorKey: 'email',
				header: 'Staff Member',
				cell: ({ row }) => (
					<div>
						<p className="font-medium">{row.original.displayName}</p>
						<p className="text-xs text-muted-foreground">{row.original.email}</p>
					</div>
				)
			},
			{
				accessorKey: 'role',
				header: 'Role',
				cell: ({ row }) => <Badge tone="secondary">{row.original.role}</Badge>
			},
			{
				accessorKey: 'mfaEnabled',
				header: 'MFA',
				cell: ({ row }) => (
					<Badge tone={row.original.mfaEnabled || row.original.passkeyCount > 0 ? 'success' : 'danger'}>
						{row.original.mfaEnabled ? 'TOTP' : row.original.passkeyCount > 0 ? 'Passkey' : 'Missing'}
					</Badge>
				)
			},
			{
				accessorKey: 'revokedAt',
				header: 'Status',
				cell: ({ row }) =>
					row.original.revokedAt ? <Badge tone="danger">Revoked</Badge> : <Badge tone="success">Active</Badge>
			},
			{
				id: 'actions',
				header: '',
				enableSorting: false,
				cell: ({ row }) =>
					canEditTeam && !row.original.revokedAt ? (
						<div className="flex items-center gap-2">
							<Select
								value={row.original.role}
								onValueChange={(v) =>
									setTeamAction({
										kind: 'update',
										userId: row.original.userId,
										email: row.original.email,
										role: v as PlatformAdminRole
									})
								}
							>
								<SelectTrigger className="h-8 w-32" aria-label={`Change role for ${row.original.email}`}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{PLATFORM_ADMIN_ROLES.map((r) => (
										<SelectItem key={r} value={r}>
											{r}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{row.original.userId !== posture?.userId ? (
								<Button
									size="sm"
									tone="destructive"
									onClick={() =>
										setTeamAction({
											kind: 'revoke',
											userId: row.original.userId,
											email: row.original.email
										})
									}
								>
									Revoke
								</Button>
							) : null}
						</div>
					) : null
			}
		],
		[canEditTeam, posture?.userId]
	)

	return (
		<div className="space-y-4">
			<div>
				<h1 className="text-xl font-semibold tracking-tight">Audit Log &amp; Admin Team</h1>
				<p className="text-sm text-muted-foreground">
					Immutable cross-tenant and Cloud platform-admin audit trail plus staff RBAC team management.
				</p>
			</div>

			<Tabs value={tab} onValueChange={setTab}>
				<TabsList>
					<TabsTrigger value="audit">Audit Log Explorer</TabsTrigger>
					{canViewTeam ? <TabsTrigger value="team">Platform Admin Team</TabsTrigger> : null}
				</TabsList>

				<TabsContent value="audit" className="mt-4 space-y-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap gap-2">
							<Input
								placeholder="Filter action (e.g. admin.workspace)"
								aria-label="Filter by audit action"
								value={actionFilter}
								onChange={(e) => {
									setActionFilter(e.target.value)
									setOffset(0)
								}}
								className="w-64"
							/>
							<Input
								placeholder="Workspace UUID (optional)"
								aria-label="Filter by workspace UUID"
								value={workspaceFilter}
								onChange={(e) => {
									setWorkspaceFilter(e.target.value)
									setOffset(0)
								}}
								className="w-72 font-mono text-xs"
							/>
						</div>
						{canExportAudit ? (
							<Button tone="outline" size="sm" asChild>
								<a
									href={adminApi.exportAuditCsvUrl({
										...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
										...(workspaceFilter.trim() ? { workspaceId: workspaceFilter.trim() } : {})
									})}
								>
									<Download className="size-3.5" aria-hidden />
									Export CSV
								</a>
							</Button>
						) : null}
					</div>

					<DataTable
						data={auditQuery.data?.data ?? []}
						columns={auditColumns}
						isLoading={auditQuery.isLoading}
						error={auditQuery.error ? (auditQuery.error as Error).message : null}
						total={auditQuery.data?.total}
						offset={offset}
						onOffsetChange={setOffset}
					/>
				</TabsContent>

				{canViewTeam ? (
					<TabsContent value="team" className="mt-4 space-y-4">
						{canEditTeam ? (
							<Card>
								<CardHeader>
									<CardTitle className="text-sm">Grant Platform Admin Role</CardTitle>
								</CardHeader>
								<CardContent className="flex flex-wrap gap-2">
									<Input
										type="email"
										placeholder="staff@huriro.xyz"
										aria-label="Staff email"
										value={newEmail}
										onChange={(e) => setNewEmail(e.target.value)}
										className="max-w-xs"
									/>
									<Select value={newRole} onValueChange={(v) => setNewRole(v as PlatformAdminRole)}>
										<SelectTrigger className="w-40" aria-label="Staff role">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{PLATFORM_ADMIN_ROLES.map((r) => (
												<SelectItem key={r} value={r}>
													{r}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
									<Button
										size="sm"
										disabled={!newEmail.trim()}
										onClick={() => setTeamAction({ kind: 'add', email: newEmail.trim(), role: newRole })}
									>
										<UserPlus className="size-3.5" aria-hidden />
										Grant Role
									</Button>
								</CardContent>
							</Card>
						) : null}

						<DataTable
							data={teamQuery.data?.data ?? []}
							columns={teamColumns}
							isLoading={teamQuery.isLoading}
							error={teamQuery.error ? (teamQuery.error as Error).message : null}
						/>
					</TabsContent>
				) : null}
			</Tabs>

			<ConfirmActionDialog
				open={Boolean(teamAction)}
				onOpenChange={(o) => {
					if (!o) {
						setTeamAction(null)
						setError(null)
					}
				}}
				title={
					teamAction?.kind === 'add'
						? `Grant ${teamAction.role} to ${teamAction.email}`
						: teamAction?.kind === 'update'
							? `Change ${teamAction.email} role to ${teamAction.role}`
							: `Revoke admin access for ${teamAction?.email ?? ''}`
				}
				description="Platform admin role changes require Tier-1 MFA step-up and are permanently audited."
				confirmLabel="Confirm Team Change"
				isTier1
				tone={teamAction?.kind === 'revoke' ? 'destructive' : 'default'}
				confirmPhrase={teamAction?.kind === 'revoke' ? teamAction.email : undefined}
				pending={pending}
				error={error}
				onConfirm={executeTeamAction}
			/>
		</div>
	)
}
