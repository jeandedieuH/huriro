import { activateI18n } from '@huriro/i18n'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { RichTextEditor } from './rich-text-editor'

activateI18n('en')

describe('task rich text editor', () => {
	it('renders legacy plain text as editable rich content and passes axe', async () => {
		const { baseElement } = render(
			<main>
				<span id="desc-label">Description</span>
				<RichTextEditor
					id="task-description"
					value={null}
					fallbackText={'first line\nsecond line'}
					placeholder="Add context"
					ariaLabelledBy="desc-label"
				/>
			</main>
		)

		expect(await screen.findByRole('toolbar', { name: 'Description formatting' })).toBeInTheDocument()
		const editable = document.getElementById('task-description')
		expect(editable).toHaveTextContent('first line')
		expect(editable).toHaveTextContent('second line')
		expect(editable).toHaveAttribute('aria-labelledby', 'desc-label')
		await expectNoViolations(baseElement)
	})

	it('exposes compact formatting controls with roving tab stops and pressed state', async () => {
		render(
			<RichTextEditor id="task-description" value={null} placeholder="Add context" ariaLabel="Description" />
		)

		const toolbar = await screen.findByRole('toolbar', { name: 'Description formatting' })
		const bold = screen.getByRole('button', { name: 'Bold' })
		const italic = screen.getByRole('button', { name: 'Italic' })
		expect(toolbar).toHaveAttribute('aria-controls', 'task-description')
		expect(bold).toHaveAttribute('aria-pressed', 'false')
		expect(bold).toHaveAttribute('tabindex', '0')
		expect(italic).toHaveAttribute('tabindex', '-1')

		fireEvent.click(bold)
		await waitFor(() =>
			expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true')
		)
	})
})
