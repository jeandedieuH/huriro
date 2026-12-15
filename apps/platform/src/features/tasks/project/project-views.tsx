import type { ProjectDto, SavedViewDto, ViewLayout } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Copy, ExternalLink, Link2, Pencil, Plus, Star, Trash2, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { navigateToAppPath, navigateToProject } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { applySavedViewToUi, savedViewHref } from '../view-state'
import { formatShortDateTime, useProjectCanWrite, useWorkspaceMembers } from './project-shared'

export type ViewsScope =
	| { readonly kind: 'workspace' }
	| { readonly kind: 'project'; readonly project: ProjectDto }

export interface ViewsManagerProps {
	readonly scope: ViewsScope
}

interface ViewDialogState {
	readonly mode: 'create' | 'edit'
	readonly view?: SavedViewDto
}

const LAYOUTS: readonly ViewLayout[] = ['list', 'board', 'calendar', 'timeline']

export function ViewsManager({ scope }: ViewsManagerProps) {
	const { api, workspaceId, workspaces, currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const canWrite = useProjectCanWrite()
	const savedViews = useCollectionItems(engine.collections.savedViews)
	const favorites = useCollectionItems(engine.collections.savedViewFavorites)
	const { members } = useWorkspaceMembers(api)
	const workspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null

	const [dialog, setDialog] = useState<ViewDialogState | null>(null)
	const [pendingDelete, setPendingDelete] = useState<SavedViewDto | null>(null)
	const [busyId, setBusyId] = useState<string | null>(null)

	const currentRole = members.find((m) => m.userId === currentUserId)?.role
	const isWorkspaceAdmin = currentRole === 'owner' || currentRole === 'admin'

	const favoriteIds = useMemo(
		() => new Set(favorites.filter((f) => f.userId === currentUserId).map((f) => f.viewId)),
		[currentUserId, favorites]
	)

	const views = useMemo(() => {
		const pool = savedViews.filter((view) =>
			scope.kind === 'project' ? view.projectId === scope.project.id : view.projectId === null
		)
		return [...pool].sort((a, b) => {
			const af = favoriteIds.has(a.id) ? 0 : 1
			const bf = favoriteIds.has(b.id) ? 0 : 1
			if (af !== bf) return af - bf
			if (a.position !== b.position) return a.position < b.position ? -1 : 1
			return a.name.localeCompare(b.name)
		})
	}, [favoriteIds, savedViews, scope])

	const canEditView = (view: SavedViewDto) => view.ownerUserId === currentUserId || isWorkspaceAdmin

	const projectIdForScope = scope.kind === 'project' ? scope.project.id : null

	async function syncAfter() {
		await engine.syncNow().catch(() => {})
	}

	async function toggleFavorite(view: SavedViewDto) {
		const next = !favoriteIds.has(view.id)
		try {
			await api.setSavedViewFavorite(view.id, next)
			await syncAfter()
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.views.favorite-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	async function duplicate(view: SavedViewDto) {
		if (busyId) return
		setBusyId(view.id)
		try {
			// Private copies never overwrite originals: new row owned by actor, private scope.
			await engine.createSavedView({
				name: t('projects.views.duplicate-name', { name: view.name }).slice(0, 100),
				projectId: view.projectId,
				layout: view.layout,
				filters: view.filters ?? {},
				filterExpr: view.filterExpr ?? null,
				displayOptions: view.displayOptions ?? {},
				sort: view.sort ?? {},
				isShared: false
			})
			pushToast({ tone: 'success', title: t('projects.views.duplicated') })
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.views.action-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		} finally {
			setBusyId(null)
		}
	}

	async function copyLink(view: SavedViewDto) {
		try {
			if (typeof navigator === 'undefined' || !navigator.clipboard) {
				throw new Error('Clipboard unavailable')
			}
			const href = savedViewHref(view.id, workspaceSlug)
			const absolute = typeof window !== 'undefined' ? `${window.location.origin}${href}` : href
			await navigator.clipboard.writeText(absolute)
			pushToast({ tone: 'success', title: t('projects.views.link-copied') })
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.views.link-copy-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	function openView(view: SavedViewDto) {
		applySavedViewToUi(view)
		navigateToAppPath(savedViewHref(view.id, workspaceSlug))
	}

	async function confirmDelete() {
		const view = pendingDelete
		if (!view) return
		setBusyId(view.id)
		try {
			await api.deleteSavedView(view.id)
			engine.collections.viewsManaged.deleteMany([view.id])
			await syncAfter()
			setPendingDelete(null)
			pushToast({ tone: 'success', title: t('projects.views.deleted', { name: view.name }) })
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.views.action-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		} finally {
			setBusyId(null)
		}
	}

	return (
		<div className="space-y-4 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">
						{scope.kind === 'project'
							? t('projects.views.title-project', { key: scope.project.key })
							: t('projects.views.title-workspace')}
					</h2>
					<p className="text-xs text-muted-foreground">
						{scope.kind === 'project'
							? t('projects.views.subtitle-project')
							: t('projects.views.subtitle-workspace')}
					</p>
				</div>
				<div className="flex items-center gap-2">
					{scope.kind === 'project' ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={() => navigateToProject(scope.project.key, 'overview', { workspaceSlug })}
						>
							{t('projects.views.back-to-project')}
						</Button>
					) : (
						<Button type="button" size="sm" tone="outline" onClick={() => navigateToAppPath('/tasks')}>
							{t('projects.views.back-to-tasks')}
						</Button>
					)}
					{canWrite ? (
						<Button type="button" size="sm" className="gap-1.5" onClick={() => setDialog({ mode: 'create' })}>
							<Plus className="size-3.5" aria-hidden />
							{t('projects.views.new')}
						</Button>
					) : null}
				</div>
			</header>

			<p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
				{t('projects.views.permissions-hint')}
			</p>

			{views.length === 0 ? (
				<EmptyState
					title={t('projects.views.empty-title')}
					hint={t('projects.views.empty-hint')}
					action={
						<Button type="button" size="sm" tone="outline" onClick={() => setDialog({ mode: 'create' })}>
							{t('projects.views.new')}
						</Button>
					}
				/>
			) : (
				<ul className="divide-y divide-border rounded-lg border border-border">
					{views.map((view) => {
						const owner = view.ownerUserId === currentUserId
						const editable = canEditView(view)
						const favorite = favoriteIds.has(view.id)
						return (
							<li key={view.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
								<div className="min-w-48 flex-1">
									<div className="flex flex-wrap items-center gap-2">
										<span className="truncate text-sm font-medium">{view.name}</span>
										<Badge tone={view.isShared ? 'info' : 'outline'}>
											{view.isShared ? (
												<>
													<Users className="size-3" aria-hidden />
													{t('projects.views.scope-team')}
												</>
											) : (
												t('projects.views.scope-private')
											)}
										</Badge>
										<Badge tone="secondary">{t(`projects.views.layout.${view.layout}` as never)}</Badge>
									</div>
									<p className="text-xs text-muted-foreground">
										{view.isShared && !editable
											? t('projects.views.consumer-hint')
											: owner
												? t('projects.views.owner-hint')
												: t('projects.views.admin-hint')}
										{' · '}
										{t('projects.views.updated-at', { date: formatShortDateTime(view.updatedAt) })}
									</p>
								</div>
								<div className="flex flex-wrap items-center gap-1">
									<button
										type="button"
										aria-label={favorite ? t('projects.favorite.remove') : t('projects.favorite.add')}
										aria-pressed={favorite}
										onClick={() => void toggleFavorite(view)}
										className="flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
									>
										<Star className={favorite ? 'size-4 fill-warning text-warning' : 'size-4'} aria-hidden />
									</button>
									<Button
										type="button"
										size="sm"
										tone="outline"
										className="h-7 gap-1 px-2 text-xs"
										onClick={() => openView(view)}
									>
										<ExternalLink className="size-3" aria-hidden />
										{t('projects.views.open')}
									</Button>
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-7 gap-1 px-2 text-xs"
										onClick={() => void copyLink(view)}
									>
										<Link2 className="size-3" aria-hidden />
										{t('projects.views.copy-link')}
									</Button>
									{canWrite ? (
										<Button
											type="button"
											size="sm"
											tone="ghost"
											className="h-7 gap-1 px-2 text-xs"
											loading={busyId === view.id}
											onClick={() => void duplicate(view)}
										>
											<Copy className="size-3" aria-hidden />
											{t('projects.views.duplicate')}
										</Button>
									) : null}
									{editable && canWrite ? (
										<>
											<Button
												type="button"
												size="sm"
												tone="ghost"
												className="h-7 gap-1 px-2 text-xs"
												onClick={() => setDialog({ mode: 'edit', view })}
											>
												<Pencil className="size-3" aria-hidden />
												{t('projects.views.edit')}
											</Button>
											<Button
												type="button"
												size="sm"
												tone="ghost"
												className="h-7 gap-1 px-2 text-xs text-destructive"
												onClick={() => setPendingDelete(view)}
											>
												<Trash2 className="size-3" aria-hidden />
												{t('projects.views.delete')}
											</Button>
										</>
									) : null}
								</div>
							</li>
						)
					})}
				</ul>
			)}

			<ViewEditorDialog
				state={dialog}
				projectId={projectIdForScope}
				onClose={() => setDialog(null)}
				onCreated={(view) => {
					setDialog(null)
					pushToast({ tone: 'success', title: t('projects.views.created', { name: view.name }) })
				}}
				onSaved={(view) => {
					setDialog(null)
					pushToast({ tone: 'success', title: t('projects.views.saved', { name: view.name }) })
				}}
			/>

			<Dialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('projects.views.delete-title')}</DialogTitle>
						<DialogDescription>
							{t('projects.views.delete-hint', { name: pendingDelete?.name ?? '' })}
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setPendingDelete(null)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							tone="destructive"
							loading={busyId !== null}
							onClick={() => void confirmDelete()}
						>
							{t('projects.views.delete')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

function ViewEditorDialog({
	state,
	projectId,
	onClose,
	onCreated,
	onSaved
}: {
	readonly state: ViewDialogState | null
	readonly projectId: string | null
	readonly onClose: () => void
	readonly onCreated: (view: SavedViewDto) => void
	readonly onSaved: (view: SavedViewDto) => void
}) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const editing = state?.mode === 'edit' ? state.view : undefined
	const [name, setName] = useState('')
	const [layout, setLayout] = useState<ViewLayout>('list')
	const [shared, setShared] = useState(false)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [initializedFor, setInitializedFor] = useState<string | null>(null)

	const key = state ? (state.view?.id ?? 'new') : null
	if (state && initializedFor !== key) {
		setInitializedFor(key)
		setName(editing?.name ?? '')
		setLayout(editing?.layout === 'table' ? 'list' : (editing?.layout ?? 'list'))
		setShared(editing?.isShared ?? false)
		setError(null)
	}
	if (!state && initializedFor !== null) setInitializedFor(null)

	async function submit(ev: React.FormEvent) {
		ev.preventDefault()
		if (!name.trim() || saving) return
		setSaving(true)
		setError(null)
		try {
			if (editing) {
				const updated = await api.updateSavedView(editing.id, {
					name: name.trim(),
					layout,
					isShared: shared,
					version: editing.version
				})
				engine.collections.viewsManaged.upsertMany([updated])
				await engine.syncNow().catch(() => {})
				onSaved(updated)
			} else {
				const created = await engine.createSavedView({
					projectId,
					name: name.trim(),
					layout,
					isShared: shared,
					filters: {},
					displayOptions: {},
					sort: {}
				})
				onCreated(created)
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : t('error.title')
			setError(message)
			pushToast({ tone: 'danger', title: message })
		} finally {
			setSaving(false)
		}
	}

	return (
		<Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{editing ? t('projects.views.edit-title') : t('projects.views.new-title')}
					</DialogTitle>
					<DialogDescription>{t('projects.views.dialog-description')}</DialogDescription>
				</DialogHeader>
				<form onSubmit={(ev) => void submit(ev)} className="space-y-3">
					<div className="space-y-1">
						<label htmlFor="view-name" className="text-xs font-medium">
							{t('projects.views.name')}
						</label>
						<Input
							id="view-name"
							value={name}
							onChange={(ev) => setName(ev.target.value)}
							maxLength={100}
							required
						/>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.views.layout-label')}</span>
							<Select value={layout} onValueChange={(v) => setLayout(v as ViewLayout)}>
								<SelectTrigger aria-label={t('projects.views.layout-label')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{LAYOUTS.map((item) => (
										<SelectItem key={item} value={item}>
											{t(`projects.views.layout.${item}` as never)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.views.scope-label')}</span>
							<label htmlFor="view-editor-shared" className="flex h-9 items-center gap-2 text-sm">
								<Checkbox
									id="view-editor-shared"
									checked={shared}
									onCheckedChange={(checked) => setShared(checked === true)}
								/>
								<span>{t('projects.views.scope-team-option')}</span>
							</label>
						</div>
					</div>
					<p className="text-xs text-muted-foreground">
						{shared ? t('projects.views.scope-team-hint') : t('projects.views.scope-private-hint')}
					</p>
					{error ? (
						<p role="alert" className="text-xs text-destructive">
							{error}
						</p>
					) : null}
					<DialogFooter>
						<Button type="button" tone="outline" onClick={onClose}>
							{t('common.cancel')}
						</Button>
						<Button type="submit" disabled={!name.trim()} loading={saving}>
							{editing ? t('projects.views.save') : t('projects.views.create')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}
