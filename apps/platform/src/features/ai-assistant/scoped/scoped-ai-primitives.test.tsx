import type { AiScopedLinkedReference } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createPreviewWorkspace } from '@/lib/preview-workspace'
import { expectNoViolations } from '@/lib/test-setup'
import { FollowupComposer } from './components/followup-composer'
import { ScopeChips } from './components/scope-chips'
import { ScopedAiActionMenu } from './components/scoped-ai-action-menu'
import { ScopedAiSourcePicker } from './components/scoped-ai-source-picker'

activateI18n('en')

function SourcePickerHarness({
	onReferencesChange
}: {
	readonly onReferencesChange: (value: AiScopedLinkedReference[]) => void
}) {
	const [value, setValue] = useState<readonly AiScopedLinkedReference[]>([])
	return (
		<ScopedAiSourcePicker
			value={value}
			onChange={(next) => {
				setValue(next)
				onReferencesChange(next)
			}}
		/>
	)
}

describe('scoped AI primitive components', () => {
	it('submits follow-ups with Enter, ignores IME composition Enter, and remains accessible', async () => {
		const onSubmit = vi.fn(async () => true)
		const { container } = render(<FollowupComposer onSubmit={onSubmit} />)
		const input = screen.getByLabelText('Refine this result')
		fireEvent.change(input, { target: { value: 'Summarize risks' } })

		const composingEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		Object.defineProperty(composingEnter, 'isComposing', { value: true })
		fireEvent(input, composingEnter)
		expect(onSubmit).not.toHaveBeenCalled()

		await act(async () => {
			fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 })
			await Promise.resolve()
		})
		expect(onSubmit).toHaveBeenCalledWith('Summarize risks')
		await waitFor(() => expect(input).toHaveValue(''))
		await expectNoViolations(container)
	})

	it('keeps rejected follow-up text for retry', async () => {
		const onSubmit = vi.fn(async () => false)
		render(<FollowupComposer onSubmit={onSubmit} />)
		const input = screen.getByLabelText('Refine this result')
		fireEvent.change(input, { target: { value: 'Try again' } })
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Refine' }))
			await Promise.resolve()
		})
		expect(input).toHaveValue('Try again')
	})

	it('removes source chips through a named keyboard-focusable button accessibly', async () => {
		const onRemove = vi.fn()
		const { container } = render(
			<ScopeChips
				label="Linked sources"
				chips={[{ id: 'task-1', label: 'ENG-1 — Cursor allocation', onRemove }]}
			/>
		)
		const removeButton = screen.getByRole('button', { name: 'Remove ENG-1 — Cursor allocation' })
		removeButton.focus()
		fireEvent.click(removeButton)
		expect(onRemove).toHaveBeenCalledTimes(1)
		expect(removeButton).toHaveFocus()
		await expectNoViolations(container)
	})

	it('opens the compact action menu and selects one scoped action accessibly', async () => {
		const onSelect = vi.fn()
		render(
			<ScopedAiActionMenu
				triggerLabel="Task AI actions"
				items={[{ id: 'summarize', label: 'Summarize task', description: 'Uses this task only', onSelect }]}
			/>
		)
		const trigger = screen.getByRole('button', { name: 'Task AI actions' })
		trigger.focus()
		fireEvent.keyDown(trigger, { key: 'ArrowDown' })
		const item = await screen.findByRole('menuitem', { name: /Summarize task/ })
		fireEvent.click(item)
		expect(onSelect).toHaveBeenCalledTimes(1)
		await expectNoViolations(document.body)
	})

	it('searches local preview tasks, links one explicit source, and removes it accessibly', async () => {
		const preview = await createPreviewWorkspace()
		const onReferencesChange = vi.fn()
		try {
			render(
				<SyncProvider engine={preview.engine}>
					<SourcePickerHarness onReferencesChange={onReferencesChange} />
				</SyncProvider>
			)
			fireEvent.click(screen.getByRole('button', { name: 'Add source' }))
			const search = await screen.findByRole('textbox', { name: 'Search tasks and docs' })
			fireEvent.change(search, { target: { value: 'cursor' } })
			const candidate = await screen.findByRole('button', {
				name: /ENG-1 — Enforce contiguous cursor allocation on write commit/
			})
			fireEvent.click(candidate)

			await waitFor(() =>
				expect(onReferencesChange).toHaveBeenCalledWith([
					{ entityType: 'task', entityId: '0190a0b1-0000-7000-8000-000000000201' }
				])
			)
			expect(
				screen.getAllByText('ENG-1 — Enforce contiguous cursor allocation on write commit').length
			).toBeGreaterThan(0)

			fireEvent.click(
				screen.getByRole('button', {
					name: 'Remove ENG-1 — Enforce contiguous cursor allocation on write commit'
				})
			)
			await waitFor(() => expect(onReferencesChange).toHaveBeenLastCalledWith([]))
			await expectNoViolations(document.body)
		} finally {
			preview.engine.dispose()
		}
	})
})
