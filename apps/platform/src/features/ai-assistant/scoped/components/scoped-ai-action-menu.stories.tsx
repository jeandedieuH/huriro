import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, screen, userEvent, within } from 'storybook/test'
import { ScopedAiActionMenu } from './scoped-ai-action-menu'

const summarizeSelect = fn()

const meta: Meta<typeof ScopedAiActionMenu> = {
	title: 'AI/Scoped AI Action Menu',
	component: ScopedAiActionMenu,
	args: {
		triggerLabel: 'Task AI actions',
		items: [
			{
				id: 'summarize',
				label: 'Summarize task',
				description: 'Reads this task and its visible discussion.',
				onSelect: summarizeSelect
			},
			{
				id: 'break-down',
				label: 'Suggest subtasks',
				description: 'Creates a reviewable draft only.',
				onSelect: fn()
			}
		]
	}
}
export default meta
type Story = StoryObj<typeof ScopedAiActionMenu>

export const Default: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button', { name: 'Task AI actions' }))
		const item = await screen.findByRole('menuitem', { name: /Summarize task/ })
		await userEvent.click(item)
		await expect(summarizeSelect).toHaveBeenCalled()
	}
}

export const SingleAction: Story = {
	args: {
		items: [
			{
				id: 'catch-up',
				label: 'Catch me up',
				description: 'Uses the frozen unread message range.',
				onSelect: fn()
			}
		]
	}
}

export const Disabled: Story = {
	args: { disabled: true }
}
