import type { MailConversationDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Copy, FileText, Reply, StickyNote } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ScopedAiActionMenu, ScopedAiFrame, useScopedAiSession } from '@/features/ai-assistant/scoped'
import { useWorkspace } from '@/lib/workspace'
import {
	audienceForMailConversationAction,
	buildMailConversationScopedRequest,
	buildMailConversationScopedSessionKey,
	type MailConversationScopedAiAction,
	type MailConversationScopedRun,
	mailScopedResultPlainText,
	mailScopedResultTranscriptText
} from './scoped-mail-utils'
import type { MailScopedAiUnavailableReason } from './use-mail-scoped-ai-availability'

export interface MailConversationScopedAiMenuProps {
	readonly disabled: boolean
	readonly onAction: (action: MailConversationScopedAiAction) => void
}

/** Compact verb-led scoped entry point for the open conversation. */
export function MailConversationScopedAiMenu({ disabled, onAction }: MailConversationScopedAiMenuProps) {
	const items = useMemo(
		() => [
			{
				id: 'summarize',
				label: t('ai.scoped.mail.summarize'),
				icon: <FileText aria-hidden="true" />,
				onSelect: () => onAction('mail.summarize')
			},
			{
				id: 'handoff',
				label: t('ai.scoped.mail.handoff'),
				icon: <StickyNote aria-hidden="true" />,
				onSelect: () => onAction('mail.handoff')
			},
			{
				id: 'draft-reply',
				label: t('ai.scoped.mail.draft-reply'),
				icon: <Reply aria-hidden="true" />,
				onSelect: () => onAction('mail.draft_reply')
			}
		],
		[onAction]
	)
	return <ScopedAiActionMenu items={items} disabled={disabled} />
}

function CopyProposalButton({ text }: { readonly text: string }) {
	const [copied, setCopied] = useState(false)
	const resetTimerRef = useRef<number | null>(null)
	const clipboardAvailable =
		typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function'

	useEffect(
		() => () => {
			if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
		},
		[]
	)

	if (!clipboardAvailable) return null
	return (
		<Button
			type="button"
			tone="outline"
			size="sm"
			disabled={!text.trim()}
			onClick={() => {
				void navigator.clipboard
					.writeText(text)
					.then(() => {
						setCopied(true)
						if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
						resetTimerRef.current = window.setTimeout(() => setCopied(false), 1600)
					})
					.catch(() => {
						// Insert remains the primary path; there is no scoped copy-failure catalog id yet.
						setCopied(false)
					})
			}}
		>
			<Copy aria-hidden="true" />
			{copied ? t('ai.scoped.copied') : t('ai.scoped.copy')}
		</Button>
	)
}

interface ConversationScopedActionPanelProps {
	readonly run: MailConversationScopedRun
	readonly conversation: MailConversationDto
	readonly isSharedDraft: boolean
	readonly unavailableReason: MailScopedAiUnavailableReason | null
	readonly onInsertCustomerReply: (text: string) => void
	readonly onInsertInternalNote: (text: string) => void
	readonly onDismiss: () => void
}

