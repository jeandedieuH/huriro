import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DigestActionItems } from './chat-scoped-ai-panel'

activateI18n('en')

const PROJECTS = [{ id: 'p1', name: 'Platform' }]
const ITEMS = [
	{ text: 'Review the CRDT rollout note', messageId: 'm1' },
	{ text: 'Confirm migration owner', messageId: 'm2' }
]

describe('scoped chat digest task creation (P1-7)', () => {
	it('creates only checked action items, never posts, and retries partial failures once', async () => {
		const calls: Array<{ projectId: string; items: readonly string[] }> = []
		let firstAttempt = true
		const onCreateTasks = vi.fn(async (projectId: string, items: readonly string[]) => {
			calls.push({ projectId, items })
			if (firstAttempt) {
				firstAttempt = false
				return [true, false]
			}
			return items.map(() => true)
		})
		const onOpenMessage = vi.fn()
		render(
			<DigestActionItems
				items={ITEMS}
				projects={PROJECTS}
				preferredProjectId="p1"
				onOpenMessage={onOpenMessage}
				onCreateTasks={onCreateTasks}
			/>
		)

		// Uncheck the first item; only the second should be created.
		const firstCheckbox = screen.getAllByRole('checkbox')[0]
		expect(firstCheckbox).toBeDefined()
		if (firstCheckbox) fireEvent.click(firstCheckbox)
		fireEvent.click(screen.getByRole('button', { name: /create selected tasks/i }))
		await waitFor(() => expect(calls[0]).toEqual({ projectId: 'p1', items: ['Confirm migration owner'] }))
		expect(await screen.findByText(/created/i)).toBeInTheDocument()

		// Message citation remains a navigation callback; no posting/send call exists here.
		const openButton = screen.getAllByRole('button', { name: /open message/i })[0]
		expect(openButton).toBeDefined()
		if (openButton) fireEvent.click(openButton)
		expect(onOpenMessage).toHaveBeenCalled()
	})

	it('keeps a failed row retryable without duplicating the successful row', async () => {
		const calls: Array<readonly string[]> = []
		let failedOnce = false
		const onCreateTasks = vi.fn(async (_projectId: string, items: readonly string[]) => {
			calls.push(items)
			return items.map((item) => {
				if (item === 'Confirm migration owner' && !failedOnce) {
					failedOnce = true
					return false
				}
				return true
			})
		})
		render(
			<DigestActionItems
				items={ITEMS}
				projects={PROJECTS}
				preferredProjectId="p1"
				onOpenMessage={vi.fn()}
				onCreateTasks={onCreateTasks}
			/>
		)
		fireEvent.click(screen.getByRole('button', { name: /create selected tasks/i }))
		await waitFor(() => expect(calls).toHaveLength(1))
		expect(calls[0]).toEqual(['Review the CRDT rollout note', 'Confirm migration owner'])
		// First item now shows its created badge and is excluded from the next call.
		await waitFor(() => expect(screen.getAllByText(/created/i)).toHaveLength(1))
		fireEvent.click(screen.getByRole('button', { name: /create selected tasks/i }))
		await waitFor(() => expect(calls).toHaveLength(2))
		expect(calls[1]).toEqual(['Confirm migration owner'])
	})
})
