import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { Button } from './button'
import { CURATED_ICONS, IconPicker, type IconPickerLabels, IconPickerPanel } from './icon-picker'

activateI18n('en')

const LABELS: IconPickerLabels = {
	label: 'Choose project icon',
	remove: 'Remove icon',
	customPlaceholder: 'Custom emoji…',
	save: 'Save'
}

function ControlledIconPicker({
	initialIcon = null,
	onSelect
}: {
	initialIcon?: string | null
	onSelect?: (icon: string | null) => void
}) {
	const [icon, setIcon] = useState<string | null>(initialIcon)
	return (
		<IconPicker
			icon={icon}
			labels={LABELS}
			onSelect={(nextIcon) => {
				setIcon(nextIcon)
				onSelect?.(nextIcon)
			}}
			trigger={
				<Button type="button" tone="outline" aria-label="Icon">
					<span>{icon ?? 'No icon'}</span>
				</Button>
			}
		/>
	)
}

describe('IconPicker', () => {
	it('opens a labelled popover and selects a curated icon', async () => {
		const onSelect = vi.fn()
		render(<ControlledIconPicker onSelect={onSelect} />)

		fireEvent.click(screen.getByRole('button', { name: 'Icon' }))
		const dialog = await screen.findByRole('dialog', { name: 'Choose project icon' })
		expect(within(dialog).getByRole('button', { name: '🚀' })).toBeInTheDocument()
		fireEvent.click(within(dialog).getByRole('button', { name: '🚀' }))

		expect(onSelect).toHaveBeenCalledWith('🚀')
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
		expect(screen.getByRole('button', { name: 'Icon' })).toHaveTextContent('🚀')
	})

	it('accepts a custom emoji and removes the current icon', async () => {
		const onSelect = vi.fn()
		render(<ControlledIconPicker initialIcon="🚀" onSelect={onSelect} />)

		fireEvent.click(screen.getByRole('button', { name: 'Icon' }))
		const dialog = await screen.findByRole('dialog', { name: 'Choose project icon' })
		fireEvent.change(within(dialog).getByLabelText('Custom emoji…'), { target: { value: '🦄' } })
		fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
		expect(onSelect).toHaveBeenLastCalledWith('🦄')

		fireEvent.click(screen.getByRole('button', { name: 'Icon' }))
		const reopened = await screen.findByRole('dialog', { name: 'Choose project icon' })
		fireEvent.click(within(reopened).getByRole('button', { name: 'Remove icon' }))
		expect(onSelect).toHaveBeenLastCalledWith(null)
	})

	it('does not open when disabled', () => {
		render(
			<IconPicker
				icon={null}
				disabled
				labels={LABELS}
				onSelect={vi.fn()}
				trigger={
					<Button type="button" disabled>
						Icon
					</Button>
				}
			/>
		)
		fireEvent.click(screen.getByRole('button', { name: 'Icon' }))
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
	})

	it('renders the panel with no axe violations when open', async () => {
		const { container } = render(<IconPickerPanel icon="🚀" labels={LABELS} onSelect={vi.fn()} />)
		await expectNoViolations(container)
	})

	it('searches by keyword, filters by category, and shuffles a random icon', async () => {
		const onSelect = vi.fn()
		render(<ControlledIconPicker initialIcon="🚀" onSelect={onSelect} />)

		expect(CURATED_ICONS.length).toBeGreaterThanOrEqual(150)

		fireEvent.click(screen.getByRole('button', { name: 'Icon' }))
		const dialog = await screen.findByRole('dialog', { name: 'Choose project icon' })

		// Search filters by keyword and shows empty hint when unmatched.
		const searchInput = within(dialog).getByLabelText('Search icons…')
		fireEvent.change(searchInput, { target: { value: 'security' } })
		expect(within(dialog).getByRole('button', { name: '🛡️' })).toBeInTheDocument()
		expect(within(dialog).queryByRole('button', { name: '🚀' })).not.toBeInTheDocument()

		fireEvent.change(searchInput, { target: { value: 'xyznonexistent' } })
		expect(within(dialog).getByText('No matching icons. Enter a custom emoji below.')).toBeInTheDocument()

		// Clear search and filter by category.
		fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }))
		fireEvent.click(within(dialog).getByRole('button', { name: 'Nature' }))
		expect(within(dialog).getByRole('button', { name: '🌿' })).toBeInTheDocument()
		expect(within(dialog).queryByRole('button', { name: '📘' })).not.toBeInTheDocument()

		// Random shuffle picks another icon from the curated catalog.
		fireEvent.click(within(dialog).getByRole('button', { name: 'Random icon' }))
		expect(onSelect).toHaveBeenCalledTimes(1)
		const picked = onSelect.mock.calls[0]?.[0] as string
		expect(CURATED_ICONS).toContain(picked)
		expect(picked).not.toBe('🚀')
	})
})
