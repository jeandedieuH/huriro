import type { TaskDto } from '@huriro/contracts'
import { type MessageId, t } from '@huriro/i18n'
import {
	triageEnabledProjectIds,
	triageQueueTasks,
	useCollectionItems,
	useSyncEngine,
	useSyncStatus
} from '@huriro/sync-client'
import { Check, Clock, GitMerge, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

/**
 * Triage inbox (§3.1): pending/snoozed inbound requests, oldest first.
 * The queue is derived from the replica — the synced working set already
 * carries every pending/snoozed row, so the consolidated workspace queue and
 * the per-project queue are the SAME selector, and the badge can never
 * disagree with the rows. `projectId` null means the consolidated queue
 * across all triage-enabled, unarchived projects.
 *
 * States: initial sync (loading), cached/stale while offline, sync failure
 * with retry, empty, and — via the caller — disabled. An unavailable API
 * never reports inbox zero.
 *
 * Keyboard: j/k move, A accept, H snooze(1d), D decline, M merge — scoped to
 * this view and guarded against editable targets.
 */
export function TriageInbox({ projectId }: { readonly projectId: string | null }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const tasks = useCollectionItems(engine.collections.tasks)
	const projects = useCollectionItems(engine.collections.projects)
	const syncStatus = useSyncStatus()
	const pushToast = useUiStore((s) => s.pushToast)
	const selectTask = useUiStore((s) => s.selectTask)
	const [focusIdx, setFocusIdx] = useState(0)
	const [declineTarget, setDeclineTarget] = useState<TaskDto | null>(null)
	const [mergeTarget, setMergeTarget] = useState<TaskDto | null>(null)
	const [actionError, setActionError] = useState(false)
	const listRef = useRef<HTMLDivElement>(null)

	// The shared intake selector -- the same definition feeds these rows, the
	// sidebar badge and the native scope, so they cannot disagree.
	const triageProjectIds = useMemo(() => triageEnabledProjectIds(projects), [projects])

	// Explicit project picker: the workspace scope initializes it, the user can
	// narrow or broaden inside the inbox. A scoped project without triage never
	// falls back to the global queue -- it renders as disabled instead.
	const [pickedProjectId, setPickedProjectId] = useState<string>(projectId ?? 'all')
	useEffect(() => {
		setPickedProjectId(projectId ?? 'all')
	}, [projectId])
	const scopedProjectId = pickedProjectId === 'all' ? null : pickedProjectId
	const scopeProject = scopedProjectId ? projects.find((p) => p.id === scopedProjectId) : undefined
	const scopeDisabled =
		scopeProject !== undefined && (scopeProject.archivedAt !== null || !scopeProject.triageEnabled)

	const { pending: queue, snoozed } = useMemo(() => {
		if (scopeDisabled) return { pending: [] as readonly TaskDto[], snoozed: [] as readonly TaskDto[] }
		return triageQueueTasks(tasks, triageProjectIds, scopedProjectId)
	}, [tasks, triageProjectIds, scopedProjectId, scopeDisabled])

	const refresh = useCallback(async () => {
		await engine.syncNow()
	}, [engine])

	const [acting, setActing] = useState(false)

	const act = useCallback(
		async (
			task: TaskDto,
			body: Parameters<typeof api.triageTask>[1],
			toastId: MessageId,
			toastTarget?: string
		): Promise<boolean> => {
			// Confirmed-first: feedback and the local write happen only after the
			// server commit -- nothing pre-mutates offline.
			if (acting) return false
			setActing(true)
			try {
				const updated = await api.triageTask(task.id, body)
				engine.collections.tasksManaged.upsertMany([updated])
				pushToast({
					title: t(toastId, {
						identifier: task.identifier,
						...(toastTarget ? { target: toastTarget } : {})
					})
				})
				setActionError(false)
				void engine.syncNow()
				return true
			} catch {
				setActionError(true)
				pushToast({ title: t('tasks.triage.failed'), tone: 'danger' })
				return false
			} finally {
				setActing(false)
			}
		},
		[api, engine, pushToast, acting]
	)

	const accept = useCallback(
		(task: TaskDto) => void act(task, { action: 'accept', version: task.version }, 'tasks.triage.accepted'),
		[act]
	)
	const snooze = useCallback(
		(task: TaskDto, hours: number) =>
			void act(
				task,
				{
					action: 'snooze',
					until: new Date(Date.now() + hours * 3_600_000).toISOString(),
					version: task.version
				},
				'tasks.triage.snoozed'
			),
		[act]
	)

	// View-scoped keyboard map — mounted only while the triage preset is active.
	useEffect(() => {
		const handler = (ev: KeyboardEvent) => {
			const target = ev.target as HTMLElement | null
			if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable))
				return
			if (!useUiStore.getState().shortcutsEnabled) return
			if (ev.metaKey || ev.ctrlKey || ev.altKey) return
			// Paused while an action is in flight or a dialog/detail owns focus.
			if (acting || declineTarget !== null || mergeTarget !== null) return
			if (useUiStore.getState().detailPanelOpen) return
			const current = queue[focusIdx]
			switch (ev.key) {
				case 'j':
					setFocusIdx((i) => Math.min(i + 1, queue.length - 1))
					ev.preventDefault()
					break
				case 'k':
					setFocusIdx((i) => Math.max(i - 1, 0))
					ev.preventDefault()
					break
				case 'a':
					if (current) accept(current)
					break
				case 'h':
					if (current) snooze(current, 24)
					break
				case 'd':
					if (current) setDeclineTarget(current)
					break
				case 'm':
					if (current) setMergeTarget(current)
					break
				case 'Enter':
					if (current) selectTask(current.id, true)
					break
			}
		}
		window.addEventListener('keydown', handler)
		return () => window.removeEventListener('keydown', handler)
	}, [accept, acting, declineTarget, focusIdx, mergeTarget, queue, selectTask, snooze])

	const initialSyncing = syncStatus.syncing && queue.length === 0 && snoozed.length === 0

	if (initialSyncing) {
		return (
			<EmptyState
				className="m-6"
				title={t('tasks.triage.loading.title')}
				hint={t('tasks.triage.loading.hint')}
			/>
		)
	}

	// An empty queue that is offline OR carries a sync error is a stale/error
	// state with retry -- never the empty-inbox celebration, which would lie.
	if (queue.length === 0 && snoozed.length === 0 && (!syncStatus.online || syncStatus.lastError !== null)) {
		return (
			<EmptyState
				className="m-6"
				title={t('tasks.triage.error.title')}
				hint={t('tasks.triage.error.hint')}
				action={
					<Button type="button" size="sm" tone="outline" onClick={() => void refresh()}>
						{t('tasks.triage.error.retry')}
					</Button>
				}
			/>
		)
	}

	if (queue.length === 0 && snoozed.length === 0) {
		return (
			<EmptyState className="m-6" title={t('tasks.triage.empty.title')} hint={t('tasks.triage.empty.hint')} />
		)
	}

	const picker = (
		<Select value={pickedProjectId} onValueChange={(v) => setPickedProjectId(v)}>
			<SelectTrigger aria-label={t('tasks.triage.scope-label')} className="h-8 w-56 text-xs">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value="all">{t('tasks.triage.scope-all')}</SelectItem>
				{projects
					.filter((proj) => proj.archivedAt === null && proj.triageEnabled)
					.map((proj) => (
						<SelectItem key={proj.id} value={proj.id}>
							{proj.name}
						</SelectItem>
					))}
			</SelectContent>
		</Select>
	)

	if (scopeDisabled) {
		return (
			<div className="mx-auto max-w-3xl space-y-4 p-4">
				{picker}
				<EmptyState
					title={t('tasks.triage.scope-disabled.title')}
					hint={t('tasks.triage.scope-disabled.hint')}
				/>
			</div>
		)
	}

	return (
		<div ref={listRef} className="mx-auto max-w-3xl space-y-6 p-4">
			{picker}
			{!syncStatus.online ? (
				<p className="rounded-md border border-border bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
					{t('tasks.triage.stale-banner')}
				</p>
			) : null}
			{actionError ? (
				<p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-muted-foreground">
					{t('tasks.triage.action-error-banner')}
				</p>
			) : null}
			<section aria-label={t('tasks.triage.pending-section')} className="space-y-2">
				<h2 className="text-sm font-semibold">
					{t('tasks.triage.pending-section')} ({queue.length})
				</h2>
				<ul className="divide-y divide-border rounded-lg border border-border">
					{queue.map((task, idx) => (
						<TriageRow
							key={task.id}
							task={task}
							focused={idx === focusIdx}
							onFocus={() => setFocusIdx(idx)}
							onAccept={() => accept(task)}
							onSnooze={(hours) => snooze(task, hours)}
							onDecline={() => setDeclineTarget(task)}
							onMerge={() => setMergeTarget(task)}
							onOpen={() => selectTask(task.id, true)}
						/>
					))}
				</ul>
			</section>

			{snoozed.length > 0 ? (
				<section aria-label={t('tasks.triage.snoozed-section')} className="space-y-2">
					<h2 className="text-sm font-semibold text-muted-foreground">
						{t('tasks.triage.snoozed-section')} ({snoozed.length})
					</h2>
					<ul className="divide-y divide-border rounded-lg border border-border opacity-75">
						{snoozed.map((task) => (
							<li key={task.id} className="flex items-center gap-3 px-4 py-2">
								<Clock className="size-3.5 text-muted-foreground" aria-hidden />
								<button
									type="button"
									className="min-w-0 flex-1 truncate text-left text-sm"
									onClick={() => selectTask(task.id, true)}
								>
									{task.identifier} — {task.title}
								</button>
								<span className="text-xs text-muted-foreground">
									{task.triageSnoozedUntil
										? t('tasks.triage.snooze.until', {
												date: new Date(task.triageSnoozedUntil).toLocaleDateString()
											})
										: ''}
								</span>
							</li>
						))}
					</ul>
				</section>
			) : null}

			<DeclineDialog
				task={declineTarget}
				onClose={() => setDeclineTarget(null)}
				onConfirm={(reason) => {
					if (!declineTarget) return
					// Closes only after the server confirms -- a failed decline keeps
					// the typed reason editable for retry.
					void act(
						declineTarget,
						{ action: 'decline', reason, version: declineTarget.version },
						'tasks.triage.declined'
					).then((ok) => {
						if (ok) setDeclineTarget(null)
					})
				}}
			/>
			<MergeDialog
				task={mergeTarget}
				onClose={() => setMergeTarget(null)}
				onConfirm={(targetId, targetIdentifier) => {
					if (!mergeTarget) return
					void act(
						mergeTarget,
						{ action: 'merge', duplicateOfTaskId: targetId, version: mergeTarget.version },
						'tasks.triage.merged',
						targetIdentifier
					).then((ok) => {
						if (ok) setMergeTarget(null)
					})
				}}
			/>
		</div>
	)
}

