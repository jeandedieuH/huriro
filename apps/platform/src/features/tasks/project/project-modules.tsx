import type {
	ModuleStatus,
	ProjectDto,
	ProjectModuleDto,
	ProjectModuleLink,
	ProjectStatusDto
} from '@huriro/contracts'
import { computeModuleProgress, MODULE_STATUSES } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { Archive, ArchiveRestore, ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DatePicker } from '@/components/ui/date-picker'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { navigateToDoc, navigateToProject } from '@/lib/navigation'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { formatShortDate, memberDisplayName, useProjectCanWrite, useWorkspaceMembers } from './project-shared'

const MODULE_STATUS_TONE: Record<
	ModuleStatus,
	'outline' | 'info' | 'warning' | 'success' | 'danger' | 'secondary'
> = {
	backlog: 'outline',
	planned: 'info',
	in_progress: 'warning',
	paused: 'secondary',
	completed: 'success',
	cancelled: 'danger'
}

export function ModuleStatusBadge({ status }: { readonly status: ModuleStatus }) {
	return <Badge tone={MODULE_STATUS_TONE[status]}>{t(`projects.modules.status.${status}` as never)}</Badge>
}

interface ModuleFormState {
	name: string
	description: string
	status: ModuleStatus
	leadUserId: string | null
	memberIds: string[]
	startDate: string
	endDate: string
	links: ProjectModuleLink[]
}

function emptyForm(): ModuleFormState {
	return {
		name: '',
		description: '',
		status: 'backlog',
		leadUserId: null,
		memberIds: [],
		startDate: '',
		endDate: '',
		links: []
	}
}

