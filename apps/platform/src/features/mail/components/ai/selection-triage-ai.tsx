import type { AiScopedMailTriageItemDto, MailConversationDto, MailTagDto } from '@huriro/contracts'
import { type MessageId, t } from '@huriro/i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ScopedAiFrame, useScopedAiSession } from '@/features/ai-assistant/scoped'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace'
import {
	buildMailSelectionScopedRequest,
	buildMailSelectionScopedSessionKey,
	mailScopedResultTranscriptText,
	normalizeMailSelectionIds,
	type ResolvedTriageTags,
	resolveSuggestedTags
} from './scoped-mail-utils'
import type { MailScopedAiUnavailableReason } from './use-mail-scoped-ai-availability'

const URGENCY_LABELS: Record<AiScopedMailTriageItemDto['urgency'], MessageId> = {
	low: 'ai.scoped.mail.urgency.low',
	normal: 'ai.scoped.mail.urgency.normal',
	high: 'ai.scoped.mail.urgency.high',
	urgent: 'ai.scoped.mail.urgency.urgent'
}

function selectedTagEntries(
	selection: Readonly<Record<string, readonly string[]>>
): readonly (readonly [string, readonly string[]])[] {
	return Object.entries(selection)
		.map(([conversationId, tagIds]) => [conversationId, [...new Set(tagIds)]] as const)
		.filter((entry): entry is readonly [string, readonly string[]] => entry[1].length > 0)
}

export interface MailSelectionScopedTriagePanelProps {
	readonly conversationIds: readonly string[]
	readonly conversations: readonly MailConversationDto[]
	readonly tags: readonly MailTagDto[]
	readonly unavailableReason: MailScopedAiUnavailableReason | null
	readonly onApplyTags: (conversationId: string, tagIds: readonly string[]) => Promise<void>
	readonly onDismiss: () => void
}

/**
 * Frozen-selection mail triage review. Suggested tags remain unchecked until a
 * human explicitly reviews them; applying adds only existing workspace tags and
 * never archives, snoozes, assigns, sends, or creates tags.
 */
