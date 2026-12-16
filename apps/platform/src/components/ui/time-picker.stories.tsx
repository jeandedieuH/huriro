import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { TimePicker } from './time-picker'

const meta: Meta<typeof TimePicker> = {
	title: 'UI/TimePicker',
	component: TimePicker,
	args: { value: '', onChange: fn() },
	decorators: [
		(Story) => (
			<div className="w-56">
				<Story />
			</div>
		)
	]
}
export default meta
type Story = StoryObj<typeof TimePicker>

export const Empty: Story = {}

export const Selected: Story = {
	args: { value: '09:30' }
}

export const Disabled: Story = {
	args: { value: '09:30', disabled: true }
}

export const OpenPicker: Story = {
	args: { value: '09:30' },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button'))
		const dialog = await within(document.body).findByRole('dialog')
		await expect(dialog).toBeTruthy()
	}
}
