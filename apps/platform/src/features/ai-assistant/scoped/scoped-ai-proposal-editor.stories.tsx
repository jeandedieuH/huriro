import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { ScopedAiProposalEditor } from './components/scoped-ai-proposal-editor'

function EditableProposalEditor() {
	const [value, setValue] = useState('# Rollout plan\n\n- Review the **checklist**\n- Measure `latency`')
	return <ScopedAiProposalEditor label="Review and edit the proposal" value={value} onChange={setValue} />
}

const meta: Meta<typeof ScopedAiProposalEditor> = {
	title: 'AI/Scoped AI Proposal Editor',
	component: ScopedAiProposalEditor,
	args: {
		label: 'Review and edit the proposal',
		value: '# Rollout plan\n\n- Review the **checklist**\n- Measure `latency`'
	},
	parameters: {
		layout: 'padded'
	}
}
export default meta
type Story = StoryObj<typeof ScopedAiProposalEditor>

export const Preview: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await expect(canvas.getByText('Rollout plan')).toBeVisible()
		await expect(canvas.queryByText(/# Rollout plan/)).not.toBeInTheDocument()
	}
}

export const Edit: Story = {
	render: () => <EditableProposalEditor />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button', { name: 'Edit' }))
		const editor = canvas.getByLabelText('Edit proposal')
		await userEvent.clear(editor)
		await userEvent.type(editor, 'Updated **proposal**')
		await userEvent.click(canvas.getByRole('button', { name: 'Preview' }))
		await expect(await canvas.findByText('Updated')).toBeVisible()
	}
}
