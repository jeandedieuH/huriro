import type {
	CycleAutoRolloverMode,
	CycleCompletionPreviewDto,
	CycleDto,
	CycleStatus,
	ProjectDto,
	ProjectStatusDto,
	TaskDto
} from '@huriro/contracts'
import { isDraftCycle } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { CalendarRange, CheckCircle2, Clock, Plus, Users } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { CycleBurnupChart } from '../components/cycle-burnup'
import { formatShortDate, memberDisplayName, useProjectCanWrite, useWorkspaceMembers } from './project-shared'

export interface CycleCenterPageProps {
	readonly project: ProjectDto
}

function isClosed(category: ProjectStatusDto['category'] | undefined): boolean {
	return category === 'completed' || category === 'cancelled'
}

interface CycleStats {
	readonly total: number
	readonly completed: number
	readonly cancelled: number
	readonly started: number
	readonly totalEstimate: number
	readonly completedEstimate: number
}

function computeCycleStats(
	cycleId: string,
	tasks: readonly TaskDto[],
	statusById: ReadonlyMap<string, ProjectStatusDto>
): CycleStats {
	const inCycle = tasks.filter((task) => task.cycleId === cycleId && task.deletedAt === null)
	let completed = 0
	let cancelled = 0
	let started = 0
	let totalEstimate = 0
	let completedEstimate = 0
	for (const task of inCycle) {
		const category = statusById.get(task.statusId)?.category
		if (category === 'completed') completed += 1
		if (category === 'cancelled') cancelled += 1
		if (category === 'started') started += 1
		if (category !== 'cancelled') totalEstimate += task.estimate ?? 0
		if (category === 'completed') completedEstimate += task.estimate ?? 0
	}
	return {
		total: inCycle.length,
		completed,
		cancelled,
		started,
		totalEstimate,
		completedEstimate
	}
}

