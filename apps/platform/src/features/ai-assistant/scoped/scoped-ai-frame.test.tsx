import { activateI18n } from '@huriro/i18n'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { useUiStore } from '@/stores/ui-store'
import { ScopedAiFrame } from './components/scoped-ai-frame'

activateI18n('en')

const coverage = {
	label: 'Task ENG-1 plus discussion',
	sourceCount: 4,
	includedCount: 4,
	truncated: false,
	detail: 'Included the task, description, and three comments.'
}

const citations = [
	{
		entityType: 'task' as const,
		entityId: '0190a0b1-0000-7000-8000-000000000201',
		label: 'ENG-1 — Enforce cursor allocation',
		deepLink: '/tasks?task=ENG-1'
	}
]

describe('ScopedAiFrame', () => {
	it('opens the separate workspace assistant without copying the scoped exchange', () => {
		useUiStore.setState({ aiAssistantOpen: false })
		render(<ScopedAiFrame scopeLabel="Task ENG-1" status="ready" resultText="Private scoped proposal" />)
		fireEvent.click(screen.getByRole('button', { name: 'Workspace Assistant' }))
		expect(useUiStore.getState().aiAssistantOpen).toBe(true)
		useUiStore.setState({ aiAssistantOpen: false })
	})

	it('renders a ready private proposal with coverage, citations, and follow-up controls accessibly', async () => {
		const onFollowUp = vi.fn(async () => true)
		const { container } = render(
			<ScopedAiFrame
				scopeLabel="Task ENG-1"
				status="ready"
				coverage={coverage}
				citations={citations}
				sourceChips={[{ id: 'source-1', label: 'RFC-008' }]}
				resultText={'1. Allocate the cursor last\n2. Prove cross-tenant isolation'}
				onFollowUp={onFollowUp}
			/>
		)

		expect(screen.getByRole('region', { name: 'Task ENG-1' })).toBeInTheDocument()
		expect(
			screen.getByText(
				'Private until applied — this proposal is not saved, shared, or written to your workspace. Applying it uses normal permissions and history.'
			)
		).toBeInTheDocument()
		expect(screen.getByText('4 of 4 sources included')).toBeInTheDocument()
		expect(screen.getByRole('link', { name: 'ENG-1 — Enforce cursor allocation' })).toBeInTheDocument()

		fireEvent.change(screen.getByLabelText('Refine this result'), { target: { value: 'Make it shorter' } })
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Refine' }))
			await Promise.resolve()
		})
		expect(onFollowUp).toHaveBeenCalledWith('Make it shorter')

		await expectNoViolations(container)
	})

	it('renders markdown proposals as formatted preview and switches to editing on demand', () => {
		const onResultTextChange = vi.fn()
		render(
			<ScopedAiFrame
				scopeLabel="Doc page"
				status="ready"
				resultText={'## Rollout checklist\n\n- Verify **fenced** persistence\n- Measure `latency`'}
				onResultTextChange={onResultTextChange}
			/>
		)

		expect(screen.getByText('Rollout checklist')).toBeInTheDocument()
		expect(screen.queryByText(/## Rollout checklist/)).not.toBeInTheDocument()
		expect(screen.getByText('fenced').tagName).toBe('STRONG')
		expect(screen.getByText('latency').tagName).toBe('CODE')

		const previewButton = screen.getByRole('button', { name: 'Preview' })
		const editButton = screen.getByRole('button', { name: 'Edit' })
		expect(previewButton).toHaveAttribute('aria-pressed', 'true')
		expect(editButton).toHaveAttribute('aria-pressed', 'false')
		expect(screen.queryByLabelText('Edit proposal')).not.toBeInTheDocument()

		fireEvent.click(editButton)
		expect(editButton).toHaveAttribute('aria-pressed', 'true')
		const textarea = screen.getByLabelText('Edit proposal')
		expect(textarea).toHaveValue(
			'## Rollout checklist\n\n- Verify **fenced** persistence\n- Measure `latency`'
		)
		fireEvent.change(textarea, {
			target: { value: 'User edited proposal' }
		})
		expect(onResultTextChange).toHaveBeenCalledWith('User edited proposal')

		fireEvent.click(previewButton)
		expect(screen.queryByLabelText('Edit proposal')).not.toBeInTheDocument()
	})

	it('collapses without discarding content and expands again', async () => {
		render(<ScopedAiFrame scopeLabel="Task ENG-1" status="ready" resultText="Keep this proposal" />)
		fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
		expect(screen.queryByText('Keep this proposal')).not.toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Expand' }))
		expect(screen.getByText('Keep this proposal')).toBeInTheDocument()
	})

	it('renders generic errors in one alert region with retry accessibly', async () => {
		const onRetry = vi.fn()
		const { container } = render(
			<ScopedAiFrame
				scopeLabel="Task ENG-1"
				status="error"
				errorMessage="The scoped provider timed out"
				onRetry={onRetry}
			/>
		)

		expect(screen.getByRole('alert')).toHaveTextContent('AI assistance failed')
		expect(screen.getByRole('alert')).toHaveTextContent('The scoped provider timed out')
		fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
		expect(onRetry).toHaveBeenCalledTimes(1)
		await expectNoViolations(container)
	})

	it('renders offline as a typed non-queued error state accessibly', async () => {
		const { container } = render(
			<ScopedAiFrame scopeLabel="Task ENG-1" status="error" errorCode="offline" errorMessage="Offline" />
		)

		expect(screen.getByRole('alert')).toHaveTextContent('You are offline')
		expect(screen.getByRole('alert')).toHaveTextContent(
			'Scoped AI runs are not queued. Reconnect, then retry.'
		)
		await expectNoViolations(container)
	})
})
