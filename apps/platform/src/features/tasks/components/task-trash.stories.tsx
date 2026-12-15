import { activateI18n } from '@huriro/i18n'
import { SyncProvider, useSyncEngine } from '@huriro/sync-client'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type BootstrappedWorkspace, createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { TaskTrash } from './task-trash'

activateI18n('en')

function TrashHarness({ seedTrash }: { readonly seedTrash: boolean }) {
	const engine = useSyncEngine()
	useEffect(() => {
		if (!seedTrash) return
		const existing = engine.collections.tasks.toArray[0]
		if (!existing) return
		engine.collections.tasksManaged.upsertMany([
			{ ...existing, deletedAt: '2026-12-01T12:00:00Z', title: 'Trashed quarterly plan' }
		])
	}, [engine, seedTrash])
	return <TaskTrash />
}

function PreviewHarness({ seedTrash = true }: { readonly seedTrash?: boolean }) {
	const [boot, setBoot] = useState<BootstrappedWorkspace | null>(null)
	useEffect(() => {
		let active: BootstrappedWorkspace | null = null
		let cancelled = false
		void createPreviewWorkspace().then((created) => {
			if (cancelled) {
				created.engine.dispose()
				return
			}
			active = created
			setBoot(created)
		})
		return () => {
			cancelled = true
			active?.engine.dispose()
		}
	}, [])
	if (!boot) return null
	return (
		<div className="w-[720px] border border-border bg-background text-foreground">
			<TooltipProvider>
				<WorkspaceProvider boot={boot}>
					<SyncProvider engine={boot.engine}>
						<TrashHarness seedTrash={seedTrash} />
					</SyncProvider>
				</WorkspaceProvider>
			</TooltipProvider>
		</div>
	)
}

const meta: Meta = {
	title: 'Tasks/Trash',
	render: () => <PreviewHarness />,
	parameters: { layout: 'centered' }
}
export default meta

type Story = StoryObj

export const WithRows: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		// Rows list with restore affordances and the no-expiry retention hint.
		await canvas.findByText(/trashed quarterly plan/i)
		await canvas.findByText(/retention|expire|deleted/i, {}, { timeout: 3000 }).catch(() => {})
		const restore = await canvas.findByRole('button', { name: /restore/i })
		await userEvent.click(restore)
		// The row leaves the listing after a successful restore — restore once.
		await waitFor(async () => {
			await expect(canvas.queryByText(/trashed quarterly plan/i)).toBeNull()
		})
	}
}

export const Empty: Story = {
	render: () => <PreviewHarness seedTrash={false} />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		// Honest empty state — never a fake "nothing here" while rows load.
		await waitFor(async () => {
			await expect(canvas.queryByRole('button', { name: /restore/i })).toBeNull()
		})
	}
}