export function CycleCenterPage({ project }: CycleCenterPageProps) {
	const { api, workspaceId, workspaces } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const canWrite = useProjectCanWrite()
	const cycles = useCollectionItems(engine.collections.cycles)
	const tasks = useCollectionItems(engine.collections.tasks)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const { members } = useWorkspaceMembers(api)
	const _workspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug ?? null

	const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
	const projectCycles = useMemo(() => cycles.filter((c) => c.projectId === project.id), [cycles, project.id])
	const active = projectCycles.find((c) => c.status === 'active') ?? null
	const planned = projectCycles
		.filter((c) => c.status === 'planned' && !isDraftCycle(c))
		.sort((a, b) => (a.startsAt ?? '').localeCompare(b.startsAt ?? ''))
	const drafts = projectCycles
		.filter((c) => c.status === 'planned' && isDraftCycle(c))
		.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
	const completed = projectCycles
		.filter((c) => c.status === 'completed')
		.sort((a, b) => (b.endsAt ?? '').localeCompare(a.endsAt ?? ''))

	const [editor, setEditor] = useState<{ mode: 'create' | 'edit'; cycle?: CycleDto } | null>(null)
	const [completion, setCompletion] = useState<{
		cycle: CycleDto
		mode: CycleAutoRolloverMode
		preview: CycleCompletionPreviewDto | null
		loading: boolean
		submitting: boolean
		error: string | null
	} | null>(null)
	const [busyTaskId, setBusyTaskId] = useState<string | null>(null)

	const activeStats = active ? computeCycleStats(active.id, tasks, statusById) : null

	const workload = useMemo(() => {
		if (!active) return []
		const groups = new Map<string, { count: number; estimate: number }>()
		for (const task of tasks) {
			if (task.cycleId !== active.id || task.deletedAt !== null) continue
			if (isClosed(statusById.get(task.statusId)?.category)) continue
			const key = task.assigneeId ?? 'unassigned'
			const current = groups.get(key) ?? { count: 0, estimate: 0 }
			current.count += 1
			current.estimate += task.estimate ?? 0
			groups.set(key, current)
		}
		return [...groups.entries()]
			.map(([key, value]) => ({
				key,
				name:
					key === 'unassigned'
						? t('projects.member-unassigned')
						: memberDisplayName(members, key, t('projects.member-unavailable')),
				...value
			}))
			.sort((a, b) => b.estimate - a.estimate || b.count - a.count)
	}, [active, members, statusById, tasks])

	const activeTasks = useMemo(
		() =>
			active
				? tasks
						.filter((task) => task.cycleId === active.id && task.deletedAt === null)
						.sort((a, b) => a.position.localeCompare(b.position))
				: [],
		[active, tasks]
	)

	const backlog = useMemo(
		() =>
			tasks
				.filter((task) => {
					if (task.projectId !== project.id || task.deletedAt !== null) return false
					if (task.cycleId !== null) return false
					if (['pending', 'snoozed', 'declined', 'merged'].includes(task.triageStatus)) return false
					return !isClosed(statusById.get(task.statusId)?.category)
				})
				.sort((a, b) => a.position.localeCompare(b.position)),
		[project.id, statusById, tasks]
	)

	async function syncAfter() {
		await engine.syncNow().catch(() => {})
	}

	async function assignTask(task: TaskDto, cycleId: string | null) {
		if (busyTaskId) return
		setBusyTaskId(task.id)
		try {
			await engine.updateTask(task.id, { cycleId })
			pushToast({
				tone: 'success',
				title: cycleId
					? t('projects.cycles.task-added', { identifier: task.identifier })
					: t('projects.cycles.task-removed', { identifier: task.identifier })
			})
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.cycles.action-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		} finally {
			setBusyTaskId(null)
		}
	}

	async function loadCompletionPreview(cycle: CycleDto, mode: CycleAutoRolloverMode) {
		setCompletion((prev) => (prev ? { ...prev, mode, preview: null, loading: true, error: null } : prev))
		try {
			const preview = await api.previewCycleCompletion(cycle.id, mode)
			setCompletion((prev) =>
				prev && prev.cycle.id === cycle.id && prev.mode === mode
					? { ...prev, preview, loading: false, error: null }
					: prev
			)
		} catch (err) {
			setCompletion((prev) =>
				prev
					? {
							...prev,
							loading: false,
							error: err instanceof Error ? err.message : t('error.title')
						}
					: prev
			)
		}
	}

	function openCompletion(cycle: CycleDto) {
		setCompletion({
			cycle,
			mode: project.cycleAutoRolloverMode,
			preview: null,
			loading: true,
			submitting: false,
			error: null
		})
		void loadCompletionPreview(cycle, project.cycleAutoRolloverMode)
	}

	async function confirmCompletion() {
		if (!completion?.preview || completion.submitting) return
		setCompletion((prev) => (prev ? { ...prev, submitting: true, error: null } : prev))
		try {
			const result = await api.completeCycle(completion.cycle.id, {
				version: completion.cycle.version,
				rolloverMode: completion.mode
			})
			await syncAfter()
			pushToast({
				tone: 'success',
				title: t('projects.cycles.completed-toast', {
					name: result.cycle.name,
					count: result.rolledOverCount
				})
			})
			setCompletion(null)
		} catch (err) {
			const message = err instanceof Error ? err.message : t('error.title')
			setCompletion((prev) => (prev ? { ...prev, submitting: false, error: message } : prev))
			void syncAfter()
		}
	}

	return (
		<div className="space-y-6 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">{t('projects.cycles.title')}</h2>
					<p className="text-xs text-muted-foreground">{t('projects.cycles.subtitle')}</p>
				</div>
				{canWrite ? (
					<Button type="button" size="sm" className="gap-1.5" onClick={() => setEditor({ mode: 'create' })}>
						<Plus className="size-3.5" aria-hidden />
						{t('projects.cycles.new')}
					</Button>
				) : null}
			</header>

			<p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
				{t('projects.cycles.net-scope-note')}
			</p>

			<section aria-label={t('projects.cycles.active-title')} className="space-y-3">
				<h3 className="text-sm font-semibold">{t('projects.cycles.active-title')}</h3>
				{active ? (
					<div className="space-y-4 rounded-xl border border-border bg-card p-4">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div>
								<p className="flex items-center gap-2 text-sm font-semibold">
									<CalendarRange className="size-4 text-muted-foreground" aria-hidden />
									{active.name}
								</p>
								<p className="text-xs text-muted-foreground">
									{t('projects.cycles.window', {
										start: formatShortDate(active.startsAt),
										end: formatShortDate(active.endsAt)
									})}
								</p>
							</div>
							{canWrite ? (
								<div className="flex items-center gap-2">
									<Button
										type="button"
										size="sm"
										tone="outline"
										onClick={() => setEditor({ mode: 'edit', cycle: active })}
									>
										{t('projects.cycles.edit')}
									</Button>
									<Button type="button" size="sm" onClick={() => openCompletion(active)}>
										{t('projects.cycles.complete-action')}
									</Button>
								</div>
							) : null}
						</div>

						{activeStats ? (
							<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
								<StatTile
									label={t('projects.cycles.stats.progress')}
									value={t('projects.cycles.stats.progress-value', {
										completed: activeStats.completed,
										total: activeStats.total
									})}
								/>
								<StatTile
									label={t('projects.cycles.stats.estimate')}
									value={`${activeStats.completedEstimate} / ${activeStats.totalEstimate}`}
								/>
								<StatTile label={t('projects.cycles.stats.started')} value={String(activeStats.started)} />
								<StatTile
									label={t('projects.cycles.stats.cancelled')}
									value={String(activeStats.cancelled)}
								/>
							</div>
						) : null}

						<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
							<div>
								<h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									<Users className="size-3.5" aria-hidden />
									{t('projects.cycles.workload-title')}
								</h4>
								{workload.length === 0 ? (
									<p className="text-sm text-muted-foreground">{t('projects.cycles.workload-empty')}</p>
								) : (
									<ul className="space-y-1 text-sm">
										{workload.map((row) => (
											<li key={row.key} className="flex items-center justify-between gap-2">
												<span className="truncate">{row.name}</span>
												<span className="text-xs text-muted-foreground tnum">
													{t('projects.cycles.workload-row', {
														count: row.count,
														estimate: row.estimate
													})}
												</span>
											</li>
										))}
									</ul>
								)}
							</div>
							<div>
								<h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									{t('projects.cycles.burnup-title')}
								</h4>
								<CycleBurnupChart cycle={active} />
							</div>
						</div>

						<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
							<div>
								<h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									{t('projects.cycles.membership-title', { count: activeTasks.length })}
								</h4>
								{activeTasks.length === 0 ? (
									<p className="text-sm text-muted-foreground">{t('projects.cycles.membership-empty')}</p>
								) : (
									<ul className="max-h-64 space-y-1 overflow-y-auto">
										{activeTasks.map((task) => (
											<li
												key={task.id}
												className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-sm"
											>
												<span className="shrink-0 font-mono text-xs text-muted-foreground">
													{task.identifier}
												</span>
												<span className="min-w-0 flex-1 truncate">{task.title}</span>
												{task.estimate !== null ? <Badge tone="outline">{task.estimate}</Badge> : null}
												{canWrite ? (
													<Button
														type="button"
														size="sm"
														tone="ghost"
														className="h-6 px-2 text-xs"
														disabled={busyTaskId === task.id}
														onClick={() => void assignTask(task, null)}
													>
														{t('projects.cycles.remove-task')}
													</Button>
												) : null}
											</li>
										))}
									</ul>
								)}
							</div>
							<div>
								<h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									{t('projects.cycles.backlog-title', { count: backlog.length })}
								</h4>
								{backlog.length === 0 ? (
									<p className="text-sm text-muted-foreground">{t('projects.cycles.backlog-empty')}</p>
								) : (
									<ul className="max-h-64 space-y-1 overflow-y-auto">
										{backlog.slice(0, 50).map((task) => (
											<li
												key={task.id}
												className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-sm"
											>
												<span className="shrink-0 font-mono text-xs text-muted-foreground">
													{task.identifier}
												</span>
												<span className="min-w-0 flex-1 truncate">{task.title}</span>
												{task.estimate !== null ? <Badge tone="outline">{task.estimate}</Badge> : null}
												{canWrite ? (
													<Button
														type="button"
														size="sm"
														tone="outline"
														className="h-6 px-2 text-xs"
														disabled={busyTaskId === task.id}
														onClick={() => void assignTask(task, active.id)}
													>
														{t('projects.cycles.add-to-cycle')}
													</Button>
												) : null}
											</li>
										))}
									</ul>
								)}
							</div>
						</div>
					</div>
				) : (
					<EmptyState
						title={t('projects.cycles.no-active-title')}
						hint={t('projects.cycles.no-active-hint')}
						action={
							<Button type="button" size="sm" tone="outline" onClick={() => setEditor({ mode: 'create' })}>
								{t('projects.cycles.new')}
							</Button>
						}
					/>
				)}
			</section>

			<section aria-label={t('projects.cycles.drafts-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.cycles.drafts-title')}</h3>
				{drafts.length === 0 ? (
					<p className="text-sm text-muted-foreground">{t('projects.cycles.drafts-empty')}</p>
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{drafts.map((cycle) => (
							<li key={cycle.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
								<div className="min-w-48 flex-1">
									<p className="flex items-center gap-2 text-sm font-medium">
										<Clock className="size-3.5 text-muted-foreground" aria-hidden />
										{cycle.name}
									</p>
									<p className="text-xs text-muted-foreground">{t('projects.cycles.draft-hint')}</p>
								</div>
								<Badge tone="outline">{t('projects.cycles.draft-badge')}</Badge>
								{canWrite ? (
									<Button
										type="button"
										size="sm"
										tone="outline"
										onClick={() => setEditor({ mode: 'edit', cycle })}
									>
										{t('projects.cycles.schedule')}
									</Button>
								) : null}
							</li>
						))}
					</ul>
				)}
			</section>

			<section aria-label={t('projects.cycles.planned-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.cycles.planned-title')}</h3>
				{planned.length === 0 ? (
					<p className="text-sm text-muted-foreground">{t('projects.cycles.planned-empty')}</p>
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{planned.map((cycle) => (
							<li key={cycle.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
								<div className="min-w-48 flex-1">
									<p className="text-sm font-medium">{cycle.name}</p>
									<p className="text-xs text-muted-foreground">
										{t('projects.cycles.window', {
											start: formatShortDate(cycle.startsAt),
											end: formatShortDate(cycle.endsAt)
										})}
									</p>
								</div>
								<Badge tone="info">{t('projects.cycles.planned-badge')}</Badge>
								{canWrite ? (
									<Button
										type="button"
										size="sm"
										tone="outline"
										onClick={() => setEditor({ mode: 'edit', cycle })}
									>
										{t('projects.cycles.edit')}
									</Button>
								) : null}
							</li>
						))}
					</ul>
				)}
			</section>

			<section aria-label={t('projects.cycles.completed-title')} className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.cycles.completed-title')}</h3>
				{completed.length === 0 ? (
					<p className="text-sm text-muted-foreground">{t('projects.cycles.completed-empty')}</p>
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{completed.map((cycle) => (
							<li key={cycle.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
								<CheckCircle2 className="size-4 text-(--success)" aria-hidden />
								<div className="min-w-48 flex-1">
									<p className="text-sm font-medium">{cycle.name}</p>
									<p className="text-xs text-muted-foreground">
										{t('projects.cycles.window', {
											start: formatShortDate(cycle.startsAt),
											end: formatShortDate(cycle.endsAt)
										})}
									</p>
								</div>
								<Badge tone="success">{t('projects.cycles.completed-badge')}</Badge>
							</li>
						))}
					</ul>
				)}
			</section>

			<CycleEditorDialog
				state={editor}
				projectId={project.id}
				onClose={() => setEditor(null)}
				onSaved={async (cycle) => {
					setEditor(null)
					await syncAfter()
					pushToast({
						tone: 'success',
						title: t('projects.cycles.saved-toast', { name: cycle.name })
					})
				}}
			/>

			<Dialog open={completion !== null} onOpenChange={(open) => !open && setCompletion(null)}>
				<DialogContent className="max-h-[85vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle>
							{t('projects.cycles.complete-dialog-title', { name: completion?.cycle.name ?? '' })}
						</DialogTitle>
						<DialogDescription>{t('projects.cycles.complete-dialog-hint')}</DialogDescription>
					</DialogHeader>
					{completion ? (
						<div className="space-y-3">
							<div className="space-y-1">
								<span className="text-xs font-medium">{t('projects.cycles.rollover-mode')}</span>
								<Select
									value={completion.mode}
									onValueChange={(v) =>
										void loadCompletionPreview(completion.cycle, v as CycleAutoRolloverMode)
									}
								>
									<SelectTrigger aria-label={t('projects.cycles.rollover-mode')}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="next_cycle">{t('tasks.project.cycle-rollover.next_cycle')}</SelectItem>
										<SelectItem value="backlog">{t('tasks.project.cycle-rollover.backlog')}</SelectItem>
										<SelectItem value="none">{t('tasks.project.cycle-rollover.none')}</SelectItem>
									</SelectContent>
								</Select>
							</div>
							{completion.loading ? (
								<p className="text-sm text-muted-foreground">{t('projects.cycles.preview-loading')}</p>
							) : completion.error ? (
								<p role="alert" className="text-sm text-destructive">
									{completion.error}
								</p>
							) : completion.preview ? (
								<div className="space-y-2 text-sm">
									<p>
										{t('projects.cycles.preview-summary', {
											count: completion.preview.unfinishedCount,
											estimate: completion.preview.unfinishedEstimate
										})}
									</p>
									<p className="text-xs text-muted-foreground">
										{completion.mode === 'next_cycle'
											? completion.preview.targetCycleName
												? t('projects.cycles.preview-target-existing', {
														name: completion.preview.targetCycleName
													})
												: t('projects.cycles.preview-target-new')
											: completion.mode === 'backlog'
												? t('projects.cycles.preview-target-backlog')
												: t('projects.cycles.preview-target-none')}
									</p>
									{completion.preview.tasks.length > 0 ? (
										<ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-2">
											{completion.preview.tasks.map((task) => (
												<li key={task.id} className="flex items-center gap-2 text-xs">
													<span className="font-mono text-muted-foreground">{task.identifier}</span>
													<span className="min-w-0 flex-1 truncate">{task.title}</span>
													{task.estimate !== null ? <Badge tone="outline">{task.estimate}</Badge> : null}
												</li>
											))}
										</ul>
									) : null}
								</div>
							) : null}
						</div>
					) : null}
					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => setCompletion(null)}>
							{t('common.cancel')}
						</Button>
						<Button
							type="button"
							disabled={!completion?.preview || completion.loading}
							loading={completion?.submitting === true}
							onClick={() => void confirmCompletion()}
						>
							{t('projects.cycles.complete-confirm')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	)
}

function StatTile({ label, value }: { readonly label: string; readonly value: string }) {
	return (
		<div className="rounded-lg border border-border px-3 py-2">
			<p className="text-xs text-muted-foreground">{label}</p>
			<p className="mt-0.5 text-sm font-semibold tnum">{value}</p>
		</div>
	)
}

function CycleEditorDialog({
	state,
	projectId,
	onClose,
	onSaved
}: {
	readonly state: { readonly mode: 'create' | 'edit'; readonly cycle?: CycleDto } | null
	readonly projectId: string
	readonly onClose: () => void
	readonly onSaved: (cycle: CycleDto) => Promise<void> | void
}) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const editing = state?.mode === 'edit' ? state.cycle : undefined
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const [startsAt, setStartsAt] = useState('')
	const [endsAt, setEndsAt] = useState('')
	const [activate, setActivate] = useState(false)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [initializedFor, setInitializedFor] = useState<string | null>(null)
	const key = state ? (state.cycle?.id ?? 'new') : null
	if (state && initializedFor !== key) {
		setInitializedFor(key)
		setName(editing?.name ?? '')
		setDescription(editing?.description ?? '')
		setStartsAt(editing?.startsAt ?? '')
		setEndsAt(editing?.endsAt ?? '')
		setActivate(editing?.status === 'active')
		setError(null)
	}
	if (!state && initializedFor !== null) setInitializedFor(null)

	const hasBothDates = Boolean(startsAt && endsAt)
	const partialDates = Boolean(startsAt) !== Boolean(endsAt)

	async function submit(ev: React.FormEvent) {
		ev.preventDefault()
		if (!name.trim() || saving) return
		if (partialDates) {
			setError(t('projects.cycles.dates-paired'))
			return
		}
		if (hasBothDates && endsAt < startsAt) {
			setError(t('projects.cycles.dates-order'))
			return
		}
		setSaving(true)
		setError(null)
		try {
			const nextStatus: CycleStatus =
				hasBothDates && activate
					? 'active'
					: editing?.status === 'active' && hasBothDates
						? 'active'
						: 'planned'
			let saved: CycleDto
			if (editing) {
				saved = await api.updateCycle(editing.id, {
					name: name.trim(),
					description: description.trim(),
					status: nextStatus,
					version: editing.version,
					startsAt: hasBothDates ? startsAt : null,
					endsAt: hasBothDates ? endsAt : null,
					isDraft: !hasBothDates
				})
			} else {
				saved = await api.createCycle({
					projectId,
					name: name.trim(),
					description: description.trim(),
					status: nextStatus,
					isDraft: !hasBothDates,
					...(hasBothDates ? { startsAt, endsAt } : {})
				})
			}
			await engine.syncNow().catch(() => {})
			await onSaved(saved)
		} catch (err) {
			const message = err instanceof Error ? err.message : t('error.title')
			setError(message)
			pushToast({ tone: 'danger', title: message })
		} finally {
			setSaving(false)
		}
	}

	const status: CycleStatus = editing?.status ?? 'planned'

	return (
		<Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{editing ? t('projects.cycles.edit-title') : t('projects.cycles.new-title')}
					</DialogTitle>
					<DialogDescription>{t('projects.cycles.dialog-description')}</DialogDescription>
				</DialogHeader>
				<form onSubmit={(ev) => void submit(ev)} className="space-y-3">
					<div className="space-y-1">
						<label htmlFor="cycle-editor-name" className="text-xs font-medium">
							{t('tasks.cycle.name')}
						</label>
						<Input
							id="cycle-editor-name"
							value={name}
							onChange={(ev) => setName(ev.target.value)}
							maxLength={100}
							required
						/>
					</div>
					<div className="space-y-1">
						<label htmlFor="cycle-editor-desc" className="text-xs font-medium">
							{t('tasks.create.description-label')}
						</label>
						<Textarea
							id="cycle-editor-desc"
							value={description}
							onChange={(ev) => setDescription(ev.target.value)}
							rows={2}
						/>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1">
							<label htmlFor="cycle-editor-start" className="text-xs font-medium">
								{t('tasks.cycle.starts-at')}
							</label>
							<Input
								id="cycle-editor-start"
								type="date"
								value={startsAt}
								onChange={(ev) => setStartsAt(ev.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="cycle-editor-end" className="text-xs font-medium">
								{t('tasks.cycle.ends-at')}
							</label>
							<Input
								id="cycle-editor-end"
								type="date"
								value={endsAt}
								onChange={(ev) => setEndsAt(ev.target.value)}
							/>
						</div>
					</div>
					{hasBothDates && status !== 'active' && editing?.status !== 'completed' ? (
						<label htmlFor="cycle-editor-activate" className="flex items-center gap-2 text-sm">
							<Checkbox
								id="cycle-editor-activate"
								checked={activate}
								onCheckedChange={(c) => setActivate(c === true)}
							/>
							<span>{t('projects.cycles.make-active')}</span>
						</label>
					) : null}
					<p className="text-xs text-muted-foreground">
						{hasBothDates ? t('projects.cycles.schedule-hint') : t('projects.cycles.draft-hint')}
						{status === 'active' ? ` ${t('projects.cycles.active-dates-locked')}` : ''}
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
						<Button type="submit" disabled={!name.trim() || partialDates} loading={saving}>
							{hasBothDates ? t('projects.cycles.save') : t('projects.cycles.save-draft')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}
