import { activateMarketingI18n } from '@huriro/i18n/marketing'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { huriroCloudCost, stackCost } from '@/content/stack-pricing'
import { expectNoViolations } from '@/lib/test-setup'
import { ComparisonTable } from './comparison-table'
import { PlanCards } from './plan-cards'

activateMarketingI18n('en')

// isolated from the router: search state + navigate calls are the contract
const navigateMock = vi.fn()
vi.mock('@tanstack/react-router', () => ({
	useSearch: () => ({}),
	useNavigate: () => navigateMock,
	Link: ({ children, href }: { children: React.ReactNode; href?: string }) => <a href={href}>{children}</a>
}))

describe('stack cost math (§6.3)', () => {
	it('team 15, inbox 3 → 15 × 27.25 + 3 × 25 = 483.75/mo', () => {
		const cost = stackCost(15, 3)
		expect(cost.monthlyUsd).toBeCloseTo(483.75, 2)
		expect(cost.yearlyUsd).toBeCloseTo(483.75 * 12, 2)
	})

	it('above 10 inbox seats the Front Professional tier applies', () => {
		const starter = stackCost(15, 10)
		const professional = stackCost(15, 11)
		expect(starter.inboxPerSeat).toBe(25)
		expect(professional.inboxPerSeat).toBe(65)
	})

	it('zero inbox seats prices only the per-seat tools', () => {
		const cost = stackCost(10, 0)
		expect(cost.monthlyUsd).toBeCloseTo(10 * 27.25, 2)
	})

	it('huriro cloud auto-tiers by team size: Pro <= 25 ($15/$150), Business > 25 ($50/$500)', () => {
		expect(huriroCloudCost('monthly', 15)).toEqual({ tier: 'pro', monthlyUsd: 15, yearlyUsd: 180 })
		expect(huriroCloudCost('annual', 25)).toEqual({ tier: 'pro', monthlyUsd: 150 / 12, yearlyUsd: 150 })
		expect(huriroCloudCost('monthly', 26)).toEqual({ tier: 'business', monthlyUsd: 50, yearlyUsd: 600 })
		expect(huriroCloudCost('annual', 100)).toEqual({
			tier: 'business',
			monthlyUsd: 500 / 12,
			yearlyUsd: 500
		})
	})
})

describe('ComparisonTable semantics', () => {
	it('uses a real table with scoped headers and hidden status text', async () => {
		render(<ComparisonTable />)
		const table = screen.getByRole('table')
		expect(within(table).getAllByRole('columnheader').length).toBeGreaterThanOrEqual(3)
		// row headers exist for feature rows
		expect(within(table).getByRole('rowheader', { name: 'Tasks' })).toBeInTheDocument()
		// glyph cells carry visually-hidden text for AT
		expect(within(table).getAllByText('Included').length).toBeGreaterThan(5)
		expect(within(table).getAllByText('Coming soon').length).toBeGreaterThanOrEqual(2)
	})

	it('mobile accordion exposes both plans', () => {
		render(<ComparisonTable />)
		expect(screen.getByRole('button', { name: 'Self-hosted' })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Huriro Cloud' })).toBeInTheDocument()
	})
})

describe('PlanCards', () => {
	beforeEach(() => navigateMock.mockClear())

	it('renders Self-hosted, Pro ($15/25 seats), and Business ($50/unlimited) with truthful copy', async () => {
		const { container } = render(<PlanCards billing="monthly" currency="usd" />)
		expect(screen.getByText('Self-hosted')).toBeInTheDocument()
		expect(screen.getByText('Huriro Cloud Pro')).toBeInTheDocument()
		expect(screen.getByText('Huriro Cloud Business')).toBeInTheDocument()
		expect(screen.getByText('$0')).toBeInTheDocument()
		expect(screen.getByText('$15')).toBeInTheDocument()
		expect(screen.getByText('$50')).toBeInTheDocument()
		expect(screen.getByText('Start free up to 5 seats (Free tier)')).toBeInTheDocument()
		// never claim SSO/SCIM or "no credit card"
		expect(container.textContent).not.toMatch(/credit card/i)
		expect(container.textContent).not.toMatch(/SCIM/)
	})

	it('annual billing shows $150/year and $500/year with the 2-months-free badge', () => {
		render(<PlanCards billing="annual" currency="usd" />)
		expect(screen.getByText('$150')).toBeInTheDocument()
		expect(screen.getByText('$500')).toBeInTheDocument()
		expect(screen.getAllByText('2 months free').length).toBeGreaterThanOrEqual(1)
	})

	it('RWF replaces the cloud number line with the MoMo notice — never a hard-coded figure', () => {
		const { container } = render(<PlanCards billing="monthly" currency="rwf" />)
		expect(container.textContent).toMatch(/MTN MoMo or Airtel Money/)
		// no invented RWF amount
		expect(container.textContent).not.toMatch(/RWF ?\d/)
		expect(container.textContent).not.toMatch(/FRW/)
	})

	it('toggles update search params', async () => {
		const user = userEvent.setup()
		render(<PlanCards billing="monthly" currency="usd" />)
		await user.click(screen.getByRole('radio', { name: /Annual/ }))
		expect(navigateMock).toHaveBeenCalled()
	})

	it('passes axe', async () => {
		const { container } = render(<PlanCards billing="monthly" currency="usd" />)
		await expectNoViolations(container)
	})
})
