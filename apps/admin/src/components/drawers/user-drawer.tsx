import { canPlatformAdmin, type PlatformAdminRole } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Separator } from '@huriro/ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@huriro/ui/sheet'
import { Skeleton } from '@huriro/ui/skeleton'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useAdminUiStore } from '@/stores/admin-ui-store'

interface UserDrawerProps {
	readonly userId: string | null
	readonly role: PlatformAdminRole
	readonly onClose: () => void
}

type UserActionKind = 'revoke_sessions' | 'reset_password' | 'reset_mfa' | 'ban' | 'unban' | null

export function UserDrawer({ userId, role, onClose }: UserDrawerProps) {
	const queryClient = useQueryClient()
	const pushToast = useAdminUiStore((s) => s.pushToast)
	const [action, setAction] = useState<UserActionKind>(null)
	const [pending, setPending] = useState(false)
	const [actionError, setActionError] = useState<string | null>(null)

	const detailQuery = useQuery({
		queryKey: ['admin', 'user', userId],
		queryFn: () => {
			if (!userId) throw new Error('Missing user id')
			return adminApi.getUser(userId)
		},
		enabled: Boolean(userId)
	})

	async function handleConfirm(reason: string) {
		if (!userId || !action) return
		setPending(true)
		setActionError(null)
		try {
			switch (action) {
				case 'revoke_sessions':
					await adminApi.revokeSessions(userId, { reason })
					break
				case 'reset_password':
					await adminApi.resetPassword(userId, { reason })
					break
				case 'reset_mfa':
					await adminApi.resetMfa(userId, { reason })
					break
				case 'ban':
					await adminApi.banUser(userId, { reason })
					break
				case 'unban':
					await adminApi.unbanUser(userId, { reason })
					break
			}
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ['admin', 'user', userId] }),
				queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
				queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] })
			])
			pushToast({ title: 'User action completed', tone: 'success' })
			setAction(null)
		} catch (err) {
			setActionError(err instanceof AdminApiError ? err.message : 'Action failed')
		} finally {
			setPending(false)
		}
	}

	const u = detailQuery.data

	return (
		<>
			<Sheet open={Boolean(userId)} onOpenChange={(open) => !open && onClose()}>
				<SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
					<SheetHeader className="border-b border-border px-6 py-4 pr-12">
						<SheetTitle>{u ? u.displayName : 'User Identity Inspector'}</SheetTitle>
						<SheetDescription className="font-mono text-xs">
							{u ? `${u.email} · ${u.id}` : 'Loading user metadata...'}
						</SheetDescription>
					</SheetHeader>

					<div className="px-6 py-5 pb-8">
						{detailQuery.isLoading ? (
							<div className="space-y-3">
								<Skeleton className="h-20 w-full" />
								<Skeleton className="h-32 w-full" />
							</div>
						) : detailQuery.error ? (
							<p role="alert" className="text-sm text-destructive">
								{(detailQuery.error as Error).message}
							</p>
						) : u ? (
							<div className="space-y-5 text-sm">
								<div className="flex flex-wrap gap-2">
									<Badge tone={u.emailVerified ? 'success' : 'secondary'}>
										{u.emailVerified ? 'Email Verified' : 'Unverified'}
									</Badge>
									<Badge tone={u.mfaEnabled ? 'success' : 'secondary'}>
										{u.mfaEnabled ? 'TOTP Enabled' : 'No TOTP'}
									</Badge>
									<Badge tone="outline">{u.passkeyCount} Passkey(s)</Badge>
									<Badge tone="outline">{u.activeSessionCount} Active Session(s)</Badge>
									{u.platformAdminRole ? <Badge tone="warning">Staff: {u.platformAdminRole}</Badge> : null}
									{u.bannedAt ? <Badge tone="danger">Banned</Badge> : null}
								</div>

								{u.bannedAt ? (
									<div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs">
										<p className="font-semibold text-destructive">Banned {formatDateTime(u.bannedAt)}</p>
										<p className="mt-1 text-muted-foreground">{u.banReason}</p>
									</div>
								) : null}

								<div>
									<h4 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
										Workspace Memberships ({u.memberships.length})
									</h4>
									{u.memberships.length === 0 ? (
										<p className="text-xs text-muted-foreground">No workspace memberships.</p>
									) : (
										<div className="space-y-1.5">
											{u.memberships.map((m) => (
												<div
													key={m.workspaceId}
													className="flex items-center justify-between rounded-md border border-border/70 px-2.5 py-1.5 text-xs"
												>
													<div>
														<p className="font-medium">{m.workspaceName}</p>
														<p className="font-mono text-muted-foreground">{m.workspaceSlug}</p>
													</div>
													<div className="flex items-center gap-1.5">
														{m.workspaceLimitsExempt ? (
															<Badge tone="success" className="text-[10px]">
																Unlimited
															</Badge>
														) : (
															<Badge tone="secondary" className="text-[10px]">
																{m.workspacePlan}
															</Badge>
														)}
														<Badge tone="outline" className="text-[10px]">
															{m.roleKey}
														</Badge>
													</div>
												</div>
											))}
										</div>
									)}
								</div>

								<Separator />

								<div className="space-y-2">
									<h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
										Identity &amp; Security Actions
									</h4>
									<div className="flex flex-wrap gap-2">
										{canPlatformAdmin(role, 'users.revoke_sessions') ? (
											<Button size="sm" tone="outline" onClick={() => setAction('revoke_sessions')}>
												Revoke All Sessions &amp; Tokens
											</Button>
										) : null}
										{canPlatformAdmin(role, 'users.reset_password') ? (
											<Button size="sm" tone="outline" onClick={() => setAction('reset_password')}>
												Send Password Reset Email
											</Button>
										) : null}
										{canPlatformAdmin(role, 'users.reset_mfa') ? (
											<Button
												size="sm"
												tone="secondary"
												disabled={!u.mfaEnabled}
												onClick={() => setAction('reset_mfa')}
											>
												Reset TOTP MFA
											</Button>
										) : null}
										{canPlatformAdmin(role, 'users.ban') ? (
											<Button
												size="sm"
												tone={u.bannedAt ? 'outline' : 'destructive'}
												onClick={() => setAction(u.bannedAt ? 'unban' : 'ban')}
											>
												{u.bannedAt ? 'Unban User' : 'Ban User'}
											</Button>
										) : null}
									</div>
								</div>
							</div>
						) : null}
					</div>
				</SheetContent>
			</Sheet>

			<ConfirmActionDialog
				open={Boolean(action)}
				onOpenChange={(o) => {
					if (!o) {
						setAction(null)
						setActionError(null)
					}
				}}
				title={
					action === 'ban'
						? `Ban ${u?.email ?? 'user'}`
						: action === 'unban'
							? `Unban ${u?.email ?? 'user'}`
							: action === 'reset_mfa'
								? `Reset TOTP MFA for ${u?.email ?? 'user'}`
								: action === 'reset_password'
									? `Send password reset to ${u?.email ?? 'user'}`
									: `Revoke all sessions for ${u?.email ?? 'user'}`
				}
				description="All user identity actions require an audit reason."
				confirmLabel="Confirm"
				isTier1={action === 'ban' || action === 'unban' || action === 'reset_mfa'}
				tone={action === 'ban' || action === 'reset_mfa' ? 'destructive' : 'default'}
				confirmPhrase={action === 'ban' || action === 'reset_mfa' ? u?.email : undefined}
				pending={pending}
				error={actionError}
				onConfirm={handleConfirm}
			/>
		</>
	)
}
