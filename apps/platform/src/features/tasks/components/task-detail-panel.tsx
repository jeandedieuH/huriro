import type {
	CycleDto,
	DuplicateTaskBody,
	LabelDto,
	MoveTaskPreviewDto,
	ProjectMilestoneDto,
	ProjectStatusDto,
	RelationKind,
	TaskActivityDto,
	TaskAttachmentDto,
	TaskCommentDto,
	TaskDto,
	TaskGithubLinkDto,
	TaskLinkDto,
	TaskPageSummaryDto,
	TaskRelationDto,
	TaskSubscriptionDto,
	UpdateTaskBody
} from '@huriro/contracts'
import { taskWebHref } from '@huriro/contracts/task-links'
import { comparePositions } from '@huriro/domain'
import { type MessageId, t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import {
	AlertTriangle,
	Bell,
	BellOff,
	BookOpen,
	Copy,
	ExternalLink,
	FileText,
	GitBranch,
	Link2,
	MessageSquare,
	Minimize2,
	Move,
	Paperclip,
	Pencil,
	Plus,
	RefreshCw,
	Reply,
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
import { navigateToDoc } from '@/lib/navigation'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useOptionalWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { TaskDetailScopedAi } from './ai/task-detail-scoped-ai'
import { EntityLinksSection, EntityPeek } from './entity-links'

const LazyRichTextEditor = lazy(() =>
	import('./rich-text-editor/rich-text-editor').then((module) => ({ default: module.RichTextEditor }))
)
const LazySecondaryAssigneesSection = lazy(() =>
	import('./task-advanced-sections').then((module) => ({ default: module.SecondaryAssigneesSection }))
)
const LazyTaskTypePropertiesSection = lazy(() =>
	import('./task-advanced-sections').then((module) => ({ default: module.TaskTypePropertiesSection }))
)
const LazyTaskWorklogsSection = lazy(() =>
	import('./task-advanced-sections').then((module) => ({ default: module.TaskWorklogsSection }))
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
	/** Shared model supports side panel, focused overlay and full-page presentations. */
	readonly presentation?: 'panel' | 'modal' | 'page' | undefined
	readonly onClose?: (() => void) | undefined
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
	onDeleteTask,
	presentation = 'panel',
	onClose
}: TaskDetailPanelProps) {
	const setDetailPanelOpen = useUiStore((s) => s.setDetailPanelOpen)
	const boot = useOptionalWorkspace()
	const workspaceId = boot?.workspaceId ?? task.workspaceId
	const selectTask = useUiStore((s) => s.selectTask)
	const pushToast = useUiStore((s) => s.pushToast)
	const engine = useSyncEngine()
	const projectModules = useCollectionItems(engine.collections.projectModules).filter(
		(module) => module.projectId === task.projectId && module.archivedAt === null
	)
	const docPages = useCollectionItems(engine.collections.docPages).filter((page) => page.archivedAt === null)
	const [expanded, setExpanded] = useState(presentation !== 'panel')
	const [modulesError, setModulesError] = useState(false)
	const [parentError, setParentError] = useState(false)
	const [duplicateOpen, setDuplicateOpen] = useState(false)
	const [duplicateTitle, setDuplicateTitle] = useState('')
	const [duplicateInclude, setDuplicateInclude] = useState({
		description: true,
		priority: true,
		assignee: false,
		dates: false,
		estimate: true,
		labels: true,
		parent: false,
		cycle: true,
		milestone: true,
		modules: true
	})
	const [duplicating, setDuplicating] = useState(false)
	const [moveOpen, setMoveOpen] = useState(false)
	const [moveTargetId, setMoveTargetId] = useState('')
	const [movePreview, setMovePreview] = useState<MoveTaskPreviewDto | null>(null)
	const [moveError, setMoveError] = useState(false)
	const [moving, setMoving] = useState(false)
	const [attachments, setAttachments] = useState<TaskAttachmentDto[]>([])
	const [attachmentsError, setAttachmentsError] = useState(false)
	const [uploading, setUploading] = useState(false)
	const [taskLinks, setTaskLinks] = useState<TaskLinkDto[]>([])
	const [linksError, setLinksError] = useState(false)
	const [linkTitle, setLinkTitle] = useState('')
	const [linkUrl, setLinkUrl] = useState('')
	const [taskPages, setTaskPages] = useState<TaskPageSummaryDto[]>([])
	const [pagesError, setPagesError] = useState(false)
	const [pagePickId, setPagePickId] = useState('')
	const [activity, setActivity] = useState<TaskActivityDto[]>([])
	const [activityCursor, setActivityCursor] = useState<string | null>(null)
	const [activityError, setActivityError] = useState(false)
	const [activityTab, setActivityTab] = useState<'all' | 'comments' | 'activity'>('all')
	const [subscription, setSubscription] = useState<TaskSubscriptionDto | null>(null)
	const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
	const [editCommentDraft, setEditCommentDraft] = useState('')
	const [replyToId, setReplyToId] = useState<string | null>(null)
	const [commentActionError, setCommentActionError] = useState<string | null>(null)
	const [addingModuleId, setAddingModuleId] = useState<string | null>(null)
	const projects = useCollectionItems(engine.collections.projects).filter(
		(project) => project.archivedAt === null && project.id !== task.projectId
	)
	const currentMemberRole = members.find((member) => member.userId === boot?.currentUserId)?.role
	const canAssignAgents = currentMemberRole !== undefined && currentMemberRole !== 'guest'
	const [agents, setAgents] = useState<readonly { readonly id: string; readonly name: string }[]>([])
	useEffect(() => {
		if (!canAssignAgents) return
		let cancelled = false
		void api
			.listAgents()
			.then((rows) => {
				if (!cancelled) {
					setAgents(
						rows
							.filter((agent) => agent.status === 'active')
							.map((agent) => ({ id: agent.id, name: agent.name }))
					)
				}
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [api, canAssignAgents])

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

	const loadAttachments = useCallback(() => {
		return api
			.listTaskAttachments(task.id)
			.then((rows) => {
				setAttachments(rows)
				setAttachmentsError(false)
			})
			.catch(() => setAttachmentsError(true))
	}, [api, task.id])

	const loadLinks = useCallback(() => {
		return api
			.listTaskLinks(task.id)
			.then((rows) => {
				setTaskLinks(rows)
				setLinksError(false)
			})
			.catch(() => setLinksError(true))
	}, [api, task.id])

	const loadPages = useCallback(() => {
		return api
			.listTaskPages(task.id)
			.then((rows) => {
				setTaskPages(rows)
				setPagesError(false)
			})
			.catch(() => setPagesError(true))
	}, [api, task.id])

	const loadActivity = useCallback(
		(cursor?: string, append = false) => {
			return api
				.listTaskActivity(task.id, cursor, 50)
				.then((page) => {
					setActivity((prev) => (append ? [...prev, ...page.data] : page.data))
					setActivityCursor(page.nextCursor)
					setActivityError(false)
				})
				.catch(() => setActivityError(true))
		},
		[api, task.id]
	)

	useEffect(() => {
		let cancelled = false
		void api.getTaskSubscription(task.id).then(
			(sub) => {
				if (!cancelled) setSubscription(sub)
			},
			() => {}
		)
		void loadAttachments()
		void loadLinks()
		void loadPages()
		void loadActivity()
		return () => {
			cancelled = true
		}
	}, [api, loadActivity, loadAttachments, loadLinks, loadPages, task.id])

	// Refetch activity on any task change/invalidating hint while this detail is open.
	useSyncInvalidation(
		(change) => change.entity === 'task_activity' || change.entity === 'task',
		() => {
			void loadActivity()
		}
	)

	async function toggleModule(moduleId: string) {
		if (addingModuleId) return
		const current = task.moduleIds ?? []
		const next = current.includes(moduleId) ? current.filter((id) => id !== moduleId) : [...current, moduleId]
		setAddingModuleId(moduleId)
		setModulesError(false)
		try {
			await api.setTaskModules(task.id, { moduleIds: next, version: task.version })
			await engine.syncNow().catch(() => {})
		} catch {
			setModulesError(true)
		} finally {
			setAddingModuleId(null)
		}
	}

	async function changeParent(value: string) {
		setParentError(false)
		try {
			await onUpdateTask(task.id, { parentId: value === 'none' ? null : value })
		} catch {
			setParentError(true)
		}
	}

	async function submitDuplicate() {
		if (duplicating) return
		setDuplicating(true)
		try {
			const body: DuplicateTaskBody = {
				...(duplicateTitle.trim() ? { title: duplicateTitle.trim() } : {}),
				include: duplicateInclude
			}
			const created = await api.duplicateTask(task.id, body)
			await engine.syncNow().catch(() => {})
			setDuplicateOpen(false)
			setDuplicateTitle('')
			selectTask(created.id, true)
			pushToast({
				tone: 'success',
				title: t('tasks.detail.duplicated-toast', { identifier: created.identifier })
			})
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setDuplicating(false)
		}
	}

	async function loadMovePreview(projectId: string) {
		setMoveTargetId(projectId)
		setMovePreview(null)
		setMoveError(false)
		if (!projectId) return
		try {
			const preview = await api.previewTaskMove(task.id, { projectId })
			setMovePreview(preview)
		} catch {
			setMoveError(true)
		}
	}

	async function confirmMove() {
		if (!movePreview || moving) return
		setMoving(true)
		try {
			await onUpdateTask(task.id, {
				projectId: movePreview.targetProjectId,
				statusId: movePreview.targetStatusId,
				cycleId: null,
				milestoneId: null,
				parentId: null
			})
			await engine.syncNow().catch(() => {})
			setMoveOpen(false)
			setMovePreview(null)
			setMoveTargetId('')
			pushToast({ tone: 'success', title: t('tasks.detail.move-done') })
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setMoving(false)
		}
	}

	async function handleUploadAttachment(file: File | undefined) {
		if (!file || uploading) return
		setUploading(true)
		try {
			const uploaded = await api.uploadFile(file)
			await api.linkTaskAttachment(task.id, uploaded.id)
			await loadAttachments()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		} finally {
			setUploading(false)
		}
	}

	async function createLink() {
		if (!linkUrl.trim()) return
		try {
			await api.createTaskLink(task.id, {
				url: linkUrl.trim(),
				...(linkTitle.trim() ? { title: linkTitle.trim() } : {})
			})
			setLinkTitle('')
			setLinkUrl('')
			await loadLinks()
		} catch (err) {
			pushToast({ tone: 'danger', title: err instanceof Error ? err.message : t('error.title') })
		}
	}

	async function toggleReaction(comment: TaskCommentDto, emoji: string) {
		setCommentActionError(null)
		const existing = (comment.reactions ?? []).find((r) => r.emoji === emoji)
		const mine = existing?.userIds.includes(boot?.currentUserId ?? '') ?? false
		try {
			const updated = mine
				? await api.removeCommentReaction(task.id, comment.id, emoji)
				: await api.addCommentReaction(task.id, comment.id, emoji)
			setComments((prev) => dedupeComments(prev.map((c) => (c.id === comment.id ? updated : c))))
		} catch {
			setCommentActionError(t('tasks.detail.reaction-failed'))
		}
	}

	async function saveCommentEdit(comment: TaskCommentDto) {
		const trimmed = editCommentDraft.trim()
		if (!trimmed) return
		setCommentActionError(null)
		try {
			const updated = await api.updateComment(task.id, comment.id, {
				body: trimmed,
				bodyText: trimmed,
				version: comment.version
			})
			setComments((prev) => dedupeComments(prev.map((c) => (c.id === comment.id ? updated : c))))
			setEditingCommentId(null)
			setEditCommentDraft('')
		} catch {
			setCommentActionError(t('tasks.detail.comment-edit-failed'))
		}
	}

	async function removeComment(comment: TaskCommentDto) {
		setCommentActionError(null)
		try {
			await api.deleteComment(task.id, comment.id)
			setComments((prev) => prev.filter((c) => c.id !== comment.id))
		} catch {
			setCommentActionError(t('tasks.detail.comment-delete-failed'))
		}
	}

	async function submitCommentDraft() {
		const trimmed = commentBody.trim()
		if (!trimmed || commentSubmitting) return
		setCommentSubmitting(true)
		setCommentSubmitError(false)
		try {
			const created = await api.createComment(task.id, trimmed, replyToId)
			setComments((prev) => dedupeComments([...prev, created]))
			setCommentBody('')
			setReplyToId(null)
		} catch {
			setCommentSubmitError(true)
		} finally {
			setCommentSubmitting(false)
		}
	}

	async function toggleSubscription() {
		if (!subscription) return
		try {
			const next = await api.updateTaskSubscription(task.id, {
				subscribed: !subscription.subscribed,
				muted: false
			})
			setSubscription(next)
		} catch {
			pushToast({ tone: 'danger', title: t('tasks.detail.subscription-failed') })
		}
	}

	async function toggleMute() {
		if (!subscription || !subscription.subscribed) return
		try {
			const next = await api.updateTaskSubscription(task.id, {
				subscribed: true,
				muted: !subscription.muted
			})
			setSubscription(next)
		} catch {
			pushToast({ tone: 'danger', title: t('tasks.detail.subscription-failed') })
		}
	}

	async function handleRetryGithubPush(linkId: string) {
		setRetryingLinkId(linkId)
		try {
			const updated = await api.retryTaskGithubPush(linkId)
			setGithubLinks((prev) => prev.map((l) => (l.id === linkId ? updated : l)))
		} finally {
			setRetryingLinkId(null)
		}
	}

	const projectStatuses = statuses
		.filter((s) => s.projectId === task.projectId)
		.sort((a, b) => comparePositions(a.position, b.position))
	const projectCycles = cycles.filter((c) => c.projectId === task.projectId)
	const projectMilestones = milestones.filter((m) => m.projectId === task.projectId)
	const subTasks = allTasks.filter((i) => i.parentId === task.id)
	const relateCandidates = allTasks.filter((i) => i.id !== task.id)
	const parentTask = task.parentId ? allTasks.find((i) => i.id === task.parentId) : undefined
	const descendantIds = (() => {
		const set = new Set<string>()
		let frontier = [task.id]
		while (frontier.length > 0) {
			const next: string[] = []
			for (const candidate of allTasks) {
				if (candidate.parentId && frontier.includes(candidate.parentId) && !set.has(candidate.id)) {
					set.add(candidate.id)
					next.push(candidate.id)
				}
			}
			frontier = next
		}
		return set
	})()
	const parentCandidates = allTasks.filter(
		(candidate) =>
			candidate.projectId === task.projectId &&
			candidate.id !== task.id &&
			!descendantIds.has(candidate.id) &&
			candidate.deletedAt === null
	)
	const rootComments = comments.filter((c) => !c.parentCommentId)
	const repliesByParent = new Map<string, TaskCommentDto[]>()
	for (const comment of comments) {
		if (!comment.parentCommentId) continue
		const list = repliesByParent.get(comment.parentCommentId) ?? []
		list.push(comment)
		repliesByParent.set(comment.parentCommentId, list)
	}
	const orphanComments = comments.filter(
		(c) => c.parentCommentId && !comments.some((parent) => parent.id === c.parentCommentId)
	)
	const linkedModuleIds = task.moduleIds ?? []
	const isExpanded = expanded || presentation !== 'panel'
	const currentUserId = boot?.currentUserId ?? ''

	const renderComment = (comment: TaskCommentDto, depth: number): React.ReactNode => {
		const author = members.find((m) => m.userId === comment.authorId)
		const edited = comment.updatedAt !== comment.createdAt
		const reactions = comment.reactions ?? []
		const replies = repliesByParent.get(comment.id) ?? []
		return (
			<div
				key={comment.id}
				className="space-y-1 rounded-md border border-border bg-muted/40 p-2.5 text-xs"
				style={depth > 0 ? { marginLeft: `${depth * 1.25}rem` } : undefined}
			>
				<div className="flex items-center justify-between gap-2 text-muted-foreground">
					<span className="font-medium">
						{author?.displayName ?? author?.email ?? comment.authorId.slice(0, 8)}
					</span>
					<time dateTime={comment.createdAt}>
						{new Date(comment.createdAt).toLocaleString()}
						{edited ? ` (${t('tasks.detail.comment-edited')})` : ''}
					</time>
				</div>
				{editingCommentId === comment.id ? (
					<div className="space-y-1">
						<Textarea
							value={editCommentDraft}
							onChange={(event) => setEditCommentDraft(event.target.value)}
							rows={2}
							aria-label={t('tasks.detail.edit-comment')}
						/>
						<div className="flex justify-end gap-1">
							<Button
								type="button"
								size="sm"
								tone="ghost"
								onClick={() => {
									setEditingCommentId(null)
									setEditCommentDraft('')
								}}
							>
								{t('common.cancel')}
							</Button>
							<Button type="button" size="sm" onClick={() => void saveCommentEdit(comment)}>
								{t('common.save')}
							</Button>
						</div>
					</div>
				) : (
					<p className="whitespace-pre-wrap text-foreground">{comment.bodyText}</p>
				)}
				<div className="flex flex-wrap items-center gap-1">
					{['👍', '🎉', '❤️'].map((emoji) => {
						const reaction = reactions.find((r) => r.emoji === emoji)
						const count = reaction?.userIds.length ?? 0
						const mine = reaction?.userIds.includes(currentUserId) ?? false
						return (
							<button
								key={emoji}
								type="button"
								aria-label={t('tasks.detail.react', { emoji })}
								aria-pressed={mine}
								onClick={() => void toggleReaction(comment, emoji)}
								className={`rounded border px-1.5 py-0.5 text-[11px] ${
									mine ? 'border-primary/40 bg-primary/10' : 'border-border'
								}`}
							>
								{emoji}
								{count > 0 ? ` ${count}` : ''}
							</button>
						)
					})}
					<Button
						type="button"
						size="sm"
						tone="ghost"
						className="h-6 gap-1 px-1.5 text-[11px]"
						onClick={() => setReplyToId(replyToId === comment.id ? null : comment.id)}
					>
						<Reply className="size-3" aria-hidden />
						{t('tasks.detail.reply')}
					</Button>
					{comment.authorId === currentUserId ? (
						<>
							<Button
								type="button"
								size="sm"
								tone="ghost"
								className="h-6 gap-1 px-1.5 text-[11px]"
								onClick={() => {
									setEditingCommentId(comment.id)
									setEditCommentDraft(comment.bodyText)
								}}
							>
								<Pencil className="size-3" aria-hidden />
								{t('tasks.detail.edit-comment')}
							</Button>
							<Button
								type="button"
								size="sm"
								tone="ghost"
								className="h-6 gap-1 px-1.5 text-[11px] text-destructive"
								onClick={() => void removeComment(comment)}
							>
								<Trash2 className="size-3" aria-hidden />
								{t('tasks.detail.delete-comment')}
							</Button>
						</>
					) : null}
				</div>
				{replies.map((reply) => renderComment(reply, depth + 1))}
			</div>
		)
	}

	return (
		<aside
			aria-label={t('tasks.detail.title')}
			className={
				presentation === 'page'
					? 'mx-auto flex h-full w-full max-w-5xl flex-col border-x border-border bg-card text-card-foreground'
					: isExpanded
						? 'fixed inset-0 z-50 mx-auto flex h-full w-full max-w-4xl flex-col border border-border bg-card text-card-foreground shadow-(--shadow-2)'
						: 'flex h-full w-96 shrink-0 flex-col border-l border-border bg-card text-card-foreground'
			}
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
				<div className="flex items-center gap-0.5">
					<Button
						size="icon"
						tone="ghost"
						aria-label={
							subscription?.subscribed ? t('tasks.detail.unsubscribe') : t('tasks.detail.subscribe')
						}
						aria-pressed={subscription?.subscribed ?? false}
						onClick={() => void toggleSubscription()}
					>
						{subscription?.subscribed ? (
							<Bell className="size-4" aria-hidden />
						) : (
							<BellOff className="size-4" aria-hidden />
						)}
					</Button>
					{subscription?.subscribed ? (
						<Button
							size="icon"
							tone="ghost"
							aria-label={subscription.muted ? t('tasks.detail.unmute') : t('tasks.detail.mute')}
							aria-pressed={subscription.muted}
							onClick={() => void toggleMute()}
						>
							{subscription.muted ? (
								<BellOff className="size-4 text-muted-foreground" aria-hidden />
							) : (
								<Bell className="size-4 text-muted-foreground" aria-hidden />
							)}
						</Button>
					) : null}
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
						aria-label={t('tasks.detail.duplicate')}
						onClick={() => setDuplicateOpen(true)}
					>
						<Copy className="size-4" aria-hidden />
					</Button>
					<Button
						size="icon"
						tone="ghost"
						aria-label={t('tasks.detail.move')}
						onClick={() => {
							setMoveOpen(true)
							setMoveTargetId('')
							setMovePreview(null)
							setMoveError(false)
						}}
					>
						<Move className="size-4" aria-hidden />
					</Button>
					<Button
						size="icon"
						tone="ghost"
						aria-label={isExpanded ? t('tasks.detail.collapse') : t('tasks.detail.expand')}
						onClick={() => setExpanded((v) => !v)}
					>
						{isExpanded ? (
							<Minimize2 className="size-4" aria-hidden />
						) : (
							<ExternalLink className="size-4" aria-hidden />
						)}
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
						onClick={() => {
							if (onClose) onClose()
							else if (expanded && presentation === 'panel') setExpanded(false)
							else setDetailPanelOpen(false)
						}}
					>
						<X className="size-4" aria-hidden />
					</Button>
				</div>
			</header>

			<div className="relative min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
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
							value={
								task.assigneeType === 'agent' && task.assigneeId
									? `agent:${task.assigneeId}`
									: (task.assigneeId ?? 'unassigned')
							}
							onValueChange={(value) =>
								void onUpdateTask(
									task.id,
									value === 'unassigned'
										? { assigneeId: null, assigneeType: null }
										: value.startsWith('agent:')
											? { assigneeId: value.slice('agent:'.length), assigneeType: 'agent' }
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
								{canAssignAgents
									? agents.map((agent) => (
											<SelectItem key={`agent-${agent.id}`} value={`agent:${agent.id}`}>
												{t('tasks.detail.agent-option', { name: agent.name })}
											</SelectItem>
										))
									: null}
							</SelectContent>
						</Select>
						{task.assigneeType === 'agent' ? (
							<p className="text-xs text-muted-foreground">{t('tasks.detail.agent-review-note')}</p>
						) : null}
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
							invalid={Boolean(task.startDate && task.dueDate && task.startDate > task.dueDate)}
							clearable
							onChange={(val) => void onUpdateTask(task.id, { dueDate: val || null })}
						/>
					</div>

					{task.startDate && task.dueDate && task.startDate > task.dueDate ? (
						<div
							role="alert"
							className="col-span-2 flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
						>
							<span>{t('tasks.dates.invalid-range-warning')}</span>
							<Button
								type="button"
								size="sm"
								tone="ghost"
								className="h-6 px-2 text-xs text-destructive hover:bg-destructive/15"
								onClick={() =>
									void onUpdateTask(task.id, {
										startDate: task.dueDate,
										dueDate: task.startDate
									})
								}
							>
								{t('tasks.dates.fix-range')}
							</Button>
						</div>
					) : null}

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
					<Suspense fallback={<div className="h-8 rounded-md border border-input bg-muted/20" aria-hidden />}>
						<LazySecondaryAssigneesSection task={task} members={members} api={api} />
					</Suspense>
				</div>

				<Suspense fallback={<div className="h-8 rounded-md border border-input bg-muted/20" aria-hidden />}>
					<LazyTaskTypePropertiesSection task={task} members={members} api={api} />
				</Suspense>

				{/* Hierarchy: parent navigation + reparent/detach */}
				<div className="space-y-1.5">
					<span className="block text-xs font-medium text-muted-foreground">{t('tasks.detail.parent')}</span>
					<div className="flex items-center gap-1.5">
						{parentTask ? (
							<button
								type="button"
								onClick={() => selectTask(parentTask.id, true)}
								className="truncate rounded border border-border px-2 py-1 text-xs hover:bg-accent"
							>
								<span className="font-mono text-muted-foreground">{parentTask.identifier}</span>{' '}
								{parentTask.title}
							</button>
						) : (
							<span className="text-xs text-muted-foreground">{t('tasks.detail.no-parent')}</span>
						)}
						<Select value={task.parentId ?? 'none'} onValueChange={(value) => void changeParent(value)}>
							<SelectTrigger aria-label={t('tasks.detail.reparent')} className="h-7 flex-1 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="none">{t('tasks.detail.detach-parent')}</SelectItem>
								{parentCandidates.map((candidate) => (
									<SelectItem key={candidate.id} value={candidate.id}>
										{candidate.identifier} · {candidate.title}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					{parentError ? (
						<p role="alert" className="text-xs text-destructive">
							{t('tasks.detail.reparent-failed')}
						</p>
					) : null}
				</div>

				{/* Modules (T3.1) */}
				{projectModules.length > 0 || linkedModuleIds.length > 0 ? (
					<div className="space-y-1.5">
						<p className="text-xs font-medium text-muted-foreground">{t('tasks.detail.modules')}</p>
						<div className="flex flex-wrap gap-1.5">
							{projectModules.map((module) => {
								const active = linkedModuleIds.includes(module.id)
								return (
									<button
										key={module.id}
										type="button"
										disabled={addingModuleId !== null}
										aria-pressed={active}
										onClick={() => void toggleModule(module.id)}
									>
										<Badge tone={active ? 'info' : 'outline'}>{module.name}</Badge>
									</button>
								)
							})}
							{linkedModuleIds
								.filter((id) => !projectModules.some((m) => m.id === id))
								.map((id) => (
									<Badge key={id} tone="secondary">
										{id.slice(0, 8)}
									</Badge>
								))}
						</div>
						{modulesError ? (
							<p role="alert" className="text-xs text-destructive">
								{t('tasks.detail.modules-failed')}
							</p>
						) : null}
					</div>
				) : null}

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

				<Suspense fallback={<div className="h-12 rounded-md border border-input bg-muted/20" aria-hidden />}>
					<LazyTaskWorklogsSection task={task} api={api} />
				</Suspense>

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

				{/* Attachments (Files) */}
				<div className="space-y-2">
					<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						<Paperclip className="size-3.5" aria-hidden />
						<span>
							{t('tasks.detail.attachments')} ({attachments.length})
						</span>
					</h3>
					{attachmentsError ? (
						<div
							role="alert"
							className="flex items-center justify-between gap-2 rounded bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
						>
							<span>{t('tasks.detail.attachments-load-failed')}</span>
							<Button
								size="sm"
								tone="outline"
								type="button"
								className="h-6 px-2 text-xs"
								onClick={() => void loadAttachments()}
							>
								{t('tasks.detail.retry')}
							</Button>
						</div>
					) : null}
					{attachments.map((attachment) => (
						<div
							key={attachment.id}
							className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1 text-xs"
						>
							<a
								href={`/api/v1/files/${encodeURIComponent(attachment.file.id)}/download`}
								target="_blank"
								rel="noopener noreferrer"
								className="flex min-w-0 items-center gap-1 hover:underline"
							>
								<FileText className="size-3 shrink-0" aria-hidden />
								<span className="truncate">{attachment.file.filename}</span>
								{attachment.file.scanStatus === 'pending' ? (
									<Badge tone="warning">{t('tasks.detail.scanning')}</Badge>
								) : null}
							</a>
							<Button
								size="icon"
								tone="ghost"
								type="button"
								className="size-6"
								aria-label={t('tasks.detail.remove-attachment', { name: attachment.file.filename })}
								onClick={() => {
									void api.unlinkTaskAttachment(task.id, attachment.fileId).then(() => loadAttachments())
								}}
							>
								<X className="size-3" aria-hidden />
							</Button>
						</div>
					))}
					<label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-primary hover:underline">
						<input
							type="file"
							className="sr-only"
							disabled={uploading}
							aria-label={t('tasks.detail.add-attachment')}
							onChange={(event) => {
								void handleUploadAttachment(event.target.files?.[0])
								event.target.value = ''
							}}
						/>
						<Paperclip className="size-3" aria-hidden />
						{uploading ? t('tasks.detail.uploading') : t('tasks.detail.add-attachment')}
					</label>
				</div>

				{/* Titled URLs */}
				<div className="space-y-2">
					<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						<Link2 className="size-3.5" aria-hidden />
						<span>
							{t('tasks.detail.links')} ({taskLinks.length})
						</span>
					</h3>
					{linksError ? (
						<p role="alert" className="text-xs text-destructive">
							{t('tasks.detail.links-load-failed')}
						</p>
					) : null}
					{taskLinks.map((link) => (
						<div
							key={link.id}
							className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1 text-xs"
						>
							<a
								href={link.url}
								target="_blank"
								rel="noopener noreferrer"
								className="min-w-0 flex-1 truncate hover:underline"
							>
								{link.title || link.url}
							</a>
							<Button
								size="icon"
								tone="ghost"
								type="button"
								className="size-6"
								aria-label={t('tasks.detail.remove-link')}
								onClick={() => void api.deleteTaskLink(task.id, link.id).then(() => loadLinks())}
							>
								<X className="size-3" aria-hidden />
							</Button>
						</div>
					))}
					<div className="flex gap-1.5">
						<Input
							value={linkTitle}
							onChange={(event) => setLinkTitle(event.target.value)}
							placeholder={t('tasks.detail.link-title')}
							aria-label={t('tasks.detail.link-title')}
							className="h-8 w-28 text-xs"
						/>
						<Input
							value={linkUrl}
							onChange={(event) => setLinkUrl(event.target.value)}
							placeholder={t('tasks.detail.link-url')}
							aria-label={t('tasks.detail.link-url')}
							className="h-8 flex-1 text-xs"
						/>
						<Button
							size="icon"
							tone="outline"
							type="button"
							className="size-8"
							disabled={!linkUrl.trim()}
							aria-label={t('tasks.detail.add-link')}
							onClick={() => void createLink()}
						>
							<Plus className="size-3.5" aria-hidden />
						</Button>
					</div>
				</div>

				{/* Linked Docs pages */}
				<div className="space-y-2">
					<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						<BookOpen className="size-3.5" aria-hidden />
						<span>
							{t('tasks.detail.pages')} ({taskPages.length})
						</span>
					</h3>
					{pagesError ? (
						<p role="alert" className="text-xs text-destructive">
							{t('tasks.detail.pages-load-failed')}
						</p>
					) : null}
					{taskPages.map((page) => (
						<div
							key={page.pageId}
							className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1 text-xs"
						>
							<button
								type="button"
								className="min-w-0 flex-1 truncate text-left hover:underline"
								onClick={() => navigateToDoc(page.slug)}
							>
								{page.icon ? `${page.icon} ` : ''}
								{page.title}
							</button>
							<Button
								size="icon"
								tone="ghost"
								type="button"
								className="size-6"
								aria-label={t('tasks.detail.remove-page')}
								onClick={() => void api.unlinkTaskPage(task.id, page.pageId).then(() => loadPages())}
							>
								<X className="size-3" aria-hidden />
							</Button>
						</div>
					))}
					<div className="flex gap-1.5">
						<Select value={pagePickId} onValueChange={setPagePickId}>
							<SelectTrigger aria-label={t('tasks.detail.pick-page')} className="h-8 flex-1 text-xs">
								<SelectValue placeholder={t('tasks.detail.pick-page')} />
							</SelectTrigger>
							<SelectContent>
								{docPages
									.filter((page) => !taskPages.some((linked) => linked.pageId === page.id))
									.slice(0, 100)
									.map((page) => (
										<SelectItem key={page.id} value={page.id}>
											{page.title}
										</SelectItem>
									))}
							</SelectContent>
						</Select>
						<Button
							size="icon"
							tone="outline"
							type="button"
							className="size-8"
							disabled={!pagePickId}
							aria-label={t('tasks.detail.link-page')}
							onClick={() => {
								if (!pagePickId) return
								void api.linkTaskPage(task.id, pagePickId).then(() => {
									setPagePickId('')
									return loadPages()
								})
							}}
						>
							<Plus className="size-3.5" aria-hidden />
						</Button>
					</div>
				</div>

				<Separator />

				<TaskDetailScopedAi task={task} />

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

				<div
					className="flex gap-1 border-b border-border"
					role="tablist"
					aria-label={t('tasks.detail.tabs-label')}
				>
					{(
						[
							['all', 'tasks.detail.tab-all'],
							['comments', 'tasks.detail.comments'],
							['activity', 'tasks.detail.tab-activity']
						] as const
					).map(([value, label]) => (
						<button
							key={value}
							type="button"
							role="tab"
							aria-selected={activityTab === value}
							onClick={() => setActivityTab(value)}
							className={`rounded-t px-2.5 py-1 text-xs ${
								activityTab === value
									? 'border-b-2 border-primary font-medium text-foreground'
									: 'text-muted-foreground'
							}`}
						>
							{t(label)}
						</button>
					))}
				</div>

				{activityTab !== 'activity' ? (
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
							<div className="space-y-1.5">
								{rootComments.map((comment) => renderComment(comment, 0))}
								{orphanComments.map((comment) => renderComment(comment, 0))}
							</div>
						)}
						{commentActionError ? (
							<p role="alert" className="text-xs text-destructive">
								{commentActionError}
							</p>
						) : null}
						<form
							onSubmit={(ev) => {
								ev.preventDefault()
								void submitCommentDraft()
							}}
							className="space-y-2"
						>
							{replyToId ? (
								<div className="flex items-center justify-between rounded bg-accent px-2 py-1 text-xs text-muted-foreground">
									<span>{t('tasks.detail.replying')}</span>
									<button type="button" className="underline" onClick={() => setReplyToId(null)}>
										{t('common.cancel')}
									</button>
								</div>
							) : null}
							<Textarea
								value={commentBody}
								onChange={(ev) => setCommentBody(ev.target.value)}
								placeholder={t('tasks.detail.comment-placeholder')}
								rows={2}
							/>
							{commentSubmitError ? (
								<div
									role="alert"
									className="flex items-center justify-between gap-2 text-xs text-destructive"
								>
									<span>{t('tasks.detail.comment-failed')}</span>
									<Button
										type="button"
										size="sm"
										tone="outline"
										className="h-6 px-2 text-xs"
										onClick={() => void submitCommentDraft()}
									>
										{t('tasks.detail.retry')}
									</Button>
								</div>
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
				) : null}

				{activityTab !== 'comments' ? (
					<div className="space-y-2">
						<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
							<span>
								{t('tasks.detail.tab-activity')} ({activity.length})
							</span>
						</h3>
						{activityError ? (
							<div
								role="alert"
								className="flex items-center justify-between gap-2 rounded bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
							>
								<span>{t('tasks.detail.activity-load-failed')}</span>
								<Button
									size="sm"
									tone="outline"
									type="button"
									className="h-6 px-2 text-xs"
									onClick={() => void loadActivity()}
								>
									{t('tasks.detail.retry')}
								</Button>
							</div>
						) : activity.length === 0 ? (
							<p className="text-xs text-muted-foreground">{t('tasks.detail.no-activity')}</p>
						) : (
							<ul className="space-y-1">
								{activity.map((row) => {
									const actor = members.find((m) => m.userId === row.actorId)
									return (
										<li key={row.id} className="rounded border border-border px-2 py-1 text-xs">
											<div className="flex items-center justify-between gap-2 text-muted-foreground">
												<span className="font-medium text-foreground">
													{actor?.displayName ?? row.actorType}
												</span>
												<time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString()}</time>
											</div>
											<div className="mt-0.5">
												{t(`tasks.activity.kind.${row.kind}` as never) || row.kind}
												<span className="ml-1 text-muted-foreground">({row.source})</span>
											</div>
										</li>
									)
								})}
							</ul>
						)}
						{activityCursor ? (
							<Button
								type="button"
								size="sm"
								tone="outline"
								onClick={() => void loadActivity(activityCursor, true)}
							>
								{t('tasks.detail.load-more')}
							</Button>
						) : null}
					</div>
				) : null}

				{/* Duplicate dialog */}
				<Dialog open={duplicateOpen} onOpenChange={setDuplicateOpen}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>{t('tasks.detail.duplicate-title')}</DialogTitle>
							<DialogDescription>{t('tasks.detail.duplicate-hint')}</DialogDescription>
						</DialogHeader>
						<div className="space-y-2">
							<Input
								value={duplicateTitle}
								onChange={(event) => setDuplicateTitle(event.target.value)}
								placeholder={`${task.title} (copy)`}
								aria-label={t('tasks.detail.duplicate-title-label')}
							/>
							<div className="grid grid-cols-2 gap-1.5">
								{(Object.keys(duplicateInclude) as (keyof typeof duplicateInclude)[]).map((field) => (
									<label key={field} className="flex items-center gap-1.5 text-xs">
										<input
											type="checkbox"
											checked={duplicateInclude[field]}
											onChange={(event) =>
												setDuplicateInclude((prev) => ({ ...prev, [field]: event.target.checked }))
											}
										/>
										{t(`tasks.detail.duplicate-field.${field}` as never)}
									</label>
								))}
							</div>
						</div>
						<DialogFooter>
							<Button type="button" tone="outline" onClick={() => setDuplicateOpen(false)}>
								{t('common.cancel')}
							</Button>
							<Button type="button" loading={duplicating} onClick={() => void submitDuplicate()}>
								{t('tasks.detail.duplicate-confirm')}
							</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>

				{/* Move with preview dialog */}
				<Dialog open={moveOpen} onOpenChange={setMoveOpen}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>{t('tasks.detail.move-title')}</DialogTitle>
							<DialogDescription>{t('tasks.detail.move-hint')}</DialogDescription>
						</DialogHeader>
						<div className="space-y-2">
							<Select value={moveTargetId} onValueChange={(v) => void loadMovePreview(v)}>
								<SelectTrigger aria-label={t('tasks.detail.move-target')}>
									<SelectValue placeholder={t('tasks.detail.move-target')} />
								</SelectTrigger>
								<SelectContent>
									{projects.map((project) => (
										<SelectItem key={project.id} value={project.id}>
											{project.key} · {project.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{moveError ? (
								<p role="alert" className="text-xs text-destructive">
									{t('tasks.detail.move-preview-failed')}
								</p>
							) : null}
							{movePreview ? (
								<div className="space-y-1 rounded border border-border p-2 text-xs">
									<p className="font-medium">
										{t('tasks.detail.move-target-status', { status: movePreview.targetStatusName })}
									</p>
									{movePreview.warnings.length > 0 ? (
										<ul className="list-inside list-disc text-warning">
											{movePreview.warnings.map((warning) => (
												<li key={warning}>{warning}</li>
											))}
										</ul>
									) : (
										<p className="text-muted-foreground">{t('tasks.detail.move-no-clears')}</p>
									)}
								</div>
							) : null}
						</div>
						<DialogFooter>
							<Button type="button" tone="outline" onClick={() => setMoveOpen(false)}>
								{t('common.cancel')}
							</Button>
							<Button
								type="button"
								disabled={!movePreview}
								loading={moving}
								onClick={() => void confirmMove()}
							>
								{t('tasks.detail.move-confirm')}
							</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>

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
