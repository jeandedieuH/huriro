import type {
	CycleDto,
	LabelDto,
	ProjectMilestoneDto,
	ProjectStatusDto,
	RelationKind,
	TaskCommentDto,
	TaskDto,
	TaskGithubLinkDto,
	TaskRelationDto,
	UpdateTaskBody
} from '@huriro/contracts'
import { taskWebHref } from '@huriro/contracts'
import { type MessageId, t } from '@huriro/i18n'
import { useSyncInvalidation } from '@huriro/sync-client'
import {
	AlertTriangle,
	ExternalLink,
	GitBranch,
	Link2,
	MessageSquare,
	Plus,
	RefreshCw,
	Trash2,
	X
} from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Badge, type BadgeProps } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { AvailabilityWarningBanner } from '@/features/availability/components/availability-warning-banner'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useOptionalWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { EntityLinksSection, EntityPeek } from './entity-links'

const LazyRichTextEditor = lazy(() =>
	import('./rich-text-editor/rich-text-editor').then((module) => ({ default: module.RichTextEditor }))
)

const TRIAGE_STATUS_KEYS: Record<TaskDto['triageStatus'], MessageId> = {
	none: 'tasks.triagestatus.none',
	pending: 'tasks.triagestatus.pending',
	accepted: 'tasks.triagestatus.accepted',
	snoozed: 'tasks.triagestatus.snoozed',
	declined: 'tasks.triagestatus.declined',
	merged: 'tasks.triagestatus.merged'
}

const TRIAGE_STATUS_TONES: Record<TaskDto['triageStatus'], NonNullable<BadgeProps['tone']>> = {
	none: 'outline',
	pending: 'warning',
	accepted: 'success',
	snoozed: 'info',
	declined: 'danger',
	merged: 'secondary'
}

const SOURCE_KIND_KEYS: Record<TaskDto['sourceKind'], MessageId> = {
	manual: 'tasks.source.manual',
	mail: 'tasks.source.mail',
	chat: 'tasks.source.chat',
	form: 'tasks.source.form',
	github: 'tasks.source.github',
	gitlab: 'tasks.source.gitlab',
	api: 'tasks.source.api',
	agent: 'tasks.source.agent'
}

export interface TaskDetailPanelProps {
	readonly task: TaskDto
	readonly allTasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly labels: readonly LabelDto[]
	readonly cycles?: readonly CycleDto[]
	readonly milestones?: readonly ProjectMilestoneDto[]
	readonly members: readonly WorkspaceMemberSummary[]
	readonly api: TaskApiBridge
	readonly onUpdateTask: (taskId: string, patch: Omit<UpdateTaskBody, 'version'>) => Promise<void>
	readonly onCreateSubTask: (parentId: string, title: string) => Promise<void>
	readonly onDeleteTask: (taskId: string) => Promise<void>
}

// Server responses and change-feed refetches can overlap — keyed dedupe
// keeps the newest copy of each comment instead of rendering duplicates.
function dedupeComments(list: readonly TaskCommentDto[]): TaskCommentDto[] {
	const byId = new Map<string, TaskCommentDto>()
	for (const c of list) byId.set(c.id, c)
	return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
}