export function MailSelectionScopedTriagePanel({
	conversationIds,
	conversations,
	tags,
	unavailableReason,
	onApplyTags,
	onDismiss
}: MailSelectionScopedTriagePanelProps) {
	const { api, workspaceId, currentUserId } = useWorkspace()
	const frozenConversationIds = useMemo(() => normalizeMailSelectionIds(conversationIds), [conversationIds])
	const sessionKey = useMemo(
		() =>
			buildMailSelectionScopedSessionKey({
				workspaceId,
				userId: currentUserId,
				conversationIds: frozenConversationIds
			}),
		[currentUserId, frozenConversationIds, workspaceId]
	)
	const buildRequest = useCallback(
		(input: Parameters<typeof buildMailSelectionScopedRequest>[0]['input']) =>
			buildMailSelectionScopedRequest({ conversationIds: frozenConversationIds, input }),
		[frozenConversationIds]
	)
	const { session, start, sendFollowUp, retry, stop, dismiss, setApplying } = useScopedAiSession({
		api,
		sessionKey,
		buildRequest,
		summarizeResult: mailScopedResultTranscriptText
	})
	const startAttemptedRef = useRef(false)
	const applyingRef = useRef(false)
	const [reviewedTagIds, setReviewedTagIds] = useState<Readonly<Record<string, readonly string[]>>>({})
	const [applyFailures, setApplyFailures] = useState<Readonly<Record<string, boolean>>>({})

	useEffect(() => {
		if (startAttemptedRef.current) return
		startAttemptedRef.current = true
		if (session.status === 'idle') void start()
	}, [session.status, start])

	const triageResult = session.result?.type === 'mail_triage' ? session.result : null
	const conversationsById = useMemo(
		() => new Map(conversations.map((conversation) => [conversation.id, conversation])),
		[conversations]
	)
	const resolvedTagsByConversation = useMemo(() => {
		const resolved = new Map<string, ResolvedTriageTags>()
		for (const item of triageResult?.items ?? []) {
			resolved.set(
				item.conversationId,
				resolveSuggestedTags({
					item,
					conversation: conversationsById.get(item.conversationId) ?? null,
					availableTags: tags
				})
			)
		}
		return resolved
	}, [conversationsById, tags, triageResult])

	// A refinement can replace the suggestion set. Drop reviewed ids that no longer
	// exist in the current validated result so Apply cannot use stale proposals.
	useEffect(() => {
		if (!triageResult) return
		const validTagIdsByConversation = new Map<string, Set<string>>()
		for (const item of triageResult.items) {
			validTagIdsByConversation.set(
				item.conversationId,
				new Set(
					(resolvedTagsByConversation.get(item.conversationId)?.matches ?? []).map((match) => match.tag.id)
				)
			)
		}
		setReviewedTagIds((current) => {
			let changed = false
			const next: Record<string, readonly string[]> = {}
			for (const [conversationId, tagIds] of Object.entries(current)) {
				const valid = validTagIdsByConversation.get(conversationId)
				const retained = tagIds.filter((tagId) => valid?.has(tagId))
				if (retained.length !== tagIds.length) changed = true
				if (retained.length > 0) next[conversationId] = retained
			}
			if (Object.keys(current).length !== Object.keys(next).length) changed = true
			return changed ? next : current
		})
	}, [resolvedTagsByConversation, triageResult])

	const toggleReviewedTag = useCallback((conversationId: string, tagId: string, reviewed: boolean) => {
		setReviewedTagIds((current) => {
			const existing = new Set(current[conversationId] ?? [])
			if (reviewed) existing.add(tagId)
			else existing.delete(tagId)
			const next = { ...current }
			if (existing.size > 0) next[conversationId] = [...existing]
			else delete next[conversationId]
			return next
		})
		setApplyFailures((current) => {
			if (!current[conversationId]) return current
			const next = { ...current }
			delete next[conversationId]
			return next
		})
	}, [])

	const entriesToApply = selectedTagEntries(reviewedTagIds)
	const isApplying = session.status === 'applying'

	const applyReviewedTags = async () => {
		if (applyingRef.current || entriesToApply.length === 0) return
		applyingRef.current = true
		setApplying(true)
		try {
			const settled = await Promise.allSettled(
				entriesToApply.map(async ([conversationId, tagIds]) => {
					await onApplyTags(conversationId, tagIds)
					return { conversationId, tagIds }
				})
			)
			const successfulTags = new Map<string, readonly string[]>()
			const failures: Record<string, boolean> = {}
			settled.forEach((result, index) => {
				const entry = entriesToApply[index]
				if (!entry) return
				const [conversationId, tagIds] = entry
				if (result.status === 'fulfilled') successfulTags.set(conversationId, tagIds)
				else failures[conversationId] = true
			})
			setApplyFailures(failures)
			// Successful rows are removed from the review queue; failed rows stay checked
			// so the user can retry without guessing which API call succeeded.
			setReviewedTagIds((current) => {
				const next: Record<string, readonly string[]> = { ...current }
				for (const [conversationId, appliedIds] of successfulTags) {
					const remaining = (next[conversationId] ?? []).filter((tagId) => !appliedIds.includes(tagId))
					if (remaining.length > 0) next[conversationId] = remaining
					else delete next[conversationId]
				}
				return next
			})
		} finally {
			applyingRef.current = false
			setApplying(false)
		}
	}

	const handleDiscard = useCallback(() => {
		dismiss()
		onDismiss()
	}, [dismiss, onDismiss])

	if (frozenConversationIds.length === 0 || frozenConversationIds.length > 10) return null

	const editableContent = triageResult ? (
		<div className="space-y-3">
			<p className="text-xs font-medium text-muted-foreground">{t('ai.scoped.mail.triage.summary')}</p>
			{triageResult.items.map((item) => {
				const resolved = resolvedTagsByConversation.get(item.conversationId) ?? {
					matches: [],
					unmatchedNames: []
				}
				const urgencyTone =
					item.urgency === 'urgent' ? 'danger' : item.urgency === 'high' ? 'warning' : 'secondary'
				return (
					<article
						key={item.conversationId}
						className="space-y-2 rounded-lg border border-border bg-background p-3"
					>
						<div className="flex flex-wrap items-start justify-between gap-2">
							<p className="min-w-0 flex-1 text-sm font-medium text-foreground">{item.subject}</p>
							<div className="flex items-center gap-1.5 text-xs">
								<span className="text-muted-foreground">{t('ai.scoped.mail.urgency')}</span>
								<Badge tone={urgencyTone}>{t(URGENCY_LABELS[item.urgency])}</Badge>
							</div>
						</div>
						<p className="text-sm text-foreground">{item.summary}</p>
						<p className="text-xs text-muted-foreground">{item.reason}</p>
						{item.suggestedTags.length > 0 ? (
							<div className="space-y-1.5">
								<p className="text-xs font-medium text-muted-foreground">
									{t('ai.scoped.mail.tags.suggested')}
								</p>
								<ul className="flex flex-wrap gap-2">
									{resolved.matches.map(({ tag }) => {
										const checkboxId = `mail-triage-tag-${item.conversationId}-${tag.id}`
										const checked = (reviewedTagIds[item.conversationId] ?? []).includes(tag.id)
										return (
											<li key={tag.id} className="flex items-center gap-1.5">
												<Checkbox
													id={checkboxId}
													checked={checked}
													disabled={isApplying}
													onCheckedChange={(nextChecked) =>
														toggleReviewedTag(item.conversationId, tag.id, nextChecked === true)
													}
												/>
												<label htmlFor={checkboxId} className="cursor-pointer text-xs text-foreground">
													{tag.name}
												</label>
											</li>
										)
									})}
									{resolved.unmatchedNames.map((name) => (
										<li key={`unmatched-${name}`}>
											<Badge tone="outline" className="opacity-70">
												{name}
											</Badge>
										</li>
									))}
								</ul>
							</div>
						) : null}
						{applyFailures[item.conversationId] ? (
							<p role="alert" className="text-xs text-destructive">
								{t('shell.sidebar.action-failed')}
							</p>
						) : null}
					</article>
				)
			})}
		</div>
	) : undefined

	return (
		<div
			className={cn('border-b border-border bg-background px-3 py-3')}
			data-testid="mail-scoped-triage-panel"
		>
			<ScopedAiFrame
				scopeLabel={t('ai.scoped.mail.triage')}
				status={session.status}
				coverage={session.coverage}
				citations={session.citations}
				// Structured triage proposals render only after the validated result arrives.
				streamingText=""
				resultText={null}
				errorCode={session.errorCode}
				errorMessage={session.errorMessage}
				unavailableReason={unavailableReason}
				editableContent={editableContent}
				primaryAction={
					triageResult ? (
						<Button
							type="button"
							size="sm"
							disabled={isApplying || entriesToApply.length === 0}
							onClick={() => void applyReviewedTags()}
						>
							{isApplying ? t('ai.scoped.applying') : t('ai.scoped.mail.tags.apply')}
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
