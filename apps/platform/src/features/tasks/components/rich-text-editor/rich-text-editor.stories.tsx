import { activateI18n } from '@huriro/i18n'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { RichTextEditor } from './rich-text-editor'

activateI18n('en')

const meta: Meta<typeof RichTextEditor> = {
	title: 'Tasks/Rich text editor',
	component: RichTextEditor,
	parameters: { layout: 'centered' },
	args: {
		id: 'story-task-description',
		value: null,
		placeholder: 'Add context, links, or a checklist…',
		ariaLabel: 'Description'
	}
}
export default meta

type Story = StoryObj<typeof RichTextEditor>

export const Empty: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		const toolbar = await canvas.findByRole('toolbar', { name: 'Description formatting' })
		const bold = canvas.getByRole('button', { name: 'Bold' })
		await expect(toolbar).toBeInTheDocument()
		await expect(bold).toHaveAttribute('aria-pressed', 'false')
		await userEvent.click(bold)
		await expect(bold).toHaveAttribute('aria-pressed', 'true')
	}
}

export const LegacyPlainText: Story = {
	args: {
		fallbackText: 'Reproduce the sync failure\n\n- Capture the cursor\n- Verify the replica'
	},
	play: async ({ canvasElement }) => {
		const editable = canvasElement.querySelector('#story-task-description')
		await expect(editable).toHaveTextContent('Reproduce the sync failure')
		await expect(editable).toHaveTextContent('Capture the cursor')
	}
}
