import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { ScopedAiProposalEditor } from './components/scoped-ai-proposal-editor'

activateI18n('en')

function EditableProposal() {
	const [value, setValue] = useState('## Heading\n\n- Original **item**')
	return <ScopedAiProposalEditor label="Review and edit the proposal" value={value} onChange={setValue} />
}

describe('ScopedAiProposalEditor', () => {
	it('previews formatted markdown and preserves edits across preview and edit modes', async () => {
		const { container } = render(<EditableProposal />)

		expect(screen.getByText('Heading')).toBeInTheDocument()
		expect(screen.getByText('item').tagName).toBe('STRONG')
		expect(screen.queryByLabelText('Edit proposal')).not.toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		const editor = screen.getByLabelText('Edit proposal')
		expect(editor).toHaveValue('## Heading\n\n- Original **item**')
		fireEvent.change(editor, { target: { value: '## Revised\n\n- Updated **item**' } })
		fireEvent.click(screen.getByRole('button', { name: 'Preview' }))

		expect(screen.queryByLabelText('Edit proposal')).not.toBeInTheDocument()
		expect(screen.getByText('Revised')).toBeInTheDocument()
		expect(screen.getByText('Updated')).toBeInTheDocument()
		expect(screen.getByText('item').tagName).toBe('STRONG')
		await expectNoViolations(container)
	})

	it('renders a read-only preview without view controls when editing is not wired', async () => {
		const { container } = render(
			<ScopedAiProposalEditor label="Review proposal" value="Plain **proposal**" />
		)

		expect(screen.getByText('proposal').tagName).toBe('STRONG')
		expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Preview' })).not.toBeInTheDocument()
		await expectNoViolations(container)
	})
})
