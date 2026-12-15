import type { ProjectDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { ArchiveRestore, Globe, Lock } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState } from '@/components/ui/error-state'
import { navigateToAppPath, navigateToProject } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { formatShortDateTime } from './project-shared'

export function ArchivedProjectsPage() {
	const { api, workspaceId, workspaces } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const [rows, setRows] = useState<readonly ProjectDto[]>([])
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [restoringId, setRestoringId] = useState<string | null>(null)
	const workspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null

	const load = useCallback(async () => {
		setLoading(true)
		setError(null)
		try {
			setRows(await api.listArchivedProjects())
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setLoading(false)
		}
	}, [api])

	useEffect(() => {
		void load()
	}, [load])

	// Another client archiving/restoring or a sync batch refreshes the index.
	useSyncInvalidation(
		(change) => change.entity === 'project',
		() => {
			void load()
		}
	)

	async function restore(project: ProjectDto) {
		if (restoringId) return
		setRestoringId(project.id)
		try {
			await api.patchProject(project.id, { archived: false, version: project.version })
			setRows((prev) => prev.filter((p) => p.id !== project.id))
			await engine.syncNow().catch(() => {})
			pushToast({ tone: 'success', title: t('projects.archive.restored', { name: project.name }) })
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.archive.restore-failed'),
				description: err instanceof Error ? err.message : undefined
			})
			void load()
		} finally {
			setRestoringId(null)
		}
	}

	return (
		<div className="flex h-full min-h-0 flex-col">
			<header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
				<div>
					<h1 className="text-lg font-semibold text-foreground">{t('projects.archive.title')}</h1>
					<p className="text-xs text-muted-foreground">{t('projects.archive.subtitle')}</p>
				</div>
				<Button type="button" tone="outline" size="sm" onClick={() => navigateToAppPath('/projects')}>
					{t('projects.directory.all-projects')}
				</Button>
			</header>

			<div className="min-h-0 flex-1 overflow-y-auto p-6">
				{loading ? (
					<p className="text-sm text-muted-foreground">{t('projects.archive.loading')}</p>
				) : error ? (
					<ErrorState
						title={t('projects.archive.load-error')}
						message={error}
						action={
							<Button type="button" size="sm" tone="outline" onClick={() => void load()}>
								{t('error.retry')}
							</Button>
						}
					/>
				) : rows.length === 0 ? (
					<EmptyState title={t('projects.archive.empty-title')} hint={t('projects.archive.empty-hint')} />
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{rows.map((project) => (
							<li key={project.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-2">
										<span className="truncate text-sm font-medium">{project.name}</span>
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
									</div>
									<p className="text-xs text-muted-foreground">
										{project.archivedAt
											? t('projects.archive.archived-at', {
													date: formatShortDateTime(project.archivedAt)
												})
											: t('projects.archive.unknown-date')}
									</p>
								</div>
								<Button
									type="button"
									size="sm"
									tone="outline"
									className="gap-1.5"
									onClick={() => navigateToProject(project.key, 'overview', { workspaceSlug })}
								>
									{t('projects.archive.open')}
								</Button>
								<Button
									type="button"
									size="sm"
									className="gap-1.5"
									loading={restoringId === project.id}
									onClick={() => void restore(project)}
								>
									<ArchiveRestore className="size-3.5" aria-hidden />
									{t('projects.archive.restore')}
								</Button>
							</li>
						))}
					</ul>
				)}
			</div>
		</div>
	)
}
