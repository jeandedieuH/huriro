import { describe, expect, it } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Checkbox } from './checkbox'
import { findNextEnabledOptionIndex, Select, type SelectOption } from './select'

describe('Desktop UI controls', () => {
	it('renders Checkbox as a native checkbox input with checkmark overlay', () => {
		const html = renderToStaticMarkup(
			createElement(Checkbox, {
				'aria-label': 'Enable Quick Capture',
				checked: true,
				disabled: true,
				onChange: () => {}
			})
		)
		expect(html).toContain('type="checkbox"')
		expect(html).toContain('aria-label="Enable Quick Capture"')
		expect(html).toContain('checked=""')
		expect(html).toContain('disabled=""')
		expect(html).toContain('<svg')
		expect(html).toContain('peer-checked:opacity-100')
	})

	it('renders Select as an accessible combobox trigger showing the selected label', () => {
		const options: readonly SelectOption[] = [
			{ value: 'stable', label: 'Stable' },
			{ value: 'beta', label: 'Beta' }
		]
		const html = renderToStaticMarkup(
			createElement(Select, {
				value: 'beta',
				options,
				ariaLabel: 'Update channel',
				disabled: true,
				onValueChange: () => {}
			})
		)
		expect(html).toContain('role="combobox"')
		expect(html).toContain('aria-label="Update channel"')
		expect(html).toContain('aria-expanded="false"')
		expect(html).toContain('aria-haspopup="listbox"')
		expect(html).toContain('disabled=""')
		expect(html).toContain('Beta')
	})

	it('skips disabled options in findNextEnabledOptionIndex', () => {
		const options: readonly SelectOption[] = [
			{ value: '1', label: '1 min', disabled: true },
			{ value: '5', label: '5 min' },
			{ value: '10', label: '10 min', disabled: true },
			{ value: '15', label: '15 min' },
			{ value: '30', label: '30 min', disabled: true }
		]
		expect(findNextEnabledOptionIndex(options, -1, 'first')).toBe(1)
		expect(findNextEnabledOptionIndex(options, -1, 'last')).toBe(3)
		expect(findNextEnabledOptionIndex(options, 1, 'next')).toBe(3)
		expect(findNextEnabledOptionIndex(options, 3, 'next')).toBe(1)
		expect(findNextEnabledOptionIndex(options, 1, 'prev')).toBe(3)
		expect(findNextEnabledOptionIndex(options, 3, 'prev')).toBe(1)

		const allDisabled: readonly SelectOption[] = [{ value: 'a', label: 'A', disabled: true }]
		expect(findNextEnabledOptionIndex(allDisabled, -1, 'first')).toBe(-1)
		expect(findNextEnabledOptionIndex(allDisabled, -1, 'last')).toBe(-1)
		expect(findNextEnabledOptionIndex(allDisabled, 0, 'next')).toBe(-1)
		expect(findNextEnabledOptionIndex(allDisabled, 0, 'prev')).toBe(-1)
	})
})
