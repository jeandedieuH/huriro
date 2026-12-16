import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { ColorPicker, type ColorPickerLabels } from './color-picker'

const LABELS: ColorPickerLabels = {
	label: 'Choose a color',
	options: {
		neutral: 'Neutral',
		primary: 'Brand',
		info: 'Blue',
		success: 'Green',
		warning: 'Amber',
		danger: 'Red',
		teal: 'Teal',
		violet: 'Violet',
		pink: 'Pink',
		orange: 'Orange'
	}
}

const meta: Meta<typeof ColorPicker> = {
	title: 'UI/ColorPicker',
	component: ColorPicker,
	args: {
		value: 'neutral',
		labels: LABELS,
		onSelect: () => {}
	}
}
export default meta
type Story = StoryObj<typeof ColorPicker>

function Harness({
	initialColor = 'neutral',
	disabled = false
}: {
	initialColor?: string
	disabled?: boolean
}) {
	const [color, setColor] = useState(initialColor)
	return <ColorPicker value={color} disabled={disabled} labels={LABELS} onSelect={setColor} />
}

export const Default: Story = {
	render: () => <Harness />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button', { name: 'Choose a color: Neutral' }))
		const dialog = await within(document.body).findByRole('dialog', { name: 'Choose a color' })
		await userEvent.click(within(dialog).getByRole('button', { name: 'Green' }))
		await expect(canvas.getByRole('button', { name: 'Choose a color: Green' })).toHaveTextContent('Green')
	}
}

export const Selected: Story = {
	render: () => <Harness initialColor="info" />
}

export const Disabled: Story = {
	render: () => <Harness initialColor="danger" disabled />
}
