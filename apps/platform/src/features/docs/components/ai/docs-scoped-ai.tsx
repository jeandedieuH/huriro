import type { AiScopedLinkedReference, AiScopedRequest } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import type { Editor } from '@tiptap/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
	buildScopedAiSessionKey,
	normalizeScopedAiReferences,
	ScopedAiActionMenu,
	type ScopedAiBuildRequestInput,
	ScopedAiFrame,
	ScopedAiSourcePicker,
	type SharedScopedAiAvailabilityState,
	sharedScopedAiUnavailableReason,
	useScopedAiSession
} from '@/features/ai-assistant/scoped'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import {
	type DocsScopedAiAction,
	type DocsScopedAiOpenRequest,
	useDocsScopedAiStore
} from './docs-scoped-ai-store'
import {
	applyDocsScopedReplacement,
	captureDocsScopedSelection,
	docsScopedTargetIsCurrent,
	insertDocsScopedMarkdown,
	proposeDocsScopedReplacement
} from './docs-scoped-ai-utils'

const EMPTY_DOCS_REFERENCES: readonly AiScopedLinkedReference[] = []

export interface DocsScopedAiControlsProps {
	readonly pageId: string
	readonly editor: Editor | null
	readonly canWrite: boolean
	readonly availability: SharedScopedAiAvailabilityState
	readonly className?: string | undefined
}

/** Page-header scoped-AI controls rendered alongside the page utility actions. */
export function DocsScopedAiControls({
	pageId,
	editor,
	canWrite,
	availability,
	className
}: DocsScopedAiControlsProps) {
	const pushToast = useUiStore((state) => state.pushToast)
	const unavailableReason = sharedScopedAiUnavailableReason(availability)
	const openAction = useDocsScopedAiStore((state) => state.openAction)
	const references = useDocsScopedAiStore((state) => state.referencesByPage[pageId] ?? EMPTY_DOCS_REFERENCES)
	const setReferences = useDocsScopedAiStore((state) => state.setReferences)

	const openPageAction = useCallback(
		(action: DocsScopedAiAction) => {
			if (!editor) return
			if (action === 'docs.rewrite') {
				const selection = captureDocsScopedSelection(editor, pageId)
				if (!selection) {
					pushToast({ tone: 'warning', title: t('ai.scoped.docs.empty-selection') })
					return
				}
				openAction(pageId, { action, selection })
				return
			}
			openAction(pageId, { action, insertPos: editor.state.selection.anchor })
		},
		[editor, openAction, pageId, pushToast]
	)

	const compactTriggerClass = 'h-7 min-h-0 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground'

	return (
		<div className={cn('flex flex-wrap items-center gap-1.5', className)} data-testid="docs-scoped-ai">
			<ScopedAiActionMenu
				tone="ghost"
				className={compactTriggerClass}
				items={[
					{
						id: 'docs.draft',
						label: t('ai.scoped.docs.draft'),
						onSelect: () => openPageAction('docs.draft')
					},
					{
						id: 'docs.answer',
						label: t('ai.scoped.docs.ask'),
						onSelect: () => openPageAction('docs.answer')
					},
					{
						id: 'docs.rewrite',
						label: t('ai.scoped.docs.rewrite'),
						disabled: !canWrite,
						onSelect: () => openPageAction('docs.rewrite')
					}
				]}
				disabled={!editor || availability.status === 'loading' || Boolean(unavailableReason)}
			/>
			<ScopedAiSourcePicker
				compact
				tone="ghost"
				triggerClassName={compactTriggerClass}
				value={references}
				onChange={(nextReferences) => setReferences(pageId, nextReferences)}
				disabled={Boolean(unavailableReason)}
			/>
		</div>
	)
}

export interface DocsScopedAiPanelProps {
	readonly pageId: string
	readonly pageTitle: string
	readonly editor: Editor | null
	readonly ydoc: Y.Doc
	readonly canWrite: boolean
	readonly suggestingMode: boolean
	readonly availability: SharedScopedAiAvailabilityState
}

/** Review surface for an active page-level scoped-AI run. */
export function DocsScopedAiPanel({
	pageId,
	pageTitle,
	editor,
	ydoc,
	canWrite,
	suggestingMode,
	availability
}: DocsScopedAiPanelProps) {
	const unavailableReason = sharedScopedAiUnavailableReason(availability)
	const openRequest = useDocsScopedAiStore((state) => state.openByPage[pageId])
	const references = useDocsScopedAiStore((state) => state.referencesByPage[pageId] ?? EMPTY_DOCS_REFERENCES)
	const [editorRevision, setEditorRevision] = useState(0)

	useEffect(() => {
		if (!editor) return
		const handleTransaction = () => setEditorRevision((revision) => revision + 1)
		editor.on('transaction', handleTransaction)
		return () => {
			editor.off('transaction', handleTransaction)
		}
	}, [editor])

	if (!openRequest) return null

	return (
		<section className="mx-auto mb-3 max-w-3xl space-y-2 px-4" data-testid="docs-scoped-ai-panel">
			<DocsScopedAiRunPanel
				key={`${openRequest.nonce}:${openRequest.action}`}
				pageId={pageId}
				pageTitle={pageTitle}
				editor={editor}
				ydoc={ydoc}
				canWrite={canWrite}
				suggestingMode={suggestingMode}
				editorRevision={editorRevision}
				request={openRequest}
				references={references}
				unavailableReason={unavailableReason}
				availabilityReady={availability.status === 'ready' && availability.availability?.available === true}
			/>
		</section>
	)
}

