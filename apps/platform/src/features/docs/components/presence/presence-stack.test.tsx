import { activateI18n } from '@huriro/i18n'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { colorForUser } from './presence-color'
import { PresenceStack } from './presence-stack'
import { type DocPeer, TYPING_TTL_MS, useDocPresence } from './use-doc-presence'

activateI18n('en')

class FakeAwareness {
	clientID = 1
	private readonly states = new Map<number, Record<string, unknown>>()
	private readonly listeners = new Set<() => void>()

	setState(clientId: number, state: Record<string, unknown>) {
		this.states.set(clientId, state)
		for (const listener of this.listeners) listener()
	}

	deleteState(clientId: number) {
		this.states.delete(clientId)
		for (const listener of this.listeners) listener()
	}

	getStates() {
		return this.states
	}

	on(_event: string, listener: () => void) {
		this.listeners.add(listener)
	}

	off(_event: string, listener: () => void) {
		this.listeners.delete(listener)
	}
}

function PresenceProbe({
	provider,
	onPeers
}: {
	readonly provider: never
	readonly onPeers: (peers: readonly DocPeer[]) => void
}) {
	const peers = useDocPresence(provider)
	onPeers(peers)
	return <div data-testid="count">{peers.length}</div>
}

describe('docs presence', () => {
	it('returns deterministic 6-digit hex colors compatible with TipTap CollaborationCaret', () => {
		const colorA = colorForUser('user-123')
		const colorB = colorForUser('user-456')
		expect(colorA).toMatch(/^#[0-9a-fA-F]{6}$/)
		expect(colorB).toMatch(/^#[0-9a-fA-F]{6}$/)
		expect(colorForUser('user-123')).toBe(colorA)
	})

	it('deduplicates multi-tab users, tracks cursorSignature, and expires typing state', () => {
		vi.useFakeTimers()
		try {
			vi.setSystemTime(new Date('2026-12-06T12:00:00Z'))
			const awareness = new FakeAwareness()
			const now = Date.now()
			awareness.setState(1, {
				user: { name: 'Self', color: '#2563eb', userId: 'u-self' },
				typing: { at: now }
			})
			awareness.setState(2, {
				user: { name: 'Ada Lovelace', color: '#7c3aed', userId: 'u-ada' },
				typing: { at: now },
				cursor: { anchor: 1, head: 1 }
			})
			awareness.setState(3, {
				user: { name: 'Ada Lovelace', color: '#7c3aed', userId: 'u-ada' },
				cursor: null
			})

			const provider = { awareness } as never
			let latest: readonly DocPeer[] = []
			render(<PresenceProbe provider={provider} onPeers={(peers) => (latest = peers)} />)

			expect(latest).toHaveLength(1)
			expect(latest[0]).toMatchObject({
				key: 'u-ada',
				name: 'Ada Lovelace',
				isTyping: true,
				cursorSignature: '{"anchor":1,"head":1}'
			})

			act(() => {
				vi.advanceTimersByTime(TYPING_TTL_MS + 100)
			})
			expect(latest[0]?.isTyping).toBe(false)
		} finally {
			vi.useRealTimers()
		}
	})

	it('renders typing indicator variants, click-to-follow toggles, and following pill', () => {
		const peers: DocPeer[] = [
			{ key: 'u1', name: 'Ada', color: '#2563eb', isTyping: true, cursorSignature: null },
			{ key: 'u2', name: 'Grace', color: '#7c3aed', isTyping: false, cursorSignature: null }
		]
		const onToggleFollow = vi.fn()
		const onStopFollowing = vi.fn()

		const { rerender } = render(
			<PresenceStack
				peers={peers}
				followingPeerKey={null}
				onToggleFollow={onToggleFollow}
				onStopFollowing={onStopFollowing}
			/>
		)

		expect(screen.getByText('Ada is typing…')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Ada — Click to follow' }))
		expect(onToggleFollow).toHaveBeenCalledWith('u1')

		rerender(
			<PresenceStack
				peers={[
					{ key: 'u1', name: 'Ada', color: '#2563eb', isTyping: true, cursorSignature: null },
					{ key: 'u2', name: 'Grace', color: '#7c3aed', isTyping: true, cursorSignature: null }
				]}
				followingPeerKey="u1"
				onToggleFollow={onToggleFollow}
				onStopFollowing={onStopFollowing}
			/>
		)
		expect(screen.getByText('Ada and Grace are typing…')).toBeInTheDocument()
		expect(screen.getByText('Following Ada')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Stop following' }))
		expect(onStopFollowing).toHaveBeenCalledTimes(1)

		rerender(
			<PresenceStack
				peers={[
					{ key: 'u1', name: 'Ada', color: '#2563eb', isTyping: true, cursorSignature: null },
					{ key: 'u2', name: 'Grace', color: '#7c3aed', isTyping: true, cursorSignature: null },
					{ key: 'u3', name: 'Linus', color: '#059669', isTyping: true, cursorSignature: null }
				]}
				followingPeerKey={null}
				onToggleFollow={onToggleFollow}
				onStopFollowing={onStopFollowing}
			/>
		)
		expect(screen.getByText('Ada and 2 others are typing…')).toBeInTheDocument()
	})
})
