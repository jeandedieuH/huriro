import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { FollowupComposer } from './followup-composer'

const meta: Meta<typeof FollowupComposer> = {
	title: 'AI/Scoped AI Followup Composer',
	component: FollowupComposer,
	args: {
		onSubmit: async () => true
	}
}
export default meta
type Story = StoryObj<typeof FollowupComposer>

export const Default: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		const input = canvas.getByLabelText('Refine this result')
		await userEvent.type(input, 'Make it shorter')
		await expect(input).toHaveValue('Make it shorter')
		await userEvent.type(input, '{enter}')
		await waitFor(() => expect(input).toHaveValue(''))
	}
}

export const MultiLineDraft: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		const input = canvas.getByLabelText('Refine this result')
		await userEvent.type(input, 'First line')
		await userEvent.keyboard('{Shift>}{Enter}{/Shift}')
		await userEvent.type(input, 'Second line')
		await expect(input).toHaveValue('First line\nSecond line')
	}
}

export const Disabled: Story = {
	args: { disabled: true }
}
