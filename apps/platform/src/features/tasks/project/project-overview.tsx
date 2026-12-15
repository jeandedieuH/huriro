import type { ProjectDto, ProjectOverviewDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useSyncInvalidation } from '@huriro/sync-client'
import { ArrowRight, CircleDot, FileText, Flag, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState } from '@/components/ui/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { navigateToAppPath, navigateToProject } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import {
	formatShortDate,
	formatShortDateTime,
	healthTone,
	memberDisplayName,
	useWorkspaceMembers
} from './project-shared'

export interface ProjectOverviewPageProps {
	readonly project: ProjectDto
}

type CountKey = 'open' | 'completed' | 'cancelled' | 'overdue' | 'blocked' | 'unestimated'

const COUNT_CARDS: readonly {
	readonly key: CountKey
	readonly label: string
	readonly filter: 'open' | 'completed' | 'cancelled' | 'overdue' | 'blocked' | 'unestimated'
}[] = [
	{ key: 'open', label: 'projects.overview.counts.open', filter: 'open' },
	{ key: 'completed', label: 'projects.overview.counts.completed', filter: 'completed' },
	{ key: 'cancelled', label: 'projects.overview.counts.cancelled', filter: 'cancelled' },
	{ key: 'overdue', label: 'projects.overview.counts.overdue', filter: 'overdue' },
	{ key: 'blocked', label: 'projects.overview.counts.blocked', filter: 'blocked' },
	{ key: 'unestimated', label: 'projects.overview.counts.unestimated', filter: 'unestimated' }
]

