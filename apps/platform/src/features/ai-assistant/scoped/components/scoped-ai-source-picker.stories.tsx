import type { AiScopedLinkedReference } from '@huriro/contracts'
import { SyncProvider } from '@huriro/sync-client'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Suspense, use, useState } from 'react'
import { expect, screen, userEvent, within } from 'storybook/test'
import { createPreviewWorkspace } from '@/lib/preview-workspace'
import { ScopedAiSourcePicker } from './scoped-ai-source-picker'

const previewWorkspacePromise = createPreviewWorkspace()
const taskReference = (suffix: string): AiScopedLinkedReference => ({
	entityType: 'task',
	entityId: `0190a0b1-0000-7000-8000-000000000${suffix}`
})
const maxedReferences: AiScopedLinkedReference[] = [
	taskReference('201'),
	taskReference('202'),
	taskReference('203'),
	taskReference('204'),
	{ entityType: 'doc_page', entityId: '0190a0b1-0000-7000-8000-000000000601' }
]

function PreviewSourcePicker({
	initialReferences = []
}: {
	readonly initialReferences?: readonly AiScopedLinkedReference[] | undefined
}) {
	const boot = use(previewWorkspacePromise)
	const [value, setValue] = useState<readonly AiScopedLinkedReference[]>(initialReferences)
	return (
		<SyncProvider engine={boot.engine}>
			<ScopedAiSourcePicker value={value} onChange={setValue} />
		</SyncProvider>
	)
}

function renderPreviewPicker(initialReferences?: readonly AiScopedLinkedReference[]) {
	return (
		<Suspense fallback={null}>
			<PreviewSourcePicker initialReferences={initialReferences} />
		</Suspense>
	)
}

const meta: Meta<typeof ScopedAiSourcePicker> = {
	title: 'AI/Scoped AI Source Picker',
	component: ScopedAiSourcePicker,
	args: {
		value: [],
		onChange: () => {}
	}
}
export default meta
type Story = StoryObj<typeof ScopedAiSourcePicker>

export const Default: Story = {
	render: () => renderPreviewPicker(),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(await canvas.findByRole('button', { name: 'Add source' }))
		const search = await screen.findByRole('textbox', { name: 'Search tasks and docs' })
		await userEvent.type(search, 'cursor')
		await userEvent.click(
			await screen.findByRole('button', {
				name: /ENG-1 — Enforce contiguous cursor allocation on write commit/
			})
		)
		await expect(
			await canvas.findByText('ENG-1 — Enforce contiguous cursor allocation on write commit')
		).toBeInTheDocument()
	}
}

export const AtReferenceCap: Story = {
	render: () => renderPreviewPicker(maxedReferences)
}

export const WithoutSyncEngine: Story = {
	args: {
		value: [taskReference('201')]
	}
}