function TriageRow({
	task,
	focused,
	onFocus,
	onAccept,
	onSnooze,
	onDecline,
	onMerge,
	onOpen
}: {
	readonly task: TaskDto
	readonly focused: boolean
	readonly onFocus: () => void
	readonly onAccept: () => void
	readonly onSnooze: (hours: number) => void
	readonly onDecline: () => void
	readonly onMerge: () => void
	readonly onOpen: () => void
}) {
	return (
		<li
			data-task-id={task.id}
			className={cn(
				'flex items-center gap-2 px-4 py-2.5',
				focused ? 'bg-accent/40 ring-1 ring-inset ring-ring' : 'hover:bg-accent/20'
			)}
			onMouseEnter={onFocus}
		>
			<button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
				<span className="w-20 shrink-0 font-mono text-xs text-muted-foreground tnum">{task.identifier}</span>
				<span className="min-w-0 flex-1 truncate text-sm font-medium">{task.title}</span>
				<span className="rounded bg-accent px-1.5 py-0.5 text-xs text-muted-foreground">
					{t(`tasks.source.${task.sourceKind ?? 'manual'}` as never)}
				</span>
			</button>
			<Button
				size="sm"
				tone="ghost"
				onClick={onAccept}
				aria-label={`${t('tasks.triage.accept')} ${task.identifier}`}
			>
				<Check className="size-3.5 text-success" aria-hidden /> {t('tasks.triage.accept')}
			</Button>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button size="sm" tone="ghost" aria-label={`${t('tasks.triage.snooze')} ${task.identifier}`}>
						<Clock className="size-3.5" aria-hidden /> {t('tasks.triage.snooze')}
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem onSelect={() => onSnooze(1)}>{t('tasks.triage.snooze.1h')}</DropdownMenuItem>
					<DropdownMenuItem onSelect={() => onSnooze(24)}>{t('tasks.triage.snooze.1d')}</DropdownMenuItem>
					<DropdownMenuItem onSelect={() => onSnooze(24 * 7)}>{t('tasks.triage.snooze.1w')}</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<Button
				size="sm"
				tone="ghost"
				onClick={onMerge}
				aria-label={`${t('tasks.triage.merge')} ${task.identifier}`}
			>
				<GitMerge className="size-3.5" aria-hidden /> {t('tasks.triage.merge')}
			</Button>
			<Button
				size="sm"
				tone="ghost"
				onClick={onDecline}
				aria-label={`${t('tasks.triage.decline')} ${task.identifier}`}
			>
				<X className="size-3.5 text-danger" aria-hidden /> {t('tasks.triage.decline')}
			</Button>
		</li>
	)
}

