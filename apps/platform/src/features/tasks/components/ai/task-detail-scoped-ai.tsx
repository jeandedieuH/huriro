import type { AiScopedLinkedReference, AiScopedSubtaskProposalDto, TaskDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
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
import {
	buildTaskDetailScopedRequest,
	summarizeScopedTaskResult,
	type TaskDetailScopedAction
} from './task-scoped-ai-utils'
import { scopedAiUnavailableReason, useScopedAiAvailability } from './use-scoped-ai-availability'

interface EditableSubtaskProposal extends AiScopedSubtaskProposalDto {
	readonly localKey: string
}

interface TaskDetailRun {
	readonly action: TaskDetailScopedAction
	readonly nonce: number
}

export interface TaskDetailScopedAiProps {
	readonly task: TaskDto
}

/** Entry points for task-detail scoped assistance. Explicit source references are chosen before invocation. */
export function TaskDetailScopedAi({ task }: TaskDetailScopedAiProps) {
	const { api } = useWorkspace()
	const availability = useScopedAiAvailability(api)
	const unavailableReason = scopedAiUnavailableReason(availability)
	const [activeRun, setActiveRun] = useState<TaskDetailRun | null>(null)
	const [references, setReferences] = useState<readonly AiScopedLinkedReference[]>([])
	const normalizedReferences = useMemo(() => normalizeScopedAiReferences(references), [references])

	return (
		<section
			className="space-y-3"
			aria-label={t('ai.scoped.tasks.summary.title')}
			data-testid="task-detail-scoped-ai"
		>
			<div className="flex flex-wrap items-center gap-2">
				<ScopedAiActionMenu
					items={[
						{
							id: 'tasks.summarize',
							label: t('ai.scoped.tasks.summarize'),
							onSelect: () => setActiveRun({ action: 'tasks.summarize', nonce: Date.now() })
						},
						{
							id: 'tasks.break_down',
							label: t('ai.scoped.tasks.break-down'),
							onSelect: () => setActiveRun({ action: 'tasks.break_down', nonce: Date.now() })
						}
					]}
					disabled={availability.status === 'loading' || Boolean(unavailableReason)}
				/>
				<ScopedAiSourcePicker
					value={references}
					onChange={setReferences}
					disabled={Boolean(unavailableReason)}
				/>
			</div>
			{activeRun ? (
				<TaskDetailScopedAiPanel
					key={`${activeRun.action}:${activeRun.nonce}`}
					action={activeRun.action}
					task={task}
					references={normalizedReferences}
					unavailableReason={unavailableReason}
					availabilityReady={availability.status === 'ready' && availability.availability?.available === true}
					onDismiss={() => setActiveRun(null)}
				/>
			) : null}
		</section>
	)
}

interface TaskDetailScopedAiPanelProps {
	readonly action: TaskDetailScopedAction
	readonly task: TaskDto
	readonly references: readonly AiScopedLinkedReference[]
	readonly unavailableReason: ReturnType<typeof scopedAiUnavailableReason>
	readonly availabilityReady: boolean
	readonly onDismiss: () => void
}

function TaskDetailScopedAiPanel({
	action,
	task,
	references,
	unavailableReason,
	availabilityReady,
	onDismiss
}: TaskDetailScopedAiPanelProps) {
	const { api, workspaceId, currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const startedRef = useRef(false)
	const sessionKey = useMemo(
		() =>
			buildScopedAiSessionKey({
				workspaceId,
				userId: currentUserId,
				module: 'tasks',
				action,
				item: { type: 'task', id: task.id },
				selection: { taskId: task.id },
				references
			}),
		[action, currentUserId, references, task.id, workspaceId]
	)
	const buildRequest = useCallback(
		(input: ScopedAiBuildRequestInput) =>
			buildTaskDetailScopedRequest(action, { type: 'task', taskId: task.id }, references, input),
		[action, references, task.id]
	)
	const { session, start, sendFollowUp, retry, stop, dismiss, setEditedText, setApplying } =
		useScopedAiSession({
			api,
			sessionKey,
			buildRequest,
			summarizeResult: summarizeScopedTaskResult
		})

	useEffect(() => {
		if (!availabilityReady || unavailableReason || startedRef.current || session.status !== 'idle') return
		startedRef.current = true
		void start()
	}, [availabilityReady, session.status, start, unavailableReason])

	const scopeLabel =
		action === 'tasks.summarize' ? t('ai.scoped.tasks.summarize') : t('ai.scoped.tasks.break-down')
	const resultText = session.result?.type === 'text' ? session.result.text : null
	const subtasksResult = session.result?.type === 'subtasks' ? session.result : null
	const reviewText = session.editedText ?? resultText

	const handleDiscard = useCallback(() => {
		dismiss()
		onDismiss()
	}, [dismiss, onDismiss])

	if (session.status === 'idle') {
		return (
			<div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/40 p-3">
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

	return (
		<div className="rounded-xl border border-border bg-card/40 p-3">
			<ScopedAiFrame
				scopeLabel={scopeLabel}
				status={session.status}
				coverage={session.coverage}
				citations={session.citations}
				streamingText={session.streamingText}
				resultText={resultText !== null ? reviewText : null}
				onResultTextChange={resultText !== null ? setEditedText : undefined}
				errorCode={session.errorCode}
				errorMessage={session.errorMessage}
				unavailableReason={unavailableReason}
				editableContent={
					subtasksResult ? (
						<SubtaskProposalEditor
							resultItems={subtasksResult.items}
							createSubtask={async (item) => {
								await engine.createTask({
									projectId: task.projectId,
									parentId: task.id,
									title: item.title.trim(),
									...(item.description.trim() ? { descriptionText: item.description.trim() } : {})
								})
							}}
							setApplying={setApplying}
							onApplied={handleDiscard}
						/>
					) : undefined
				}
				primaryAction={
					resultText !== null ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={() => void navigator.clipboard?.writeText(reviewText ?? '')}
						>
							{t('ai.scoped.copy')}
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

interface SubtaskProposalEditorProps {
	readonly resultItems: readonly AiScopedSubtaskProposalDto[]
	readonly createSubtask: (item: EditableSubtaskProposal) => Promise<void>
	readonly setApplying: (applying: boolean) => void
	readonly onApplied: () => void
}

/** Selectable, editable child proposals. Successful creates are removed so a partial retry cannot duplicate them. */
export function SubtaskProposalEditor({
	resultItems,
	createSubtask,
	setApplying,
	onApplied
}: SubtaskProposalEditorProps) {
	const [items, setItems] = useState<readonly EditableSubtaskProposal[]>([])
	const [selectedIds, setSelectedIds] = useState<Readonly<Record<string, boolean>>>({})
	const [failedIds, setFailedIds] = useState<Readonly<Record<string, boolean>>>({})
	const applyingRef = useRef(false)

	useEffect(() => {
		setItems(resultItems.map((item, index) => ({ ...item, localKey: `${item.id}-${index}` })))
		setSelectedIds(Object.fromEntries(resultItems.map((item, index) => [`${item.id}-${index}`, true])))
		setFailedIds({})
	}, [resultItems])

	const selectedItems = items.filter((item) => selectedIds[item.localKey])
	const hasBlankSelectedTitle = selectedItems.some((item) => !item.title.trim())

	const patchItem = (localKey: string, patch: Partial<EditableSubtaskProposal>) => {
		setItems((current) => current.map((item) => (item.localKey === localKey ? { ...item, ...patch } : item)))
	}

	const applySelected = async () => {
		if (applyingRef.current || selectedItems.length === 0) return
		applyingRef.current = true
		setApplying(true)
		const successfulKeys: string[] = []
		const nextFailed: Record<string, boolean> = {}
		try {
			for (const item of selectedItems) {
				try {
					await createSubtask(item)
					successfulKeys.push(item.localKey)
				} catch {
					nextFailed[item.localKey] = true
				}
			}
			setFailedIds(nextFailed)
			if (successfulKeys.length > 0) {
				setItems((current) => current.filter((item) => !successfulKeys.includes(item.localKey)))
				setSelectedIds((current) => {
					const next = { ...current }
					for (const key of successfulKeys) delete next[key]
					for (const key of Object.keys(nextFailed)) next[key] = true
					return next
				})
			}
			if (Object.keys(nextFailed).length === 0 && successfulKeys.length === selectedItems.length) onApplied()
		} finally {
			applyingRef.current = false
			setApplying(false)
		}
	}

	return (
		<div className="space-y-3">
			<p className="text-xs font-medium text-muted-foreground">{t('ai.scoped.tasks.subtasks.title')}</p>
			{items.map((item) => {
				const titleId = `scoped-subtask-title-${item.localKey}`
				const descriptionId = `scoped-subtask-description-${item.localKey}`
				const checked = selectedIds[item.localKey] === true
				return (
					<article
						key={item.localKey}
						className="space-y-2 rounded-lg border border-border bg-background p-3"
					>
						<div className="flex items-start gap-2">
							<Checkbox
								checked={checked}
								aria-label={t('ai.scoped.tasks.subtasks.select')}
								onCheckedChange={(next) =>
									setSelectedIds((current) => ({ ...current, [item.localKey]: next === true }))
								}
							/>
							<div className="min-w-0 flex-1 space-y-2">
								<label htmlFor={titleId} className="text-xs font-medium text-muted-foreground">
									{t('tasks.create.title-label')}
								</label>
								<Input
									id={titleId}
									value={item.title}
									onChange={(event) => patchItem(item.localKey, { title: event.target.value })}
								/>
								<label htmlFor={descriptionId} className="text-xs font-medium text-muted-foreground">
									{t('tasks.create.description-label')}
								</label>
								<Textarea
									id={descriptionId}
									rows={2}
									value={item.description}
									onChange={(event) => patchItem(item.localKey, { description: event.target.value })}
								/>
								{item.rationale ? <p className="text-xs text-muted-foreground">{item.rationale}</p> : null}
								{failedIds[item.localKey] ? (
									<Badge tone="danger" className="text-[10px]">
										{t('shell.sidebar.action-failed')}
									</Badge>
								) : null}
							</div>
						</div>
					</article>
				)
			})}
			<div className="flex justify-end">
				<Button
					type="button"
					size="sm"
					disabled={selectedItems.length === 0 || hasBlankSelectedTitle}
					onClick={() => void applySelected()}
				>
					{selectedItems.length === 1
						? t('ai.scoped.tasks.subtasks.create-one')
						: t('ai.scoped.tasks.subtasks.create-many', { count: selectedItems.length })}
				</Button>
			</div>
		</div>
	)
}