export function ProjectOverviewPage({ project }: ProjectOverviewPageProps) {
	const { api, workspaceId, workspaces } = useWorkspace()
	const setCreateTaskOpen = useUiStore((s) => s.setCreateTaskOpen)
	const { members } = useWorkspaceMembers(api)
	const workspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null
	const [overview, setOverview] = useState<ProjectOverviewDto | null>(null)
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)

	const load = useCallback(async () => {
		setError(null)
		try {
			setOverview(await api.getProjectOverview(project.id))
		} catch (err) {
			setError(err instanceof Error ? err.message : t('error.title'))
		} finally {
			setLoading(false)
		}
	}, [api, project.id])

	useEffect(() => {
		setLoading(true)
		void load()
	}, [load])

	useSyncInvalidation(
		(change) =>
			change.entity === 'task' ||
			change.entity === 'project' ||
			change.entity === 'project_update' ||
			change.entity === 'project_milestone' ||
			change.entity === 'project_page_link' ||
			change.entity === 'project_status',
		() => {
			void load()
		}
	)

	const openTask = (filter: CountKey) => {
		navigateToProject(project.key, 'tasks', {
			workspaceSlug,
			search: { filter }
		})
	}

	const startFirstTask = () => {
		navigateToProject(project.key, 'tasks', { workspaceSlug })
		setCreateTaskOpen(true)
	}

	if (loading && !overview) {
		return (
			<div className="space-y-3 p-6">
				<Skeleton className="h-5 w-48" />
				<Skeleton className="h-32 w-full" />
				<Skeleton className="h-24 w-full" />
			</div>
		)
	}

	if (error && !overview) {
		return (
			<div className="p-6">
				<ErrorState
					title={t('projects.overview.load-error')}
					message={error}
					action={
						<Button type="button" size="sm" tone="outline" onClick={() => void load()}>
							{t('error.retry')}
						</Button>
					}
				/>
			</div>
		)
	}

	if (!overview) return null

	const leadName = memberDisplayName(members, project.leadUserId, t('projects.member-unavailable'))
	const healthLabel = overview.health
		? t(`projects.health.${overview.health}` as never)
		: t('projects.health.none')

	if (overview.zeroScope) {
		return (
			<div className="space-y-4 p-6">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h2 className="text-sm font-semibold">{t('projects.overview.title')}</h2>
						<p className="text-xs text-muted-foreground">
							{t('projects.overview.as-of', { time: formatShortDateTime(overview.asOf) })}
						</p>
					</div>
				</div>
				<EmptyState
					title={t('projects.overview.zero-scope-title')}
					hint={t('projects.overview.zero-scope-hint')}
					action={
						<div className="flex flex-wrap justify-center gap-2">
							<Button type="button" size="sm" onClick={startFirstTask}>
								{t('projects.overview.zero-scope-action')}
							</Button>
							{project.features.pages ? (
								<Button
									type="button"
									size="sm"
									tone="outline"
									onClick={() => navigateToProject(project.key, 'pages', { workspaceSlug })}
								>
									{t('projects.overview.link-brief')}
								</Button>
							) : null}
						</div>
					}
				/>
				<OverviewDetails project={project} overview={overview} leadName={leadName} />
			</div>
		)
	}

	const totalEstimate = overview.progress.totalEstimate
	const estimatePercent = overview.progress.estimatePercent

	return (
		<div className="space-y-5 p-6">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0">
					<h2 className="text-sm font-semibold">{t('projects.overview.title')}</h2>
					<p className="text-xs text-muted-foreground">
						{t('projects.overview.as-of', { time: formatShortDateTime(overview.asOf) })}
					</p>
				</div>
				<div className="flex items-center gap-2">
					{overview.health ? (
						<Badge tone={healthTone(overview.health)}>
							{t('projects.overview.health-label', { health: healthLabel })}
						</Badge>
					) : (
						<Badge tone="outline">{t('projects.overview.no-health')}</Badge>
					)}
					{project.features.updates ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={() => navigateToProject(project.key, 'updates', { workspaceSlug })}
						>
							{t('projects.overview.post-update')}
						</Button>
					) : null}
				</div>
			</div>

			<section
				aria-label={t('projects.overview.goal-label')}
				className="rounded-xl border border-border bg-card p-4"
			>
				<h3 className="text-xs font-medium text-muted-foreground">{t('projects.overview.goal-label')}</h3>
				<p className="mt-1 text-sm text-foreground">
					{project.goal || project.description || t('projects.overview.no-goal')}
				</p>
			</section>

			<section
				aria-label={t('projects.overview.progress-title')}
				className="rounded-xl border border-border bg-card p-4"
			>
				<h3 className="text-sm font-semibold">{t('projects.overview.progress-title')}</h3>
				<div className="mt-3 space-y-3">
					<div>
						<div className="flex items-center justify-between text-xs">
							<span className="text-muted-foreground">{t('projects.overview.progress-tasks')}</span>
							<span className="font-medium tnum">
								{overview.progress.percentCompleted === null
									? t('projects.overview.no-percentage')
									: `${overview.progress.percentCompleted}%`}
							</span>
						</div>
						<div
							className="mt-1 h-2 overflow-hidden rounded-full bg-accent"
							role="progressbar"
							aria-label={t('projects.overview.progress-tasks')}
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={overview.progress.percentCompleted ?? 0}
						>
							<div
								className="h-full rounded-full bg-primary"
								style={{ width: `${overview.progress.percentCompleted ?? 0}%` }}
							/>
						</div>
						<p className="mt-1 text-xs text-muted-foreground">
							{t('projects.overview.progress-tasks-detail', {
								completed: overview.counts.completed,
								denominator: overview.progress.denominator,
								cancelled: overview.counts.cancelled
							})}
						</p>
					</div>
					<div>
						<div className="flex items-center justify-between text-xs">
							<span className="text-muted-foreground">{t('projects.overview.progress-estimates')}</span>
							<span className="font-medium tnum">
								{overview.progress.hasEstimate && estimatePercent !== null
									? `${overview.progress.completedEstimate} / ${totalEstimate} (${estimatePercent}%)`
									: t('projects.overview.no-estimates')}
							</span>
						</div>
						{overview.counts.unestimated > 0 ? (
							<p className="mt-1 text-xs text-muted-foreground">
								{t('projects.overview.unestimated-note', { count: overview.counts.unestimated })}
							</p>
						) : null}
					</div>
				</div>
			</section>

			<section aria-label={t('projects.overview.counts-title')}>
				<h3 className="mb-2 text-sm font-semibold">{t('projects.overview.counts-title')}</h3>
				<ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
					{COUNT_CARDS.map((card) => (
						<li key={card.key}>
							<button
								type="button"
								onClick={() => openTask(card.key)}
								className="flex w-full flex-col rounded-lg border border-border bg-card px-3 py-2 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
							>
								<span className="text-xs text-muted-foreground">{t(card.label as never)}</span>
								<span className="mt-0.5 flex items-center gap-1 text-lg font-semibold tnum">
									{overview.counts[card.key]}
									<ArrowRight className="size-3 text-muted-foreground" aria-hidden />
								</span>
							</button>
						</li>
					))}
				</ul>
			</section>

			<OverviewDetails project={project} overview={overview} leadName={leadName} />
		</div>
	)
}

