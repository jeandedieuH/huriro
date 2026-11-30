/**
 * ADR-0037 change-feed invalidation hints — permission-filter deny paths:
 * - chat_channel hints reach members but never non-members of private channels
 * - membership-change hints DO reach the affected user (user:<id> scope) even
 *   after they lose channel access
 * - mail_inbox/mail_conversation hints are hidden from users without inbox access
 * - agent_approval hints never reach users lacking approval.decide
 * - scopeless mail rows fail closed
 */
import { beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { TestDb } from '@huriro/test-utils'
import { apiRequest, createIntegrationServer, getTestDb, seedM1Fixture } from './test-harness'

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

type Fixture = Awaited<ReturnType<typeof seedM1Fixture>>
type App = ReturnType<typeof createIntegrationServer>['app']

function reqAs(app: App, fixture: Fixture, userId: string, path: string) {
	return apiRequest(app, { workspaceId: fixture.workspaceId, userId, path })
}

interface ChangeRow {
	readonly entity: string
	readonly id: string
	readonly scope: readonly string[]
}

async function fetchChanges(app: App, fixture: Fixture, userId: string): Promise<ChangeRow[]> {
	const res = await reqAs(app, fixture, userId, '/api/v1/sync/changes?since=0&limit=500')
	expect(res.status).toBe(200)
	return (res.json['changes'] as ChangeRow[]) ?? []
}

describe('ADR-0037 hint permission filtering (PostgreSQL 18)', () => {
	test('private channel hints reach members, never non-members; removed member gets the user-scoped hint', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		const ws = fixture.workspaceId
		const owner = fixture.ownerId
		const memberA = fixture.memberAId
		const memberB = fixture.memberBId

		// Owner creates a private channel with memberA only.
		const createRes = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/chat/channels',
			workspaceId: ws,
			userId: owner,
			headers: { 'idempotency-key': randomUUID() },
			body: { kind: 'private', name: `priv-${randomUUID().slice(0, 6)}`, memberIds: [memberA] }
		})
		expect(createRes.status).toBe(201)
		const channelId = String(createRes.json['id'])

		const memberChanges = await fetchChanges(app, fixture, memberA)
		const memberHint = memberChanges.find((c) => c.entity === 'chat_channel' && c.id === channelId)
		expect(memberHint).toBeDefined()

		// memberB is not in the private channel — must NOT see its hints.
		const outsiderChanges = await fetchChanges(app, fixture, memberB)
		const outsiderHint = outsiderChanges.find((c) => c.entity === 'chat_channel' && c.id === channelId)
		expect(outsiderHint).toBeUndefined()

		// Now remove memberA. The removal hint carries user:<memberA> scope so
		// the affected user learns about it even though they just lost access.
		const removeRes = await apiRequest(app, {
			method: 'DELETE',
			path: `/api/v1/chat/channels/${channelId}/members/${memberA}`,
			workspaceId: ws,
			userId: owner,
			headers: { 'idempotency-key': randomUUID() }
		})
		expect(removeRes.status).toBeLessThan(300)

		const afterRemoval = await fetchChanges(app, fixture, memberA)
		const removalHint = afterRemoval.find(
			(c) => c.entity === 'chat_channel' && c.id === channelId && c.scope.some((s) => s === `user:${memberA}`)
		)
		expect(removalHint).toBeDefined()

		// …but the member-creation hint rows scoped only to the channel must not
		// newly appear for a user who never had access.
		const bAfter = await fetchChanges(app, fixture, memberB)
		expect(
			bAfter.find(
				(c) =>
					c.entity === 'chat_channel' && c.id === channelId && c.scope.some((s) => s === `user:${memberA}`)
			)
		).toBeUndefined()
	})

	test('mail hints hidden from users without inbox access; deciders-only approval hints; scopeless mail rows fail closed', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)
		const ws = fixture.workspaceId
		const owner = fixture.ownerId
		const memberA = fixture.memberAId
		const guest = fixture.guestId

		// Seed mail hint rows directly: one scoped to an inbox, one scopeless.
		// Direct SQL mirrors what the writers append — the filter is the unit
		// under test, not the writers.
		const conversationId = randomUUID()
		const inboxId = randomUUID()
		await db.owner`
			INSERT INTO mail_inboxes (id, workspace_id, name, position, settings)
			VALUES (${inboxId}, ${ws}, 'Hint test inbox', 0, '{}'::jsonb)
		`
		const [mailSeq] = await db.owner<{ c: string | number }[]>`
			UPDATE workspace_seq SET last_cursor = last_cursor + 2 WHERE workspace_id = ${ws} RETURNING last_cursor AS c
		`
		if (!mailSeq) throw new Error('missing workspace_seq row')
		const mailEnd = Number(mailSeq.c)
		await db.owner`
			INSERT INTO change_log (workspace_id, cursor, entity_type, entity_id, action, scope, payload, actor_id)
			VALUES
				(${ws}, ${mailEnd - 1}, 'mail_conversation', ${conversationId}, 'upsert', ${[`mail_inbox:${inboxId}`]}, NULL, ${owner}),
				(${ws}, ${mailEnd}, 'mail_conversation', ${randomUUID()}, 'upsert', '{}'::text[], NULL, ${owner})
		`

		// Owner has full access — sees the scoped hint. The scopeless row must
		// fail closed even for the owner (scope is the security boundary).
		const ownerChanges = await fetchChanges(app, fixture, owner)
		expect(
			ownerChanges.find((c) => c.entity === 'mail_conversation' && c.id === conversationId)
		).toBeDefined()
		expect(
			ownerChanges.filter((c) => c.entity === 'mail_conversation').every((c) => c.scope.length > 0)
		).toBe(true)

		// memberA (member role, mail.read) — inbox is workspace-visible by
		// default, so accessible. Guest has NO mail.read — must see nothing.
		const memberChanges = await fetchChanges(app, fixture, memberA)
		expect(
			memberChanges.find((c) => c.entity === 'mail_conversation' && c.id === conversationId)
		).toBeDefined()

		const guestChanges = await fetchChanges(app, fixture, guest)
		expect(
			guestChanges.filter((c) => c.entity === 'mail_conversation' || c.entity === 'mail_inbox')
		).toHaveLength(0)

		// Approval hints: member role HAS approval.decide, guest does not.
		const approvalId = randomUUID()
		const [apSeq] = await db.owner<{ c: string | number }[]>`
			UPDATE workspace_seq SET last_cursor = last_cursor + 1 WHERE workspace_id = ${ws} RETURNING last_cursor AS c
		`
		if (!apSeq) throw new Error('missing workspace_seq row')
		await db.owner`
			INSERT INTO change_log (workspace_id, cursor, entity_type, entity_id, action, scope, payload, actor_id)
			VALUES (${ws}, ${Number(apSeq.c)}, 'agent_approval', ${approvalId}, 'upsert', ${['perm:approval.decide']}, ${JSON.stringify({ id: approvalId, status: 'pending' })}::jsonb, ${owner})
		`
		const memberAfter = await fetchChanges(app, fixture, memberA)
		expect(memberAfter.find((c) => c.entity === 'agent_approval' && c.id === approvalId)).toBeDefined()
		const guestAfter = await fetchChanges(app, fixture, guest)
		expect(guestAfter.find((c) => c.entity === 'agent_approval')).toBeUndefined()
	})
})
