import { activateMarketingI18n } from '@huriro/i18n/marketing'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { CopyCommand } from './copy-command'

activateMarketingI18n('en')

describe('CopyCommand', () => {
	it('renders the mono install command button without axe violations', async () => {
		const { container } = render(<CopyCommand />)
		expect(screen.getByRole('button')).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('shows an aria-live Copied confirmation after copying', async () => {
		render(<CopyCommand />)
		screen.getByRole('button').click()
		expect(await screen.findByText('Copied')).toBeInTheDocument()
	})
})
