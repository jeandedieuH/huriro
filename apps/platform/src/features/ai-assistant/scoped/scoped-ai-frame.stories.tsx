import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ScopedAiFrame } from './components/scoped-ai-frame'

const citation = {
	entityType: 'task' as const,
	entityId: '0190a0b1-0000-7000-8000-000000000201',
	label: 'ENG-1 — Enforce cursor allocation',
	snippet: 'Allocate change_log cursors after domain and audit writes finish.',
	deepLink: '/tasks?task=ENG-1'
}

const coverage = {
	label: 'Task ENG-1 plus discussion',
	sourceCount: 4,
	includedCount: 4,
	truncated: false,
	detail: 'Included the task, description, and three recent comments.'
}

function EditableFrame() {
	const [text, setText] = useState(
		[
			'1. Allocate the sync cursor after domain writes.',
			'2. Prove cross-tenant isolation before rollout.'
		].join('\n')
	)
	return (
		<ScopedAiFrame
			scopeLabel="Task ENG-1"
			status="ready"
			coverage={coverage}
			citations={[citation]}
			resultText={text}
			onResultTextChange={setText}
			onFollowUp={async () => true}
		/>
	)
}

const meta: Meta<typeof ScopedAiFrame> = {
	title: 'AI/Scoped AI Frame',
	component: ScopedAiFrame,
	args: {
		scopeLabel: 'Task ENG-1',
		status: 'ready',
		coverage,
		citations: [citation],
		sourceChips: [{ id: 'doc-rfc', label: 'RFC-008: CRDT Collaboration' }],
		resultText:
			'1. Allocate the sync cursor after domain writes.\n2. Prove cross-tenant isolation before rollout.',
		onFollowUp: async () => true,
		onRetry: () => {},
		onDiscard: () => {}
	},
	parameters: {
		layout: 'padded'
	}
}
export default meta
type Story = StoryObj<typeof ScopedAiFrame>

export const Default: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		const followUp = canvas.getByLabelText('Refine this result')
		await userEvent.type(followUp, 'Make it shorter')
		await expect(followUp).toHaveValue('Make it shorter')
		await userEvent.type(followUp, '{enter}')
		await waitFor(() => expect(followUp).toHaveValue(''))
	}
}

export const Loading: Story = {
	args: {
		status: 'streaming',
		streamingText: 'The task is focused on cursor allocation…',
		resultText: null,
		onFollowUp: async () => true
	}
}

export const ErrorState: Story = {
	args: {
		status: 'error',
		errorMessage: 'The scoped provider timed out before a validated proposal was returned.',
		resultText: null
	}
}

export const LongContent: Story = {
	args: {
		resultText: Array.from(
			{ length: 18 },
			(_, index) =>
				`${index + 1}. Allocate cursors only after domain rows, audit rows, and outbox rows are durably written in one tenant transaction.`
		).join('\n'),
		coverage: {
			...coverage,
			truncated: true,
			includedCount: 3,
			detail: 'One long comment was truncated by the server budget.'
		}
	}
}

export const MarkdownPreview: Story = {
	args: {
		resultText:
			'## Collaboration rollout checklist\n\n- Verify **fenced** room persistence\n- Run `bun test` before enabling\n\n> Keep the rollout behind a feature flag.',
		onResultTextChange: () => {}
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(canvas.getByText('Collaboration rollout checklist')).toBeVisible()
		await expect(canvas.queryByText(/## Collaboration rollout checklist/)).not.toBeInTheDocument()
		expect(canvas.getByText('fenced').tagName).toBe('STRONG')
		expect(canvas.getByText('bun test').tagName).toBe('CODE')
	}
}

export const Editable: Story = {
	render: () => <EditableFrame />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(canvas.getByText('Allocate the sync cursor after domain writes.')).toBeVisible()
		await userEvent.click(canvas.getByRole('button', { name: 'Edit' }))
		const editor = canvas.getByLabelText('Edit proposal')
		await userEvent.clear(editor)
		await userEvent.type(editor, 'Edited proposal text')
		await expect(editor).toHaveValue('Edited proposal text')
		await userEvent.click(canvas.getByRole('button', { name: 'Preview' }))
		await expect(await canvas.findByText('Edited proposal text')).toBeVisible()
	}
}
