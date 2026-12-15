import { activateMarketingI18n } from '@huriro/i18n/marketing'
import { render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { PrivacyPage } from '@/routes/legal/privacy'
import { TermsPage } from '@/routes/legal/terms'
import { TrademarkPage } from '@/routes/legal/trademark'

activateMarketingI18n('en')

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (opts: Record<string, unknown>) => opts,
	Link: ({ children, to, ...rest }: { children: ReactNode; to?: string; [key: string]: unknown }) => (
		<a href={to} {...rest}>
			{children}
		</a>
	)
}))

describe('Legal pages', () => {
	it('PrivacyPage renders semantic tables with scoped headers and truthful infrastructure details', async () => {
		const { container } = render(<PrivacyPage />)

		expect(
			screen.getByRole('heading', { level: 1, name: /Privacy, written in plain English/ })
		).toBeInTheDocument()
		expect(container.textContent).toContain('Prestige Tech Ltd')
		expect(container.textContent).toContain('Rwanda')
		expect(container.textContent).toContain('support@prestigetech.dev')
		expect(container.textContent).toContain('Hetzner Online GmbH')
		expect(container.textContent).toContain('Cloudflare, Inc.')
		expect(container.textContent).toContain('Emailit')
		expect(container.textContent).toContain('Polar')
		expect(container.textContent).toContain('Flutterwave')
		expect(container.textContent).toContain('GetStream')
		expect(container.textContent).toContain('Vercel AI Gateway')

		const tables = screen.getAllByRole('table')
		expect(tables).toHaveLength(4)
		for (const table of tables) {
			expect(within(table).getAllByRole('columnheader').length).toBeGreaterThanOrEqual(3)
			expect(within(table).getAllByRole('rowheader').length).toBeGreaterThanOrEqual(3)
		}

		await expectNoViolations(container)
	})

	it('TermsPage renders billing, Soft Freeze, and Rwanda governing law cleanly without axe violations', async () => {
		const { container } = render(<TermsPage />)

		expect(
			screen.getByRole('heading', { level: 1, name: /Clear terms for Huriro Cloud/ })
		).toBeInTheDocument()
		expect(container.textContent).toContain('Prestige Tech Ltd')
		expect(container.textContent).toContain('Soft Freeze')
		expect(container.textContent).toContain('Kigali, Rwanda')
		expect(container.textContent).toContain('support@prestigetech.dev')

		await expectNoViolations(container)
	})

	it('TrademarkPage renders open-source vs brand boundary without axe violations', async () => {
		const { container } = render(<TrademarkPage />)

		expect(
			screen.getByRole('heading', { level: 1, name: /Open code\. Protected name\./ })
		).toBeInTheDocument()
		expect(container.textContent).toContain('Prestige Tech Ltd')
		expect(container.textContent).toContain('AGPL-3.0')
		expect(container.textContent).toContain('support@prestigetech.dev')

		await expectNoViolations(container)
	})
})