export function ProjectModulesPage({ project }: { readonly project: ProjectDto }) {
	const engine = useSyncEngine()
	const { api } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)
	const canWrite = useProjectCanWrite()
	const { members } = useWorkspaceMembers(api)
	const modules = useCollectionItems(engine.collections.projectModules)
	const tasks = useCollectionItems(engine.collections.tasks)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const [showArchived, setShowArchived] = useState(false)
	const [editor, setEditor] = useState<{ readonly module: ProjectModuleDto | null } | null>(null)

	const rows = useMemo(
		() =>
			modules
				.filter((m) => m.projectId === project.id)
				.filter((m) => (showArchived ? m.archivedAt !== null : m.archivedAt === null))
				.sort((a, b) => a.position.localeCompare(b.position)),
		[modules, project.id, showArchived]
	)
	const categoryOf = useMemo(
		() => new Map(statuses.filter((s) => s.projectId === project.id).map((s) => [s.id, s.category])),
		[project.id, statuses]
	)

	async function toggleArchive(module: ProjectModuleDto) {
		try {
			await api.updateModule(project.id, module.id, {
				archived: module.archivedAt === null,
				version: module.version
			})
			await engine.syncNow().catch(() => {})
			pushToast({
				title:
					module.archivedAt === null
						? t('projects.modules.archived-toast', { name: module.name })
						: t('projects.modules.restored-toast', { name: module.name })
			})
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: err instanceof Error ? err.message : t('error.title')
			})
		}
	}

	return (
		<div className="space-y-4 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">{t('projects.modules.title')}</h2>
					<p className="text-xs text-muted-foreground">{t('projects.modules.subtitle')}</p>
				</div>
				<div className="flex items-center gap-2">
					<Button type="button" size="sm" tone="outline" onClick={() => setShowArchived((v) => !v)}>
						{showArchived ? t('projects.modules.show-active') : t('projects.modules.show-archived')}
					</Button>
					{canWrite ? (
						<Button type="button" size="sm" className="gap-1.5" onClick={() => setEditor({ module: null })}>
							<Plus className="size-3.5" aria-hidden />
							{t('projects.modules.new')}
						</Button>
					) : null}
				</div>
			</header>

			{rows.length === 0 ? (
				<EmptyState
					title={showArchived ? t('projects.modules.archived-empty') : t('projects.modules.empty-title')}
					hint={t('projects.modules.empty-hint')}
					action={
						canWrite && !showArchived ? (
							<Button type="button" size="sm" onClick={() => setEditor({ module: null })}>
								{t('projects.modules.new')}
							</Button>
						) : undefined
					}
				/>
			) : (
				<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{rows.map((module) => {
						const moduleTasks = tasks.filter(
							(task) =>
								task.deletedAt === null &&
								(task.triageStatus === 'none' || task.triageStatus === 'accepted') &&
								(task.moduleIds ?? []).includes(module.id)
						)
						const progress = computeModuleProgress(moduleTasks, (id) => categoryOf.get(id))
						const lead = memberDisplayName(members, module.leadUserId, t('projects.member-unavailable'))
						return (
							<li key={module.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
								<div className="flex items-start justify-between gap-2">
									<button
										type="button"
										className="min-w-0 text-left"
										onClick={() =>
											navigateToProject(project.key, 'modules', {
												search: { moduleId: module.id }
											})
										}
									>
										<p className="truncate font-medium text-foreground">{module.name}</p>
										<p className="truncate text-xs text-muted-foreground">
											{module.description || t('projects.modules.no-description')}
										</p>
									</button>
									<ModuleStatusBadge status={module.status} />
								</div>
								<div className="text-xs text-muted-foreground">
									{t('projects.modules.meta', {
										lead,
										members: module.memberIds.length,
										tasks: progress.total
									})}
								</div>
								<div className="text-xs text-muted-foreground">
									{t('projects.modules.dates', {
										start: formatShortDate(module.startDate),
										end: formatShortDate(module.endDate)
									})}
								</div>
								<div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
									<div
										className="h-full rounded-full bg-primary"
										style={{ width: `${progress.percentCompleted ?? 0}%` }}
									/>
								</div>
								<div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
									<span>
										{progress.percentCompleted === null
											? t('projects.modules.progress-empty')
											: t('projects.modules.progress', {
													percent: progress.percentCompleted,
													done: progress.completed,
													total: progress.denominator
												})}
									</span>
									{canWrite ? (
										<div className="flex items-center gap-1">
											<Button
												type="button"
												size="sm"
												tone="ghost"
												className="h-7 px-2 text-xs"
												onClick={() => setEditor({ module })}
											>
												{t('projects.modules.edit')}
											</Button>
											<Button
												type="button"
												size="sm"
												tone="ghost"
												className="h-7 gap-1 px-2 text-xs"
												aria-label={
													module.archivedAt === null
														? t('projects.modules.archive')
														: t('projects.modules.restore')
												}
												onClick={() => void toggleArchive(module)}
											>
												{module.archivedAt === null ? (
													<Archive className="size-3" aria-hidden />
												) : (
													<ArchiveRestore className="size-3" aria-hidden />
												)}
												{module.archivedAt === null
													? t('projects.modules.archive')
													: t('projects.modules.restore')}
											</Button>
										</div>
									) : null}
								</div>
							</li>
						)
					})}
				</ul>
			)}

			<ModuleEditorDialog
				project={project}
				state={editor}
				members={members}
				onClose={() => setEditor(null)}
				onSubmit={async (form, module) => {
					try {
						const body = {
							name: form.name.trim(),
							description: form.description,
							status: form.status,
							leadUserId: form.leadUserId,
							memberIds: form.memberIds,
							startDate: form.startDate || null,
							endDate: form.endDate || null,
							links: form.links
						}
						if (module) {
							await api.updateModule(project.id, module.id, { ...body, version: module.version })
						} else {
							await api.createModule(project.id, body)
						}
						await engine.syncNow().catch(() => {})
						setEditor(null)
						pushToast({ tone: 'success', title: t('projects.modules.saved') })
					} catch (err) {
						pushToast({
							tone: 'danger',
							title: err instanceof Error ? err.message : t('error.title')
						})
					}
				}}
			/>
		</div>
	)
}

