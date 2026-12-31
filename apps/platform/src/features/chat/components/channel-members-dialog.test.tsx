import type { ChatChannelDto } from '@huriro/contracts'
import { activateI18n, t } from '@huriro/i18n'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { mergeChannelSummaries, useChatStore } from '../store/chat-store'
import { ChannelMembersDialog } from './channel-members-dialog'

activateI18n('en')

function makeChannel(overrides: Partial<ChatChannelDto> = {}): ChatChannelDto {
	const now = '2026-12-31T08:00:00Z'
	return {
		id: '00000000-0000-7000-8000-000000000001',
		workspaceId: '00000000-0000-7000-8000-000000000010',
		kind: 'public',
		name: 'general',
		topic: '',
		lastMsgSeq: 0,
		lastRev: 0,
		createdBy: '00000000-0000-7000-8000-000000000101',
		archivedAt: null,
		createdAt: now,
		updatedAt: now,
		version: 1,
		unreadCount: 0,
		hasUnread: false,
		mentionCount: 0,
		muted: false,
		lastReadSeq: 0,
		isMember: true,
		memberCount: 1,
		...overrides
	}
}

describe('mergeChannelSummaries', () => {
	it('preserves previously loaded members when listChannels omits them for non-DM channels', () => {
		const loadedMember = {
			channelId: '00000000-0000-7000-8000-000000000001',
			principalType: 'user' as const,
			principalId: '00000000-0000-7000-8000-000000000101',
			role: 'admin' as const,
			displayName: 'Jean de Dieu HAGENIMANA',
			email: 'jdhagena77@gmail.com',
			joinedAt: '2026-12-31T08:00:00Z'
		}
		const prev = [makeChannel({ members: [loadedMember] })]
		const summary = [makeChannel({ topic: 'Updated topic' })]

		const merged = mergeChannelSummaries(prev, summary)
		expect(merged[0]?.topic).toBe('Updated topic')
		expect(merged[0]?.members).toEqual([loadedMember])
	})

	it('replaces members when the server returns an explicit members array', () => {
		const oldMember = {
			channelId: '00000000-0000-7000-8000-000000000001',
			principalType: 'user' as const,
			principalId: '00000000-0000-7000-8000-000000000101',
			role: 'admin' as const,
			displayName: 'Old Member',
			joinedAt: '2026-12-31T08:00:00Z'
		}
		const prev = [makeChannel({ members: [oldMember] })]
		const next = [makeChannel({ kind: 'dm', members: [] })]

		const merged = mergeChannelSummaries(prev, next)
		expect(merged[0]?.members).toEqual([])
	})
})

function ChannelMembersDialogHarness({ api }: { readonly api: TaskApiBridge }) {
	const ch = useChatStore((s) => s.channels[0] ?? null)
	return <ChannelMembersDialog api={api} channel={ch} />
}

describe('ChannelMembersDialog', () => {
	beforeEach(() => {
		useChatStore.getState().reset()
	})

	it('refreshes channel detail on open and constrains the add-member row so long names truncate', async () => {
		const currentMember = {
			channelId: '00000000-0000-7000-8000-000000000001',
			principalType: 'user' as const,
			principalId: '00000000-0000-7000-8000-000000000101',
			role: 'admin' as const,
			displayName: 'Jean de Dieu HAGENIMANA',
			email: 'jdhagena77@gmail.com',
			joinedAt: '2026-12-31T08:00:00Z'
		}
		const candidate: WorkspaceMemberSummary = {
			userId: '00000000-0000-7000-8000-000000000102',
			displayName: 'Very Long Workspace Member Name For Truncation Check',
			email: 'long-member@example.com',
			role: 'member',
			status: 'active'
		}

		const summaryChannel = makeChannel()
		const detailedChannel = makeChannel({ members: [currentMember] })

		const getChannel = vi.fn().mockResolvedValue(detailedChannel)
		const listMembers = vi.fn().mockResolvedValue([
			{
				userId: currentMember.principalId,
				displayName: currentMember.displayName,
				email: currentMember.email,
				role: 'admin',
				status: 'active'
			} satisfies WorkspaceMemberSummary,
			candidate
		])
		const api = { getChannel, listMembers } as unknown as TaskApiBridge

		useChatStore.setState({ channels: [summaryChannel], membersDialogOpen: true })

		render(<ChannelMembersDialogHarness api={api} />)

		await waitFor(() => {
			expect(getChannel).toHaveBeenCalledWith(summaryChannel.id)
			expect(screen.getByText('Jean de Dieu HAGENIMANA')).toBeInTheDocument()
		})

		const trigger = screen.getByRole('combobox', { name: t('chat.members.add-label') })
		expect(trigger).toHaveClass('min-w-0', 'flex-1')

		const addButton = screen.getByRole('button', { name: t('chat.members.add-submit') })
		expect(addButton).toHaveClass('shrink-0')
		expect(addButton.parentElement).toHaveClass('flex', 'min-w-0', 'items-center')
	})
})
