import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SubtaskProposalEditor } from './task-detail-scoped-ai'

activateI18n('en')

const ITEMS = [
	{ id: 's1', title: 'Write migration', description: 'Backfill carefully', rationale: 'Data safety' },
	{
		id: 's2',
		title: 'Add regression tests',
		description: 'Cover rollback',
		rationale: 'Prevent regressions'
	},
	{ id: 's3', title: 'Update runbook', description: 'Document recovery', rationale: 'Ops readiness' }
]

describe('scoped task subtask apply flow (P1-7)', () => {
	it('creates only selected subtasks and retries only failed rows without duplicating successes', async () => {
		const calls: string[] = []
		let attempt = 0
		const createSubtask = vi.fn(async (item: { readonly title: string }) => {
			calls.push(item.title)
			if (item.title === 'Add regression tests' && attempt === 0) {
				attempt += 1
				throw new Error('network blip')
			}
		})
		const onApplied = vi.fn()
		render(
			<SubtaskProposalEditor
				resultItems={ITEMS}
				createSubtask={createSubtask}
				setApplying={vi.fn()}
				onApplied={onApplied}
			/>
		)

		// Deselect one proposal before applying.
		const checkboxes = screen.getAllByRole('checkbox')
		expect(checkboxes[2]).toBeDefined()
		if (checkboxes[2]) fireEvent.click(checkboxes[2])
		fireEvent.click(screen.getByRole('button', { name: 'Create 2 subtasks' }))

		await waitFor(() => expect(calls).toEqual(['Write migration', 'Add regression tests']))
		// One failure remains rendered with an error badge; successful rows disappear.
		expect(await screen.findByDisplayValue('Add regression tests')).toBeInTheDocument()
		expect(screen.queryByDisplayValue('Write migration')).not.toBeInTheDocument()
		expect(screen.getByText(/didn.t work/i)).toBeInTheDocument()
		expect(onApplied).not.toHaveBeenCalled()

		// Retry sends only the failed row, so the successful one is never duplicated.
		fireEvent.click(screen.getByRole('button', { name: 'Create subtask' }))
		await waitFor(() =>
			expect(calls).toEqual(['Write migration', 'Add regression tests', 'Add regression tests'])
		)
		await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1))
	})

	it('disables creation when a selected title is blank', () => {
		render(
			<SubtaskProposalEditor
				resultItems={[{ id: 's1', title: '   ', description: '', rationale: '' }]}
				createSubtask={vi.fn()}
				setApplying={vi.fn()}
				onApplied={vi.fn()}
			/>
		)
		expect(screen.getByRole('button', { name: 'Create subtask' })).toBeDisabled()
	})
})