function OverviewDetails({
	project,
	overview,
	leadName
}: {
	readonly project: ProjectDto
	readonly overview: ProjectOverviewDto
	readonly leadName: string
}) {
	const workspaceSlug = useSlug()
	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<section
				aria-label={t('projects.overview.people-title')}
				className="rounded-xl border border-border bg-card p-4"
			>
				<h3 className="text-sm font-semibold">{t('projects.overview.people-title')}</h3>
				<dl className="mt-2 space-y-1 text-sm">
					<div className="flex items-center justify-between gap-2">
						<dt className="text-muted-foreground">{t('projects.fields.lead')}</dt>
						<dd>{leadName}</dd>
					</div>
					<div className="flex items-center justify-between gap-2">
						<dt className="text-muted-foreground">{t('projects.overview.access-label')}</dt>
						<dd>
							{project.visibility === 'private'
								? t('projects.overview.access-private')
								: t('projects.overview.access-workspace')}
						</dd>
					</div>
				</dl>
			</section>

			{project.features.cycles ? (
				<section
					aria-label={t('projects.overview.cycle-title')}
					className="rounded-xl border border-border bg-card p-4"
				>
					<div className="flex items-center justify-between gap-2">
						<h3 className="text-sm font-semibold">{t('projects.overview.cycle-title')}</h3>
						<Button
							type="button"
							size="sm"
							tone="ghost"
							className="h-7 px-2 text-xs"
							onClick={() => navigateToProject(project.key, 'cycles', { workspaceSlug })}
						>
							{t('projects.overview.cycle-open')}
						</Button>
					</div>
					{overview.activeCycle ? (
						<div className="mt-2 text-sm">
							<p className="font-medium">{overview.activeCycle.name}</p>
							<p className="text-xs text-muted-foreground">
								{formatShortDate(overview.activeCycle.startsAt)} →{' '}
								{formatShortDate(overview.activeCycle.endsAt)}
							</p>
						</div>
					) : (
						<div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
							<CircleDot className="size-3.5" aria-hidden />
							{t('projects.overview.no-active-cycle')}
						</div>
					)}
				</section>
			) : null}

			{project.features.milestones ? (
				<section
					aria-label={t('projects.overview.milestones-title')}
					className="rounded-xl border border-border bg-card p-4"
				>
					<div className="flex items-center justify-between gap-2">
						<h3 className="text-sm font-semibold">{t('projects.overview.milestones-title')}</h3>
						<Button
							type="button"
							size="sm"
							tone="ghost"
							className="h-7 px-2 text-xs"
							onClick={() => navigateToProject(project.key, 'milestones', { workspaceSlug })}
						>
							{t('projects.overview.milestones-open')}
						</Button>
					</div>
					{overview.milestones.length === 0 ? (
						<p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
							<Flag className="size-3.5" aria-hidden />
							{t('projects.overview.no-milestones')}
						</p>
					) : (
						<ul className="mt-2 space-y-1 text-sm">
							{overview.milestones.slice(0, 5).map((milestone) => (
								<li key={milestone.id} className="flex items-center justify-between gap-2">
									<span className="flex min-w-0 items-center gap-1.5">
										<Flag className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
										<span className="truncate">{milestone.name}</span>
									</span>
									<span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
										<span>{formatShortDate(milestone.targetDate)}</span>
										<Badge
											tone={
												milestone.status === 'completed'
													? 'success'
													: milestone.status === 'missed'
														? 'danger'
														: 'outline'
											}
										>
											{t(`projects.milestone.status.${milestone.status}` as never)}
										</Badge>
									</span>
								</li>
							))}
						</ul>
					)}
				</section>
			) : null}

			{project.features.pages ? (
				<section
					aria-label={t('projects.overview.briefs-title')}
					className="rounded-xl border border-border bg-card p-4"
				>
					<div className="flex items-center justify-between gap-2">
						<h3 className="text-sm font-semibold">{t('projects.overview.briefs-title')}</h3>
						<Button
							type="button"
							size="sm"
							tone="ghost"
							className="h-7 px-2 text-xs"
							onClick={() => navigateToProject(project.key, 'pages', { workspaceSlug })}
						>
							{t('projects.overview.briefs-open')}
						</Button>
					</div>
					{overview.pages.length === 0 ? (
						<p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
							<FileText className="size-3.5" aria-hidden />
							{t('projects.overview.no-briefs')}
						</p>
					) : (
						<ul className="mt-2 space-y-1 text-sm">
							{overview.pages.slice(0, 5).map((page) => (
								<li key={page.pageId}>
									<button
										type="button"
										onClick={() =>
											navigateToAppPath(
												`/docs/${encodeURIComponent(page.slug)}?from=${encodeURIComponent(project.key)}`
											)
										}
										className="flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
									>
										<FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
										<span className="truncate">{page.title}</span>
										{page.pinned ? (
											<Badge tone="secondary" className="ml-auto">
												{t('projects.pages.pinned')}
											</Badge>
										) : null}
									</button>
								</li>
							))}
						</ul>
					)}
				</section>
			) : null}

			{project.features.updates ? (
				<section
					aria-label={t('projects.overview.updates-title')}
					className="rounded-xl border border-border bg-card p-4 lg:col-span-2"
				>
					<div className="flex items-center justify-between gap-2">
						<h3 className="text-sm font-semibold">{t('projects.overview.updates-title')}</h3>
						<Button
							type="button"
							size="sm"
							tone="ghost"
							className="h-7 px-2 text-xs"
							onClick={() => navigateToProject(project.key, 'updates', { workspaceSlug })}
						>
							{t('projects.overview.updates-open')}
						</Button>
					</div>
					{overview.latestUpdates.length === 0 ? (
						<p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
							<RotateCcw className="size-3.5" aria-hidden />
							{t('projects.overview.no-updates')}
						</p>
					) : (
						<ul className="mt-2 space-y-3">
							{overview.latestUpdates.map((update) => (
								<li key={update.id} className="rounded-lg border border-border p-3">
									<div className="flex flex-wrap items-center gap-2">
										<Badge tone={healthTone(update.health)}>
											{t(`projects.health.${update.health}` as never)}
										</Badge>
										<span className="text-xs text-muted-foreground">
											{formatShortDateTime(update.createdAt)}
										</span>
										<span className="ml-auto text-xs text-muted-foreground tnum">
											{t('projects.updates.as-of-counts', {
												completed: update.completedTasks,
												total: update.totalTasks
											})}
										</span>
									</div>
									{update.bodyText ? (
										<p className="mt-2 whitespace-pre-wrap text-sm">{update.bodyText}</p>
									) : null}
								</li>
							))}
						</ul>
					)}
				</section>
			) : null}
		</div>
	)
}

function useSlug(): string | null {
	const { workspaceId, workspaces } = useWorkspace()
	return workspaces.find((w) => w.id === workspaceId)?.slug ?? null
}
