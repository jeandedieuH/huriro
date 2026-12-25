import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { ColorPicker, type ColorPickerLabels, ColorPickerPanel, colorTokenChipClass } from './color-picker'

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

function ControlledColorPicker({
	initialColor = 'neutral',
	disabled = false,
	onSelect
}: {
	initialColor?: string
	disabled?: boolean
	onSelect?: (color: string) => void
}) {
	const [color, setColor] = useState(initialColor)
	return (
		<ColorPicker
			value={color}
			disabled={disabled}
			labels={LABELS}
			onSelect={(next) => {
				setColor(next)
				onSelect?.(next)
			}}
		/>
	)
}

describe('ColorPicker', () => {
	it('opens a labelled popover and selects a semantic token swatch', async () => {
		const onSelect = vi.fn()
		render(<ControlledColorPicker onSelect={onSelect} />)

		fireEvent.click(screen.getByRole('button', { name: 'Choose a color: Neutral' }))
		const dialog = await screen.findByRole('dialog', { name: 'Choose a color' })
		expect(within(dialog).getByRole('button', { name: 'Neutral' })).toHaveAttribute('aria-pressed', 'true')
		fireEvent.click(within(dialog).getByRole('button', { name: 'Blue' }))

		expect(onSelect).toHaveBeenCalledWith('info')
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
		expect(screen.getByRole('button', { name: 'Choose a color: Blue' })).toHaveTextContent('Blue')
	})

	it('keeps unknown color tokens visible instead of dropping them', () => {
		render(<ControlledColorPicker initialColor="indigo" />)
		expect(screen.getByRole('button', { name: 'Choose a color: indigo' })).toHaveTextContent('indigo')
	})

	it('does not open when disabled', () => {
		render(<ControlledColorPicker disabled />)
		fireEvent.click(screen.getByRole('button', { name: 'Choose a color: Neutral' }))
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
	})

	it('renders the panel with no axe violations when open', async () => {
		render(<ControlledColorPicker initialColor="info" />)
		fireEvent.click(screen.getByRole('button', { name: 'Choose a color: Blue' }))
		const dialog = await screen.findByRole('dialog', { name: 'Choose a color' })
		await expectNoViolations(dialog)
	})

	it('renders the standalone panel with no axe violations', async () => {
		const { container } = render(<ColorPickerPanel value="warning" labels={LABELS} onSelect={vi.fn()} />)
		await expectNoViolations(container)
	})

	it('maps semantic tokens to tinted chip classes with a neutral fallback', () => {
		expect(colorTokenChipClass('neutral')).toBe('border-border/70 bg-surface-2/70 text-muted-foreground')
		expect(colorTokenChipClass('unknown-token')).toBe(colorTokenChipClass('neutral'))
		expect(colorTokenChipClass('danger')).toBe('border-destructive/25 bg-destructive/10 text-foreground')
		expect(colorTokenChipClass('violet')).toBe('border-(--violet)/25 bg-(--violet)/10 text-foreground')
	})
})
