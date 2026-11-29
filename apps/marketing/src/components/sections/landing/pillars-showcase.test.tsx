import { activateMarketingI18n } from '@huriro/i18n/marketing'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { PillarsShowcase } from './pillars-showcase'

activateMarketingI18n('en')

// isolated from the router: search state + navigate calls are the contract
const navigateMock = vi.fn()
let searchState: { pillar?: string } = {}

vi.mock('@tanstack/react-router', () => ({
	useSearch: () => searchState,
	useNavigate: () => navigateMock,
	Link: ({ children, href }: { children: React.ReactNode; href?: string }) => <a href={href}>{children}</a>
}))

describe('PillarsShowcase', () => {
	beforeEach(() => {
		navigateMock.mockClear()
		searchState = {}
	})

	it('renders all four pillar tabs with the tasks panel active by default', async () => {
		const { container } = render(<PillarsShowcase />)
		for (const name of ['Tasks', 'Docs', 'Chat', 'Inbox']) {
			expect(screen.getByRole('tab', { name: new RegExp(name) })).toBeInTheDocument()
		}
		expect(screen.getByRole('tab', { name: /Tasks/ })).toHaveAttribute('aria-selected', 'true')
		await expectNoViolations(container)
	})

	it('reflects the ?pillar=docs search param', () => {
		searchState = { pillar: 'docs' }
		render(<PillarsShowcase />)
		expect(screen.getByRole('tab', { name: /Docs/ })).toHaveAttribute('aria-selected', 'true')
	})

	it('keys 1–4 jump to a pillar via the search param', async () => {
		const user = userEvent.setup()
		render(<PillarsShowcase />)
		screen.getByRole('tab', { name: /Tasks/ }).focus()
		await user.keyboard('2')
		expect(navigateMock).toHaveBeenCalledWith({ search: { pillar: 'docs' }, replace: true })
		await user.keyboard('4')
		expect(navigateMock).toHaveBeenCalledWith({ search: { pillar: 'inbox' }, replace: true })
	})

	it('clicking a tab updates the search param', async () => {
		const user = userEvent.setup()
		render(<PillarsShowcase />)
		await user.click(screen.getByRole('tab', { name: /Chat/ }))
		expect(navigateMock).toHaveBeenCalledWith({ search: { pillar: 'chat' }, replace: true })
	})

	it('arrow keys move focus across the tablist', async () => {
		const user = userEvent.setup()
		render(<PillarsShowcase />)
		const tasks = screen.getByRole('tab', { name: /Tasks/ })
		tasks.focus()
		await user.keyboard('{ArrowRight}')
		expect(screen.getByRole('tab', { name: /Docs/ })).toHaveFocus()
	})
})
