import type {
	AiScopedAudience,
	AiScopedMailTriageItemDto,
	AiScopedRequest,
	AiScopedResultDto,
	MailConversationDto,
	MailTagDto
} from '@huriro/contracts'
import {
	buildScopedAiSessionKey,
	clearScopedAiSession,
	type ScopedAiBuildRequestInput
} from '@/features/ai-assistant/scoped'

export type MailConversationScopedAiAction = 'mail.summarize' | 'mail.handoff' | 'mail.draft_reply'

export interface MailConversationScopedRun {
	readonly action: MailConversationScopedAiAction
	readonly conversationId: string
}

const CONVERSATION_ACTIONS: readonly MailConversationScopedAiAction[] = [
	'mail.summarize',
	'mail.handoff',
	'mail.draft_reply'
]

export function audienceForMailConversationAction(
	action: MailConversationScopedAiAction
): AiScopedAudience | null {
	if (action === 'mail.handoff') return 'internal'
	if (action === 'mail.draft_reply') return 'customer'
	return null
}

export interface ResolvedTriageTagSuggestion {
	readonly suggestedName: string
	readonly tag: MailTagDto
}

export interface ResolvedTriageTags {
	readonly matches: readonly ResolvedTriageTagSuggestion[]
	readonly unmatchedNames: readonly string[]
}

export function resolveSuggestedTags(parts: {
	readonly item: AiScopedMailTriageItemDto
	readonly conversation: MailConversationDto | null
	readonly availableTags: readonly MailTagDto[]
}): ResolvedTriageTags {
	const { item, conversation, availableTags } = parts
	const eligibleTags = availableTags.filter(
		(tag) => tag.inboxId === null || (conversation !== null && tag.inboxId === conversation.inboxId)
	)
	const usedTagIds = new Set<string>()
	const matches: ResolvedTriageTagSuggestion[] = []
	const unmatchedNames: string[] = []
	for (const suggestedName of item.suggestedTags) {
		const normalizedName = suggestedName.trim().toLocaleLowerCase()
		if (!normalizedName) continue
		const candidates = eligibleTags.filter((tag) => tag.name.trim().toLocaleLowerCase() === normalizedName)
		// Inbox-specific tags win over a same-named workspace-wide tag when both are valid.
		const tag =
			candidates.find((candidate) => conversation && candidate.inboxId === conversation.inboxId) ??
			candidates.find((candidate) => candidate.inboxId === null) ??
			candidates[0]
		if (tag && !usedTagIds.has(tag.id)) {
			usedTagIds.add(tag.id)
			matches.push({ suggestedName, tag })
		} else if (!tag) {
			unmatchedNames.push(suggestedName)
		}
	}
	return { matches, unmatchedNames }
}

/** Selection ids are frozen and order-independent: re-running the same set reuses one memory-only exchange. */
export function normalizeMailSelectionIds(conversationIds: readonly string[]): string[] {
	return [...new Set(conversationIds)].sort()
}

export function buildMailConversationScopedSessionKey(parts: {
	readonly workspaceId: string
	readonly userId: string
	readonly action: MailConversationScopedAiAction
	readonly conversationId: string
}): string {
	return buildScopedAiSessionKey({
		workspaceId: parts.workspaceId,
		userId: parts.userId,
		module: 'mail',
		action: parts.action,
		item: { type: 'mail_conversation', id: parts.conversationId },
		selection: { conversationId: parts.conversationId },
		audience: audienceForMailConversationAction(parts.action)
	})
}

export function buildMailSelectionScopedSessionKey(parts: {
	readonly workspaceId: string
	readonly userId: string
	readonly conversationIds: readonly string[]
}): string {
	const frozenIds = normalizeMailSelectionIds(parts.conversationIds)
	return buildScopedAiSessionKey({
		workspaceId: parts.workspaceId,
		userId: parts.userId,
		module: 'mail',
		action: 'mail.triage',
		item: { type: 'mail_selection', id: frozenIds.join(',') },
		selection: { conversationIds: frozenIds },
		audience: null
	})
}

/** A real conversation switch invalidates every scoped exchange for the previous conversation. */
export function clearMailConversationScopedSessions(parts: {
	readonly workspaceId: string
	readonly userId: string
	readonly conversationId: string
}): void {
	for (const action of CONVERSATION_ACTIONS) {
		clearScopedAiSession(
			buildMailConversationScopedSessionKey({
				workspaceId: parts.workspaceId,
				userId: parts.userId,
				action,
				conversationId: parts.conversationId
			})
		)
	}
}

function requestFields(input: ScopedAiBuildRequestInput) {
	return {
		...(input.input !== undefined ? { input: input.input } : {}),
		...(input.instruction !== undefined ? { instruction: input.instruction } : {}),
		...(input.followUps.length > 0 ? { followUps: [...input.followUps] } : {})
	}
}

export function buildMailConversationScopedRequest(parts: {
	readonly action: MailConversationScopedAiAction
	readonly conversationId: string
	readonly input: ScopedAiBuildRequestInput
}): AiScopedRequest {
	const scope = { type: 'mail_conversation' as const, conversationId: parts.conversationId }
	const fields = requestFields(parts.input)
	if (parts.action === 'mail.summarize') {
		return { action: 'mail.summarize', scope, ...fields }
	}
	if (parts.action === 'mail.handoff') {
		return { action: 'mail.handoff', scope, ...fields }
	}
	return { action: 'mail.draft_reply', scope, audience: 'customer', ...fields }
}

export function buildMailSelectionScopedRequest(parts: {
	readonly conversationIds: readonly string[]
	readonly input: ScopedAiBuildRequestInput
}): AiScopedRequest {
	return {
		action: 'mail.triage',
		scope: { type: 'mail_selection', conversationIds: normalizeMailSelectionIds(parts.conversationIds) },
		...requestFields(parts.input)
	}
}

/** Plain-text transcript representation used only for bounded same-scope follow-up memory. */
export function mailScopedResultTranscriptText(result: AiScopedResultDto): string {
	if (result.type === 'text' || result.type === 'draft') return result.text
	if (result.type === 'mail_triage') {
		return result.items.map((item) => `${item.subject}: ${item.urgency} — ${item.summary}`).join('\n')
	}
	return `Result: ${result.type}`
}

export function mailScopedResultPlainText(result: AiScopedResultDto | null): string | null {
	if (!result) return null
	if (result.type === 'text' || result.type === 'draft') return result.text
	return null
}

/**
 * Insertion must never silently destroy a draft the user or a teammate already typed.
 * Re-inserting the exact same proposal is idempotent; otherwise the reviewed text is appended.
 */
export function mergeProposalIntoComposerText(existingText: string, proposalText: string): string {
	const proposal = proposalText.trim()
	if (!proposal) return existingText
	const existing = existingText.trim()
	if (!existing) return proposal
	if (existingText.includes(proposal)) return existingText
	return `${existingText.replace(/\s+$/u, '')}\n\n${proposal}`
}
