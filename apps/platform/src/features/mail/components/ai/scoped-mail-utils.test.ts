import type { AiScopedMailTriageItemDto, MailConversationDto, MailTagDto } from '@huriro/contracts'
import { describe, expect, it } from 'vitest'
import {
	audienceForMailConversationAction,
	buildMailConversationScopedRequest,
	buildMailConversationScopedSessionKey,
	buildMailSelectionScopedRequest,
	mergeProposalIntoComposerText,
	normalizeMailSelectionIds,
	resolveSuggestedTags
} from './scoped-mail-utils'

const WORKSPACE_ID = '0190a0b1-0000-7000-8000-000000000401'
const USER_ID = '0190a0b1-0000-7000-8000-000000000402'
const CONVERSATION_ID = '0190a0b1-0000-7000-8000-000000000403'

describe('scoped mail utilities', () => {
	it('separates customer and internal draft audiences in session identity', () => {
		expect(audienceForMailConversationAction('mail.draft_reply')).toBe('customer')
		expect(audienceForMailConversationAction('mail.handoff')).toBe('internal')

		const customerKey = buildMailConversationScopedSessionKey({
			workspaceId: WORKSPACE_ID,
			userId: USER_ID,
			action: 'mail.draft_reply',
			conversationId: CONVERSATION_ID
		})
		const internalKey = buildMailConversationScopedSessionKey({
			workspaceId: WORKSPACE_ID,
			userId: USER_ID,
			action: 'mail.handoff',
			conversationId: CONVERSATION_ID
		})
		expect(customerKey).not.toBe(internalKey)
	})

	it('builds closed conversation requests with no thread ids, tools, or cache controls', () => {
		const request = buildMailConversationScopedRequest({
			action: 'mail.draft_reply',
			conversationId: CONVERSATION_ID,
			input: { followUps: [] }
		})

		expect(request).toEqual({
			action: 'mail.draft_reply',
			scope: { type: 'mail_conversation', conversationId: CONVERSATION_ID },
			audience: 'customer'
		})
		expect(JSON.stringify(request)).not.toMatch(/threadId|tool|cache/i)
	})

	it('freezes selection triage ids order-independently', () => {
		const request = buildMailSelectionScopedRequest({
			conversationIds: ['b', 'a', 'b'],
			input: { followUps: [] }
		})
		expect(normalizeMailSelectionIds(['b', 'a', 'b'])).toEqual(['a', 'b'])
		expect(request.scope).toEqual({ type: 'mail_selection', conversationIds: ['a', 'b'] })
	})

	it('append-merges reviewed drafts without destroying existing composer text', () => {
		expect(mergeProposalIntoComposerText('', ' proposal ')).toBe('proposal')
		expect(mergeProposalIntoComposerText('existing draft', 'proposal')).toBe('existing draft\n\nproposal')
		expect(mergeProposalIntoComposerText('existing draft\n\nproposal', 'proposal')).toBe(
			'existing draft\n\nproposal'
		)
	})
	it('matches only existing eligible tags and lets inbox-specific tags win same-named globals', () => {
		const globalTag = { id: 'tag-global', name: 'Urgent', inboxId: null } as MailTagDto
		const inboxTag = { id: 'tag-inbox', name: 'urgent', inboxId: 'inbox-1' } as MailTagDto
		const otherInboxTag = { id: 'tag-other', name: 'Urgent', inboxId: 'inbox-2' } as MailTagDto
		const conversation = { id: CONVERSATION_ID, inboxId: 'inbox-1' } as MailConversationDto
		const item = {
			conversationId: CONVERSATION_ID,
			suggestedTags: ['Urgent', 'Does not exist']
		} as AiScopedMailTriageItemDto

		const resolved = resolveSuggestedTags({
			item,
			conversation,
			availableTags: [globalTag, inboxTag, otherInboxTag]
		})

		expect(resolved.matches.map((match) => match.tag.id)).toEqual(['tag-inbox'])
		expect(resolved.unmatchedNames).toEqual(['Does not exist'])
	})

	it('fails closed for inbox-specific suggestions when the conversation is unavailable', () => {
		const inboxTag = { id: 'tag-inbox', name: 'Urgent', inboxId: 'inbox-1' } as MailTagDto
		const item = { conversationId: CONVERSATION_ID, suggestedTags: ['Urgent'] } as AiScopedMailTriageItemDto

		const resolved = resolveSuggestedTags({ item, conversation: null, availableTags: [inboxTag] })

		expect(resolved.matches).toEqual([])
		expect(resolved.unmatchedNames).toEqual(['Urgent'])
	})
})