interface DocsScopedAiRunPanelProps {
	readonly pageId: string
	readonly pageTitle: string
	readonly editor: Editor | null
	readonly ydoc: Y.Doc
	readonly canWrite: boolean
	readonly suggestingMode: boolean
	readonly editorRevision: number
	readonly request: DocsScopedAiOpenRequest
	readonly references: readonly AiScopedLinkedReference[]
	readonly unavailableReason: ReturnType<typeof sharedScopedAiUnavailableReason>
	readonly availabilityReady: boolean
}

function buildDocsScopedRequest(parts: {
	readonly action: DocsScopedAiAction
	readonly pageId: string
	readonly selection?: DocsScopedAiOpenRequest['selection']
	readonly references: readonly AiScopedLinkedReference[]
	readonly input: ScopedAiBuildRequestInput
}): AiScopedRequest {
	const fields = {
		...(parts.input.input !== undefined ? { input: parts.input.input } : {}),
		...(parts.input.instruction !== undefined ? { instruction: parts.input.instruction } : {}),
		...(parts.input.followUps.length > 0 ? { followUps: [...parts.input.followUps] } : {}),
		references: normalizeScopedAiReferences(parts.references)
	}
	if (parts.action === 'docs.rewrite' && parts.selection) {
		return {
			action: 'docs.rewrite',
			scope: {
				type: 'doc_selection',
				pageId: parts.pageId,
				blockId: parts.selection.blockId,
				targetText: parts.selection.targetText
			},
			...fields
		}
	}
	return {
		action: parts.action === 'docs.answer' ? 'docs.answer' : 'docs.draft',
		scope: { type: 'doc_page', pageId: parts.pageId },
		...fields
	}
}

function summarizeDocsScopedResult(result: {
	readonly type: string
	readonly text?: string
	readonly replacementText?: string
}): string {
	if (result.type === 'doc_edit') return result.replacementText ?? ''
	return result.text ?? `Result: ${result.type}`
}