export function ModuleEditorDialog({
	project,
	state,
	members,
	onClose,
	onSubmit
}: {
	readonly project: ProjectDto
	readonly state: { readonly module: ProjectModuleDto | null } | null
	readonly members: readonly {
		readonly userId: string
		readonly displayName: string
		readonly email: string
	}[]
	readonly onClose: () => void
	readonly onSubmit: (form: ModuleFormState, module: ProjectModuleDto | null) => Promise<void>
}) {
	const [form, setForm] = useState<ModuleFormState>(emptyForm)
	const [linkTitle, setLinkTitle] = useState('')
	const [linkUrl, setLinkUrl] = useState('')
	const [saving, setSaving] = useState(false)

	useEffect(() => {
		if (!state) return
		if (state.module) {
			setForm({
				name: state.module.name,
				description: state.module.description,
				status: state.module.status,
				leadUserId: state.module.leadUserId,
				memberIds: [...state.module.memberIds],
				startDate: state.module.startDate ?? '',
				endDate: state.module.endDate ?? '',
				links: [...state.module.links]
			})
		} else {
			setForm(emptyForm())
		}
		setLinkTitle('')
		setLinkUrl('')
	}, [state])

	return (
		<Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{state?.module ? t('projects.modules.edit-title') : t('projects.modules.new-title')}
					</DialogTitle>
					<DialogDescription>{project.name}</DialogDescription>
				</DialogHeader>
				<form
					className="space-y-3"
					onSubmit={(event) => {
						event.preventDefault()
						if (!form.name.trim() || saving) return
						setSaving(true)
						void onSubmit(form, state?.module ?? null).finally(() => setSaving(false))
					}}
				>
					<div className="space-y-1">
						<label htmlFor="module-name" className="text-xs font-medium">
							{t('projects.modules.name')}
						</label>
						<Input
							id="module-name"
							value={form.name}
							onChange={(ev) => setForm((f) => ({ ...f, name: ev.target.value }))}
						/>
					</div>
					<div className="space-y-1">
						<label htmlFor="module-description" className="text-xs font-medium">
							{t('projects.modules.description')}
						</label>
						<Textarea
							id="module-description"
							rows={3}
							value={form.description}
							onChange={(ev) => setForm((f) => ({ ...f, description: ev.target.value }))}
						/>
					</div>
					<div className="grid gap-3 sm:grid-cols-2">
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.modules.status-label')}</span>
							<Select
								value={form.status}
								onValueChange={(v) => setForm((f) => ({ ...f, status: v as ModuleStatus }))}
							>
								<SelectTrigger aria-label={t('projects.modules.status-label')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{MODULE_STATUSES.map((status) => (
										<SelectItem key={status} value={status}>
											{t(`projects.modules.status.${status}` as never)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<span className="text-xs font-medium">{t('projects.modules.lead')}</span>
							<Select
								value={form.leadUserId ?? 'none'}
								onValueChange={(v) => setForm((f) => ({ ...f, leadUserId: v === 'none' ? null : v }))}
							>
								<SelectTrigger aria-label={t('projects.modules.lead')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">{t('projects.member-unassigned')}</SelectItem>
									{members.map((m) => (
										<SelectItem key={m.userId} value={m.userId}>
											{m.displayName || m.email}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<label htmlFor="module-start" className="text-xs font-medium">
								{t('projects.modules.start-date')}
							</label>
							<DatePicker
								id="module-start"
								value={form.startDate}
								clearable
								onChange={(val) => setForm((f) => ({ ...f, startDate: val ?? '' }))}
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="module-end" className="text-xs font-medium">
								{t('projects.modules.end-date')}
							</label>
							<DatePicker
								id="module-end"
								value={form.endDate}
								clearable
								onChange={(val) => setForm((f) => ({ ...f, endDate: val ?? '' }))}
							/>
						</div>
					</div>
					<fieldset className="space-y-1">
						<legend className="text-xs font-medium">{t('projects.modules.members')}</legend>
						<div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto rounded-md border border-border p-2">
							{members.map((m) => {
								const checked = form.memberIds.includes(m.userId)
								return (
									<span key={m.userId} className="flex items-center gap-1.5 text-xs">
										<Checkbox
											aria-label={m.displayName || m.email}
											checked={checked}
											onCheckedChange={() =>
												setForm((f) => ({
													...f,
													memberIds: checked
														? f.memberIds.filter((id) => id !== m.userId)
														: [...f.memberIds, m.userId]
												}))
											}
										/>
										{m.displayName || m.email}
									</span>
								)
							})}
						</div>
					</fieldset>
					<div className="space-y-1">
						<span className="text-xs font-medium">{t('projects.modules.links')}</span>
						{form.links.map((link, index) => (
							<div
								key={`${link.url}-${link.title}`}
								className="flex items-center justify-between gap-2 text-xs"
							>
								<span className="truncate">
									{link.title} — {link.url}
								</span>
								<Button
									type="button"
									size="icon"
									tone="ghost"
									className="size-6"
									aria-label={t('projects.modules.remove-link')}
									onClick={() => setForm((f) => ({ ...f, links: f.links.filter((_, i) => i !== index) }))}
								>
									<Trash2 className="size-3" aria-hidden />
								</Button>
							</div>
						))}
						<div className="flex gap-1.5">
							<Input
								value={linkTitle}
								onChange={(ev) => setLinkTitle(ev.target.value)}
								placeholder={t('projects.modules.link-title')}
								aria-label={t('projects.modules.link-title')}
								className="h-8 flex-1 text-xs"
							/>
							<Input
								value={linkUrl}
								onChange={(ev) => setLinkUrl(ev.target.value)}
								placeholder={t('projects.modules.link-url')}
								aria-label={t('projects.modules.link-url')}
								className="h-8 flex-1 text-xs"
							/>
							<Button
								type="button"
								size="sm"
								tone="outline"
								className="h-8"
								disabled={!linkTitle.trim() || !linkUrl.trim()}
								onClick={() => {
									setForm((f) => ({
										...f,
										links: [...f.links, { title: linkTitle.trim(), url: linkUrl.trim() }]
									}))
									setLinkTitle('')
									setLinkUrl('')
								}}
							>
								{t('projects.modules.add-link')}
							</Button>
						</div>
					</div>
					<DialogFooter>
						<Button type="button" tone="outline" onClick={onClose}>
							{t('common.cancel')}
						</Button>
						<Button type="submit" disabled={!form.name.trim()} loading={saving}>
							{t('projects.modules.save')}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

export function ProjectModuleDetailPage({
	project,
	moduleId
}: {
	readonly project: ProjectDto
	readonly moduleId: string
}) {
	const engine = useSyncEngine()
	const { api } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)
	const canWrite = useProjectCanWrite()
	const { members } = useWorkspaceMembers(api)
	const [detail, setDetail] = useState<Awaited<ReturnType<typeof api.getModuleDetail>> | null>(null)
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState(false)
	const [taskPicker, setTaskPicker] = useState('')
	const [editorOpen, setEditorOpen] = useState<{ readonly module: ProjectModuleDto | null } | null>(null)

	const load = useCallback(() => {
		setLoading(true)
		setError(false)
		return api
			.getModuleDetail(project.id, moduleId)
			.then((res) => setDetail(res))
			.catch(() => setError(true))
			.finally(() => setLoading(false))
	}, [api, moduleId, project.id])

	useEffect(() => {
		void load()
	}, [load])

	const allTasks = useCollectionItems(engine.collections.tasks)
	const candidateTasks = useMemo(() => {
		if (!detail) return []
		const linked = new Set(detail.tasks.map((task) => task.id))
		return allTasks
			.filter(
				(task) =>
					task.projectId === project.id &&
					task.deletedAt === null &&
					(task.triageStatus === 'none' || task.triageStatus === 'accepted') &&
					!linked.has(task.id)
			)
			.slice(0, 100)
	}, [allTasks, detail, project.id])

	if (loading && !detail) {
		return (
			<div className="space-y-3 p-6">
				<Skeleton className="h-8 w-64" />
				<Skeleton className="h-40 w-full" />
			</div>
		)
	}
	if (error || !detail) {
		return (
			<div className="p-6">
				<EmptyState
					title={t('projects.modules.load-failed')}
					action={
						<Button type="button" size="sm" tone="outline" onClick={() => void load()}>
							{t('error.retry')}
						</Button>
					}
				/>
			</div>
		)
	}
	const module = detail.module
	const progress = detail.progress

	async function addTask(taskId: string) {
		const task = engine.collections.tasks.get(taskId)
		if (!task) return
		try {
			await api.setTaskModules(taskId, {
				moduleIds: [...(task.moduleIds ?? []), module.id],
				version: task.version
			})
			await engine.syncNow().catch(() => {})
			setTaskPicker('')
			await load()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		}
	}

	async function removeTask(taskId: string) {
		const task = engine.collections.tasks.get(taskId)
		if (!task) return
		try {
			await api.setTaskModules(taskId, {
				moduleIds: (task.moduleIds ?? []).filter((id) => id !== module.id),
				version: task.version
			})
			await engine.syncNow().catch(() => {})
			await load()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		}
	}

	return (
		<div className="space-y-5 p-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 space-y-1">
					<Button
						type="button"
						size="sm"
						tone="ghost"
						className="gap-1 px-0"
						onClick={() => navigateToProject(project.key, 'modules')}
					>
						<ArrowLeft className="size-3.5" aria-hidden />
						{t('projects.modules.back')}
					</Button>
					<h2 className="truncate text-xl font-semibold">{module.name}</h2>
					<div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
						<ModuleStatusBadge status={module.status} />
						<span>
							{t('projects.modules.lead-value', {
								name: memberDisplayName(members, module.leadUserId, t('projects.member-unavailable'))
							})}
						</span>
						<span>{t('projects.modules.members-count', { count: module.memberIds.length })}</span>
						<span>
							{t('projects.modules.range', {
								start: formatShortDate(module.startDate),
								end: formatShortDate(module.endDate)
							})}
						</span>
						{module.archivedAt ? <Badge tone="warning">{t('projects.modules.archived-badge')}</Badge> : null}
					</div>
					{module.description ? (
						<p className="max-w-3xl text-sm text-muted-foreground">{module.description}</p>
					) : null}
				</div>
				{canWrite ? (
					<Button type="button" size="sm" tone="outline" onClick={() => setEditorOpen({ module })}>
						{t('projects.modules.edit')}
					</Button>
				) : null}
			</header>

			<div className="grid gap-4 md:grid-cols-4">
				<div className="rounded-lg border border-border p-3">
					<p className="text-xs text-muted-foreground">{t('projects.modules.progress-label')}</p>
					<p className="text-2xl font-semibold">
						{progress.percentCompleted === null ? '—' : `${progress.percentCompleted}%`}
					</p>
					<p className="text-xs text-muted-foreground">
						{t('projects.modules.progress-detail', {
							done: progress.completed,
							total: progress.denominator
						})}
					</p>
				</div>
				<div className="rounded-lg border border-border p-3">
					<p className="text-xs text-muted-foreground">{t('projects.modules.open-label')}</p>
					<p className="text-2xl font-semibold">{progress.open}</p>
				</div>
				<div className="rounded-lg border border-border p-3">
					<p className="text-xs text-muted-foreground">{t('projects.modules.estimate-progress')}</p>
					<p className="text-2xl font-semibold">
						{progress.estimatePercent === null ? '—' : `${progress.estimatePercent}%`}
					</p>
					<p className="text-xs text-muted-foreground">
						{progress.completedEstimate} / {progress.totalEstimate}
					</p>
				</div>
				<div className="rounded-lg border border-border p-3">
					<p className="text-xs text-muted-foreground">{t('projects.modules.unestimated')}</p>
					<p className="text-2xl font-semibold">{progress.unestimated}</p>
				</div>
			</div>

			<section className="space-y-2">
				<h3 className="text-sm font-semibold">
					{t('projects.modules.tasks-title', { count: detail.tasks.length })}
				</h3>
				{canWrite ? (
					<div className="flex flex-wrap items-center gap-2">
						<Select value={taskPicker} onValueChange={setTaskPicker}>
							<SelectTrigger aria-label={t('projects.modules.add-task')} className="w-72">
								<SelectValue placeholder={t('projects.modules.add-task')} />
							</SelectTrigger>
							<SelectContent>
								{candidateTasks.map((task) => (
									<SelectItem key={task.id} value={task.id}>
										{task.identifier} · {task.title}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<Button type="button" size="sm" disabled={!taskPicker} onClick={() => void addTask(taskPicker)}>
							{t('projects.modules.add-task')}
						</Button>
					</div>
				) : null}
				{detail.tasks.length === 0 ? (
					<p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
						{t('projects.modules.no-tasks')}
					</p>
				) : (
					<ul className="divide-y divide-border rounded-lg border border-border">
						{detail.tasks.map((task) => (
							<li key={task.id} className="flex items-center gap-2 px-3 py-2">
								<span className="w-20 shrink-0 font-mono text-xs text-muted-foreground tnum">
									{task.identifier}
								</span>
								<span className="min-w-0 flex-1 truncate text-sm">{task.title}</span>
								{canWrite ? (
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-7 px-2 text-xs"
										onClick={() => void removeTask(task.id)}
									>
										{t('projects.modules.remove-task')}
									</Button>
								) : null}
							</li>
						))}
					</ul>
				)}
			</section>

			<section className="grid gap-4 md:grid-cols-2">
				<div className="space-y-2">
					<h3 className="text-sm font-semibold">{t('projects.modules.breakdown')}</h3>
					<div className="space-y-1 text-xs">
						{detail.drilldowns.byStatus.map((row) => (
							<div key={row.statusId} className="flex justify-between gap-2">
								<span>{row.statusName}</span>
								<span className="tnum">{row.count}</span>
							</div>
						))}
						{detail.drilldowns.byPriority.map((row) => (
							<div key={row.priority} className="flex justify-between gap-2">
								<span>{t(`tasks.priority.${row.priority}` as never)}</span>
								<span className="tnum">{row.count}</span>
							</div>
						))}
						{detail.drilldowns.byLabel.map((row) => {
							const label = engine.collections.labels.get(row.labelId)
							return (
								<div key={row.labelId} className="flex justify-between gap-2">
									<span>{label?.name ?? row.labelId.slice(0, 8)}</span>
									<span className="tnum">{row.count}</span>
								</div>
							)
						})}
					</div>
				</div>
				<div className="space-y-2">
					<h3 className="text-sm font-semibold">{t('projects.modules.related-pages')}</h3>
					{detail.pages.length === 0 ? (
						<p className="text-xs text-muted-foreground">{t('projects.modules.no-pages')}</p>
					) : (
						<ul className="space-y-1">
							{detail.pages.map((page) => (
								<li key={page.pageId}>
									<button
										type="button"
										className="text-left text-sm hover:underline"
										onClick={() => navigateToDoc(page.slug)}
									>
										{page.icon ? `${page.icon} ` : ''}
										{page.title}
									</button>
								</li>
							))}
						</ul>
					)}
					{module.links.length > 0 ? (
						<ul className="space-y-1">
							{module.links.map((link) => (
								<li key={link.url}>
									<a
										href={link.url}
										target="_blank"
										rel="noopener noreferrer"
										className="text-sm text-primary hover:underline"
									>
										{link.title}
									</a>
								</li>
							))}
						</ul>
					) : null}
				</div>
			</section>

			<section className="space-y-2">
				<h3 className="text-sm font-semibold">{t('projects.modules.activity')}</h3>
				{detail.recentActivity.length === 0 ? (
					<p className="text-xs text-muted-foreground">{t('projects.modules.no-activity')}</p>
				) : (
					<ul className="space-y-1 text-xs">
						{detail.recentActivity.map((row) => (
							<li key={String(row['id'])} className="rounded border border-border px-2 py-1">
								<span className="font-medium">{String(row['kind'] ?? 'activity')}</span>{' '}
								<span className="text-muted-foreground">{String(row['createdAt'] ?? '')}</span>
							</li>
						))}
					</ul>
				)}
			</section>

			<ModuleEditorDialog
				project={project}
				state={editorOpen}
				members={members}
				onClose={() => setEditorOpen(null)}
				onSubmit={async (form, target) => {
					if (!target) return
					try {
						await api.updateModule(project.id, target.id, {
							name: form.name.trim(),
							description: form.description,
							status: form.status,
							leadUserId: form.leadUserId,
							memberIds: form.memberIds,
							startDate: form.startDate || null,
							endDate: form.endDate || null,
							links: form.links,
							version: target.version
						})
						await engine.syncNow().catch(() => {})
						setEditorOpen(null)
						await load()
						pushToast({ tone: 'success', title: t('projects.modules.saved') })
					} catch (err) {
						pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
					}
				}}
			/>
		</div>
	)
}

export function moduleStatusFromCategory(category: ProjectStatusDto['category'] | undefined): ModuleStatus {
	if (category === 'completed') return 'completed'
	if (category === 'cancelled') return 'cancelled'
	if (category === 'started') return 'in_progress'
	return 'planned'
}
