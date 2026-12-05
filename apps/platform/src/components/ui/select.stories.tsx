import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectSeparator,
	SelectTrigger,
	SelectValue
} from './select'

const meta: Meta<typeof Select> = {
	title: 'UI/Select',
	component: Select
}
export default meta
type Story = StoryObj<typeof Select>

const PRIORITIES = [
	{ value: 'urgent', label: 'Urgent' },
	{ value: 'high', label: 'High' },
	{ value: 'medium', label: 'Medium' },
	{ value: 'low', label: 'Low' }
] as const

function PrioritySelect() {
	return (
		<Select>
			<SelectTrigger className="w-56" aria-label="Priority">
				<SelectValue placeholder="Select priority" />
			</SelectTrigger>
			<SelectContent>
				{PRIORITIES.map((priority) => (
					<SelectItem key={priority.value} value={priority.value}>
						{priority.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	)
}

export const Default: Story = {
	render: () => <PrioritySelect />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('combobox', { name: 'Priority' }))
		// The listbox is portaled to document.body — query outside the canvas root.
		const listbox = await within(document.body).findByRole('listbox')
		await expect(listbox).toBeTruthy()
		await userEvent.click(within(listbox).getByRole('option', { name: 'High' }))
		await expect(canvas.getByRole('combobox', { name: 'Priority' })).toHaveTextContent('High')
	}
}

export const Grouped: Story = {
	render: () => (
		<Select defaultValue="todo">
			<SelectTrigger className="w-56" aria-label="Status">
				<SelectValue placeholder="Select status" />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					<SelectLabel>Unstarted</SelectLabel>
					<SelectItem value="backlog">Backlog</SelectItem>
					<SelectItem value="todo">Todo</SelectItem>
				</SelectGroup>
				<SelectSeparator />
				<SelectGroup>
					<SelectLabel>Started</SelectLabel>
					<SelectItem value="in-progress">In progress</SelectItem>
					<SelectItem value="in-review">In review</SelectItem>
				</SelectGroup>
				<SelectSeparator />
				<SelectGroup>
					<SelectLabel>Closed</SelectLabel>
					<SelectItem value="done">Done</SelectItem>
					<SelectItem value="canceled">Canceled</SelectItem>
				</SelectGroup>
			</SelectContent>
		</Select>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('combobox', { name: 'Status' }))
		const listbox = await within(document.body).findByRole('listbox')
		await expect(within(listbox).getByText('Unstarted')).toBeTruthy()
		await userEvent.keyboard('{Escape}')
	}
}

const TIMEZONES = Array.from({ length: 30 }, (_, index) => ({
	value: `tz-${index}`,
	label: `(UTC${index - 12 >= 0 ? '+' : ''}${index - 12}:00) Region ${index + 1}`
}))

export const LongList: Story = {
	render: () => (
		<Select>
			<SelectTrigger className="w-56" aria-label="Timezone">
				<SelectValue placeholder="Select timezone" />
			</SelectTrigger>
			<SelectContent>
				{TIMEZONES.map((timezone) => (
					<SelectItem key={timezone.value} value={timezone.value}>
						{timezone.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('combobox', { name: 'Timezone' }))
		const listbox = await within(document.body).findByRole('listbox')
		// Options past the fold still render in the viewport — Radix virtualizes nothing,
		// scrolling is scroll-button driven. Assert first/last exist in the DOM.
		await expect(within(listbox).getByRole('option', { name: /Region 30/ })).toBeTruthy()
		await userEvent.keyboard('{Escape}')
	}
}

export const DisabledItems: Story = {
	render: () => (
		<Select>
			<SelectTrigger className="w-56" aria-label="Channel">
				<SelectValue placeholder="Select channel" />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value="general">#general</SelectItem>
				<SelectItem value="engineering">#engineering</SelectItem>
				<SelectItem value="archive" disabled>
					#archive (read-only)
				</SelectItem>
			</SelectContent>
		</Select>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('combobox', { name: 'Channel' }))
		const listbox = await within(document.body).findByRole('listbox')
		const disabled = within(listbox).getByRole('option', { name: /read-only/ })
		await expect(disabled).toHaveAttribute('data-disabled')
		await expect(disabled).toHaveAttribute('aria-disabled', 'true')
		await userEvent.keyboard('{Escape}')
	}
}

/** Keyboard typeahead: typing "me" jumps straight to Medium, Enter commits. */
export const KeyboardNavigation: Story = {
	render: () => <PrioritySelect />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		const trigger = canvas.getByRole('combobox', { name: 'Priority' })
		trigger.focus()
		await userEvent.keyboard('{Enter}')
		await within(document.body).findByRole('listbox')
		await userEvent.keyboard('me')
		await userEvent.keyboard('{Enter}')
		await expect(trigger).toHaveTextContent('Medium')
	}
}
