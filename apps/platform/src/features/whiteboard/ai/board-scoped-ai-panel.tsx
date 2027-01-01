import type {
	AiScopedLinkedReference,
	AiScopedRequest,
	AiScopedResultDto,
	BoardGhostProposalDto,
	BoardOp
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { type BoardOpsPreviewState, previewBoardOps } from '@huriro/whiteboard'
import { Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type * as Y from 'yjs'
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
	sharedScopedAiUnavailableReason,
	useScopedAiSession,
	useSharedScopedAiAvailability
} from '@/features/ai-assistant/scoped'
import type { TaskApiBridge } from '@/lib/api-bridge'
import { useWorkspace } from '@/lib/workspace'
import {
	type BoardElementFingerprint,
	findProposalCreateCollisions,
	findStaleProposalReferences,
	fingerprintBoardElements,
	validateScopedBoardOps
} from './scoped/board-proposal-guards'

export type BoardScopedAiAction =
	'whiteboard.brainstorm' | 'whiteboard.generate_diagram' | 'whiteboard.cluster' | 'whiteboard.summarize'

const EMPTY_BOARD_OPS: readonly BoardOp[] = []

interface BoardScopedAiInvocation {
	readonly action: BoardScopedAiAction
	readonly elementIds: readonly string[]
	readonly offset: { readonly x: number; readonly y: number }
	readonly baseline: ReadonlyMap<string, BoardElementFingerprint>
	readonly nonce: number
}

export interface BoardScopedAiPanelProps {
	readonly open: boolean
	readonly onClose: () => void
	readonly ydoc: Y.Doc
	readonly pageId: string
	readonly pageTitle: string
	readonly api: TaskApiBridge
	readonly isReadOnly: boolean
	readonly selectedIds: readonly string[]
	readonly viewportCenter: { readonly x: number; readonly y: number }
	readonly revision: number
	readonly onLocalPreviewChange: (preview: BoardOpsPreviewState | null) => void
	readonly onApplyProposal: (proposal: BoardGhostProposalDto) => void
	readonly onInsertSummary: (markdown: string) => boolean
	readonly onCreateDocFromSummary?: ((markdown: string) => Promise<boolean>) | undefined
}

function summarizeBoardScopedResult(result: AiScopedResultDto): string {
	if (result.type === 'board_proposal') return result.proposal.summary
	if (result.type === 'text') return result.text
	return `Result: ${result.type}`
}

function countBoardProposalChanges(ops: readonly BoardOp[]): number {
	let count = 0
	for (const op of ops) {
		if (op.op === 'delete' || op.op === 'group' || op.op === 'ungroup') count += op.ids.length
		else if (op.op === 'move') count += op.moves.length
		else count += 1
	}
	return count
}

function buildBoardScopedRequest(parts: {
	readonly invocation: BoardScopedAiInvocation
	readonly pageId: string
	readonly references: readonly AiScopedLinkedReference[]
	readonly input: ScopedAiBuildRequestInput
}): AiScopedRequest {
	const fields = {
		...(parts.input.input !== undefined ? { input: parts.input.input } : {}),
		...(parts.input.instruction !== undefined ? { instruction: parts.input.instruction } : {}),
		...(parts.input.followUps.length > 0 ? { followUps: [...parts.input.followUps] } : {}),
		references: normalizeScopedAiReferences(parts.references)
	}
	const useOffset =
		parts.invocation.action === 'whiteboard.brainstorm' ||
		parts.invocation.action === 'whiteboard.generate_diagram'
	return {
		action: parts.invocation.action,
		scope: {
			type: 'whiteboard',
			pageId: parts.pageId,
			...(parts.invocation.elementIds.length > 0 ? { elementIds: [...parts.invocation.elementIds] } : {}),
			...(useOffset ? { offset: parts.invocation.offset } : {})
		},
		...fields
	} as AiScopedRequest
}

/** Scoped board assistant. Preview operations stay in memory/scratch state until a human applies them. */
export function BoardScopedAiPanel({
	open,
	onClose,
	ydoc,
	pageId,
	pageTitle,
	api,
	isReadOnly,
	selectedIds,
	viewportCenter,
	revision,
	onLocalPreviewChange,
	onApplyProposal,
	onInsertSummary,
	onCreateDocFromSummary
}: BoardScopedAiPanelProps) {
	const { workspaceId, currentUserId } = useWorkspace()
	const availability = useSharedScopedAiAvailability(api)
	const unavailableReason = sharedScopedAiUnavailableReason(availability)
	const [references, setReferences] = useState<readonly AiScopedLinkedReference[]>([])
	const [promptText, setPromptText] = useState('')
	const [docActionBusy, setDocActionBusy] = useState(false)
	const [docActionError, setDocActionError] = useState(false)
	const [failedApplyResult, setFailedApplyResult] = useState<unknown>(null)
	const [invocation, setInvocation] = useState<BoardScopedAiInvocation | null>(null)
	const normalizedReferences = useMemo(() => normalizeScopedAiReferences(references), [references])
	const chooseAction = useCallback(
		(action: BoardScopedAiAction) => {
			setInvocation({
				action,
				elementIds: [...selectedIds].sort(),
				offset: { x: Math.round(viewportCenter.x - 160), y: Math.round(viewportCenter.y - 120) },
				baseline: fingerprintBoardElements(ydoc),
				nonce: Date.now()
			})
		},
		[selectedIds, viewportCenter.x, viewportCenter.y, ydoc]
	)

	const selectionKey = invocation?.elementIds.join(',') ?? ''
	const sessionKey = useMemo(() => {
		if (!invocation) return `scoped-ai:whiteboard:${workspaceId}:${currentUserId}:${pageId}:inactive`
		return buildScopedAiSessionKey({
			workspaceId,
			userId: currentUserId,
			module: 'whiteboard',
			action: invocation.action,
			item: { type: 'whiteboard', id: pageId },
			selection: { elementIds: invocation.elementIds, nonce: invocation.nonce },
			references: normalizedReferences
		})
	}, [currentUserId, invocation, normalizedReferences, pageId, workspaceId])

	const buildRequest = useCallback(
		(input: ScopedAiBuildRequestInput): AiScopedRequest => {
			if (!invocation) throw new Error('No whiteboard scoped AI invocation selected')
			return buildBoardScopedRequest({ invocation, pageId, references: normalizedReferences, input })
		},
		[invocation, normalizedReferences, pageId]
	)

	const { session, start, sendFollowUp, retry, stop, dismiss, setEditedText, setApplying } =
		useScopedAiSession({
			api,
			sessionKey,
			buildRequest,
			summarizeResult: summarizeBoardScopedResult
		})

	const proposal = session.result?.type === 'board_proposal' ? session.result.proposal : null
	const textResult = session.result?.type === 'text' ? session.result.text : null
	const reviewText = session.editedText ?? textResult ?? ''
	const validatedProposal = useMemo(() => {
		if (!proposal) return null
		const validated = validateScopedBoardOps(proposal.ops)
		return { proposal: { ...proposal, ops: validated.ops }, invalid: validated.invalid }
	}, [proposal])
	const proposalOps = validatedProposal?.proposal.ops ?? EMPTY_BOARD_OPS
	const staleIds = useMemo(() => {
		void revision
		if (!invocation || proposalOps.length === 0) return []
		return findStaleProposalReferences(ydoc, proposalOps, invocation.baseline)
	}, [invocation, proposalOps, revision, ydoc])
	const createCollisions = useMemo(() => {
		void revision
		return proposalOps.length > 0 ? findProposalCreateCollisions(ydoc, proposalOps) : []
	}, [proposalOps, revision, ydoc])
	const proposalInvalid = Boolean(validatedProposal?.invalid) || createCollisions.length > 0
	const stale = staleIds.length > 0

	const localPreview = useMemo(() => {
		void revision
		if (!proposal || validatedProposal?.invalid) return null
		return previewBoardOps(ydoc, proposalOps)
	}, [proposal, proposalOps, revision, validatedProposal?.invalid, ydoc])

	useEffect(() => {
		// Closing the panel hides the private overlay without erasing the memory-only
		// exchange; reopening restores exactly the same preview for review.
		onLocalPreviewChange(open ? localPreview : null)
	}, [localPreview, onLocalPreviewChange, open])

	useEffect(() => {
		return () => onLocalPreviewChange(null)
	}, [onLocalPreviewChange])

	const handleDiscard = useCallback(() => {
		dismiss()
		setInvocation(null)
		onLocalPreviewChange(null)
	}, [dismiss, onLocalPreviewChange])

	const recheckProposalForApply = useCallback(
		(
			ops: readonly BoardOp[],
			baseline: ReadonlyMap<string, BoardElementFingerprint>
		): readonly BoardOp[] | null => {
			// Render-time stale warnings can lag a same-tick collaborator update. Revalidate
			// against the live Y.Doc in the click handler and fail closed rather than applying
			// partial, colliding, locked, or drifted operations.
			const validated = validateScopedBoardOps(ops)
			if (validated.invalid) return null
			if (findProposalCreateCollisions(ydoc, validated.ops).length > 0) return null
			if (findStaleProposalReferences(ydoc, validated.ops, baseline).length > 0) return null
			return validated.ops
		},
		[ydoc]
	)

	if (!open) return null

	const actionItems = [
		{
			id: 'whiteboard.brainstorm',
			label: t('ai.scoped.whiteboard.brainstorm'),
			onSelect: () => chooseAction('whiteboard.brainstorm')
		},
		{
			id: 'whiteboard.generate_diagram',
			label: t('ai.scoped.whiteboard.generate-diagram'),
			onSelect: () => chooseAction('whiteboard.generate_diagram')
		},
		{
			id: 'whiteboard.cluster',
			label: t('ai.scoped.whiteboard.group'),
			onSelect: () => chooseAction('whiteboard.cluster')
		},
		{
			id: 'whiteboard.summarize',
			label: t('ai.scoped.whiteboard.summarize'),
			onSelect: () => chooseAction('whiteboard.summarize')
		}
	]

	const editableContent = proposal ? (
		<div className="space-y-2.5">
			<div className="rounded-lg border border-primary/30 bg-primary/5 p-2.5">
				<div className="flex flex-wrap items-center gap-2">
					<Badge tone="info">{t('ai.scoped.whiteboard.private-preview.title')}</Badge>
					<span className="text-xs text-muted-foreground">
						{t('ai.scoped.whiteboard.ops-count', { count: countBoardProposalChanges(proposalOps) })}
					</span>
				</div>
				<p className="mt-1.5 text-xs text-muted-foreground">
					{t('ai.scoped.whiteboard.private-preview.description')}
				</p>
			</div>
			<p className="text-sm font-medium text-foreground">{proposal.summary}</p>
			{stale || proposalInvalid ? (
				<div className="rounded-lg border border-(--warning)/40 bg-(--warning)/10 p-2.5 text-xs text-foreground">
					<p className="font-medium">{t('ai.scoped.whiteboard.stale.title')}</p>
					<p className="text-muted-foreground">{t('ai.scoped.whiteboard.stale.description')}</p>
				</div>
			) : null}
			{isReadOnly ? <p className="text-xs text-muted-foreground">{t('ai.scoped.read-only')}</p> : null}
		</div>
	) : undefined

	const createDocControl =
		textResult && onCreateDocFromSummary ? (
			<div className="space-y-1">
				<Button
					type="button"
					size="sm"
					tone="outline"
					disabled={docActionBusy || !reviewText.trim() || session.status !== 'ready'}
					onClick={() => {
						setDocActionBusy(true)
						setDocActionError(false)
						void onCreateDocFromSummary(reviewText)
							.then((created) => {
								if (created) handleDiscard()
								else setDocActionError(true)
							})
							.catch(() => setDocActionError(true))
							.finally(() => setDocActionBusy(false))
					}}
				>
					{t('whiteboard.ai.create-doc')}
				</Button>
				{docActionError ? (
					<p role="alert" className="text-xs text-destructive">
						{t('ai.scoped.whiteboard.create-doc-error')}
					</p>
				) : null}
			</div>
		) : null

	const applyFailed = failedApplyResult !== null && failedApplyResult === session.result

	return (
		<aside
			aria-label={t('whiteboard.ai.title')}
			className="absolute top-16 right-3 z-30 flex max-h-[calc(100%-5rem)] w-92 max-w-[calc(100vw-24px)] flex-col gap-3 overflow-y-auto rounded-xl border border-border/80 bg-card/95 p-3 shadow-lg backdrop-blur-md"
		>
			<div className="flex items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
					<Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
					<span className="truncate">{t('whiteboard.ai.title')}</span>
				</div>
				<Button
					type="button"
					size="icon"
					tone="ghost"
					aria-label={t('common.close')}
					onClick={onClose}
					className="size-7 shrink-0"
				>
					<X className="size-4" aria-hidden />
				</Button>
			</div>

			<div className="flex flex-wrap items-center gap-2">
				<ScopedAiActionMenu
					items={actionItems}
					disabled={availability.status === 'loading' || Boolean(unavailableReason)}
				/>
				<ScopedAiSourcePicker
					value={references}
					onChange={setReferences}
					disabled={Boolean(unavailableReason)}
				/>
			</div>
			{selectionKey ? (
				<p className="text-[11px] text-muted-foreground">
					{t('whiteboard.a11y.selected-count', { count: invocation?.elementIds.length ?? 0 })}
				</p>
			) : null}
			{applyFailed ? (
				<p
					role="alert"
					className="rounded-md border border-(--warning)/40 bg-(--warning)/10 px-2.5 py-2 text-xs text-foreground"
				>
					{t('ai.scoped.whiteboard.apply-error')}
				</p>
			) : null}

			{invocation && session.status === 'idle' && !unavailableReason ? (
				<form
					className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background/60 p-2.5"
					onSubmit={(event) => {
						event.preventDefault()
						if (availability.status !== 'ready' || availability.availability?.available !== true) return
						const value = promptText.trim()
						const needsPrompt =
							invocation.action === 'whiteboard.brainstorm' ||
							invocation.action === 'whiteboard.generate_diagram'
						if (needsPrompt && !value) return
						if (value) void start({ input: value })
						else void start()
					}}
				>
					<Input
						value={promptText}
						onChange={(event) => setPromptText(event.target.value)}
						placeholder={t('whiteboard.ai.prompt-placeholder')}
						aria-label={t('whiteboard.ai.prompt-label')}
						className="h-8 min-w-52 flex-1 text-xs"
					/>
					<Button
						type="submit"
						size="sm"
						disabled={
							availability.status !== 'ready' ||
							availability.availability?.available !== true ||
							((invocation.action === 'whiteboard.brainstorm' ||
								invocation.action === 'whiteboard.generate_diagram') &&
								!promptText.trim())
						}
					>
						{t('ai.scoped.run')}
					</Button>
				</form>
			) : null}

			{invocation && session.status !== 'idle' ? (
				<ScopedAiFrame
					scopeLabel={pageTitle}
					status={session.status}
					coverage={session.coverage}
					citations={session.citations}
					streamingText={session.streamingText}
					resultText={textResult !== null ? reviewText : null}
					onResultTextChange={textResult !== null ? setEditedText : undefined}
					errorCode={session.errorCode}
					errorMessage={session.errorMessage}
					unavailableReason={unavailableReason}
					editableContent={editableContent}
					primaryAction={
						proposal ? (
							<Button
								type="button"
								size="sm"
								disabled={isReadOnly || stale || proposalInvalid || session.status !== 'ready'}
								onClick={() => {
									if (!invocation) return
									const ops = recheckProposalForApply(proposalOps, invocation.baseline)
									if (!ops) {
										setFailedApplyResult(session.result)
										return
									}
									setApplying(true)
									try {
										onApplyProposal({ ...proposal, ops: [...ops] })
										handleDiscard()
									} catch {
										setFailedApplyResult(session.result)
									} finally {
										setApplying(false)
									}
								}}
							>
								{t('ai.scoped.whiteboard.apply')}
							</Button>
						) : textResult ? (
							<Button
								type="button"
								size="sm"
								disabled={isReadOnly || !reviewText.trim() || session.status !== 'ready'}
								onClick={() => {
									setApplying(true)
									try {
										const inserted = onInsertSummary(reviewText)
										if (inserted) handleDiscard()
										else setFailedApplyResult(session.result)
									} catch {
										setFailedApplyResult(session.result)
									} finally {
										setApplying(false)
									}
								}}
							>
								{t('ai.scoped.whiteboard.insert-summary')}
							</Button>
						) : undefined
					}
					secondaryActions={
						proposal ? (
							<Button type="button" size="sm" tone="outline" onClick={handleDiscard}>
								{t('ai.scoped.whiteboard.discard')}
							</Button>
						) : (
							createDocControl
						)
					}
					followUpDisabled={Boolean(unavailableReason)}
					onFollowUp={(instruction) => sendFollowUp(instruction)}
					onStop={stop}
					onRetry={() => {
						void retry()
					}}
					onDiscard={handleDiscard}
				/>
			) : null}
		</aside>
	)
}
