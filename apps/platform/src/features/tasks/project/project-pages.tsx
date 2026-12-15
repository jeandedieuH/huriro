import type { ProjectDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { FileText, Link2, Pin, PinOff, Plus, Search, Unlink } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import { TaskSavedViewEmbed } from '@/features/docs/components/task-saved-view'
import { navigateToAppPath, navigateToProject } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { useProjectCanWrite } from './project-shared'

export interface ProjectPagesPageProps {
	readonly project: ProjectDto
}

export function ProjectPagesPage({ project }: ProjectPagesPageProps) {
	const { api, workspaceId, workspaces } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const docPages = useCollectionItems(engine.collections.docPages)
	const links = useCollectionItems(engine.collections.projectPageLinks)
	const savedViews = useCollectionItems(engine.collections.savedViews)
	const workspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null
	const canWrite = useProjectCanWrite()

	const [search, setSearch] = useState('')
	const [linkingId, setLinkingId] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [pendingUnlink, setPendingUnlink] = useState<string | null>(null)
	const [embedViewId, setEmbedViewId] = useState<string>('')

	const linkByPageId = useMemo(() => {
		const map = new Map<string, (typeof links)[number]>()
		for (const link of links) {
			if (link.projectId === project.id) map.set(link.pageId, link)
		}
		return map
	}, [links, project.id])

	const docById = useMemo(() => new Map(docPages.map((doc) => [doc.id, doc])), [docPages])

	// Linked pages remain visible only while the reader can still read the doc:
	// the replica drops the doc row on revoke, which hides the association here.
	const linkedPages = useMemo(() => {
		const out: {
			readonly pageId: string
			readonly title: string
			readonly slug: string
			readonly icon: string | null
			readonly pinned: boolean
			readonly position: string
		}[] = []
		for (const link of linkByPageId.values()) {
			const doc = docById.get(link.pageId)
			if (!doc || doc.archivedAt !== null) continue
			out.push({
				pageId: link.pageId,
				title: doc.title,
				slug: doc.slug,
				icon: doc.icon,
				pinned: link.pinned,
				position: link.position
			})
		}
		return out.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.position.localeCompare(b.position))
	}, [docById, linkByPageId])

	const linkableDocs = useMemo(() => {
		const needle = search.trim().toLowerCase()
		return docPages
			.filter((doc) => {
				if (doc.archivedAt !== null || doc.isTemplate === true) return false
				if (doc.pageKind === 'whiteboard') return false
				if (linkByPageId.has(doc.id)) return false
				if (!needle) return true
				return doc.title.toLowerCase().includes(needle) || doc.slug.toLowerCase().includes(needle)
			})
			.slice(0, 20)
	}, [docPages, linkByPageId, search])

	const projectViews = useMemo(
		() => savedViews.filter((view) => view.projectId === project.id),
		[savedViews, project.id]
	)
	const embedView = projectViews.find((view) => view.id === embedViewId) ?? projectViews[0] ?? null

	async function linkPage(pageId: string, title?: string) {
		if (linkingId) return
		setLinkingId(pageId)
		setError(null)
		try {
			await api.linkProjectPage(project.id, pageId)
			await engine.syncNow().catch(() => {})
			pushToast({
				tone: 'success',
				title: t('projects.pages.linked-toast', { title: title ?? 'Document' })
			})
		} catch (err) {
			const message = err instanceof Error ? err.message : t('error.title')
			setError(t('projects.pages.link-error', { message }))
			pushToast({ tone: 'danger', title: message })
		} finally {
			setLinkingId(null)
		}
	}

	async function createPage() {
		if (linkingId) return
		setLinkingId('new')
		setError(null)
		try {
			const created = await engine.createDocPage({
				title: t('projects.pages.new-title', { key: project.key }),
				parentId: null
			})
			await engine.syncNow().catch(() => {})
			await api.linkProjectPage(project.id, created.id)
			await engine.syncNow().catch(() => {})
			pushToast({ tone: 'success', title: t('projects.pages.created-toast') })
		} catch (err) {
			const message = err instanceof Error ? err.message : t('error.title')
			setError(message)
			pushToast({ tone: 'danger', title: message })
		} finally {
			setLinkingId(null)
		}
	}

	async function togglePin(pageId: string, nextPinned: boolean) {
		try {
			await api.updateProjectPageLink(project.id, pageId, { pinned: nextPinned })
			await engine.syncNow().catch(() => {})
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.pages.action-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	async function confirmUnlink() {
		const pageId = pendingUnlink
		if (!pageId) return
		try {
			await api.unlinkProjectPage(project.id, pageId)
			await engine.syncNow().catch(() => {})
			setPendingUnlink(null)
			pushToast({ tone: 'success', title: t('projects.pages.unlinked-toast') })
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.pages.action-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	return (
		<div className="space-y-6 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">{t('projects.pages.title')}</h2>
					<p className="text-xs text-muted-foreground">{t('projects.pages.subtitle')}</p>
				</div>
				{canWrite ? (
					<Button
						type="button"
						size="sm"
						className="gap-1.5"
						loading={linkingId === 'new'}
						onClick={() => void createPage()}
					>
						<Plus className="size-3.5" aria-hidden />
						{t('projects.pages.create-new')}
					</Button>
				) : null}
			</header>

			<p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
				{t('projects.pages.access-hint')}
			</p>

			{error ? (
				<p
					role="alert"
					className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
				>
					{error}
				</p>
			) : null}

			<section aria-label={t('projects.pages.linked-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">
					{t('projects.pages.linked-title')} ({linkedPages.length})
				</h3>
				{linkedPages.length === 0 ? (
					<EmptyState title={t('projects.pages.empty-title')} hint={t('projects.pages.empty-hint')} />
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{linkedPages.map((page) => (
							<li key={page.pageId} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
								<FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
								<div className="min-w-48 flex-1">
									<p className="truncate text-sm font-medium">
										{page.icon ? `${page.icon} ` : ''}
										{page.title}
									</p>
									<p className="font-mono text-xs text-muted-foreground">{page.slug}</p>
								</div>
								{page.pinned ? <Badge tone="secondary">{t('projects.pages.pinned')}</Badge> : null}
								<Button
									type="button"
									size="sm"
									tone="outline"
									className="h-7 px-2 text-xs"
									onClick={() =>
										navigateToAppPath(
											`/docs/${encodeURIComponent(page.slug)}?from=${encodeURIComponent(project.key)}`
										)
									}
								>
									{t('projects.pages.open')}
								</Button>
								{canWrite ? (
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-7 gap-1 px-2 text-xs"
										onClick={() => void togglePin(page.pageId, !page.pinned)}
									>
										{page.pinned ? (
											<PinOff className="size-3" aria-hidden />
										) : (
											<Pin className="size-3" aria-hidden />
										)}
										{page.pinned ? t('projects.pages.unpin') : t('projects.pages.pin')}
									</Button>
								) : null}
								{canWrite ? (
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-7 gap-1 px-2 text-xs text-destructive"
										onClick={() => setPendingUnlink(page.pageId)}
									>
										<Unlink className="size-3" aria-hidden />
										{t('projects.pages.unlink')}
									</Button>
								) : null}
							</li>
						))}
					</ul>
				)}
			</section>

			{canWrite ? (
				<section aria-label={t('projects.pages.link-existing-title')} className="space-y-2">
					<h3 className="text-sm font-semibold">{t('projects.pages.link-existing-title')}</h3>
					<div className="relative max-w-md">
						<Search
							className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
							aria-hidden
						/>
						<Input
							value={search}
							onChange={(ev) => setSearch(ev.target.value)}
							placeholder={t('projects.pages.search-placeholder')}
							aria-label={t('projects.pages.search-label')}
							className="h-8 ps-8 text-xs"
						/>
					</div>
					{linkableDocs.length === 0 ? (
						<p className="text-sm text-muted-foreground">{t('projects.pages.no-linkable')}</p>
					) : (
						<ul className="divide-y divide-border rounded-lg border border-border">
							{linkableDocs.map((doc) => (
								<li key={doc.id} className="flex items-center gap-2 px-3 py-2 text-sm">
									<FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
									<span className="min-w-0 flex-1 truncate">{doc.title}</span>
									<span className="hidden font-mono text-xs text-muted-foreground sm:inline">{doc.slug}</span>
									<Button
										type="button"
										size="sm"
										tone="outline"
										className="h-7 gap-1 px-2 text-xs"
										loading={linkingId === doc.id}
										onClick={() => void linkPage(doc.id, doc.title)}
									>
										<Link2 className="size-3" aria-hidden />
										{t('projects.pages.link')}
									</Button>
								</li>
							))}
						</ul>
					)}
				</section>
			) : null}

			<section aria-label={t('projects.pages.embed-title')} className="space-y-2">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h3 className="text-sm font-semibold">{t('projects.pages.embed-title')}</h3>
					<Button
						type="button"
						size="sm"
						tone="ghost"
						className="h-7 px-2 text-xs"
						onClick={() => navigateToProject(project.key, 'views', { workspaceSlug })}
					>
						{t('projects.pages.manage-views')}
					</Button>
				</div>
				<p className="text-xs text-muted-foreground">{t('projects.pages.embed-hint')}</p>
				{projectViews.length === 0 ? (
					<EmptyState
						title={t('projects.pages.embed-empty-title')}
						hint={t('projects.pages.embed-empty-hint')}
					/>
				) : (
					<>
						<Select value={embedView?.id ?? ''} onValueChange={(value) => setEmbedViewId(value)}>
							<SelectTrigger aria-label={t('projects.pages.embed-select')} className="h-8 w-64 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{projectViews.map((view) => (
									<SelectItem key={view.id} value={view.id}>
										{view.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						{embedView ? <TaskSavedViewEmbed savedViewId={embedView.id} compact /> : null}
					</>
				)}
			</section>

			<Dialog open={pendingUnlink !== null} onOpenChange={(open) => !open && setPendingUnlink(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('projects.pages.unlink-title')}</DialogTitle>
						<DialogDescription>{t('projects.pages.unlink-hint')}</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setPendingUnlink(null)}>
							{t('common.cancel')}
						</Button>
						<Button type="button" tone="destructive" onClick={() => void confirmUnlink()}>
							{t('projects.pages.unlink')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}