export function TaskDetailPanel({
	task,
	allTasks,
	statuses,
	labels,
	cycles = [],
	milestones = [],
	members,
	api,
	onUpdateTask,
	onCreateSubTask,
	onDeleteTask
}: TaskDetailPanelProps) {
	const setDetailPanelOpen = useUiStore((s) => s.setDetailPanelOpen)
	const boot = useOptionalWorkspace()
	const workspaceId = boot?.workspaceId ?? task.workspaceId
	const selectTask = useUiStore((s) => s.selectTask)
	const pushToast = useUiStore((s) => s.pushToast)

	const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
	const [titleDraft, setTitleDraft] = useState(task.title)
	const [estimateDraft, setEstimateDraft] = useState(
		task.estimate !== null && task.estimate !== undefined ? String(task.estimate) : ''
	)
	const [subTitle, setSubTitle] = useState('')
	const [commentBody, setCommentBody] = useState('')
	const [comments, setComments] = useState<TaskCommentDto[]>([])
	const [relations, setRelations] = useState<TaskRelationDto[]>([])
	const [githubLinks, setGithubLinks] = useState<TaskGithubLinkDto[]>([])
	const [retryingLinkId, setRetryingLinkId] = useState<string | null>(null)
	const [relTargetId, setRelTargetId] = useState('')
	const [relKind, setRelKind] = useState<RelationKind>('relates_to')
	// comments and relations fail SEPARATELY — a degraded comments API
	// must never hide relations or vice versa, and both surfaces retry.
	const [commentsError, setCommentsError] = useState(false)
	const [relationsError, setRelationsError] = useState(false)
	const [commentSubmitting, setCommentSubmitting] = useState(false)
	const [commentSubmitError, setCommentSubmitError] = useState(false)
	const [relationSubmitting, setRelationSubmitting] = useState(false)
	const [relationSubmitError, setRelationSubmitError] = useState(false)

	useEffect(() => {
		setTitleDraft(task.title)
	}, [task.title])

	useEffect(() => {
		setEstimateDraft(task.estimate !== null && task.estimate !== undefined ? String(task.estimate) : '')
	}, [task.estimate])

	const loadComments = useCallback(() => {
		return api
			.listComments(task.id)
			.then((c) => {
				setComments(dedupeComments(c))
				setCommentsError(false)
			})
			.catch(() => setCommentsError(true))
	}, [api, task.id])

	const loadRelations = useCallback(() => {
		return api
			.listRelations(task.id)
			.then((r) => {
				setRelations(r)
				setRelationsError(false)
			})
			.catch(() => setRelationsError(true))
	}, [api, task.id])

	useEffect(() => {
		let cancelled = false
		void api.listComments(task.id).then(
			(c) => {
				if (cancelled) return
				setComments(dedupeComments(c))
				setCommentsError(false)
			},
			() => {
				if (!cancelled) setCommentsError(true)
			}
		)
		void api.listRelations(task.id).then(
			(r) => {
				if (cancelled) return
				setRelations(r)
				setRelationsError(false)
			},
			() => {
				if (!cancelled) setRelationsError(true)
			}
		)
		void api
			.listTaskGithubLinks(task.id)
			.catch(() => [] as TaskGithubLinkDto[])
			.then((g) => {
				if (!cancelled) setGithubLinks(g)
			})
		return () => {
			cancelled = true
		}
	}, [api, task.id])

	// ADR-0037: task_comment change rows carry the full comment DTO —
	// refetch when one targets this task (or on resync). Relations ride the
	// tier-2 scoped feed; entity_link rows use targetType/targetId in scope
	// but the simplest correct invalidation is to refetch on any task-scoped
	// comment/relation burst, trailing-debounced by the hook.
	useSyncInvalidation(
		(change) =>
			change.entity === 'task_comment' && (change.data as { taskId?: string } | null)?.taskId === task.id,
		() => void loadComments()
	)
	useSyncInvalidation(
		(change) => change.entity === 'entity_link',
		() => void loadRelations()
	)

	async function handleRetryGithubPush(linkId: string) {
		setRetryingLinkId(linkId)
		try {
			const updated = await api.retryTaskGithubPush(linkId)
			setGithubLinks((prev) => prev.map((l) => (l.id === linkId ? updated : l)))
		} finally {
			setRetryingLinkId(null)
		}
	}

	const projectStatuses = statuses.filter((s) => s.projectId === task.projectId)
	const projectCycles = cycles.filter((c) => c.projectId === task.projectId)
	const projectMilestones = milestones.filter((m) => m.projectId === task.projectId)
	const subTasks = allTasks.filter((i) => i.parentId === task.id)
	const relateCandidates = allTasks.filter((i) => i.id !== task.id)

	return (
		<aside
			aria-label={t('tasks.detail.title')}
			className="flex h-full w-96 shrink-0 flex-col border-l border-border bg-card text-card-foreground"
		>
			<header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
				<div className="flex flex-wrap items-center gap-1.5">
					<span className="font-mono text-xs font-semibold text-muted-foreground tnum">
						{task.identifier}
					</span>
					{task.triageStatus !== 'none' ? (
						<Badge tone={TRIAGE_STATUS_TONES[task.triageStatus]}>
							{t(TRIAGE_STATUS_KEYS[task.triageStatus])}
						</Badge>
					) : null}
					{task.sourceKind !== 'manual' ? (
						<Badge tone="outline">{t(SOURCE_KIND_KEYS[task.sourceKind])}</Badge>
					) : null}
				</div>
				<div className="flex items-center gap-1">
					<Button
						size="icon"
						tone="ghost"
						aria-label={t('tasks.detail.copy-link')}
						onClick={() => {
							// Canonical form incl workspace hint (§3.6) — recipients in
							// other workspaces get the mismatch guard, never a wrong hit.
							const href = taskWebHref(workspaceId, task.identifier)
							void navigator.clipboard.writeText(new URL(href, window.location.origin).toString())
							pushToast({ title: t('tasks.detail.link-copied'), tone: 'success' })
						}}
					>
						<Link2 className="size-4" aria-hidden />
					</Button>
					<Button
						size="icon"
						tone="ghost"
						aria-label={t('tasks.detail.delete')}
						onClick={() => setConfirmDeleteOpen(true)}
					>
						<Trash2 className="size-4 text-destructive" aria-hidden />
					</Button>
					<Button
						size="icon"
						tone="ghost"
						aria-label={t('common.close')}
						onClick={() => setDetailPanelOpen(false)}
					>
						<X className="size-4" aria-hidden />
					</Button>
				</div>
			</header>

			<div className="flex-1 space-y-5 overflow-y-auto p-4">
				{/* Title */}
				<div>
					<label htmlFor="detail-task-title" className="sr-only">
						{t('tasks.create.title-label')}
					</label>
					<Input
						id="detail-task-title"
						value={titleDraft}
						onChange={(ev) => setTitleDraft(ev.target.value)}
						onBlur={() => {
							const trimmed = titleDraft.trim()
							if (trimmed && trimmed !== task.title) {
								void onUpdateTask(task.id, { title: trimmed })
							}
						}}
						className="border-transparent px-1 text-base font-semibold hover:border-input focus-visible:border-input"
					/>
				</div>

				{/* Core properties */}
				<div className="grid grid-cols-2 gap-3 text-xs">
					<div className="space-y-1">
						<span className="font-medium text-muted-foreground">{t('tasks.detail.status')}</span>
						<Select
							value={task.statusId}
							onValueChange={(value) => void onUpdateTask(task.id, { statusId: value })}
						>
							<SelectTrigger aria-label={t('tasks.detail.status')} className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{projectStatuses.map((s) => (
									<SelectItem key={s.id} value={s.id}>
										{s.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="space-y-1">
						<span className="font-medium text-muted-foreground">{t('tasks.detail.priority')}</span>
						<Select
							value={String(task.priority)}
							onValueChange={(value) => void onUpdateTask(task.id, { priority: Number(value) })}
						>
							<SelectTrigger aria-label={t('tasks.detail.priority')} className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="0">{t('tasks.priority.0')}</SelectItem>
								<SelectItem value="1">{t('tasks.priority.1')}</SelectItem>
								<SelectItem value="2">{t('tasks.priority.2')}</SelectItem>
								<SelectItem value="3">{t('tasks.priority.3')}</SelectItem>
								<SelectItem value="4">{t('tasks.priority.4')}</SelectItem>
							</SelectContent>
						</Select>
					</div>

					<div className="col-span-2 space-y-1">
						<span className="font-medium text-muted-foreground">{t('tasks.detail.assignee')}</span>
						<Select
							value={task.assigneeId ?? 'unassigned'}
							onValueChange={(value) =>
								void onUpdateTask(
									task.id,
									value === 'unassigned'
										? { assigneeId: null, assigneeType: null }
										: { assigneeId: value, assigneeType: 'user' }
								)
							}
						>
							<SelectTrigger aria-label={t('tasks.detail.assignee')} className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="unassigned">{t('tasks.detail.unassigned')}</SelectItem>
								{members.map((m) => (
									<SelectItem key={m.userId} value={m.userId}>
										{m.displayName}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<AvailabilityWarningBanner
							userId={task.assigneeId}
							displayName={members.find((m) => m.userId === task.assigneeId)?.displayName}
							onAssignDelegate={(delegateUserId) =>
								void onUpdateTask(task.id, { assigneeId: delegateUserId, assigneeType: 'user' })
							}
						/>
					</div>

					{projectCycles.length > 0 || task.cycleId !== null ? (
						<div className="space-y-1">
							<span className="font-medium text-muted-foreground">{t('tasks.create.cycle-label')}</span>
							<Select
								value={task.cycleId ?? 'none'}
								onValueChange={(value) => {
									// a rejected cycle write is visible — never silent.
									void onUpdateTask(task.id, { cycleId: value === 'none' ? null : value }).catch(() => {
										pushToast({ title: t('tasks.detail.cycle-update-failed'), tone: 'danger' })
									})
								}}
							>
								<SelectTrigger aria-label={t('tasks.create.cycle-label')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">{t('tasks.bulk.no-cycle')}</SelectItem>
									{projectCycles.map((c) => (
										<SelectItem key={c.id} value={c.id}>
											{c.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					) : null}

					{projectMilestones.length > 0 || task.milestoneId !== null ? (
						<div className="space-y-1">
							<span className="font-medium text-muted-foreground">{t('tasks.create.milestone-label')}</span>
							<Select
								value={task.milestoneId ?? 'none'}
								onValueChange={(value) =>
									void onUpdateTask(task.id, { milestoneId: value === 'none' ? null : value })
								}
							>
								<SelectTrigger aria-label={t('tasks.create.milestone-label')} className="h-8 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">{t('tasks.create.no-milestone')}</SelectItem>
									{projectMilestones.map((m) => (
										<SelectItem key={m.id} value={m.id}>
											{m.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					) : null}

					<div className="space-y-1">
						<label htmlFor="detail-task-start-date" className="font-medium text-muted-foreground">
							{t('tasks.create.start-date')}
						</label>
						<DatePicker
							id="detail-task-start-date"
							value={task.startDate ?? ''}
							clearable
							onChange={(val) => void onUpdateTask(task.id, { startDate: val || null })}
						/>
					</div>

					<div className="space-y-1">
						<label htmlFor="detail-task-due-date" className="font-medium text-muted-foreground">
							{t('tasks.create.due-date')}
						</label>
						<DatePicker
							id="detail-task-due-date"
							value={task.dueDate ?? ''}
							clearable
							onChange={(val) => void onUpdateTask(task.id, { dueDate: val || null })}
						/>
					</div>

					<div className="col-span-2 space-y-1">
						<label htmlFor="detail-task-estimate" className="font-medium text-muted-foreground">
							{t('tasks.create.estimate')}
						</label>
						<Input
							id="detail-task-estimate"
							type="number"
							min={0}
							step="any"
							value={estimateDraft}
							onChange={(ev) => setEstimateDraft(ev.target.value)}
							onBlur={() => {
								const trimmed = estimateDraft.trim()
								if (trimmed === '') {
									if (task.estimate !== null) void onUpdateTask(task.id, { estimate: null })
									return
								}
								const parsed = Number(trimmed)
								const currentEstimate = task.estimate === null ? null : Number(task.estimate)
								if (Number.isFinite(parsed) && parsed >= 0 && parsed !== currentEstimate) {
									void onUpdateTask(task.id, { estimate: parsed })
								}
							}}
							placeholder={t('tasks.create.estimate-placeholder')}
							className="h-8 text-xs"
						/>
					</div>
				</div>

				{/* Labels */}
				{labels.length > 0 ? (
					<div className="space-y-1.5">
						<p className="text-xs font-medium text-muted-foreground">{t('tasks.detail.labels')}</p>
						<div className="flex flex-wrap gap-1.5">
							{labels.map((label) => {
								const active = task.labelIds.includes(label.id)
								return (
									<button
										key={label.id}
										type="button"
										onClick={() => {
											const next = active
												? task.labelIds.filter((id) => id !== label.id)
												: [...task.labelIds, label.id]
											void onUpdateTask(task.id, { labelIds: next })
										}}
									>
										<Badge tone={active ? 'info' : 'outline'}>{label.name}</Badge>
									</button>
								)
							})}
						</div>
					</div>
				) : null}

				{/* Description */}
				<div className="space-y-1.5">
					<span id="detail-task-desc-label" className="block text-xs font-medium text-muted-foreground">
						{t('tasks.detail.description')}
					</span>
					<Suspense
						fallback={<div className="h-36 rounded-md border border-input bg-muted/20" aria-hidden />}
					>
						<LazyRichTextEditor
							id="detail-task-desc"
							value={task.description}
							fallbackText={task.descriptionText}
							placeholder={t('tasks.richtext.placeholder')}
							ariaLabelledBy="detail-task-desc-label"
							onBlur={(next) => {
								const documentChanged =
									JSON.stringify(next.document) !== JSON.stringify(task.description ?? null)
								if (next.text !== task.descriptionText || documentChanged) {
									void onUpdateTask(task.id, { description: next.document, descriptionText: next.text })
								}
							}}
						/>
					</Suspense>
				</div>

				<Separator />

				{/* Subtasks */}
				<div className="space-y-2">
					<h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						{t('tasks.detail.sub-tasks')} ({subTasks.length})
					</h3>
					{subTasks.map((sub) => (
						<EntityPeek key={sub.id} type="task" id={sub.id} triggerClassName="flex w-full">
							<button
								type="button"
								onClick={() => selectTask(sub.id, true)}
								className="flex w-full items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-left text-xs hover:bg-accent"
							>
								<span className="font-mono text-muted-foreground tnum">{sub.identifier}</span>
								<span className="truncate font-medium">{sub.title}</span>
							</button>
						</EntityPeek>
					))}
					<form
						onSubmit={(ev) => {
							ev.preventDefault()
							const trimmed = subTitle.trim()
							if (!trimmed) return
							void onCreateSubTask(task.id, trimmed).then(() => setSubTitle(''))
						}}
						className="flex gap-1.5"
					>
						<Input
							value={subTitle}
							onChange={(ev) => setSubTitle(ev.target.value)}
							placeholder={t('tasks.detail.sub-task-placeholder')}
							className="h-8 text-xs"
						/>
						<Button
							size="icon"
							tone="outline"
							type="submit"
							className="size-8"
							aria-label={t('tasks.detail.add-sub-task')}
						>
							<Plus className="size-3.5" aria-hidden />
						</Button>
					</form>
				</div>

				<Separator />

				{/* Relations */}
				<div className="space-y-2">
					<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						<Link2 className="size-3.5" aria-hidden />
						<span>{t('tasks.detail.relations')}</span>
					</h3>
					{relations.map((rel) => {
						const otherId = rel.sourceTaskId === task.id ? rel.targetTaskId : rel.sourceTaskId
						const other = allTasks.find((i) => i.id === otherId)
						return (
							<div
								key={rel.id}
								className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5 text-xs"
							>
								<span className="text-muted-foreground">{rel.kind}</span>
								<EntityPeek type="task" id={otherId}>
									<button
										type="button"
										onClick={() => other && selectTask(other.id, true)}
										className="font-mono font-medium hover:underline tnum"
									>
										{other?.identifier ?? otherId.slice(0, 8)}
									</button>
								</EntityPeek>
							</div>
						)
					})}
					{relateCandidates.length > 0 ? (
						<form
							onSubmit={(ev) => {
								ev.preventDefault()
								// concurrent-submit guard; failure is visible and the
								// chosen target is preserved for retry.
								if (!relTargetId || relationSubmitting) return
								setRelationSubmitting(true)
								setRelationSubmitError(false)
								void api
									.createRelation(task.id, relTargetId, relKind)
									.then((created) => {
										setRelations((prev) => [...prev.filter((r) => r.id !== created.id), created])
										setRelTargetId('')
									})
									.catch(() => setRelationSubmitError(true))
									.finally(() => setRelationSubmitting(false))
							}}
							className="flex gap-1.5"
						>
							<Select value={relKind} onValueChange={(v) => setRelKind(v as RelationKind)}>
								<SelectTrigger aria-label={t('tasks.detail.relations')} className="h-8 w-28 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="blocks">{t('tasks.detail.relation-blocks')}</SelectItem>
									<SelectItem value="relates_to">{t('tasks.detail.relation-relates-to')}</SelectItem>
									<SelectItem value="duplicates">{t('tasks.detail.relation-duplicate-of')}</SelectItem>
								</SelectContent>
							</Select>
							<Select value={relTargetId} onValueChange={setRelTargetId}>
								<SelectTrigger aria-label={t('tasks.detail.add-relation')} className="h-8 flex-1 text-xs">
									<SelectValue placeholder={t('tasks.detail.add-relation')} />
								</SelectTrigger>
								<SelectContent>
									{relateCandidates.map((cand) => (
										<SelectItem key={cand.id} value={cand.id}>
											{cand.identifier} · {cand.title}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<Button
								size="icon"
								tone="outline"
								type="submit"
								className="size-8"
								disabled={!relTargetId || relationSubmitting}
								aria-label={t('tasks.detail.add-relation')}
							>
								<Plus className="size-3.5" aria-hidden />
							</Button>
						</form>
					) : null}
					{relationSubmitError ? (
						<p role="alert" className="text-xs text-destructive">
							{t('tasks.detail.relation-failed')}
						</p>
					) : null}
					{relationsError ? (
						<div
							role="alert"
							className="flex items-center justify-between gap-2 rounded bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
						>
							<span>{t('tasks.detail.relations-load-failed')}</span>
							<Button
								size="sm"
								tone="outline"
								type="button"
								className="h-6 px-2 text-xs"
								onClick={() => void loadRelations()}
							>
								{t('tasks.detail.retry')}
							</Button>
						</div>
					) : null}
				</div>

				<Separator />

				{/* GitHub Two-Way Sync Links */}
				{githubLinks.length > 0 ? (
					<>
						<div className="space-y-2">
							<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
								<GitBranch className="size-3.5" aria-hidden />
								<span>{t('tasks.github.title')}</span>
							</h3>
							{githubLinks.map((link) => (
								<div
									key={link.id}
									className="space-y-1.5 rounded-md border border-border bg-muted/30 p-2.5 text-xs"
								>
									<div className="flex items-center justify-between gap-2">
										<a
											href={link.githubUrl}
											target="_blank"
											rel="noopener noreferrer"
											className="inline-flex items-center gap-1 font-mono font-medium hover:underline"
										>
											<span>
												{link.repoFullName}#{link.githubIssueNumber}
											</span>
											<ExternalLink className="size-3" aria-hidden />
										</a>
										<Badge tone={link.syncState === 'push_failed' ? 'danger' : 'secondary'}>
											{link.syncState === 'push_failed'
												? t('tasks.github.push-failed')
												: t('tasks.github.synced')}
										</Badge>
									</div>
									{link.syncState === 'push_failed' ? (
										<div
											role="alert"
											className="flex items-center justify-between gap-2 rounded bg-destructive/10 px-2 py-1.5 text-destructive"
										>
											<span className="flex min-w-0 items-center gap-1">
												<AlertTriangle className="size-3.5 shrink-0" aria-hidden />
												<span className="truncate">
													{link.lastSyncError ?? t('tasks.github.push-failed')}
												</span>
											</span>
											<Button
												size="sm"
												tone="outline"
												type="button"
												loading={retryingLinkId === link.id}
												onClick={() => void handleRetryGithubPush(link.id)}
											>
												<RefreshCw className="size-3" aria-hidden />
												<span>{t('tasks.github.retry')}</span>
											</Button>
										</div>
									) : null}
								</div>
							))}
						</div>
						<Separator />
					</>
				) : null}

				<EntityLinksSection taskId={task.id} />

				<Separator />

				{/* Comments */}
				<div className="space-y-2">
					<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						<MessageSquare className="size-3.5" aria-hidden />
						<span>
							{t('tasks.detail.comments')} ({comments.length})
						</span>
					</h3>
					{commentsError ? (
						<div
							role="alert"
							className="flex items-center justify-between gap-2 rounded bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
						>
							<span>{t('tasks.detail.comments-load-failed')}</span>
							<Button
								size="sm"
								tone="outline"
								type="button"
								className="h-6 px-2 text-xs"
								onClick={() => void loadComments()}
							>
								{t('tasks.detail.retry')}
							</Button>
						</div>
					) : comments.length === 0 ? (
						<p className="text-xs text-muted-foreground">{t('tasks.detail.no-comments')}</p>
					) : (
						comments.map((c) => {
							const author = members.find((m) => m.userId === c.authorId)
							const edited = c.updatedAt !== c.createdAt
							return (
								<div key={c.id} className="rounded-md border border-border bg-muted/40 p-2.5 text-xs">
									<div className="mb-1 flex items-center justify-between gap-2 text-muted-foreground">
										<span className="font-medium">
											{author?.displayName ?? author?.email ?? c.authorId.slice(0, 8)}
										</span>
										<time dateTime={c.createdAt}>
											{new Date(c.createdAt).toLocaleString()}
											{edited ? ` (${t('tasks.detail.comment-edited')})` : ''}
										</time>
									</div>
									<p className="text-foreground">{c.bodyText}</p>
								</div>
							)
						})
					)}
					<form
						onSubmit={(ev) => {
							ev.preventDefault()
							// concurrent-submit guard; on failure the draft stays in
							// the box and the error is visible — no silent loss.
							const trimmed = commentBody.trim()
							if (!trimmed || commentSubmitting) return
							setCommentSubmitting(true)
							setCommentSubmitError(false)
							void api
								.createComment(task.id, trimmed)
								.then((created) => {
									setComments((prev) => dedupeComments([...prev, created]))
									setCommentBody('')
								})
								.catch(() => setCommentSubmitError(true))
								.finally(() => setCommentSubmitting(false))
						}}
						className="space-y-2"
					>
						<Textarea
							value={commentBody}
							onChange={(ev) => setCommentBody(ev.target.value)}
							placeholder={t('tasks.detail.comment-placeholder')}
							rows={2}
						/>
						{commentSubmitError ? (
							<p role="alert" className="text-xs text-destructive">
								{t('tasks.detail.comment-failed')}
							</p>
						) : null}
						<div className="flex justify-end">
							<Button
								size="sm"
								type="submit"
								disabled={!commentBody.trim() || commentSubmitting}
								loading={commentSubmitting}
							>
								{t('tasks.detail.add-comment')}
							</Button>
						</div>
					</form>
				</div>

				<Dialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>{t('tasks.detail.delete-confirm-title')}</DialogTitle>
							<DialogDescription>
								{t('tasks.detail.delete-confirm-hint', { identifier: task.identifier })}
							</DialogDescription>
						</DialogHeader>
						<DialogFooter>
							<Button type="button" tone="outline" onClick={() => setConfirmDeleteOpen(false)}>
								{t('common.cancel')}
							</Button>
							<Button
								type="button"
								tone="destructive"
								onClick={() => {
									setConfirmDeleteOpen(false)
									void onDeleteTask(task.id)
								}}
							>
								{t('tasks.detail.delete')}
							</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</div>
		</aside>
	)
}
