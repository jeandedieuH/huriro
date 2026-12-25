import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { COVER_PRESETS, CoverPicker, CoverPickerPanel } from './cover-picker'

activateI18n('en')

function ControlledCoverPicker({
	initialValue = null,
	onSelect
}: {
	initialValue?: string | null
	onSelect?: (cover: string | null) => void
}) {
	const [cover, setCover] = useState<string | null>(initialValue)
	return (
		<CoverPicker
			value={cover}
			onSelect={(next) => {
				setCover(next)
				onSelect?.(next)
			}}
		/>
	)
}

describe('CoverPicker', () => {
	it('opens a labelled popover, filters categories, and selects a pattern cover', async () => {
		const onSelect = vi.fn()
		render(<ControlledCoverPicker onSelect={onSelect} />)

		const trigger = screen.getByRole('button', { name: 'Choose cover' })
		expect(trigger).toHaveTextContent('No cover')

		fireEvent.click(trigger)
		const dialog = await screen.findByRole('dialog', { name: 'Choose cover' })
		expect(COVER_PRESETS.length).toBeGreaterThanOrEqual(18)

		fireEvent.click(within(dialog).getByRole('button', { name: 'Patterns' }))
		expect(within(dialog).getByRole('button', { name: 'Blueprint' })).toBeInTheDocument()
		expect(within(dialog).queryByRole('button', { name: 'Sunrise' })).not.toBeInTheDocument()

		fireEvent.click(within(dialog).getByRole('button', { name: 'Blueprint' }))
		expect(onSelect).toHaveBeenCalledWith('blueprint')
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
		expect(trigger).toHaveTextContent('Blueprint')
	})

	it('shuffles to a random cover and removes the active cover', async () => {
		const onSelect = vi.fn()
		render(<ControlledCoverPicker initialValue="ocean" onSelect={onSelect} />)

		fireEvent.click(screen.getByRole('button', { name: 'Choose cover' }))
		const dialog = await screen.findByRole('dialog', { name: 'Choose cover' })
		fireEvent.click(within(dialog).getByRole('button', { name: 'Random cover' }))
		expect(onSelect).toHaveBeenCalledTimes(1)
		const chosen = onSelect.mock.calls[0]?.[0] as string
		expect(COVER_PRESETS.some((p) => p.id === chosen)).toBe(true)
		expect(chosen).not.toBe('ocean')

		fireEvent.click(screen.getByRole('button', { name: 'Choose cover' }))
		const reopened = await screen.findByRole('dialog', { name: 'Choose cover' })
		fireEvent.click(within(reopened).getByRole('button', { name: 'Remove cover' }))
		expect(onSelect).toHaveBeenLastCalledWith(null)
	})

	it('does not open when disabled', () => {
		render(<CoverPicker value="ocean" disabled onSelect={vi.fn()} />)
		fireEvent.click(screen.getByRole('button', { name: 'Choose cover' }))
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
	})

	it('renders the panel with no axe violations', async () => {
		const { container } = render(<CoverPickerPanel value="aurora" onSelect={vi.fn()} />)
		await expectNoViolations(container)
	})
})
