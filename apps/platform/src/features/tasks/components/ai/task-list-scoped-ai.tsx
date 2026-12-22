import type { AiScopedLinkedReference, TaskDto } from '@huriro/contracts'
import { type FilterExpr, validateFilter } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
	buildScopedAiSessionKey,
	normalizeScopedAiReferences,
	ScopedAiActionMenu,
	type ScopedAiBuildRequestInput,
	ScopedAiFrame,
	ScopedAiSourcePicker,
	useScopedAiSession
} from '@/features/ai-assistant/scoped'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import {
	buildTaskListScopedRequest,
	combineTaskFilterWithExisting,
	type FrozenTaskListScope,
	freezeTaskListScope,
	summarizeScopedTaskResult,
	type TaskListScopedAction
} from './task-scoped-ai-utils'
import { scopedAiUnavailableReason, useScopedAiAvailability } from './use-scoped-ai-availability'

interface TaskListRun {
	readonly action: TaskListScopedAction
	readonly selection: FrozenTaskListScope
	readonly nonce: number
}

export interface TaskListScopedAiProps {
	readonly visibleTasks: readonly TaskDto[]
}

/** List-scope AI lives beside the task filters and freezes the visible task set at invocation time. */
export function TaskListScopedAi({ visibleTasks }: TaskListScopedAiProps) {
	const { api } = useWorkspace()
	const availability = useScopedAiAvailability(api)
	const unavailableReason = scopedAiUnavailableReason(availability)
	const [run, setRun] = useState<TaskListRun | null>(null)
	const [references, setReferences] = useState<readonly AiScopedLinkedReference[]>([])
	const normalizedReferences = useMemo(() => normalizeScopedAiReferences(references), [references])
	const visibleSelection = useMemo(() => freezeTaskListScope(visibleTasks), [visibleTasks])

	const launch = (action: TaskListScopedAction) => {
		// Freeze the exact deterministic selection at launch; later visible-list
		// reorders/filter changes render a new explicit launch and never mutate it.
		setRun({ action, selection: visibleSelection, nonce: Date.now() })
	}

	return (
		<div className="border-b border-border bg-background px-4 py-2" data-testid="task-list-scoped-ai">
			<div className="flex flex-wrap items-center gap-2">
				<ScopedAiActionMenu
					items={[
						{
							id: 'tasks.nl_filter',
							label: t('ai.scoped.tasks.nl-filter'),
							onSelect: () => launch('tasks.nl_filter')
						},
						{
							id: 'tasks.find_blockers',
							label: t('ai.scoped.tasks.find-blockers'),
							onSelect: () => launch('tasks.find_blockers')
						}
					]}
					disabled={
						availability.status === 'loading' ||
						Boolean(unavailableReason) ||
						visibleSelection.includedCount === 0
					}
				/>
				<ScopedAiSourcePicker
					value={references}
					onChange={setReferences}
					disabled={Boolean(unavailableReason)}
				/>
				{visibleSelection.includedCount === 0 ? (
					<span className="text-xs text-muted-foreground">{t('ai.scoped.tasks.list-empty')}</span>
				) : (
					<span className="text-xs text-muted-foreground tnum" data-testid="task-list-scope-count">
						{t('ai.scoped.tasks.list-scope', {
							included: visibleSelection.includedCount,
							visible: visibleSelection.visibleCount
						})}
						{visibleSelection.truncated
							? ` — ${t('ai.scoped.tasks.list-truncated', {
									omitted: visibleSelection.visibleCount - visibleSelection.includedCount
								})}`
							: ''}
					</span>
				)}
			</div>
			{run ? (
				<TaskListScopedAiPanel
					key={`${run.action}:${run.selection.taskIds.join(',')}:${run.nonce}`}
					run={run}
					references={normalizedReferences}
					unavailableReason={unavailableReason}
					availabilityReady={availability.status === 'ready' && availability.availability?.available === true}
					onDismiss={() => setRun(null)}
				/>
			) : null}
		</div>
	)
}

