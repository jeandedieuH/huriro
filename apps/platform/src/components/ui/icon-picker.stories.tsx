import { activateI18n } from '@huriro/i18n'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { Button } from './button'
import { IconPicker, type IconPickerLabels } from './icon-picker'

activateI18n('en')

const LABELS: IconPickerLabels = {
	label: 'Choose project icon',
	remove: 'Remove icon',
	customPlaceholder: 'Custom emoji…',
	save: 'Save'
}

const meta: Meta<typeof IconPicker> = {
	title: 'UI/IconPicker',
	component: IconPicker,
	args: {
		icon: null,
		labels: LABELS,
		onSelect: () => {}
	}
}
export default meta
type Story = StoryObj<typeof IconPicker>

function Harness({
	initialIcon = null,
	disabled = false
}: {
	initialIcon?: string | null
	disabled?: boolean
}) {
	const [icon, setIcon] = useState<string | null>(initialIcon)
	return (
		<IconPicker
			icon={icon}
			disabled={disabled}
			labels={LABELS}
			onSelect={setIcon}
			trigger={
				<Button type="button" tone="outline" aria-label="Icon" disabled={disabled}>
					{icon ?? 'Choose an icon'}
				</Button>
			}
		/>
	)
}

export const Default: Story = {
	render: () => <Harness />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button', { name: 'Icon' }))
		const dialog = await within(document.body).findByRole('dialog', { name: 'Choose project icon' })
		await userEvent.click(within(dialog).getByRole('button', { name: '🚀' }))
		await expect(canvas.getByRole('button', { name: 'Icon' })).toHaveTextContent('🚀')
	}
}

export const Selected: Story = {
	render: () => <Harness initialIcon="🚀" />
}

export const Disabled: Story = {
	render: () => <Harness initialIcon="🚀" disabled />
}
