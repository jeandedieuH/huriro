import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { DateTimePicker } from './date-time-picker'

const meta: Meta<typeof DateTimePicker> = {
	title: 'UI/DateTimePicker',
	component: DateTimePicker,
	args: { value: '', onChange: fn() },
	decorators: [
		(Story) => (
			<div className="w-64">
				<Story />
			</div>
		)
	]
}
export default meta
type Story = StoryObj<typeof DateTimePicker>

export const Empty: Story = {}

export const Selected: Story = {
	args: { value: '2026-11-15T09:30' }
}

export const Disabled: Story = {
	args: { value: '2026-11-15T09:30', disabled: true }
}

export const OpenPicker: Story = {
	args: { value: '2026-11-15T09:30' },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button'))
		const dialog = await within(document.body).findByRole('dialog')
		await expect(dialog).toBeTruthy()
	}
}