function DeclineDialog({
	task,
	onClose,
	onConfirm
}: {
	readonly task: TaskDto | null
	readonly onClose: () => void
	readonly onConfirm: (reason: string) => void
}) {
	const [reason, setReason] = useState('')
	useEffect(() => {
		if (task) setReason('')
	}, [task])
	return (
		<Dialog open={task !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t('tasks.triage.decline-title')}</DialogTitle>
					<DialogDescription>{task ? `${task.identifier} — ${task.title}` : ''}</DialogDescription>
				</DialogHeader>
				<Input
					value={reason}
					onChange={(e) => setReason(e.target.value)}
					placeholder={t('tasks.triage.decline-reason-placeholder')}
					aria-label={t('tasks.triage.decline-reason-placeholder')}
				/>
				<DialogFooter>
					<Button tone="outline" onClick={onClose}>
						{t('common.cancel')}
					</Button>
					<Button
						tone="destructive"
						disabled={reason.trim().length === 0}
						onClick={() => onConfirm(reason.trim())}
					>
						{t('tasks.triage.decline-confirm')}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

function MergeDialog({
	task,
	onClose,
	onConfirm
}: {
	readonly task: TaskDto | null
	readonly onClose: () => void
	readonly onConfirm: (targetId: string, targetIdentifier: string) => void
}) {
	const { api } = useWorkspace()
	const [suggestions, setSuggestions] = useState<
		readonly { taskId: string; identifier: string; title: string; statusCategory: string; score: number }[]
	>([])
	useEffect(() => {
		if (!task) return
		let cancelled = false
		void api
			.getTriageSuggestions(task.id)
			.then((s) => {
				if (!cancelled) setSuggestions(s.duplicates)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [api, task])
	return (
		<Dialog open={task !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t('tasks.triage.merge-title')}</DialogTitle>
					<DialogDescription>{t('tasks.triage.merge-hint')}</DialogDescription>
				</DialogHeader>
				{suggestions.length === 0 ? (
					<p className="text-sm text-muted-foreground">{t('tasks.triage.no-suggestions')}</p>
				) : (
					<ul className="max-h-64 space-y-1 overflow-y-auto">
						{suggestions.map((s) => (
							<li key={s.taskId}>
								<button
									type="button"
									className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/50"
									onClick={() => onConfirm(s.taskId, s.identifier)}
								>
									<span className="w-20 shrink-0 font-mono text-xs text-muted-foreground tnum">
										{s.identifier}
									</span>
									<span className="min-w-0 flex-1 truncate">{s.title}</span>
									<span className="text-xs text-muted-foreground tnum">{Math.round(s.score * 100)}%</span>
								</button>
							</li>
						))}
					</ul>
				)}
			</DialogContent>
		</Dialog>
	)
}
