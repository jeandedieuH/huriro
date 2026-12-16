import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { ScopeChips, type ScopedAiChip } from './scope-chips'

const removableInitialChips: ScopedAiChip[] = [
	{ id: 'task-eng-1', label: 'ENG-1 — Cursor allocation', tone: 'secondary' },
	{ id: 'doc-rfc', label: 'RFC-008: CRDT Collaboration', tone: 'outline' }
]

function RemovableChips() {
	const [chips, setChips] = useState<readonly ScopedAiChip[]>(removableInitialChips)
	return (
		<ScopeChips
			label="Linked sources"
			chips={chips.map((chip) => ({
				...chip,
				onRemove: () => setChips((current) => current.filter((item) => item.id !== chip.id))
			}))}
		/>
	)
}

const meta: Meta<typeof ScopeChips> = {
	title: 'AI/Scoped AI Scope Chips',
	component: ScopeChips,
	args: {
		label: 'Linked sources',
		chips: removableInitialChips
	}
}
export default meta
type Story = StoryObj<typeof ScopeChips>

export const Default: Story = {}

export const LongLabels: Story = {
	args: {
		chips: [
			{
				id: 'long-task',
				label: 'ENG-1042 — A very long task title that must truncate cleanly inside a compact chip',
				title: 'ENG-1042 — A very long task title that must truncate cleanly inside a compact chip',
				tone: 'info'
			}
		]
	}
}

export const Removable: Story = {
	render: () => <RemovableChips />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(canvas.getByRole('button', { name: 'Remove RFC-008: CRDT Collaboration' }))
		await expect(canvas.queryByText('RFC-008: CRDT Collaboration')).not.toBeInTheDocument()
	}
}
