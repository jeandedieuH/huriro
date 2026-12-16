import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'

async function selectRadixOption(trigger: HTMLElement, optionName: string) {
	fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
	fireEvent.click(await screen.findByRole('option', { name: optionName }))
	await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
}

async function chooseCalendarDate(iso: string) {
	const [yearStr, monthStr, dayStr] = iso.split('-')
	if (!yearStr || !monthStr || !dayStr) throw new Error(`Invalid ISO date: ${iso}`)
	const monthShort = new Intl.DateTimeFormat(undefined, { month: 'short' }).format(
		new Date(Number(yearStr), Number(monthStr) - 1, 1)
	)

	const yearTrigger = await screen.findByRole('combobox', { name: /choose year/i })
	if (!(yearTrigger.textContent ?? '').includes(yearStr)) {
		await selectRadixOption(yearTrigger, yearStr)
	}
	const monthTrigger = await screen.findByRole('combobox', { name: /choose month/i })
	if (!(monthTrigger.textContent ?? '').includes(monthShort)) {
		await selectRadixOption(monthTrigger, monthShort)
	}

	const cell = document.querySelector(`[data-day="${iso}"]`)
	expect(cell).toBeTruthy()
	const dayButton = cell?.matches('button') ? cell : cell?.querySelector('button')
	expect(dayButton).toBeTruthy()
	if (dayButton) fireEvent.click(dayButton)
}

export async function pickDate(label: string, iso: string) {
	fireEvent.click(screen.getByRole('button', { name: label }))
	await chooseCalendarDate(iso)
	await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument())
}

export async function pickDateTime(label: string, isoLocal: string) {
	const [datePart, timePart] = isoLocal.split('T')
	if (!datePart || !timePart) throw new Error(`Invalid datetime-local value: ${isoLocal}`)
	const [hour, minute] = timePart.split(':')
	if (!hour || !minute) throw new Error(`Invalid datetime-local value: ${isoLocal}`)

	fireEvent.click(screen.getByRole('button', { name: label }))
	await chooseCalendarDate(datePart)
	await selectRadixOption(await screen.findByRole('combobox', { name: 'Hour' }), hour)
	await selectRadixOption(await screen.findByRole('combobox', { name: 'Minute' }), minute)
	fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
	await waitFor(() =>
		expect(screen.queryByRole('dialog', { name: 'Date and time picker' })).not.toBeInTheDocument()
	)
}
