import { activateI18n } from '@huriro/i18n'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { CoverPicker } from './cover-picker'

activateI18n('en')

const meta: Meta<typeof CoverPicker> = {
	title: 'UI/CoverPicker',
	component: CoverPicker,
	args: {
		value: null,
		onSelect: () => {}
	}
}
export default meta
type Story = StoryObj<typeof CoverPicker>

function Harness({
	initialValue = null,
	disabled = false
}: {
	initialValue?: string | null
	disabled?: boolean
}) {
	const [cover, setCover] = useState<string | null>(initialValue)
	return <CoverPicker value={cover} disabled={disabled} onSelect={setCover} />
}

export const Default: Story = {
	render: () => <Harness />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button', { name: 'Choose cover' }))
		const dialog = await within(document.body).findByRole('dialog', { name: 'Choose cover' })
		await userEvent.click(within(dialog).getByRole('button', { name: 'Patterns' }))
		await userEvent.click(within(dialog).getByRole('button', { name: 'Blueprint' }))
		await expect(canvas.getByRole('button', { name: 'Choose cover' })).toHaveTextContent('Blueprint')
	}
}

export const Selected: Story = {
	render: () => <Harness initialValue="aurora" />
}

export const Disabled: Story = {
	render: () => <Harness initialValue="ocean" disabled />
}
