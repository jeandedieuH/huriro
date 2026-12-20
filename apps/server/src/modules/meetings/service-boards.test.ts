import { describe, expect, test } from 'bun:test'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { listMeetingBoards } from './service-boards'

const WS_ID = '01950000-0000-7000-8000-000000000110'
const USER_ID = '01950000-0000-7000-8000-000000000111'
const OTHER_USER_ID = '01950000-0000-7000-8000-000000000112'
const MEETING_ID = '01950000-0000-7000-8000-000000000113'

function actor(userId = USER_ID): ActorContext {
	return {
		kind: 'user',
		workspaceId: WS_ID,
		userId,
		principalId: userId,
		membership: 'active',
		roleRank: 20,
		roleKey: 'member',
		permissions: new Set(['meetings.join']),
		requestId: 'req_boards'
	}
}

function createBoardsTx(opts: {
	readonly exempt?: boolean
	readonly workspaceOverride?: boolean
	readonly userOverride?: boolean
	readonly participant?: boolean
	readonly flagEnabled?: boolean
	readonly rollout?: number
}) {
	const txFn = async (strings: TemplateStringsArray, ..._values: unknown[]): Promise<unknown[]> => {
		const q = strings.join(' ? ').replace(/\s+/g, ' ').trim()
		if (q.includes('FROM feature_flags')) {
			return [{ enabled: opts.flagEnabled ?? false, rollout: opts.rollout ?? 0 }]
		}
		if (q.includes('FROM feature_flag_overrides')) {
			return [
				...(opts.workspaceOverride !== undefined
					? [{ scopeType: 'workspace', enabled: opts.workspaceOverride }]
					: []),
				...(opts.userOverride !== undefined ? [{ scopeType: 'user', enabled: opts.userOverride }] : [])
			]
		}
		if (q.includes('AS exempt FROM workspaces')) return [{ exempt: opts.exempt ?? false }]
		if (q.includes('hashtext')) return [{ bucket: 0 }]
		if (q.includes('FROM meetings')) {
			return [{ id: MEETING_ID, title: 'Planning', status: 'active', hostUserId: OTHER_USER_ID }]
		}
		if (q.includes('FROM meeting_participants')) {
			return opts.participant === false ? [] : [{ role: 'participant' }]
		}
		if (q.includes('FROM entity_links')) return []
		return []
	}
	return Object.assign(txFn, { json: (v: unknown) => v }) as unknown as Queryable
}

describe('meeting board feature entitlement', () => {
	test('active Unlimited exemption participates by default when rollout row is false/0', async () => {
		const tx = createBoardsTx({ exempt: true })
		await expect(listMeetingBoards(tx, actor(), MEETING_ID)).resolves.toEqual({ data: [] })
	})

	test('nonexempt workspace is denied when rollout row is false/0', async () => {
		const tx = createBoardsTx({ exempt: false })
		await expect(listMeetingBoards(tx, actor(), MEETING_ID)).rejects.toMatchObject({ status: 403 })
	})

	test('explicit false workspace and user scoped opt-outs win over active Unlimited exemption', async () => {
		for (const scoped of [{ workspaceOverride: false }, { userOverride: false }] as const) {
			const tx = createBoardsTx({ exempt: true, ...scoped })
			await expect(listMeetingBoards(tx, actor(), MEETING_ID)).rejects.toMatchObject({ status: 403 })
		}
	})

	test('nonparticipant remains forbidden even when active Unlimited exemption allows feature', async () => {
		const tx = createBoardsTx({ exempt: true, participant: false })
		await expect(listMeetingBoards(tx, actor(), MEETING_ID)).rejects.toMatchObject({
			status: 403,
			message: 'Only meeting participants can use meeting boards'
		})
	})

	test('fully enabled rollout still succeeds for a nonexempt participant', async () => {
		const tx = createBoardsTx({ exempt: false, flagEnabled: true, rollout: 100 })
		await expect(listMeetingBoards(tx, actor(), MEETING_ID)).resolves.toEqual({ data: [] })
	})
})