interface TaskListScopedAiPanelProps {
	readonly run: TaskListRun
	readonly references: readonly AiScopedLinkedReference[]
	readonly unavailableReason: ReturnType<typeof scopedAiUnavailableReason>
	readonly availabilityReady: boolean
	readonly onDismiss: () => void
}

function TaskListScopedAiPanel({
	run,
	references,
	unavailableReason,
	availabilityReady,
	onDismiss
}: TaskListScopedAiPanelProps) {
	const { api, workspaceId, currentUserId } = useWorkspace()
	const setFilterExpr = useUiStore((state) => state.setFilterExpr)
	const currentFilterExpr = useUiStore((state) => state.filterExpr)
	const selectTask = useUiStore((state) => state.selectTask)
	const [filterInput, setFilterInput] = useState('')
	const startedRef = useRef(false)
	const sessionKey = useMemo(
		() =>
			buildScopedAiSessionKey({
				workspaceId,
				userId: currentUserId,
				module: 'tasks',
				action: run.action,
				item: { type: 'task_list', id: run.selection.taskIds.join(',') },
				selection: { taskIds: [...run.selection.taskIds] },
				references
			}),
		[currentUserId, references, run.action, run.selection.taskIds, workspaceId]
	)
	const buildRequest = useCallback(
		(input: ScopedAiBuildRequestInput) =>
			buildTaskListScopedRequest(
				run.action,
				{ type: 'task_list', taskIds: [...run.selection.taskIds] },
				references,
				input
			),
		[references, run]
	)
	const { session, start, sendFollowUp, retry, stop, dismiss, setApplying } = useScopedAiSession({
		api,
		sessionKey,
		buildRequest,
		summarizeResult: summarizeScopedTaskResult
	})

	useEffect(() => {
		if (run.action !== 'tasks.find_blockers') return
		if (!availabilityReady || unavailableReason || startedRef.current || session.status !== 'idle') return
		startedRef.current = true
		void start()
	}, [availabilityReady, run.action, session.status, start, unavailableReason])

	const handleDiscard = useCallback(() => {
		dismiss()
		onDismiss()
	}, [dismiss, onDismiss])

	const filterResult = session.result?.type === 'filter' ? session.result : null
	const blockersResult = session.result?.type === 'blockers' ? session.result : null
	const validFilter = useMemo(() => {
		if (!filterResult) return null
		const candidate = filterResult.filter as FilterExpr
		return validateFilter(candidate).ok ? candidate : null
	}, [filterResult])
	const combinedFilter = useMemo(
		() =>
			validFilter ? combineTaskFilterWithExisting(currentFilterExpr as FilterExpr | null, validFilter) : null,
		[currentFilterExpr, validFilter]
	)

	if (run.action === 'tasks.find_blockers' && session.status === 'idle') {
		return (
			<div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/40 p-3">
				<p className="min-w-52 flex-1 text-xs text-muted-foreground">{t('ai.scoped.sources.changed')}</p>
				<Button
					type="button"
					size="sm"
					disabled={!availabilityReady || Boolean(unavailableReason)}
					onClick={() => void start()}
				>
					{t('ai.scoped.run')}
				</Button>
				<Button type="button" size="sm" tone="ghost" onClick={handleDiscard}>
					{t('common.cancel')}
				</Button>
			</div>
		)
	}

	if (run.action === 'tasks.nl_filter' && session.status === 'idle' && !unavailableReason) {
		return (
			<form
				className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/40 p-3"
				onSubmit={(event) => {
					event.preventDefault()
					const input = filterInput.trim()
					if (!input || !availabilityReady) return
					void start({ input })
				}}
			>
				<Input
					value={filterInput}
					onChange={(event) => setFilterInput(event.target.value)}
					placeholder={t('ai.scoped.tasks.nl-filter-placeholder')}
					aria-label={t('ai.scoped.tasks.nl-filter')}
					className="h-8 min-w-64 flex-1 text-xs"
				/>
				<Button type="submit" size="sm" disabled={!filterInput.trim() || !availabilityReady}>
					{t('ai.scoped.run')}
				</Button>
				<Button type="button" size="sm" tone="ghost" onClick={handleDiscard}>
					{t('common.cancel')}
				</Button>
			</form>
		)
	}

	const editableContent = filterResult ? (
		<div className="space-y-2">
			<p className="text-xs font-medium text-muted-foreground">{t('ai.scoped.tasks.filter.explanation')}</p>
			<p className="text-sm text-foreground">{filterResult.explanation}</p>
			<p className="text-xs text-muted-foreground">{t('ai.scoped.tasks.filter.review')}</p>
			<pre className="max-h-44 overflow-auto rounded-md border border-border bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground">
				{JSON.stringify(filterResult.filter, null, 2)}
			</pre>
		</div>
	) : blockersResult ? (
		<div className="space-y-2">
			<p className="text-xs font-medium text-muted-foreground">{t('ai.scoped.tasks.blockers.title')}</p>
			{blockersResult.items.map((item) => (
				<article
					key={`${item.taskId}:${item.blockingTaskId ?? 'inferred'}`}
					className="space-y-1.5 rounded-lg border border-border bg-background p-3"
				>
					<div className="flex flex-wrap items-center gap-2">
						<span className="font-mono text-xs text-muted-foreground tnum">{item.identifier}</span>
						<span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{item.title}</span>
						<Badge tone={item.kind === 'recorded' ? 'warning' : 'info'}>
							{item.kind === 'recorded'
								? t('ai.scoped.tasks.blockers.recorded')
								: t('ai.scoped.tasks.blockers.inferred')}
						</Badge>
						<Badge
							tone={
								item.severity === 'high' ? 'danger' : item.severity === 'medium' ? 'warning' : 'secondary'
							}
						>
							{t(`ai.scoped.tasks.blockers.severity.${item.severity}` as never)}
						</Badge>
					</div>
					<p className="text-xs text-muted-foreground">{item.reason}</p>
					{item.blockingIdentifier ? (
						<p className="text-xs text-muted-foreground">
							{t('ai.scoped.tasks.blocked-by', { identifier: item.blockingIdentifier })}
						</p>
					) : null}
					<div>
						<Button type="button" size="sm" tone="outline" onClick={() => selectTask(item.taskId, true)}>
							{t('ai.scoped.tasks.blocker.open')}
						</Button>
					</div>
				</article>
			))}
		</div>
	) : undefined

	return (
		<div className="mt-2 rounded-xl border border-border bg-card/40 p-3">
			<p className="mb-2 text-xs text-muted-foreground tnum" data-testid="task-list-run-scope">
				{t('ai.scoped.tasks.list-scope', {
					included: run.selection.includedCount,
					visible: run.selection.visibleCount
				})}
				{run.selection.truncated
					? ` — ${t('ai.scoped.tasks.list-truncated', {
							omitted: run.selection.visibleCount - run.selection.includedCount
						})}`
					: ''}
			</p>
			<ScopedAiFrame
				scopeLabel={
					run.action === 'tasks.nl_filter'
						? t('ai.scoped.tasks.nl-filter')
						: t('ai.scoped.tasks.find-blockers')
				}
				status={session.status}
				coverage={session.coverage}
				citations={session.citations}
				streamingText=""
				resultText={null}
				errorCode={session.errorCode}
				errorMessage={session.errorMessage}
				unavailableReason={unavailableReason}
				editableContent={editableContent}
				primaryAction={
					filterResult && validFilter && combinedFilter ? (
						<Button
							type="button"
							size="sm"
							disabled={session.status === 'applying'}
							onClick={() => {
								setApplying(true)
								setFilterExpr(combinedFilter)
								setApplying(false)
								handleDiscard()
							}}
						>
							{currentFilterExpr ? t('ai.scoped.tasks.filter.add') : t('ai.scoped.tasks.filter.apply')}
						</Button>
					) : undefined
				}
				followUpDisabled={Boolean(unavailableReason)}
				onFollowUp={(instruction) => sendFollowUp(instruction)}
				onStop={stop}
				onRetry={() => {
					void retry()
				}}
				onDiscard={handleDiscard}
			/>
		</div>
	)
}
