import type { ProjectDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { ArchiveRestore, Globe, Image as ImageIcon, Lock, Star } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CoverPicker, getCoverPreset, getCoverStyle } from '@/components/ui/cover-picker'
import { EmptyState } from '@/components/ui/empty-state'
import { IconPicker } from '@/components/ui/icon-picker'
import { Skeleton } from '@/components/ui/skeleton'
import { switchActiveWorkspace } from '@/lib/active-workspace'
import { navigateToAppPath, navigateToProject, type ProjectSection, projectPath } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import {
	formatShortDateTime,
	memberDisplayName,
	ProjectAccessProvider,
	useProjectAccess,
	useWorkspaceMembers
} from './project-shared'

const SECTION_LABELS: Record<ProjectSection, string> = {
	overview: 'projects.nav.overview',
	tasks: 'projects.nav.tasks',
	views: 'projects.nav.views',
	cycles: 'projects.nav.cycles',
	modules: 'projects.nav.modules',
	pages: 'projects.nav.pages',
	milestones: 'projects.nav.milestones',
	updates: 'projects.nav.updates',
	intake: 'projects.nav.intake',
	analytics: 'projects.nav.analytics',
	templates: 'projects.nav.templates',
	releases: 'projects.nav.releases',
	capacity: 'projects.nav.capacity',
	reports: 'projects.nav.reports',
	settings: 'projects.nav.settings'
}

export interface ProjectShellProps {
	readonly projectKey: string
	readonly workspaceHint: string | null
	readonly activeSection: ProjectSection
	readonly children: ReactNode
}

