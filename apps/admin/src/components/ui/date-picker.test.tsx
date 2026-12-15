import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@huriro/ui/sheet'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { DatePicker, type DatePreset } from './date-picker'
import {
	addMonths,
	buildCalendarMonthGrid,
	formatIsoDate,
	getTodayIso,
	parseIsoDate
} from './date-picker-utils'

function ControlledDatePicker({
	initialValue = '',
	onValueChange,
	minDate,
	maxDate,
	presets,
	clearable
}: {
	readonly initialValue?: string
	readonly onValueChange?: (value: string) => void
	readonly minDate?: string
	readonly maxDate?: string
	readonly presets?: readonly DatePreset[]
	readonly clearable?: boolean
}) {
	const [value, setValue] = useState(initialValue)
	return (
		<div>
			<DatePicker
				ariaLabel="Expiry date"
				value={value}
				onChange={(nextValue) => {
					setValue(nextValue)
					onValueChange?.(nextValue)
				}}
				minDate={minDate}
				maxDate={maxDate}
				presets={presets}
				clearable={clearable}
			/>
		</div>
	)
}

describe('DatePicker & calendar utils', () => {
	it('parses and formats calendar dates without timezone drift and builds 42-cell grids', () => {
		const parsed = parseIsoDate('2026-11-20')
		expect(parsed?.getFullYear()).toBe(2026)
		expect(parsed?.getMonth()).toBe(10)
		expect(parsed?.getDate()).toBe(20)
		expect(parsed ? formatIsoDate(parsed) : '').toBe('2026-11-20')

		expect(parseIsoDate('2026-02-31')).toBeUndefined()
		expect(parseIsoDate('bad')).toBeUndefined()

		const jan31 = new Date(2026, 0, 31)
		expect(formatIsoDate(addMonths(jan31, 1))).toBe('2026-02-28')

		const grid = buildCalendarMonthGrid(2026, 10, '2026-11-15')
		expect(grid).toHaveLength(42)
		expect(grid.find((cell) => cell.iso === '2026-11-15')?.isToday).toBe(true)
	})

	it('opens the popover, selects a calendar day as YYYY-MM-DD, and closes', async () => {
		const user = userEvent.setup()
		const onValueChange = vi.fn()
		render(<ControlledDatePicker initialValue="2026-11-15" onValueChange={onValueChange} />)

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		const grid = await screen.findByRole('table')
		await user.click(within(grid).getByRole('button', { name: 'Friday, November 20, 2026' }))

		expect(onValueChange).toHaveBeenLastCalledWith('2026-11-20')
		expect(screen.queryByRole('table')).not.toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Expiry date' })).toHaveTextContent('Nov 20, 2026')
	})

	it('selects a quick preset and closes the popover', async () => {
		const user = userEvent.setup()
		const onValueChange = vi.fn()
		const presets: readonly DatePreset[] = [
			{ label: '+7d', value: '2026-12-22' },
			{ label: '+30d', value: '2027-01-14' }
		]
		render(<ControlledDatePicker initialValue="2026-12-15" presets={presets} onValueChange={onValueChange} />)

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		await user.click(await screen.findByRole('button', { name: '+30d' }))

		expect(onValueChange).toHaveBeenLastCalledWith('2027-01-14')
		expect(screen.queryByRole('table')).not.toBeInTheDocument()
	})

	it('navigates previous and next months and changes month/year dropdowns without closing', async () => {
		const user = userEvent.setup()
		render(<ControlledDatePicker initialValue="2026-11-15" />)

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		expect(screen.getByRole('table', { name: 'November 2026' })).toBeInTheDocument()

		await user.click(screen.getByRole('button', { name: 'Next month' }))
		expect(screen.getByRole('table', { name: 'December 2026' })).toBeInTheDocument()

		await user.click(screen.getByRole('button', { name: 'Previous month' }))
		expect(screen.getByRole('table', { name: 'November 2026' })).toBeInTheDocument()

		const yearTrigger = screen.getByRole('combobox', { name: 'Choose year' })
		fireEvent.pointerDown(yearTrigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
		fireEvent.click(await screen.findByRole('option', { name: '2027' }))
		expect(await screen.findByRole('table', { name: 'November 2027' })).toBeInTheDocument()

		const monthTrigger = screen.getByRole('combobox', { name: 'Choose month' })
		fireEvent.pointerDown(monthTrigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
		fireEvent.click(await screen.findByRole('option', { name: 'December' }))
		expect(await screen.findByRole('table', { name: 'December 2027' })).toBeInTheDocument()
	})

	it('supports Clear and Today footer actions', async () => {
		const user = userEvent.setup()
		const onValueChange = vi.fn()
		render(<ControlledDatePicker initialValue="2026-11-15" onValueChange={onValueChange} />)

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		await user.click(screen.getByRole('button', { name: 'Clear' }))
		expect(onValueChange).toHaveBeenLastCalledWith('')
		expect(screen.queryByRole('table')).not.toBeInTheDocument()

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		await user.click(screen.getByRole('button', { name: 'Today' }))
		expect(onValueChange).toHaveBeenLastCalledWith(getTodayIso())
		expect(screen.queryByRole('table')).not.toBeInTheDocument()
	})

	it('disables dates earlier than minDate', async () => {
		const user = userEvent.setup()
		render(<ControlledDatePicker initialValue="2026-11-15" minDate="2026-11-10" />)

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		const grid = await screen.findByRole('table')

		expect(within(grid).getByRole('button', { name: 'Monday, November 9, 2026' })).toBeDisabled()
		expect(within(grid).getByRole('button', { name: 'Tuesday, November 10, 2026' })).toBeEnabled()
	})

	it('supports keyboard navigation with ArrowRight and Enter', async () => {
		const user = userEvent.setup()
		const onValueChange = vi.fn()
		render(<ControlledDatePicker initialValue="2026-11-15" onValueChange={onValueChange} />)

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		await screen.findByRole('table')
		expect(document.activeElement).toHaveAccessibleName('Sunday, November 15, 2026')

		await user.keyboard('{ArrowRight}{Enter}')
		expect(onValueChange).toHaveBeenLastCalledWith('2026-11-16')
		expect(screen.queryByRole('table')).not.toBeInTheDocument()
	})

	it('works inside a Sheet drawer without focus-trap interference', async () => {
		const user = userEvent.setup()
		const onValueChange = vi.fn()
		render(
			<Sheet open onOpenChange={() => {}}>
				<SheetContent>
					<SheetHeader>
						<SheetTitle>Workspace settings</SheetTitle>
						<SheetDescription>Configure expiry date</SheetDescription>
					</SheetHeader>
					<ControlledDatePicker initialValue="2026-11-15" onValueChange={onValueChange} />
				</SheetContent>
			</Sheet>
		)

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		const grid = await screen.findByRole('table')
		await user.click(within(grid).getByRole('button', { name: 'Wednesday, November 18, 2026' }))
		expect(onValueChange).toHaveBeenLastCalledWith('2026-11-18')
	})

	it('has zero axe accessibility violations in closed and open states', async () => {
		const user = userEvent.setup()
		const { container } = render(
			<ControlledDatePicker initialValue="2026-11-15" presets={[{ label: '+7d', value: '2026-11-22' }]} />
		)
		await expectNoViolations(container)

		await user.click(screen.getByRole('button', { name: 'Expiry date' }))
		const dialog = await screen.findByRole('dialog')
		await expectNoViolations(dialog)
	})
})
