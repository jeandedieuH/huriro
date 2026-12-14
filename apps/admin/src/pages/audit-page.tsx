import type { AdminAuditLogDto, AdminInviteDto, AdminTeamMemberDto } from '@huriro/contracts'
import { canPlatformAdmin, PLATFORM_ADMIN_ROLES, type PlatformAdminRole } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { Input } from '@huriro/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@huriro/ui/tabs'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Download, Link2, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { type AdminColumnDef, DataTable } from '@/components/data/data-table'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useAdminPosture } from '@/lib/use-posture'
import { useAdminUiStore } from '@/stores/admin-ui-store'

type TeamAction =
	| { readonly kind: 'add'; readonly email: string; readonly role: PlatformAdminRole }
	| {
			readonly kind: 'invite'
			readonly email: string
			readonly role: PlatformAdminRole
			readonly expiresInHours: number
	  }
	| {
			readonly kind: 'update'
			readonly userId: string
			readonly email: string
			readonly role: PlatformAdminRole
	  }
	| { readonly kind: 'revoke'; readonly userId: string; readonly email: string }
	| { readonly kind: 'revoke_invite'; readonly inviteId: string; readonly email: string }
	| null

function inviteStatus(invite: AdminInviteDto): {
	label: string
	tone: 'success' | 'danger' | 'secondary' | 'warning'
} {
	if (invite.acceptedAt) return { label: 'Accepted', tone: 'success' }
	if (invite.revokedAt) return { label: 'Revoked', tone: 'danger' }
	if (Date.parse(invite.expiresAt) <= Date.now()) return { label: 'Expired', tone: 'warning' }
	return { label: 'Pending', tone: 'secondary' }
}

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
	const [inviteEmail, setInviteEmail] = useState('')
	const [inviteRole, setInviteRole] = useState<PlatformAdminRole>('support')
	const [inviteExpiryHours, setInviteExpiryHours] = useState('72')
	const [createdInviteLink, setCreatedInviteLink] = useState<{
		readonly email: string
		readonly role: PlatformAdminRole
		readonly url: string
	} | null>(null)
	const [copiedInvite, setCopiedInvite] = useState(false)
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

	const invitesQuery = useQuery({
		queryKey: ['admin', 'team', 'invites'],
		queryFn: () => adminApi.listTeamInvites(),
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
				pushToast({ title: 'Admin team updated', tone: 'success' })
			} else if (teamAction.kind === 'invite') {
				const res = await adminApi.createTeamInvite({
					email: teamAction.email,
					role: teamAction.role,
					expiresInHours: teamAction.expiresInHours,
					reason
				})
				const fullUrl =
					typeof window !== 'undefined' ? `${window.location.origin}${res.invitePath}` : res.inviteUrl
				setCreatedInviteLink({ email: res.email, role: res.role, url: fullUrl })
				setInviteEmail('')
				await queryClient.invalidateQueries({ queryKey: ['admin', 'team', 'invites'] })
				pushToast({ title: 'One-time staff invite created', tone: 'success' })
			} else if (teamAction.kind === 'update') {
				await adminApi.updateTeamMember(teamAction.userId, { role: teamAction.role, reason })
				pushToast({ title: 'Admin role updated', tone: 'success' })
			} else if (teamAction.kind === 'revoke_invite') {
				await adminApi.revokeTeamInvite(teamAction.inviteId, { reason })
				await queryClient.invalidateQueries({ queryKey: ['admin', 'team', 'invites'] })
				pushToast({ title: 'Staff invite revoked', tone: 'success' })
			} else {
				await adminApi.revokeTeamMember(teamAction.userId, { reason })
				pushToast({ title: 'Admin access revoked', tone: 'success' })
			}
			await queryClient.invalidateQueries({ queryKey: ['admin', 'team'] })
			setTeamAction(null)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Team update failed')
		} finally {
			setPending(false)
		}
	}

	async function copyInviteUrl(url: string) {
		try {
			await navigator.clipboard.writeText(url)
			setCopiedInvite(true)
			setTimeout(() => setCopiedInvite(false), 1800)
		} catch {
			// Clipboard unavailable in restricted browser context.
		}
	}

	const auditColumns = useMemo<AdminColumnDef<AdminAuditLogDto>[]>(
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

	const teamColumns = useMemo<AdminColumnDef<AdminTeamMemberDto>[]>(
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

	const inviteColumns = useMemo<AdminColumnDef<AdminInviteDto>[]>(
		() => [
			{
				accessorKey: 'email',
				header: 'Invited Email',
				cell: ({ row }) => (
					<div>
						<p className="font-medium">{row.original.email}</p>
						<p className="text-xs text-muted-foreground">By {row.original.invitedByEmail ?? 'system'}</p>
					</div>
				)
			},
			{
				accessorKey: 'role',
				header: 'Role',
				cell: ({ row }) => <Badge tone="secondary">{row.original.role}</Badge>
			},
			{
				id: 'status',
				header: 'Status',
				cell: ({ row }) => {
					const st = inviteStatus(row.original)
					return <Badge tone={st.tone}>{st.label}</Badge>
				}
			},
			{
				accessorKey: 'expiresAt',
				header: 'Expires',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">{formatDateTime(row.original.expiresAt)}</span>
				)
			},
			{
				id: 'actions',
				header: '',
				enableSorting: false,
				cell: ({ row }) => {
					const st = inviteStatus(row.original)
					return canEditTeam && st.label === 'Pending' ? (
						<Button
							size="sm"
							tone="destructive"
							onClick={() =>
								setTeamAction({
									kind: 'revoke_invite',
									inviteId: row.original.id,
									email: row.original.email
								})
							}
						>
							Revoke
						</Button>
					) : null
				}
			}
		],
		[canEditTeam]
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
							<div className="grid gap-4 lg:grid-cols-2">
								<Card>
									<CardHeader>
										<CardTitle className="text-sm">Invite New Staff Admin</CardTitle>
										<CardDescription>
											Generates a one-time invite link so new staff can set their password and enroll MFA.
										</CardDescription>
									</CardHeader>
									<CardContent className="space-y-3">
										<div className="flex flex-wrap gap-2">
											<Input
												type="email"
												placeholder="new.staff@huriro.xyz"
												aria-label="Invite staff email"
												value={inviteEmail}
												onChange={(e) => setInviteEmail(e.target.value)}
												className="min-w-48 flex-1"
											/>
											<Select value={inviteRole} onValueChange={(v) => setInviteRole(v as PlatformAdminRole)}>
												<SelectTrigger className="w-36" aria-label="Invite staff role">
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
											<Select value={inviteExpiryHours} onValueChange={setInviteExpiryHours}>
												<SelectTrigger className="w-28" aria-label="Invite expiration">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="24">24 hours</SelectItem>
													<SelectItem value="72">72 hours</SelectItem>
													<SelectItem value="168">7 days</SelectItem>
												</SelectContent>
											</Select>
											<Button
												size="sm"
												disabled={!inviteEmail.trim()}
												onClick={() =>
													setTeamAction({
														kind: 'invite',
														email: inviteEmail.trim(),
														role: inviteRole,
														expiresInHours: Number.parseInt(inviteExpiryHours, 10) || 72
													})
												}
											>
												<Link2 className="size-3.5" aria-hidden />
												Create Invite Link
											</Button>
										</div>

										{createdInviteLink ? (
											<div className="space-y-2 rounded-lg border border-success/40 bg-success/10 p-3 text-xs">
												<div className="flex items-center justify-between gap-2">
													<span className="font-medium">
														One-time invite link for {createdInviteLink.email} ({createdInviteLink.role})
													</span>
													<Button
														type="button"
														size="sm"
														tone="outline"
														onClick={() => void copyInviteUrl(createdInviteLink.url)}
														className="h-7 px-2 text-xs"
													>
														{copiedInvite ? (
															<Check className="size-3" aria-hidden />
														) : (
															<Copy className="size-3" aria-hidden />
														)}
														{copiedInvite ? 'Copied' : 'Copy Link'}
													</Button>
												</div>
												<code className="block break-all rounded bg-background px-2 py-1.5 font-mono text-[11px]">
													{createdInviteLink.url}
												</code>
												<p className="text-[11px] text-muted-foreground">
													Shown once. Share over a secure channel — the server only stores its SHA-256 hash.
												</p>
											</div>
										) : null}
									</CardContent>
								</Card>

								<Card>
									<CardHeader>
										<CardTitle className="text-sm">Promote Existing Huriro User</CardTitle>
										<CardDescription>
											Immediately grant a platform admin role to a user who already has a Huriro account.
										</CardDescription>
									</CardHeader>
									<CardContent className="flex flex-wrap gap-2">
										<Input
											type="email"
											placeholder="staff@huriro.xyz"
											aria-label="Staff email"
											value={newEmail}
											onChange={(e) => setNewEmail(e.target.value)}
											className="min-w-48 flex-1"
										/>
										<Select value={newRole} onValueChange={(v) => setNewRole(v as PlatformAdminRole)}>
											<SelectTrigger className="w-36" aria-label="Staff role">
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
							</div>
						) : null}

						<DataTable
							data={teamQuery.data?.data ?? []}
							columns={teamColumns}
							isLoading={teamQuery.isLoading}
							error={teamQuery.error ? (teamQuery.error as Error).message : null}
						/>

						<div className="space-y-2 pt-2">
							<h2 className="text-sm font-semibold">Staff Invitations</h2>
							<DataTable
								data={invitesQuery.data?.data ?? []}
								columns={inviteColumns}
								isLoading={invitesQuery.isLoading}
								error={invitesQuery.error ? (invitesQuery.error as Error).message : null}
							/>
						</div>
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
						: teamAction?.kind === 'invite'
							? `Invite ${teamAction.email} as ${teamAction.role}`
							: teamAction?.kind === 'update'
								? `Change ${teamAction.email} role to ${teamAction.role}`
								: teamAction?.kind === 'revoke_invite'
									? `Revoke invite for ${teamAction.email}`
									: `Revoke admin access for ${teamAction?.email ?? ''}`
				}
				description="Platform admin role changes require Tier-1 MFA step-up and are permanently audited."
				confirmLabel="Confirm Team Change"
				isTier1
				tone={
					teamAction?.kind === 'revoke' || teamAction?.kind === 'revoke_invite' ? 'destructive' : 'default'
				}
				confirmPhrase={teamAction?.kind === 'revoke' ? teamAction.email : undefined}
				pending={pending}
				error={error}
				onConfirm={executeTeamAction}
			/>
		</div>
	)
}
