import type { CreateProjectBody, ProjectDto } from '@huriro/contracts'
import { generateNKeysBetween } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { generateUuidV7, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Archive, FolderKanban, Globe, Grid2x2, List, Lock, Plus, Search, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { getCoverStyle } from '@/components/ui/cover-presets'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { navigateToAppPath, navigateToProject } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { CreateProjectDialog } from '../components/create-project-dialog'
import { memberDisplayName, useWorkspaceMembers } from './project-shared'

const DEFAULT_PREVIEW_STATUS_TEMPLATES = [
	{ name: 'Backlog', category: 'backlog', color: 'neutral', isDefault: false },
	{ name: 'Todo', category: 'unstarted', color: 'info', isDefault: true },
	{ name: 'In Progress', category: 'started', color: 'warning', isDefault: false },
	{ name: 'Done', category: 'completed', color: 'success', isDefault: false },
	{ name: 'Canceled', category: 'cancelled', color: 'danger', isDefault: false }
] as const

function comparePos(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0
}

export function ProjectDirectoryPage() {
	const { api, isPreview, workspaceId, workspaces, currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const projects = useCollectionItems(engine.collections.projects)
	const projectFavorites = useCollectionItems(engine.collections.projectFavorites)
	const pushToast = useUiStore((s) => s.pushToast)
	const setActiveProjectId = useUiStore((s) => s.setActiveProjectId)
	const { members } = useWorkspaceMembers(api)

	const [query, setQuery] = useState('')
	const [viewMode, setViewMode] = useState<'list' | 'grid'>('list')
	const workspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null

	const favoriteIds = useMemo(
		() => new Set(projectFavorites.filter((f) => f.userId === currentUserId).map((f) => f.projectId)),
		[currentUserId, projectFavorites]
	)

	const activeProjects = useMemo(() => projects.filter((p) => p.archivedAt === null), [projects])
	const filtered = useMemo(() => {
		const needle = query.trim().toLowerCase()
		return activeProjects
			.filter((p) => {
				if (!needle) return true
				return (
					p.name.toLowerCase().includes(needle) ||
					p.key.toLowerCase().includes(needle) ||
					p.description.toLowerCase().includes(needle) ||
					p.goal.toLowerCase().includes(needle)
				)
			})
			.sort((a, b) => {
				const af = favoriteIds.has(a.id) ? 0 : 1
				const bf = favoriteIds.has(b.id) ? 0 : 1
				if (af !== bf) return af - bf
				return comparePos(a.position, b.position)
			})
	}, [activeProjects, favoriteIds, query])

	async function toggleFavorite(project: ProjectDto) {
		const isFav = favoriteIds.has(project.id)
		try {
			await api.setProjectFavorite(project.id, !isFav)
			await engine.syncNow()
			if (isPreview) {
				// Preview bridge mutates the replica directly.
				void engine.persistReplica()
			}
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.favorite.failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	async function handleCreate(input: Omit<CreateProjectBody, 'id' | 'position'>) {
		const created = await engine.createProject(input)
		if (isPreview && !engine.collections.projectStatuses.toArray.some((s) => s.projectId === created.id)) {
			const keys = generateNKeysBetween(null, null, DEFAULT_PREVIEW_STATUS_TEMPLATES.length)
			engine.collections.statusesManaged.upsertMany(
				DEFAULT_PREVIEW_STATUS_TEMPLATES.map((tpl, idx) => ({
					id: generateUuidV7(),
					workspaceId: created.workspaceId,
					projectId: created.id,
					name: tpl.name,
					category: tpl.category,
					color: tpl.color,
					position: keys[idx] ?? String(idx),
					isDefault: tpl.isDefault,
					createdAt: created.createdAt,
					updatedAt: created.updatedAt,
					version: 1
				}))
			)
		}
		await engine.syncNow().catch(() => {})
		pushToast({ title: t('projects.directory.created', { name: created.name }), tone: 'success' })
		navigateToProject(created.key, 'overview', { workspaceSlug })
	}

	return (
		<div className="flex h-full min-h-0 flex-col">
			<header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
				<div className="min-w-0">
					<h1 className="text-lg font-semibold text-foreground">{t('projects.directory.title')}</h1>
					<p className="text-xs text-muted-foreground">{t('projects.directory.subtitle')}</p>
				</div>
				<div className="flex items-center gap-2">
					<Button
						type="button"
						tone="outline"
						size="sm"
						className="gap-1.5"
						onClick={() => navigateToAppPath('/projects/archived')}
					>
						<Archive className="size-3.5" aria-hidden />
						{t('projects.directory.archived')}
					</Button>
					<Button
						type="button"
						size="sm"
						className="gap-1.5"
						onClick={() => useUiStore.getState().setCreateProjectOpen(true)}
					>
						<Plus className="size-3.5" aria-hidden />
						{t('tasks.new-project')}
					</Button>
				</div>
			</header>

			<div className="flex flex-wrap items-center gap-2 border-b border-border px-6 py-3">
				<div className="relative min-w-48 flex-1">
					<Search
						className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
						aria-hidden
					/>
					<Input
						value={query}
						onChange={(ev) => setQuery(ev.target.value)}
						placeholder={t('projects.directory.search-placeholder')}
						aria-label={t('projects.directory.search-label')}
						className="h-8 ps-8 text-xs"
					/>
				</div>
				<fieldset className="flex items-center gap-1 border-0 p-0">
					<legend className="sr-only">{t('projects.directory.view-mode')}</legend>
					<Button
						type="button"
						size="sm"
						tone={viewMode === 'list' ? 'default' : 'outline'}
						aria-pressed={viewMode === 'list'}
						className="h-8 gap-1 px-2 text-xs"
						onClick={() => setViewMode('list')}
					>
						<List className="size-3.5" aria-hidden />
						{t('projects.directory.list-view')}
					</Button>
					<Button
						type="button"
						size="sm"
						tone={viewMode === 'grid' ? 'default' : 'outline'}
						aria-pressed={viewMode === 'grid'}
						className="h-8 gap-1 px-2 text-xs"
						onClick={() => setViewMode('grid')}
					>
						<Grid2x2 className="size-3.5" aria-hidden />
						{t('projects.directory.grid-view')}
					</Button>
				</fieldset>
			</div>

			<div className="min-h-0 flex-1 overflow-y-auto p-6">
				{activeProjects.length === 0 ? (
					<EmptyState
						title={t('projects.directory.empty-title')}
						hint={t('projects.directory.empty-hint')}
						action={
							<Button
								type="button"
								size="sm"
								tone="outline"
								className="gap-1.5"
								onClick={() => useUiStore.getState().setCreateProjectOpen(true)}
							>
								<Plus className="size-3.5" aria-hidden />
								{t('tasks.new-project')}
							</Button>
						}
					/>
				) : filtered.length === 0 ? (
					<EmptyState
						title={t('projects.directory.no-matches')}
						hint={t('projects.directory.no-matches-hint', { query: query.trim() })}
					/>
				) : viewMode === 'grid' ? (
					<ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
						{filtered.map((project) => (
							<li key={project.id}>
								<ProjectCard
									project={project}
									favorite={favoriteIds.has(project.id)}
									leadName={memberDisplayName(members, project.leadUserId, t('projects.member-unavailable'))}
									onOpen={() => {
										setActiveProjectId(project.id)
										navigateToProject(project.key, 'overview', { workspaceSlug })
									}}
									onToggleFavorite={() => void toggleFavorite(project)}
								/>
							</li>
						))}
					</ul>
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{filtered.map((project) => (
							<li key={project.id}>
								<ProjectRow
									project={project}
									favorite={favoriteIds.has(project.id)}
									leadName={memberDisplayName(members, project.leadUserId, t('projects.member-unavailable'))}
									onOpen={() => {
										setActiveProjectId(project.id)
										navigateToProject(project.key, 'overview', { workspaceSlug })
									}}
									onToggleFavorite={() => void toggleFavorite(project)}
								/>
							</li>
						))}
					</ul>
				)}
			</div>

			<CreateProjectDialog onSubmit={handleCreate} members={members} />
		</div>
	)
}

interface ProjectItemProps {
	readonly project: ProjectDto
	readonly favorite: boolean
	readonly leadName: string
	readonly onOpen: () => void
	readonly onToggleFavorite: () => void
}

function ProjectBadges({ project }: { readonly project: ProjectDto }) {
	return (
		<>
			<span className="font-mono text-xs text-muted-foreground">{project.key}</span>
			<Badge tone="outline" className="gap-1">
				{project.visibility === 'private' ? (
					<Lock className="size-3" aria-hidden />
				) : (
					<Globe className="size-3" aria-hidden />
				)}
				{project.visibility === 'private'
					? t('tasks.project.visibility-private')
					: t('tasks.project.visibility-workspace')}
			</Badge>
		</>
	)
}

function FavoriteButton({
	favorite,
	onToggle
}: {
	readonly favorite: boolean
	readonly onToggle: () => void
}) {
	return (
		<button
			type="button"
			aria-label={favorite ? t('projects.favorite.remove') : t('projects.favorite.add')}
			aria-pressed={favorite}
			onClick={(ev) => {
				ev.stopPropagation()
				onToggle()
			}}
			className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
		>
			<Star className={favorite ? 'size-4 fill-warning text-warning' : 'size-4'} aria-hidden />
		</button>
	)
}

function ProjectRow({ project, favorite, leadName, onOpen, onToggleFavorite }: ProjectItemProps) {
	const coverStyle = getCoverStyle(project.cover)
	return (
		<div className="relative flex items-center gap-3 overflow-hidden px-3 py-2.5">
			{coverStyle ? <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={coverStyle} /> : null}
			<div
				className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/50 bg-accent text-base"
				style={coverStyle}
			>
				{project.icon ? (
					<span aria-hidden className="drop-shadow-xs">
						{project.icon}
					</span>
				) : (
					<FolderKanban className="size-4 text-muted-foreground" aria-hidden />
				)}
			</div>
			<button
				type="button"
				onClick={onOpen}
				className="min-w-0 flex-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span className="flex items-center gap-2">
					<span className="truncate text-sm font-medium text-foreground">{project.name}</span>
					<ProjectBadges project={project} />
				</span>
				<span className="block truncate text-xs text-muted-foreground">
					{project.description || project.goal || t('projects.directory.no-description')}
				</span>
				<span className="mt-0.5 block text-[11px] text-muted-foreground">
					{t('projects.fields.lead-value', { name: leadName })}
				</span>
			</button>
			<FavoriteButton favorite={favorite} onToggle={onToggleFavorite} />
		</div>
	)
}

function ProjectCard({ project, favorite, leadName, onOpen, onToggleFavorite }: ProjectItemProps) {
	const coverStyle = getCoverStyle(project.cover)
	return (
		<article className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card">
			{coverStyle ? (
				<div className="h-14 w-full shrink-0 border-b border-border/50" style={coverStyle} aria-hidden />
			) : null}
			<div className="flex flex-1 flex-col p-3">
				<div className="flex items-start gap-2">
					<div
						className={`flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card text-base shadow-(--shadow-1) ${
							coverStyle ? '-mt-7' : 'bg-accent'
						}`}
					>
						{project.icon ? (
							<span aria-hidden>{project.icon}</span>
						) : (
							<FolderKanban className="size-4 text-muted-foreground" aria-hidden />
						)}
					</div>
					<div className="min-w-0 flex-1">
						<button
							type="button"
							onClick={onOpen}
							className="block w-full rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							<span className="block truncate text-sm font-medium text-foreground">{project.name}</span>
							<span className="mt-0.5 flex items-center gap-2">
								<ProjectBadges project={project} />
							</span>
						</button>
					</div>
					<FavoriteButton favorite={favorite} onToggle={onToggleFavorite} />
				</div>
				<p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
					{project.description || project.goal || t('projects.directory.no-description')}
				</p>
				<p className="mt-auto pt-3 text-[11px] text-muted-foreground">
					{t('projects.fields.lead-value', { name: leadName })}
				</p>
			</div>
		</article>
	)
}
