import type { DocPageDto } from '@huriro/contracts'
import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type BootstrappedWorkspace, createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { ChildPagesSection } from './components/child-pages-section'
import { DocsSidebarNav } from './components/docs-sidebar-nav'
import { DocsWorkspace } from './components/docs-workspace'

activateI18n('en')

function PreviewDocsStory({ slug }: { readonly slug: string | null }) {
	const [boot, setBoot] = useState<BootstrappedWorkspace | null>(null)

	useEffect(() => {
		let cancelled = false
		let active: BootstrappedWorkspace | null = null
		void createPreviewWorkspace().then((b) => {
			if (cancelled) {
				b.engine.dispose()
				return
			}
			active = b
			setBoot(b)
		})
		return () => {
			cancelled = true
			active?.engine.dispose()
		}
	}, [])

	if (!boot) return null
	return (
		<TooltipProvider>
			<div className="flex h-160 border border-border bg-background text-foreground">
				<WorkspaceProvider boot={boot}>
					<SyncProvider engine={boot.engine}>
						<div className="w-60 shrink-0 overflow-y-auto border-r border-border bg-sidebar p-3">
							<DocsSidebarNav activeSlug={slug} />
						</div>
						<DocsWorkspace
							api={boot.api}
							currentUserId={boot.currentUserId}
							isPreview={true}
							activeSlug={slug}
						/>
					</SyncProvider>
				</WorkspaceProvider>
			</div>
		</TooltipProvider>
	)
}

const meta: Meta<typeof PreviewDocsStory> = {
	title: 'Features/Docs/DocsWorkspace',
	component: PreviewDocsStory
}

export default meta

type Story = StoryObj<typeof meta>

export const ActivePage: Story = {
	args: {
		slug: 'engineering-handbook'
	}
}

export const EmptyWorkspace: Story = {
	args: {
		slug: null
	}
}

function subpage(id: string, title: string, pageKind: 'doc' | 'whiteboard', position: string): DocPageDto {
	return {
		id,
		workspaceId: 'w',
		parentId: 'parent',
		teamspaceId: null,
		path: `parent/${id}`,
		depth: 1,
		slug: id,
		title,
		icon: null,
		visibility: 'workspace',
		pageKind,
		isTemplate: false,
		isFavorite: false,
		position,
		createdBy: 'u',
		archivedAt: null,
		createdAt: '2026-01-01T00:00:00Z',
		updatedAt: '2026-01-01T00:00:00Z',
		version: 1,
		byteSize: 0
	}
}

function ChildPagesStoryDemo() {
	const [selected, setSelected] = useState<string | null>(null)
	const pages = [
		subpage('board-slug', 'Architecture Blueprint', 'whiteboard', 'a1'),
		subpage('doc-slug', 'Launch Checklist', 'doc', 'a0')
	]
	return (
		<div className="max-w-2xl rounded-xl border border-border bg-background p-8 text-foreground">
			<ChildPagesSection
				pageId="parent"
				pages={pages}
				onSelectSlug={setSelected}
				canWrite
				whiteboardsEnabled
				onAddPage={() => setSelected('add-page')}
				onAddWhiteboard={() => setSelected('add-whiteboard')}
			/>
			<p className="mt-4 text-xs text-muted-foreground">{selected ? `Selected: ${selected}` : ' '}</p>
		</div>
	)
}

export const SubpagesSection: Story = {
	render: () => <ChildPagesStoryDemo />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement)
		await userEvent.click(await canvas.findByRole('button', { name: /Architecture Blueprint/ }))
		await expect(await canvas.findByText('Selected: board-slug')).toBeInTheDocument()
		await userEvent.click(await canvas.findByRole('button', { name: 'New whiteboard' }))
		await expect(await canvas.findByText('Selected: add-whiteboard')).toBeInTheDocument()
	}
}
