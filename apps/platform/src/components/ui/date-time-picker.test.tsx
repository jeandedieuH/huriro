import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { DateTimePicker, formatDateTimePickerValue, parseDateTimePickerValue } from './date-time-picker'

activateI18n('en')

function ControlledDateTimePicker({
	initialValue,
	onValueChange
}: {
	initialValue: string
	onValueChange?: (value: string) => void
}) {
	const [value, setValue] = useState(initialValue)
	return (
		<div>
			<label htmlFor="test-datetime">Scheduled send</label>
			<DateTimePicker
				id="test-datetime"
				value={value}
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

describe('DateTimePicker', () => {
	it('parses and formats datetime-local values without drift', () => {
		const parsed = parseDateTimePickerValue('2026-11-20T09:30')
		expect(parsed?.getFullYear()).toBe(2026)
		expect(parsed?.getMonth()).toBe(10)
		expect(parsed?.getDate()).toBe(20)
		expect(parsed?.getHours()).toBe(9)
		expect(parsed?.getMinutes()).toBe(30)
		expect(parsed ? formatDateTimePickerValue(parsed) : '').toBe('2026-11-20T09:30')
		expect(parseDateTimePickerValue('2026-02-31T09:30')).toBeUndefined()
		expect(parseDateTimePickerValue('not-a-date')).toBeUndefined()
	})

	it('selects a date and time from the popover', async () => {
		const onValueChange = vi.fn()
		render(<ControlledDateTimePicker initialValue="2026-11-15T09:30" onValueChange={onValueChange} />)

		fireEvent.click(screen.getByLabelText('Scheduled send'))
		await screen.findByRole('grid')
		const cell = document.querySelector('[data-day="2026-11-20"]')
		expect(cell).toBeTruthy()
		const dayButton = cell?.matches('button') ? cell : cell?.querySelector('button')
		if (dayButton) fireEvent.click(dayButton)
		await pickOption(await screen.findByRole('combobox', { name: 'Hour' }), '08')
		await pickOption(await screen.findByRole('combobox', { name: 'Minute' }), '45')

		expect(onValueChange).toHaveBeenLastCalledWith('2026-11-20T08:45')
	})

	it('clears the selected value from the footer action', async () => {
		const onValueChange = vi.fn()
		render(<ControlledDateTimePicker initialValue="2026-11-15T09:30" onValueChange={onValueChange} />)

		fireEvent.click(screen.getByLabelText('Scheduled send'))
		fireEvent.click(await screen.findByRole('button', { name: 'Clear' }))

		expect(onValueChange).toHaveBeenLastCalledWith('')
	})

	it('has no axe violations when the picker popover is open', async () => {
		render(<ControlledDateTimePicker initialValue="2026-11-15T09:30" />)
		fireEvent.click(screen.getByLabelText('Scheduled send'))
		await screen.findByRole('dialog')
		await expectNoViolations(screen.getByRole('dialog'))
	})
})