function DocsScopedAiRunPanel({
	pageId,
	pageTitle,
	editor,
	ydoc,
	canWrite,
	suggestingMode,
	editorRevision,
	request,
	references,
	unavailableReason,
	availabilityReady
}: DocsScopedAiRunPanelProps) {
	const { api, workspaceId, currentUserId } = useWorkspace()
	const closeAction = useDocsScopedAiStore((state) => state.closeAction)
	const [promptText, setPromptText] = useState('')
	const [failedApplyResult, setFailedApplyResult] = useState<unknown>(null)
	const sessionKey = useMemo(
		() =>
			buildScopedAiSessionKey({
				workspaceId,
				userId: currentUserId,
				module: 'docs',
				action: request.action,
				item: { type: 'doc_page', id: pageId },
				selection: request.selection ?? { pageId, insertPos: request.insertPos ?? null },
				references
			}),
		[currentUserId, pageId, references, request.action, request.insertPos, request.selection, workspaceId]
	)
	const buildRequest = useCallback(
		(input: ScopedAiBuildRequestInput) =>
			buildDocsScopedRequest({
				action: request.action,
				pageId,
				selection: request.selection,
				references,
				input
			}),
		[pageId, references, request.action, request.selection]
	)
	const { session, start, sendFollowUp, retry, stop, dismiss, setEditedText, setApplying } =
		useScopedAiSession({
			api,
			sessionKey,
			buildRequest,
			summarizeResult: summarizeDocsScopedResult
		})

	const handleDiscard = useCallback(() => {
		dismiss()
		closeAction(pageId)
	}, [closeAction, dismiss, pageId])

	const textResult = session.result?.type === 'text' ? session.result.text : null
	const rewriteResult = session.result?.type === 'doc_edit' ? session.result : null
	const reviewText = session.editedText ?? textResult ?? rewriteResult?.replacementText ?? ''
	void editorRevision
	const targetIsCurrent =
		editor && request.selection ? docsScopedTargetIsCurrent(editor, request.selection) : false

	if (session.status === 'idle' && !unavailableReason) {
		const placeholder =
			request.action === 'docs.answer'
				? t('ai.scoped.docs.ask-placeholder')
				: request.action === 'docs.rewrite'
					? t('ai.scoped.docs.rewrite-instruction')
					: t('ai.scoped.docs.draft-placeholder')
		return (
			<form
				className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/40 p-3"
				onSubmit={(event) => {
					event.preventDefault()
					const value = promptText.trim()
					if (!availabilityReady || (request.action !== 'docs.draft' && !value)) return
					if (request.action === 'docs.rewrite') void start({ instruction: value })
					else void start({ input: value })
				}}
			>
				<Input
					value={promptText}
					onChange={(event) => setPromptText(event.target.value)}
					placeholder={placeholder}
					aria-label={placeholder}
					className="h-8 min-w-64 flex-1 text-xs"
				/>
				<Button
					type="submit"
					size="sm"
					disabled={!availabilityReady || (request.action !== 'docs.draft' && !promptText.trim())}
				>
					{t('ai.scoped.run')}
				</Button>
				<Button type="button" size="sm" tone="ghost" onClick={handleDiscard}>
					{t('common.cancel')}
				</Button>
			</form>
		)
	}

	const editableContent = rewriteResult ? (
		<div className="space-y-3">
			<div className="grid gap-3 md:grid-cols-2">
				<section className="space-y-1.5">
					<p className="text-xs font-medium text-muted-foreground">{t('ai.scoped.docs.diff.before')}</p>
					<div className="max-h-52 overflow-y-auto rounded-md border border-border bg-muted/30 p-2.5 text-sm whitespace-pre-wrap">
						{rewriteResult.originalText}
					</div>
				</section>
				<section className="space-y-1.5">
					<p className="text-xs font-medium text-muted-foreground">{t('ai.scoped.docs.diff.after')}</p>
					<Textarea
						aria-label={t('ai.scoped.result.editable-label')}
						value={reviewText}
						onChange={(event) =>
							setEditedText(event.target.value === rewriteResult.replacementText ? null : event.target.value)
						}
						rows={7}
						className="max-h-52 min-h-28 resize-y overflow-auto text-sm"
					/>
				</section>
			</div>
			{!targetIsCurrent ? (
				<div className="rounded-lg border border-(--warning)/40 bg-(--warning)/10 p-2.5 text-xs text-foreground">
					<p className="font-medium">{t('ai.scoped.docs.stale-target.title')}</p>
					<p className="text-muted-foreground">{t('ai.scoped.docs.stale-target.description')}</p>
				</div>
			) : null}
			{!canWrite ? <p className="text-xs text-muted-foreground">{t('ai.scoped.read-only')}</p> : null}
		</div>
	) : undefined

	const applyFailed = failedApplyResult !== null && failedApplyResult === session.result
	const localApplyError = applyFailed ? (
		<p
			role="alert"
			className="rounded-md border border-(--warning)/40 bg-(--warning)/10 px-2.5 py-2 text-xs text-foreground"
		>
			{t('ai.scoped.docs.apply-error')}
		</p>
	) : null

	return (
		<div className="space-y-2 rounded-xl border border-border bg-card/40 p-3">
			{localApplyError}
			<ScopedAiFrame
				scopeLabel={pageTitle}
				status={session.status}
				coverage={session.coverage}
				citations={session.citations}
				streamingText={session.streamingText}
				resultText={textResult}
				onResultTextChange={textResult !== null ? setEditedText : undefined}
				errorCode={session.errorCode}
				errorMessage={session.errorMessage}
				unavailableReason={unavailableReason}
				editableContent={editableContent}
				primaryAction={
					rewriteResult ? (
						<Button
							type="button"
							size="sm"
							disabled={!editor || !canWrite || !targetIsCurrent || session.status !== 'ready'}
							onClick={() => {
								if (!editor || !request.selection) return
								setApplying(true)
								try {
									const applied = suggestingMode
										? proposeDocsScopedReplacement(ydoc, request.selection, reviewText, currentUserId)
										: applyDocsScopedReplacement(editor, request.selection, reviewText)
									if (applied) handleDiscard()
									else setFailedApplyResult(session.result)
								} finally {
									setApplying(false)
								}
							}}
						>
							{suggestingMode ? t('ai.scoped.docs.submit-suggestion') : t('ai.scoped.docs.insert')}
						</Button>
					) : request.action === 'docs.draft' && textResult ? (
						<Button
							type="button"
							size="sm"
							disabled={!editor || !canWrite || !reviewText.trim() || session.status !== 'ready'}
							onClick={() => {
								if (!editor) return
								setApplying(true)
								try {
									const inserted = insertDocsScopedMarkdown(
										editor,
										reviewText,
										request.insertPos,
										suggestingMode ? { authorId: currentUserId } : undefined
									)
									if (inserted) handleDiscard()
									else setFailedApplyResult(session.result)
								} finally {
									setApplying(false)
								}
							}}
						>
							{suggestingMode ? t('ai.scoped.docs.submit-suggestion') : t('ai.scoped.docs.insert-below')}
						</Button>
					) : textResult ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={() => void navigator.clipboard?.writeText(reviewText)}
						>
							{t('ai.scoped.copy')}
						</Button>
					) : undefined
				}
				secondaryActions={
					request.action === 'docs.rewrite' && suggestingMode ? (
						<Badge tone="info">{t('docs.mode.suggesting')}</Badge>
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
