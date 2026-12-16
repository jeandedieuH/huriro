import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { formatTimePickerValue, parseTimePickerValue, TimePicker } from './time-picker'

activateI18n('en')

function ControlledTimePicker({
	initialValue,
	clearable,
	onValueChange
}: {
	initialValue: string
	clearable?: boolean
	onValueChange?: (value: string) => void
}) {
	const [value, setValue] = useState(initialValue)
	return (
		<div>
			<label htmlFor="test-time">Start time</label>
			<TimePicker
				id="test-time"
				value={value}
				clearable={clearable}
				onChange={(nextValue) => {
					setValue(nextValue)
					onValueChange?.(nextValue)
				}}
			/>
		</div>
	)
}

async function pickOption(trigger: HTMLElement, name: string) {
	fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
	fireEvent.click(await screen.findByRole('option', { name }))
	await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
}

describe('TimePicker', () => {
	it('parses and formats HH:mm values', () => {
		expect(parseTimePickerValue('09:30')).toEqual({ hours: 9, minutes: 30 })
		expect(parseTimePickerValue('24:00')).toBeUndefined()
		expect(formatTimePickerValue(9, 5)).toBe('09:05')
	})

	it('selects an hour and minute from styled listboxes', async () => {
		const onValueChange = vi.fn()
		render(<ControlledTimePicker initialValue="09:30" onValueChange={onValueChange} />)

		fireEvent.click(screen.getByLabelText('Start time'))
		await pickOption(await screen.findByRole('combobox', { name: 'Hour' }), '08')
		await pickOption(await screen.findByRole('combobox', { name: 'Minute' }), '45')

		expect(onValueChange).toHaveBeenLastCalledWith('08:45')
	})

	it('clears the selected time from the footer action', async () => {
		const onValueChange = vi.fn()
		render(<ControlledTimePicker initialValue="09:30" clearable onValueChange={onValueChange} />)

		fireEvent.click(screen.getByLabelText('Start time'))
		fireEvent.click(await screen.findByRole('button', { name: 'Clear' }))

		expect(onValueChange).toHaveBeenLastCalledWith('')
	})

	it('has no axe violations when the time popover is open', async () => {
		render(<ControlledTimePicker initialValue="09:30" />)
		fireEvent.click(screen.getByLabelText('Start time'))
		await screen.findByRole('dialog')
		await expectNoViolations(screen.getByRole('dialog'))
	})
})