function ConversationScopedActionPanel({
	run,
	conversation,
	isSharedDraft,
	unavailableReason,
	onInsertCustomerReply,
	onInsertInternalNote,
	onDismiss
}: ConversationScopedActionPanelProps) {
	const { api, workspaceId, currentUserId } = useWorkspace()
	const sessionKey = useMemo(
		() =>
			buildMailConversationScopedSessionKey({
				workspaceId,
				userId: currentUserId,
				action: run.action,
				conversationId: run.conversationId
			}),
		[currentUserId, run.action, run.conversationId, workspaceId]
	)
	const buildRequest = useCallback(
		(input: Parameters<typeof buildMailConversationScopedRequest>[0]['input']) =>
			buildMailConversationScopedRequest({
				action: run.action,
				conversationId: run.conversationId,
				input
			}),
		[run.action, run.conversationId]
	)
	const { session, start, sendFollowUp, retry, stop, dismiss, setEditedText } = useScopedAiSession({
		api,
		sessionKey,
		buildRequest,
		summarizeResult: mailScopedResultTranscriptText
	})
	const startAttemptedRef = useRef(false)

	useEffect(() => {
		if (startAttemptedRef.current) return
		startAttemptedRef.current = true
		// Reopening a completed memory-only exchange must not spend credits again;
		// only a genuinely idle session is started automatically from the explicit menu action.
		if (session.status === 'idle') void start()
	}, [session.status, start])

	const plainResultText = mailScopedResultPlainText(session.result)
	const reviewText = session.editedText ?? plainResultText
	const draftResult = session.result?.type === 'draft' ? session.result : null
	const actionAudience = audienceForMailConversationAction(run.action)
	const isDraftAction = actionAudience !== null
	const draftText = session.editedText ?? draftResult?.text ?? ''
	const insertionText = (draftResult ? draftText : reviewText) ?? ''

	const handleResultTextChange = useCallback(
		(text: string) => {
			setEditedText(text === plainResultText ? null : text)
		},
		[plainResultText, setEditedText]
	)

	const handleFollowUp = useCallback(
		(instruction: string) =>
			sendFollowUp(instruction, session.editedText !== null ? { editedText: session.editedText } : undefined),
		[sendFollowUp, session.editedText]
	)

	const handleInsert = useCallback(() => {
		const text = insertionText.trim()
		if (!text || session.status !== 'ready') return
		// Insertion is local composer state only. It neither saves a note/draft nor sends.
		if (run.action === 'mail.draft_reply') onInsertCustomerReply(text)
		else onInsertInternalNote(text)
		// Treat insertion as the reviewed application of this memory-only proposal;
		// closing it prevents a second click from appending the same draft again.
		dismiss()
		onDismiss()
	}, [
		dismiss,
		insertionText,
		onDismiss,
		onInsertCustomerReply,
		onInsertInternalNote,
		run.action,
		session.status
	])

	const handleDiscard = useCallback(() => {
		dismiss()
		onDismiss()
	}, [dismiss, onDismiss])

	const audienceBadge = actionAudience ? (
		<div className="flex flex-wrap items-center gap-2 text-xs">
			<span className="font-medium text-muted-foreground">{t('ai.scoped.mail.audience')}</span>
			<Badge tone={actionAudience === 'customer' ? 'info' : 'secondary'}>
				{actionAudience === 'customer'
					? t('ai.scoped.mail.audience.customer')
					: t('ai.scoped.mail.audience.internal')}
			</Badge>
			<span className="text-muted-foreground">
				{actionAudience === 'customer' ? t('ai.scoped.mail.never-send') : t('ai.scoped.mail.private-handoff')}
			</span>
		</div>
	) : null

	const editableContent =
		draftResult && actionAudience ? (
			<div className="space-y-2">
				{audienceBadge}
				{actionAudience === 'customer' && isSharedDraft ? (
					<div
						role="note"
						className="rounded-lg border border-(--warning)/40 bg-(--warning)/10 p-2.5 text-xs text-foreground"
					>
						{t('ai.scoped.mail.shared-draft-warning')}
					</div>
				) : null}
				<Textarea
					aria-label={t('ai.scoped.result.editable-label')}
					value={draftText}
					onChange={(event) =>
						setEditedText(event.target.value === draftResult.text ? null : event.target.value)
					}
					rows={7}
					className="max-h-72 min-h-32 resize-y overflow-auto px-3 py-2.5 text-sm leading-relaxed"
				/>
			</div>
		) : undefined

	return (
		<ScopedAiFrame
			scopeLabel={conversation.subject || conversation.customerEmail || conversation.id}
			status={session.status}
			coverage={session.coverage}
			citations={session.citations}
			streamingText={session.streamingText}
			resultText={reviewText}
			onResultTextChange={plainResultText !== null && !isDraftAction ? handleResultTextChange : undefined}
			errorCode={session.errorCode}
			errorMessage={session.errorMessage}
			unavailableReason={unavailableReason}
			editableContent={editableContent}
			primaryAction={
				draftResult || run.action === 'mail.handoff' ? (
					<Button
						type="button"
						size="sm"
						disabled={session.status !== 'ready' || !insertionText.trim()}
						onClick={handleInsert}
					>
						{run.action === 'mail.handoff'
							? t('ai.scoped.mail.insert-note')
							: t('ai.scoped.mail.insert-draft')}
					</Button>
				) : undefined
			}
			secondaryActions={reviewText ? <CopyProposalButton text={reviewText} /> : undefined}
			followUpDisabled={Boolean(unavailableReason)}
			onFollowUp={handleFollowUp}
			onStop={stop}
			onRetry={() => {
				void retry()
			}}
			onDiscard={handleDiscard}
		/>
	)
}

export interface MailConversationScopedAiPanelProps extends Omit<ConversationScopedActionPanelProps, 'run'> {
	readonly run: MailConversationScopedRun
}

/**
 * Keys the controller by frozen scope + action so switching actions never merges
 * memory exchanges and switching conversations cannot reuse a stale proposal.
 */
export function MailConversationScopedAiPanel(props: MailConversationScopedAiPanelProps) {
	return <ConversationScopedActionPanel key={`${props.run.action}:${props.run.conversationId}`} {...props} />
}
