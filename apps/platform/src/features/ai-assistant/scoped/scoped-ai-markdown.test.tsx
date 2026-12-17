import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { ScopedAiMarkdown } from './components/scoped-ai-markdown'

describe('ScopedAiMarkdown', () => {
	it('renders common proposal markdown as formatted elements', async () => {
		const { container } = render(
			<ScopedAiMarkdown
				text={[
					'## Rollout checklist',
					'',
					'1. **Verify** room persistence',
					'2. Measure `latency` with [the runbook](https://example.com/runbook)',
					'',
					'```ts',
					'const ready = true',
					'```',
					'',
					'| Area | Status |',
					'| --- | --- |',
					'| Sync | Ready |'
				].join('\n')}
			/>
		)

		expect(screen.getByText('Rollout checklist')).toBeInTheDocument()
		expect(screen.queryByText(/## Rollout checklist/)).not.toBeInTheDocument()
		expect(screen.getByRole('list')).toBeInTheDocument()
		expect(screen.getByText('Verify').tagName).toBe('STRONG')
		expect(screen.getByText('latency').tagName).toBe('CODE')
		const link = screen.getByRole('link', { name: 'the runbook' })
		expect(link).toHaveAttribute('href', 'https://example.com/runbook')
		expect(link).toHaveAttribute('rel', 'noopener noreferrer')
		expect(screen.getByText('const ready = true')).toBeInTheDocument()
		expect(screen.getByRole('table')).toBeInTheDocument()
		await expectNoViolations(container)
	})

	it('strips unsafe html and links and never auto-loads remote images', () => {
		const { container } = render(
			<ScopedAiMarkdown
				text={[
					'<script>alert("xss")</script>',
					'[unsafe](javascript:alert(1))',
					'![Remote chart](https://example.com/chart.png)'
				].join('\n\n')}
			/>
		)

		expect(container.querySelector('script')).toBeNull()
		expect(screen.queryByText('alert("xss")')).not.toBeInTheDocument()
		expect(
			screen
				.getAllByRole('link')
				.filter((link) => (link.getAttribute('href') ?? '').toLowerCase().startsWith('javascript:'))
		).toHaveLength(0)
		expect(screen.getByText('unsafe')).toBeInTheDocument()
		expect(container.querySelector('img')).toBeNull()
		expect(screen.getByRole('link', { name: 'Remote chart' })).toHaveAttribute(
			'href',
			'https://example.com/chart.png'
		)
	})
})
