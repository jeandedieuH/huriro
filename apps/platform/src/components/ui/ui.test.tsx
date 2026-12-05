import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { Badge } from './badge'
import { Button } from './button'
import { EmptyState } from './empty-state'
import { ErrorState } from './error-state'
import { Input } from './input'
import { Kbd } from './kbd'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select'

activateI18n('en')

describe('ui components', () => {
	it('button renders all tones without axe violations', async () => {
		const { container } = render(
			<div>
				<Button>Default</Button>
				<Button tone="destructive">Destructive</Button>
				<Button tone="outline" disabled>
					Disabled
				</Button>
			</div>
		)
		await expectNoViolations(container)
	})

	it('input marks invalid state accessibly', () => {
		render(<Input invalid aria-label="email" />)
		expect(screen.getByLabelText('email')).toHaveAttribute('aria-invalid', 'true')
	})

	it('empty/error states provide accessible status text', async () => {
		const { container } = render(
			<div>
				<EmptyState />
				<ErrorState message="fail" />
				<Badge tone="success">ok</Badge>
				<Kbd>Esc</Kbd>
			</div>
		)
		expect(screen.getByRole('alert')).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('select opens an accessible listbox and commits the chosen option', async () => {
		render(
			<Select>
				<SelectTrigger aria-label="Priority">
					<SelectValue placeholder="Select priority" />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value="high">High</SelectItem>
					<SelectItem value="low">Low</SelectItem>
				</SelectContent>
			</Select>
		)
		const trigger = screen.getByRole('combobox', { name: 'Priority' })
		fireEvent.click(trigger)
		// The listbox portals to document.body — axe the live overlay surface, not just the trigger.
		const listbox = await screen.findByRole('listbox')
		expect(trigger).toHaveAttribute('aria-expanded', 'true')
		await expectNoViolations(listbox)
		fireEvent.click(screen.getByRole('option', { name: 'High' }))
		await waitFor(() => {
			expect(trigger).toHaveTextContent('High')
		})
		await waitFor(() => {
			expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
		})
	})
})
