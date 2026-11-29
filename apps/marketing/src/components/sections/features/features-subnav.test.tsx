import { activateMarketingI18n } from '@huriro/i18n/marketing'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FEATURE_NAV_IDS } from '@/content/features'
import { expectNoViolations } from '@/lib/test-setup'
import { FeaturesSubnav } from './features-subnav'

activateMarketingI18n('en')

describe('FeaturesSubnav', () => {
	it('renders a labelled nav with a link per feature section', async () => {
		const { container } = render(<FeaturesSubnav />)
		const nav = screen.getByRole('navigation')
		expect(nav).toBeInTheDocument()
		const links = screen.getAllByRole('link')
		expect(links.length).toBe(FEATURE_NAV_IDS.length)
		for (const id of FEATURE_NAV_IDS) {
			expect(links.some((l) => l.getAttribute('href') === `#${id}`)).toBe(true)
		}
		await expectNoViolations(container)
	})

	it('marks the first section as current before scrolling', () => {
		render(<FeaturesSubnav />)
		const tasks = screen.getByRole('link', { name: 'Tasks' })
		expect(tasks).toHaveAttribute('aria-current', 'true')
	})
})