export function ProjectShell({ projectKey, workspaceHint, activeSection, children }: ProjectShellProps) {
	const { api, workspaceId, workspaces, currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const projects = useCollectionItems(engine.collections.projects)
	const favorites = useCollectionItems(engine.collections.projectFavorites)
	const setActiveProjectId = useUiStore((s) => s.setActiveProjectId)
	const pushToast = useUiStore((s) => s.pushToast)
	const { members } = useWorkspaceMembers(api)

	const upperKey = projectKey.toUpperCase()
	const currentWorkspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null
	const workspaceMatches =
		workspaceHint !== null && (workspaceHint === currentWorkspaceSlug || workspaceHint === workspaceId)
	const workspaceMismatch = workspaceHint !== null && currentWorkspaceSlug !== null && !workspaceMatches
	const mismatchTarget = workspaceMismatch
		? (workspaces.find((w) => w.slug === workspaceHint || w.id === workspaceHint) ?? null)
		: null

	const activeProject = projects.find((p) => p.key === upperKey && p.archivedAt === null) ?? null
	const [archivedProject, setArchivedProject] = useState<ProjectDto | null>(null)
	const [checkingArchived, setCheckingArchived] = useState(false)
	const [archivedChecked, setArchivedChecked] = useState(false)
	const [restoring, setRestoring] = useState(false)

	// Archived projects are excluded from the active snapshot: resolve them via
	// the archive index so deep links show an honest read-only screen.
	const lookupArchived = useCallback(async () => {
		if (activeProject || workspaceMismatch) return
		setCheckingArchived(true)
		try {
			const archived = await api.listArchivedProjects()
			setArchivedProject(archived.find((p) => p.key === upperKey) ?? null)
		} catch {
			setArchivedProject(null)
		} finally {
			setCheckingArchived(false)
			setArchivedChecked(true)
		}
	}, [activeProject, api, upperKey, workspaceMismatch])

	useEffect(() => {
		void lookupArchived()
	}, [lookupArchived])

	const accessState = useProjectAccess(api, activeProject?.id ?? archivedProject?.id ?? null)
	const access = accessState.access

	useEffect(() => {
		if (activeProject) setActiveProjectId(activeProject.id)
	}, [activeProject, setActiveProjectId])

	const favorite = isFavoriteProject(activeProject?.id, favorites, currentUserId)

	if (workspaceMismatch) {
		return (
			<div className="p-6">
				<EmptyState
					title={t('projects.link.wrong-workspace-title')}
					hint={
						mismatchTarget
							? t('projects.link.wrong-workspace-hint', { workspace: mismatchTarget.name })
							: t('projects.link.wrong-workspace-not-member')
					}
					action={
						<div className="flex gap-2">
							{mismatchTarget ? (
								<Button type="button" size="sm" onClick={() => switchActiveWorkspace(mismatchTarget.id)}>
									{t('projects.link.switch-workspace', { workspace: mismatchTarget.name })}
								</Button>
							) : null}
							<Button type="button" size="sm" tone="outline" onClick={() => navigateToAppPath('/projects')}>
								{t('projects.directory.all-projects')}
							</Button>
						</div>
					}
				/>
			</div>
		)
	}

	if (!activeProject) {
		if (checkingArchived || !archivedChecked) {
			return (
				<div className="space-y-3 p-6">
					<Skeleton className="h-8 w-64" />
					<Skeleton className="h-40 w-full" />
				</div>
			)
		}
		if (archivedProject) {
			async function restoreArchived() {
				if (!archivedProject || restoring) return
				setRestoring(true)
				try {
					await api.patchProject(archivedProject.id, {
						archived: false,
						version: archivedProject.version
					})
					await engine.syncNow().catch(() => {})
					pushToast({
						tone: 'success',
						title: t('projects.archive.restored', { name: archivedProject.name })
					})
				} catch (err) {
					pushToast({
						tone: 'danger',
						title: t('projects.archive.restore-failed'),
						description: err instanceof Error ? err.message : undefined
					})
				} finally {
					setRestoring(false)
				}
			}
			return (
				<div className="p-6">
					<div className="mx-auto max-w-xl space-y-4 rounded-xl border border-border bg-card p-6">
						<div className="flex items-center gap-3">
							<div className="flex size-10 items-center justify-center rounded-lg bg-accent text-lg">
								{archivedProject.icon ? (
									<span aria-hidden>{archivedProject.icon}</span>
								) : (
									<span aria-hidden>📦</span>
								)}
							</div>
							<div className="min-w-0">
								<h1 className="truncate text-lg font-semibold">{archivedProject.name}</h1>
								<p className="font-mono text-xs text-muted-foreground">{archivedProject.key}</p>
							</div>
						</div>
						<Badge tone="warning">{t('projects.archive.read-only-badge')}</Badge>
						<p className="text-sm text-muted-foreground">
							{archivedProject.archivedAt
								? t('projects.archive.read-only-hint', {
										date: formatShortDateTime(archivedProject.archivedAt)
									})
								: t('projects.archive.read-only-hint-generic')}
						</p>
						<p className="text-xs text-muted-foreground">{t('projects.archive.distinct-from-trash')}</p>
						<div className="flex flex-wrap gap-2">
							{access?.canManage ? (
								<Button
									type="button"
									size="sm"
									className="gap-1.5"
									loading={restoring}
									onClick={() => void restoreArchived()}
								>
									<ArchiveRestore className="size-3.5" aria-hidden />
									{t('projects.archive.restore')}
								</Button>
							) : null}
							<Button
								type="button"
								size="sm"
								tone="outline"
								onClick={() => navigateToAppPath('/projects/archived')}
							>
								{t('projects.archive.title')}
							</Button>
							<Button type="button" size="sm" tone="ghost" onClick={() => navigateToAppPath('/projects')}>
								{t('projects.directory.all-projects')}
							</Button>
						</div>
					</div>
				</div>
			)
		}
		return (
			<div className="p-6">
				<EmptyState
					title={t('projects.not-found.title', { key: upperKey })}
					hint={t('projects.not-found.hint')}
					action={
						<Button type="button" size="sm" tone="outline" onClick={() => navigateToAppPath('/projects')}>
							{t('projects.directory.all-projects')}
						</Button>
					}
				/>
			</div>
		)
	}

	const project = activeProject
	const features = project.features
	const canManage = access?.canManage === true
	const canEditMeta = access?.canWrite === true || canManage
	const workspaceSlug = currentWorkspaceSlug
	const activeCoverPreset = getCoverPreset(project.cover)
	const activeCoverStyle = activeCoverPreset ? getCoverStyle(activeCoverPreset.id) : undefined

	const tabs: ProjectSection[] = ['overview', 'tasks']
	if (features.views) tabs.push('views')
	if (features.modules) tabs.push('modules')
	if (features.pages) tabs.push('pages')
	if (features.cycles) tabs.push('cycles')
	if (features.milestones) tabs.push('milestones')
	if (features.updates) tabs.push('updates')
	if (features.intake) tabs.push('intake')
	tabs.push('analytics')
	tabs.push('templates', 'releases', 'capacity', 'reports')
	if (canManage) tabs.push('settings')

	const leadName = memberDisplayName(members, project.leadUserId, t('projects.member-unavailable'))

	async function toggleFavorite() {
		if (!project) return
		try {
			await api.setProjectFavorite(project.id, !favorite)
			await engine.syncNow().catch(() => {})
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.favorite.failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	async function updateProjectMeta(patch: { icon?: string | null; cover?: string | null }) {
		if (!project) return
		try {
			await api.patchProject(project.id, { ...patch, version: project.version })
			await engine.syncNow().catch(() => {})
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('error.title'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	return (
		<div className="flex h-full min-h-0 flex-col">
			<header className="border-b border-border">
				<div
					className="group/project-header relative flex flex-wrap items-start gap-4 overflow-hidden px-6 pt-5 pb-3"
					style={activeCoverStyle}
					data-cover={project.cover ?? undefined}
				>
					{activeCoverStyle ? (
						<div
							aria-hidden
							className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background/10 via-background/45 to-background/90"
						/>
					) : null}
					<div className="relative z-10">
						{canEditMeta ? (
							<IconPicker
								icon={project.icon}
								labels={{
									label: t('projects.icon-picker.label'),
									remove: t('projects.icon-picker.remove'),
									customPlaceholder: t('projects.icon-picker.custom-placeholder'),
									save: t('common.save')
								}}
								onSelect={(nextIcon) => void updateProjectMeta({ icon: nextIcon })}
								trigger={
									<button
										type="button"
										aria-label={t('projects.icon-picker.change')}
										className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-background/95 text-xl shadow-(--shadow-1) transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
									>
										<span aria-hidden>{project.icon || '📁'}</span>
									</button>
								}
							/>
						) : (
							<div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-background/95 text-xl shadow-(--shadow-1)">
								{project.icon ? <span aria-hidden>{project.icon}</span> : <span aria-hidden>📁</span>}
							</div>
						)}
					</div>
					<div className="relative z-10 min-w-0 flex-1">
						<div className="flex flex-wrap items-center gap-2">
							<h1 className="truncate text-xl font-semibold text-foreground">{project.name}</h1>
							<span className="font-mono text-xs text-muted-foreground">{project.key}</span>
							<Badge tone="outline" className="gap-1 bg-background/70 backdrop-blur-xs">
								{project.visibility === 'private' ? (
									<Lock className="size-3" aria-hidden />
								) : (
									<Globe className="size-3" aria-hidden />
								)}
								{project.visibility === 'private'
									? t('tasks.project.visibility-private')
									: t('tasks.project.visibility-workspace')}
							</Badge>
						</div>
						{project.goal ? (
							<p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{project.goal}</p>
						) : null}
						<p className="mt-1 text-xs text-muted-foreground">
							{t('projects.fields.lead-value', { name: leadName })}
						</p>
					</div>
					<div className="relative z-10 flex items-center gap-1.5">
						{canEditMeta ? (
							<CoverPicker
								value={activeCoverPreset?.id ?? null}
								align="end"
								labels={{
									label: t('projects.fields.cover'),
									remove: t('docs.cover.remove'),
									none: t('projects.fields.cover-none')
								}}
								onSelect={(nextCover) => void updateProjectMeta({ cover: nextCover })}
								trigger={
									<Button
										type="button"
										size="sm"
										tone="outline"
										aria-label={activeCoverPreset ? t('docs.cover.change') : t('docs.cover.add')}
										className="h-8 gap-1.5 border-border bg-background/90 px-2.5 text-xs backdrop-blur-xs hover:bg-accent"
									>
										<ImageIcon className="size-3.5" aria-hidden />
										<span className="hidden sm:inline">
											{activeCoverPreset ? t('docs.cover.change') : t('docs.cover.add')}
										</span>
									</Button>
								}
							/>
						) : null}
						<button
							type="button"
							aria-label={favorite ? t('projects.favorite.remove') : t('projects.favorite.add')}
							aria-pressed={favorite}
							onClick={() => void toggleFavorite()}
							className="flex size-8 items-center justify-center rounded-md border border-border bg-background/90 text-muted-foreground outline-none backdrop-blur-xs transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
						>
							<Star className={favorite ? 'size-4 fill-warning text-warning' : 'size-4'} aria-hidden />
						</button>
					</div>
				</div>
				<nav aria-label={t('projects.nav.label')} className="flex flex-wrap gap-1 px-4">
					{tabs.map((section) => {
						const active = activeSection === section
						return (
							<button
								key={section}
								type="button"
								aria-current={active ? 'page' : undefined}
								onClick={() => navigateToProject(project.key, section, { workspaceSlug })}
								className={`relative rounded-t-md px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
									active
										? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
										: 'text-muted-foreground hover:text-foreground'
								}`}
							>
								{t(SECTION_LABELS[section] as never)}
							</button>
						)
					})}
				</nav>
			</header>
			<div className="min-h-0 flex-1 overflow-y-auto">
				{activeSection === 'settings' && !canManage ? (
					<div className="p-6">
						<EmptyState
							title={t('projects.settings.denied-title')}
							hint={t('projects.settings.denied-hint')}
						/>
					</div>
				) : activeSection === 'cycles' && !features.cycles ? (
					<div className="p-6">
						<EmptyState
							title={t('projects.feature-disabled.title')}
							hint={t('projects.feature-disabled.hint')}
						/>
					</div>
				) : activeSection === 'pages' && !features.pages ? (
					<div className="p-6">
						<EmptyState
							title={t('projects.feature-disabled.title')}
							hint={t('projects.feature-disabled.hint')}
						/>
					</div>
				) : activeSection === 'intake' && !features.intake ? (
					<div className="p-6">
						<EmptyState
							title={t('projects.feature-disabled.title')}
							hint={t('projects.feature-disabled.hint')}
						/>
					</div>
				) : activeSection === 'modules' && !features.modules ? (
					<div className="p-6">
						<EmptyState
							title={t('projects.feature-disabled.title')}
							hint={t('projects.feature-disabled.hint')}
						/>
					</div>
				) : (
					<ProjectAccessProvider
						value={
							access ?? {
								projectId: project.id,
								canRead: false,
								canWrite: false,
								canManage: false,
								via: 'none',
								acl: null
							}
						}
					>
						{children}
					</ProjectAccessProvider>
				)}
			</div>
			<span className="sr-only" data-project-path={projectPath(project.key)}>
				{project.key}
			</span>
		</div>
	)
}

function isFavoriteProject(
	projectId: string | undefined,
	favorites: readonly { readonly projectId: string; readonly userId: string }[],
	currentUserId: string
): boolean {
	return (
		projectId !== undefined && favorites.some((f) => f.projectId === projectId && f.userId === currentUserId)
	)
}
