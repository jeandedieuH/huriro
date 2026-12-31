import { activateMarketingI18n } from '@huriro/i18n/marketing'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspacePreview } from './workspace-preview'

activateMarketingI18n('en')

vi.mock('@tanstack/react-router', () => ({
	Link: ({ children, href }: { children: React.ReactNode; href?: string }) => <a href={href}>{children}</a>
}))

describe('WorkspacePreview', () => {
	it('renders a labelled preview with three real tabs and the board active', async () => {
		const { container } = render(<WorkspacePreview />)
		expect(screen.getByRole('region', { name: 'Interactive workspace preview' })).toBeInTheDocument()
		for (const name of ['Board', 'List', 'Timeline']) {
			expect(screen.getByRole('tab', { name: new RegExp(name) })).toBeInTheDocument()
		}
		expect(screen.getByRole('tab', { name: /Board/ })).toHaveAttribute('aria-selected', 'true')
		await expectNoViolations(container)
	})

	it('the assignee filter narrows tasks across views', async () => {
		const user = userEvent.setup()
		render(<WorkspacePreview />)
		const filter = screen.getByLabelText('Filter by assignee')
		await user.selectOptions(filter, 'Uwase')
		const board = screen.getByRole('tabpanel')
		expect(within(board).getByText('Write launch email')).toBeInTheDocument()
		expect(within(board).queryByText('Design landing page')).not.toBeInTheDocument()
		await user.click(screen.getByRole('tab', { name: /List/ }))
		expect(within(screen.getByRole('tabpanel')).queryByText('Design landing page')).not.toBeInTheDocument()
	})
})
