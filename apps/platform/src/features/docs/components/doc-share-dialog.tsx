import type { DocPageDto, DocPublicShareDto, DocVisibility } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import { AlertTriangle, Globe, Link2, Trash2, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ResourceAclItemDto, TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useUiStore } from '@/stores/ui-store'
import { DocPublishPanel, isPublicShareExpired } from './doc-publish-dialog'

export interface DocShareDialogProps {
	readonly api: TaskApiBridge
	readonly page: DocPageDto | null
	readonly members: readonly WorkspaceMemberSummary[]
	readonly workspaceSlug?: string | undefined
	readonly canPublish?: boolean | undefined
	readonly publicShare?: DocPublicShareDto | null | undefined
	readonly onShareChange?: ((share: DocPublicShareDto | null) => void) | undefined
}

interface WorkspaceRoleSummary {
	readonly id: string
	readonly key: string
	readonly name: string
	readonly rank: number
}

export function DocShareDialog({
	api,
	page,
	members,
	workspaceSlug = 'default',
	canPublish = false,
	publicShare = null,
	onShareChange
}: DocShareDialogProps) {
	const engine = useSyncEngine()
	const open = useUiStore((s) => s.docShareOpen)
	const setOpen = useUiStore((s) => s.setDocShareOpen)
	const pushToast = useUiStore((s) => s.pushToast)

	const [activeTab, setActiveTab] = useState<'workspace' | 'publish'>('workspace')
	const [acls, setAcls] = useState<ResourceAclItemDto[]>([])
	const [roles, setRoles] = useState<WorkspaceRoleSummary[]>([])
	const [principalType, setPrincipalType] = useState<'user' | 'role' | 'workspace'>('user')
	const [selectedUserId, setSelectedUserId] = useState<string>('')
	const [selectedRoleId, setSelectedRoleId] = useState<string>('')
	const [permission, setPermission] = useState<'read' | 'comment' | 'write' | 'manage'>('comment')
	const [currentShare, setCurrentShare] = useState<DocPublicShareDto | null>(publicShare)
	const [busy, setBusy] = useState(false)

	useEffect(() => {
		setCurrentShare(publicShare)
	}, [publicShare])

	useEffect(() => {
		if (!open || !page) return
		let cancelled = false
		setActiveTab('workspace')
		void api
			.listResourceAcls('doc_page', page.id)
			.then((rows) => {
				if (!cancelled) setAcls(rows)
			})
			.catch(() => {
				if (!cancelled) setAcls([])
			})
		if (api.listRoles) {
			void api
				.listRoles()
				.then((rows) => {
					if (!cancelled) setRoles(rows)
				})
				.catch(() => {})
		}
		if (canPublish) {
			void api
				.getDocPublicShare(page.id)
				.then((share) => {
					if (!cancelled) setCurrentShare(share)
				})
				.catch(() => {})
		}
		return () => {
			cancelled = true
		}
	}, [api, canPublish, open, page])

	useEffect(() => {
		if (!selectedUserId && members[0]?.userId) {
			setSelectedUserId(members[0].userId)
		}
	}, [members, selectedUserId])

	useEffect(() => {
		if (!selectedRoleId && roles[0]?.id) {
			setSelectedRoleId(roles[0].id)
		}
	}, [roles, selectedRoleId])

	if (!page) return null
	const activePage = page
	const membersById = new Map(members.map((m) => [m.userId, m]))
	const rolesById = new Map(roles.map((r) => [r.id, r]))
	const hasLivePublicShare = Boolean(currentShare && !isPublicShareExpired(currentShare))

	async function handleVisibilityChange(nextVis: DocVisibility) {
		setBusy(true)
		try {
			await engine.updateDocPage(activePage.id, { visibility: nextVis })
			if (nextVis === 'private' && currentShare) {
				setCurrentShare(null)
				onShareChange?.(null)
			}
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Update failed' })
		} finally {
			setBusy(false)
		}
	}

	async function handleGrant() {
		const principalId =
			principalType === 'workspace' ? null : principalType === 'role' ? selectedRoleId : selectedUserId
		if (principalType !== 'workspace' && !principalId) return
		if (busy) return
		setBusy(true)
		try {
			const granted = await api.grantResourceAcl({
				resourceType: 'doc_page',
				resourceId: activePage.id,
				principalType,
				principalId,
				permission
			})
			setAcls((prev) => {
				const filtered = prev.filter(
					(a) =>
						a.id !== granted.id &&
						!(a.principalType === granted.principalType && a.principalId === granted.principalId)
				)
				return [...filtered, granted]
			})
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Grant failed' })
		} finally {
			setBusy(false)
		}
	}

	async function handleUpdatePermission(aclId: string, nextPerm: ResourceAclItemDto['permission']) {
		if (!api.updateResourceAcl || busy) return
		setBusy(true)
		try {
			const updated = await api.updateResourceAcl(aclId, nextPerm)
			setAcls((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Update failed' })
		} finally {
			setBusy(false)
		}
	}

	async function handleRevoke(aclId: string) {
		setBusy(true)
		try {
			await api.revokeResourceAcl(aclId)
			setAcls((prev) => prev.filter((a) => a.id !== aclId))
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Revoke failed' })
		} finally {
			setBusy(false)
		}
	}

	function handleCopyLink() {
		const href =
			typeof window !== 'undefined'
				? `${window.location.origin}/docs/${encodeURIComponent(activePage.slug)}`
				: `/docs/${encodeURIComponent(activePage.slug)}`
		if (typeof navigator !== 'undefined' && navigator.clipboard) {
			void navigator.clipboard.writeText(href)
		}
		pushToast({ tone: 'success', title: t('docs.link.copied') })
	}

	function principalLabel(acl: ResourceAclItemDto): string {
		if (acl.principalType === 'workspace') return t('docs.share.principal.workspace')
		if (acl.principalType === 'role') {
			return (acl.principalId ? rolesById.get(acl.principalId)?.name : null) ?? t('docs.share.role')
		}
		return (
			(acl.principalId ? membersById.get(acl.principalId)?.displayName : null) ?? acl.principalId ?? 'User'
		)
	}

	const workspaceContent = (
		<div className="space-y-4">
			<div className="space-y-1.5">
				<span className="text-xs font-medium">{t('docs.share.visibility')}</span>
				<Select
					value={activePage.visibility}
					disabled={busy}
					onValueChange={(v) => void handleVisibilityChange(v as DocVisibility)}
				>
					<SelectTrigger aria-label={t('docs.share.visibility')}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="workspace">{t('tasks.project.visibility-workspace')}</SelectItem>
						<SelectItem value="private">{t('tasks.project.visibility-private')}</SelectItem>
					</SelectContent>
				</Select>
				{activePage.visibility === 'workspace' && hasLivePublicShare ? (
					<p className="flex items-start gap-1.5 text-[11px] text-(--warning)">
						<AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
						<span>{t('docs.share.private-unpublish-warning')}</span>
					</p>
				) : null}
			</div>

			<div className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-2.5">
				<div className="grid grid-cols-2 gap-2">
					<div className="space-y-1">
						<span className="text-xs font-medium">{t('docs.share.principal-type')}</span>
						<Select
							value={principalType}
							onValueChange={(v) => setPrincipalType(v as 'user' | 'role' | 'workspace')}
						>
							<SelectTrigger aria-label={t('docs.share.principal-type')} className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="user">{t('docs.share.principal.user')}</SelectItem>
								{roles.length > 0 ? (
									<SelectItem value="role">{t('docs.share.principal.role')}</SelectItem>
								) : null}
								<SelectItem value="workspace">{t('docs.share.principal.workspace')}</SelectItem>
							</SelectContent>
						</Select>
					</div>

					<div className="space-y-1">
						<span className="text-xs font-medium">{t('docs.share.permission')}</span>
						<Select
							value={permission}
							onValueChange={(v) => setPermission(v as ResourceAclItemDto['permission'])}
						>
							<SelectTrigger aria-label={t('docs.share.permission')} className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="read">{t('docs.share.perm.read')}</SelectItem>
								<SelectItem value="comment">{t('docs.share.perm.comment')}</SelectItem>
								<SelectItem value="write">{t('docs.share.perm.write')}</SelectItem>
								<SelectItem value="manage">{t('docs.share.perm.manage')}</SelectItem>
							</SelectContent>
						</Select>
					</div>
				</div>

				<div className="flex items-end gap-2">
					{principalType === 'user' ? (
						<div className="min-w-0 flex-1 space-y-1">
							<span className="text-xs font-medium">{t('docs.share.member')}</span>
							<Select value={selectedUserId} onValueChange={setSelectedUserId}>
								<SelectTrigger aria-label={t('docs.share.member')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{members.map((m) => (
										<SelectItem key={m.userId} value={m.userId}>
											{m.displayName}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					) : principalType === 'role' ? (
						<div className="min-w-0 flex-1 space-y-1">
							<span className="text-xs font-medium">{t('docs.share.role')}</span>
							<Select value={selectedRoleId} onValueChange={setSelectedRoleId}>
								<SelectTrigger aria-label={t('docs.share.role')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{roles.map((r) => (
										<SelectItem key={r.id} value={r.id}>
											{r.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					) : (
						<p className="min-w-0 flex-1 py-1.5 text-xs text-muted-foreground">
							{t('docs.share.principal.workspace')}
						</p>
					)}

					<Button
						type="button"
						size="sm"
						disabled={
							busy ||
							(principalType === 'user' && !selectedUserId) ||
							(principalType === 'role' && !selectedRoleId)
						}
						onClick={() => void handleGrant()}
					>
						{t('docs.share.grant')}
					</Button>
				</div>
			</div>

			<div className="space-y-1.5">
				{acls.length === 0 ? (
					<p className="text-xs text-muted-foreground">{t('docs.share.no-acls')}</p>
				) : (
					<ul className="max-h-48 space-y-1.5 overflow-y-auto">
						{acls.map((acl) => (
							<li
								key={acl.id}
								className="flex items-center justify-between gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs"
							>
								<span className="truncate font-medium">{principalLabel(acl)}</span>
								<div className="flex shrink-0 items-center gap-1.5">
									<Select
										value={acl.permission}
										disabled={busy || !api.updateResourceAcl}
										onValueChange={(v) =>
											void handleUpdatePermission(acl.id, v as ResourceAclItemDto['permission'])
										}
									>
										<SelectTrigger
											aria-label={`${principalLabel(acl)} ${t('docs.share.permission')}`}
											className="h-7 w-28 text-xs"
										>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="read">{t('docs.share.perm.read')}</SelectItem>
											<SelectItem value="comment">{t('docs.share.perm.comment')}</SelectItem>
											<SelectItem value="write">{t('docs.share.perm.write')}</SelectItem>
											<SelectItem value="manage">{t('docs.share.perm.manage')}</SelectItem>
										</SelectContent>
									</Select>
									<Button
										type="button"
										size="icon"
										tone="ghost"
										aria-label={t('docs.share.revoke')}
										onClick={() => void handleRevoke(acl.id)}
										className="size-6 text-muted-foreground hover:text-destructive"
									>
										<Trash2 className="size-3.5" aria-hidden />
									</Button>
								</div>
							</li>
						))}
					</ul>
				)}
			</div>
		</div>
	)

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogContent className="max-w-lg">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<span>{t('docs.share.title')}</span>
						{hasLivePublicShare ? (
							<span className="inline-flex size-2 rounded-full bg-(--success)" aria-hidden />
						) : null}
					</DialogTitle>
				</DialogHeader>

				{canPublish ? (
					<Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'workspace' | 'publish')}>
						<TabsList className="grid w-full grid-cols-2">
							<TabsTrigger value="workspace" className="gap-1.5 text-xs">
								<Users className="size-3.5" aria-hidden />
								<span>{t('docs.share.tab.workspace')}</span>
							</TabsTrigger>
							<TabsTrigger value="publish" className="gap-1.5 text-xs">
								<Globe className="size-3.5" aria-hidden />
								<span>{t('docs.share.tab.publish')}</span>
								{hasLivePublicShare ? (
									<span className="inline-flex size-1.5 rounded-full bg-(--success)" aria-hidden />
								) : null}
							</TabsTrigger>
						</TabsList>
						<TabsContent value="workspace" className="mt-4">
							{workspaceContent}
						</TabsContent>
						<TabsContent value="publish" className="mt-4">
							<DocPublishPanel
								api={api}
								page={activePage}
								workspaceSlug={workspaceSlug}
								active={open && activeTab === 'publish'}
								onShareChange={(share) => {
									setCurrentShare(share)
									onShareChange?.(share)
								}}
							/>
						</TabsContent>
					</Tabs>
				) : (
					workspaceContent
				)}

				<DialogFooter className="flex items-center justify-between gap-2">
					<Button type="button" tone="outline" size="sm" className="gap-1.5" onClick={handleCopyLink}>
						<Link2 className="size-3.5" aria-hidden />
						<span>{t('docs.share.copy-link')}</span>
					</Button>
					<Button type="button" tone="ghost" size="sm" onClick={() => setOpen(false)}>
						{t('common.close')}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
