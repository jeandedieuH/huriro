/**
 * P2-2 citation-quality eval fixtures. Deterministic, DB-free checks that
 * pinned citation mapping keeps labels/links aligned and never turns a denied
 * context lookup into a citation.
 */
import { describe, expect, test } from 'bun:test'
import type { AiAssistantCitationDto, SearchHitDto } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { buildAssistantContextAndCitations, searchHitToCitation } from './assistant'

const WS = '0190a0b1-0000-7000-8000-000000000001'
const USER = '0190a0b1-0000-7000-8000-000000000002'
const TASK_ID = '0190a0b1-0000-7000-8000-000000000101'
const DOC_ID = '0190a0b1-0000-7000-8000-000000000102'
const CHAT_ID = '0190a0b1-0000-7000-8000-000000000103'
const MAIL_MESSAGE_ID = '0190a0b1-0000-7000-8000-000000000104'
const MAIL_CONVERSATION_ID = '0190a0b1-0000-7000-8000-000000000105'

function hit(over: Partial<SearchHitDto> & Pick<SearchHitDto, 'entityType' | 'entityId'>): SearchHitDto {
	return {
		projectId: null,
		identifier: null,
		title: 'Title',
		snippet: 'Snippet',
		score: 0.9,
		deepLink: '/tasks?task=x',
		updatedAt: '2026-01-01T00:00:00Z',
		...over
	}
}

const CITATION_CASES: readonly {
	readonly name: string
	readonly hit: SearchHitDto
	readonly expected: AiAssistantCitationDto | null
}[] = [
	{
		name: 'task hit cites the task entity + identifier link',
		hit: hit({
			entityType: 'task',
			entityId: TASK_ID,
			identifier: 'ENG-142',
			title: 'Fix login',
			snippet: 'Auth regression',
			deepLink: '/projects/ENG/tasks/ENG-142'
		}),
		expected: {
			entityType: 'task',
			entityId: TASK_ID,
			label: 'Fix login',
			snippet: 'Auth regression',
			deepLink: '/projects/ENG/tasks/ENG-142'
		}
	},
	{
		name: 'doc hit preserves slug deep link and title',
		hit: hit({
			entityType: 'doc_page',
			entityId: DOC_ID,
			title: 'Runbook',
			snippet: 'Restart steps',
			deepLink: '/docs/runbook#block-1'
		}),
		expected: {
			entityType: 'doc_page',
			entityId: DOC_ID,
			label: 'Runbook',
			snippet: 'Restart steps',
			deepLink: '/docs/runbook#block-1'
		}
	},
	{
		name: 'chat message hit maps to chat_message',
		hit: hit({
			entityType: 'message',
			entityId: CHAT_ID,
			title: '#general',
			snippet: 'hello',
			deepLink: `/chat?channel=chan-1&message=${CHAT_ID}`
		}),
		expected: {
			entityType: 'chat_message',
			entityId: CHAT_ID,
			label: '#general',
			snippet: 'hello',
			deepLink: `/chat?channel=chan-1&message=${CHAT_ID}`
		}
	},
	{
		name: 'mail message hit cites the parent conversation id from deepLink',
		hit: hit({
			entityType: 'mail_message',
			entityId: MAIL_MESSAGE_ID,
			title: 'Billing question',
			snippet: 'invoice',
			deepLink: `/mail?conversation=${MAIL_CONVERSATION_ID}`
		}),
		expected: {
			entityType: 'mail_conversation',
			entityId: MAIL_CONVERSATION_ID,
			label: 'Billing question',
			snippet: 'invoice',
			deepLink: `/mail?conversation=${MAIL_CONVERSATION_ID}`
		}
	},
	{
		name: 'project hit is not citable by the assistant',
		hit: hit({ entityType: 'project', entityId: TASK_ID, deepLink: '/tasks/projects/x' }),
		expected: null
	},
	{
		name: 'comment hit is not citable as a top-level entity',
		hit: hit({ entityType: 'comment', entityId: TASK_ID, deepLink: '/tasks?task=ENG-1' }),
		expected: null
	}
]

describe('citation quality eval fixtures', () => {
	for (const fixture of CITATION_CASES) {
		test(fixture.name, () => {
			expect(searchHitToCitation(fixture.hit)).toEqual(fixture.expected)
		})
	}

	test('permission-denied context hints and failed search produce zero citations (no leakage)', async () => {
		const actor: ActorContext = {
			principalId: USER,
			userId: USER,
			workspaceId: WS,
			kind: 'user',
			membership: 'active',
			roleKey: 'guest',
			roleRank: 10,
			permissions: new Set(['ai.use'])
		}
		const deniedTx = (() => {
			throw new Error('permission denied')
		}) as unknown as Queryable
		const citations = await buildAssistantContextAndCitations(deniedTx, actor, {
			message: 'summarize private task',
			contextType: 'task',
			contextId: TASK_ID
		})
		expect(citations).toEqual([])
	})

	test('a search hit for an entity the caller cannot access never appears unless the query layer returns it', () => {
		// buildAssistantContextAndCitations only turns hits returned by the
		// permission-filtered search seam into citations; dropped types stay dropped.
		const citableTypes = new Set(['task', 'doc_page', 'message', 'mail_message'])
		for (const fixture of CITATION_CASES) {
			const mapped = searchHitToCitation(fixture.hit)
			if (mapped) expect(citableTypes.has(fixture.hit.entityType)).toBe(true)
		}
	})
})
