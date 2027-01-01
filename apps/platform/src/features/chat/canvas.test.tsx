import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { DocsSidebarNav } from '@/features/docs/components/docs-sidebar-nav'
import { DocsWorkspace } from '@/features/docs/components/docs-workspace'
import { registerChatNavigator } from '@/lib/navigation'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { WorkspaceProvider } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { ChatSidebarNav } from './components/chat-sidebar-nav'
import { ChatWorkspace } from './components/chat-workspace'
import { useChatStore } from './store/chat-store'

activateI18n('en')

type PreviewApi = Awaited<ReturnType<typeof createPreviewWorkspace>>['api']

async function renderChatWithDocsTree(wrapApi?: (api: PreviewApi) => PreviewApi) {
	const base = await createPreviewWorkspace()
	const api = wrapApi ? wrapApi(base.api) : base.api
	const boot = { ...base, api }
	const rendered = render(
		<TooltipProvider>
			<WorkspaceProvider boot={boot}>
				<SyncProvider engine={boot.engine}>
					<div className="flex h-full">
						<ChatSidebarNav />
						<ChatWorkspace />
						<DocsSidebarNav activeSlug={null} />
					</div>
				</SyncProvider>
			</WorkspaceProvider>
		</TooltipProvider>
	)
	return { boot, ...rendered }
}

describe('Channel Canvas redesign', () => {
	beforeAll(async () => {
		await import('./components/canvas/channel-canvas-panel')
	})

	beforeEach(() => {
		useChatStore.getState().reset()
		useUiStore.setState({ toasts: [] })
	})

	it('creates from template, edits in TipTap, preserves editor mount across Split <-> Full, and isolates from Docs sidebar with zero axe violations', async () => {
		const { boot, container } = await renderChatWithDocsTree()
		try {
			await waitFor(() => {
				expect(screen.getByText(/Welcome to Huriro M4!/)).toBeInTheDocument()
			})

			// Open Split view from Chat header segmented switcher
			const switcher = screen.getByRole('group', { name: 'Canvas' })
			fireEvent.click(within(switcher).getByRole('button', { name: /Split/ }))

			await waitFor(() => {
				expect(screen.getByText('Meeting Notes')).toBeInTheDocument()
			})
			await expectNoViolations(container)

			// Create canvas from Meeting Notes template
			fireEvent.click(screen.getByRole('button', { name: /Meeting Notes/ }))

			await waitFor(
				() => {
					expect(screen.getByDisplayValue('#general Canvas')).toBeInTheDocument()
					expect(screen.getByText('Attendees')).toBeInTheDocument()
				},
				{ timeout: 5000 }
			)

			// Channel canvas must NEVER appear in DocsSidebarNav or engine docPages collection,
			// and must never offer an "Open in Docs" button.
			const docsNav = screen.getByRole('navigation', { name: 'Workspace pages' })
			expect(within(docsNav).queryByText('#general Canvas')).not.toBeInTheDocument()
			expect(boot.engine.collections.docPages.toArray.some((p) => p.title === '#general Canvas')).toBe(false)
			expect(screen.queryByRole('button', { name: 'Open in Docs' })).not.toBeInTheDocument()

			// Toggle Split -> Full canvas -> Split: the ProseMirror DOM element stays mounted (same reference)
			const pmBefore = container.querySelector('.ProseMirror')
			expect(pmBefore).not.toBeNull()

			fireEvent.click(within(switcher).getByRole('button', { name: /^Canvas$/ }))
			const pmInFull = container.querySelector('.ProseMirror')
			expect(pmInFull).toBe(pmBefore)

			fireEvent.click(within(switcher).getByRole('button', { name: /Split/ }))
			expect(container.querySelector('.ProseMirror')).toBe(pmBefore)

			await expectNoViolations(container)
		} finally {
			boot.engine.dispose()
		}
	})

	it('switches canvas state when changing channels, opens drawer tabs, and creates comments & snapshots', async () => {
		const { boot } = await renderChatWithDocsTree()
		try {
			await waitFor(() => {
				expect(screen.getByText(/Welcome to Huriro M4!/)).toBeInTheDocument()
			})

			const switcher = screen.getByRole('group', { name: 'Canvas' })
			fireEvent.click(within(switcher).getByRole('button', { name: /Split/ }))
			await waitFor(() => {
				expect(screen.getByText('Channel Hub')).toBeInTheDocument()
			})
			fireEvent.click(screen.getByRole('button', { name: /Channel Hub/ }))

			await waitFor(
				() => {
					expect(screen.getByDisplayValue('#general Canvas')).toBeInTheDocument()
				},
				{ timeout: 5000 }
			)

			// Switch to #engineering: canvas pane updates to #engineering empty onboarding
			const chatNav = screen.getByRole('navigation', { name: 'Chat' })
			fireEvent.click(within(chatNav).getByRole('button', { name: /^engineering/ }))
			await waitFor(() => {
				expect(screen.getByText('Start a shared canvas for engineering')).toBeInTheDocument()
			})

			// Switch back to #general and verify comments & version snapshot work inside the drawer
			fireEvent.click(within(chatNav).getByRole('button', { name: /^general/ }))
			await waitFor(() => {
				expect(screen.getByDisplayValue('#general Canvas')).toBeInTheDocument()
			})

			fireEvent.click(screen.getByRole('button', { name: 'Comments' }))
			const commentInput = await screen.findByPlaceholderText('Add a comment (@mention colleagues)…')
			fireEvent.change(commentInput, { target: { value: 'Looks solid for launch' } })
			fireEvent.click(screen.getByRole('button', { name: 'Post comment' }))
			await waitFor(() => {
				expect(screen.getByText('Looks solid for launch')).toBeInTheDocument()
			})

			fireEvent.click(screen.getByRole('button', { name: 'Version history' }))
			const snapshotInput = await screen.findByPlaceholderText('Snapshot label (e.g. Ready for review)')
			fireEvent.change(snapshotInput, { target: { value: 'Milestone 1' } })
			fireEvent.click(screen.getByRole('button', { name: 'Save snapshot' }))
			await waitFor(() => {
				expect(screen.getByText('Milestone 1')).toBeInTheDocument()
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('supports Add to canvas message action and /canvas slash commands', async () => {
		const { boot } = await renderChatWithDocsTree()
		try {
			await waitFor(() => {
				expect(screen.getByText(/Welcome to Huriro M4!/)).toBeInTheDocument()
			})

			// Invoke /canvas slash command note append directly through composer input
			const composer = screen.getByPlaceholderText(/Message #general/)
			fireEvent.change(composer, { target: { value: '/canvas Decision: Ship Canvas v2' } })
			fireEvent.keyDown(composer, { key: 'Enter' })

			await waitFor(
				() => {
					expect(screen.getByDisplayValue('#general Canvas')).toBeInTheDocument()
					expect(screen.getByText('Decision: Ship Canvas v2')).toBeInTheDocument()
				},
				{ timeout: 5000 }
			)

			// Trigger "Add to canvas" action on the welcome message
			const msgArticle = screen.getByText(/Welcome to Huriro M4!/).closest('article')
			expect(msgArticle).not.toBeNull()
			if (!msgArticle) return

			const moreBtn = within(msgArticle).getByRole('button', { name: 'More actions' })
			fireEvent.pointerDown(moreBtn)
			fireEvent.click(moreBtn)
			const addItem = await screen.findByRole('menuitem', { name: 'Add to canvas' })
			fireEvent.click(addItem)

			await waitFor(() => {
				expect(screen.getAllByText(/Welcome to Huriro M4!/).length).toBeGreaterThanOrEqual(2)
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('renders retry error state when canvas fetch fails and recovers on Retry', async () => {
		let failFirst = true
		const spy = vi.fn()
		const { boot } = await renderChatWithDocsTree((api) => ({
			...api,
			async getChannelCanvas(channelId) {
				spy(channelId)
				if (failFirst) {
					failFirst = false
					throw new Error('Temporary canvas failure')
				}
				return api.getChannelCanvas(channelId)
			}
		}))
		try {
			await waitFor(() => {
				expect(screen.getByText(/Welcome to Huriro M4!/)).toBeInTheDocument()
			})

			const switcher = screen.getByRole('group', { name: 'Canvas' })
			fireEvent.click(within(switcher).getByRole('button', { name: /Split/ }))

			await waitFor(() => {
				expect(screen.getByText('Could not load channel canvas')).toBeInTheDocument()
				expect(screen.getByText('Temporary canvas failure')).toBeInTheDocument()
			})

			fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
			await waitFor(() => {
				expect(screen.getByText('Channel Hub')).toBeInTheDocument()
			})
			expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2)
		} finally {
			boot.engine.dispose()
		}
	})

	it('adds, changes, and removes a cover on the channel canvas and adds a bookmark with an icon', async () => {
		const { boot, container } = await renderChatWithDocsTree()
		try {
			await waitFor(() => {
				expect(screen.getByText(/Welcome to Huriro M4!/)).toBeInTheDocument()
			})

			// Add a channel bookmark with a chosen icon.
			const bookmarksNav = screen.getByRole('navigation', { name: 'Channel bookmarks' })
			fireEvent.click(within(bookmarksNav).getByRole('button', { name: 'Add bookmark' }))
			const bmDialog = await screen.findByRole('dialog')
			fireEvent.click(within(bmDialog).getByRole('button', { name: 'Bookmark icon' }))
			const bmIconDialog = await screen.findByRole('dialog', { name: 'Choose icon' })
			fireEvent.click(within(bmIconDialog).getByRole('button', { name: '🚀' }))
			fireEvent.change(within(bmDialog).getByLabelText('Title'), { target: { value: 'Launch Guide' } })
			fireEvent.change(within(bmDialog).getByLabelText('URL or path'), {
				target: { value: 'https://huriro.xyz/launch' }
			})
			fireEvent.click(within(bmDialog).getByRole('button', { name: 'Add bookmark' }))
			await waitFor(() => {
				expect(within(bookmarksNav).getByText('Launch Guide')).toBeInTheDocument()
				expect(within(bookmarksNav).getByText('🚀')).toBeInTheDocument()
			})

			// Open Split canvas and create from Channel Hub template.
			const switcher = screen.getByRole('group', { name: 'Canvas' })
			fireEvent.click(within(switcher).getByRole('button', { name: /Split/ }))
			await waitFor(() => {
				expect(screen.getByText('Channel Hub')).toBeInTheDocument()
			})
			fireEvent.click(screen.getByRole('button', { name: /Channel Hub/ }))
			await waitFor(
				() => {
					expect(screen.getByDisplayValue('#general Canvas')).toBeInTheDocument()
				},
				{ timeout: 5000 }
			)

			// Add a cover via the Canvas header bar.
			fireEvent.click(screen.getByRole('button', { name: 'Add cover' }))
			const coverDialog = await screen.findByRole('dialog', { name: 'Choose cover' })
			fireEvent.click(within(coverDialog).getByRole('button', { name: 'Patterns' }))
			fireEvent.click(within(coverDialog).getByRole('button', { name: 'Blueprint' }))
			await waitFor(() => {
				expect(screen.getByRole('img', { name: 'Blueprint' })).toBeInTheDocument()
			})
			await expectNoViolations(container)

			// Change cover to Aurora.
			fireEvent.click(screen.getByRole('button', { name: 'Change canvas cover' }))
			const reopenCoverDialog = await screen.findByRole('dialog', { name: 'Choose cover' })
			fireEvent.click(within(reopenCoverDialog).getByRole('button', { name: 'Aurora' }))
			await waitFor(() => {
				expect(screen.getByRole('img', { name: 'Aurora' })).toBeInTheDocument()
			})

			// Remove cover from the canvas.
			fireEvent.click(screen.getByRole('button', { name: 'Change canvas cover' }))
			const removeCoverDialog = await screen.findByRole('dialog', { name: 'Choose cover' })
			fireEvent.click(within(removeCoverDialog).getByRole('button', { name: 'Remove cover' }))
			await waitFor(() => {
				expect(screen.queryByRole('img', { name: 'Aurora' })).not.toBeInTheDocument()
			})
		} finally {
			boot.engine.dispose()
		}
	})

	it('redirects direct /docs/:slug visits for chat canvases and boards back to Chat and keeps them out of Docs', async () => {
		const boot = await createPreviewWorkspace()
		const chatNav = vi.fn()
		registerChatNavigator(chatNav)
		try {
			const channels = await boot.api.listChannels()
			const targetChannel = channels[0]
			if (!targetChannel) throw new Error('Expected preview channel')
			const canvas = await boot.api.ensureChannelCanvas(targetChannel.id, { kind: 'doc' })
			const board = await boot.api.ensureChannelCanvas(targetChannel.id, { kind: 'whiteboard' })

			// Neither canvas nor board ever enters engine.collections.docPages
			expect(boot.engine.collections.docPages.toArray.some((p) => p.id === canvas.pageId)).toBe(false)
			expect(boot.engine.collections.docPages.toArray.some((p) => p.id === board.pageId)).toBe(false)

			const { rerender } = render(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<SyncProvider engine={boot.engine}>
							<DocsWorkspace
								api={boot.api}
								currentUserId={boot.currentUserId}
								isPreview
								activeSlug={canvas.slug}
							/>
						</SyncProvider>
					</WorkspaceProvider>
				</TooltipProvider>
			)

			await waitFor(() => {
				expect(chatNav).toHaveBeenCalledWith(targetChannel.id, undefined, 'canvas')
			})
			expect(screen.queryByDisplayValue(canvas.title)).not.toBeInTheDocument()

			chatNav.mockClear()
			rerender(
				<TooltipProvider>
					<WorkspaceProvider boot={boot}>
						<SyncProvider engine={boot.engine}>
							<DocsWorkspace
								api={boot.api}
								currentUserId={boot.currentUserId}
								isPreview
								activeSlug={board.slug}
							/>
						</SyncProvider>
					</WorkspaceProvider>
				</TooltipProvider>
			)

			await waitFor(() => {
				expect(chatNav).toHaveBeenCalledWith(targetChannel.id, undefined, 'board')
			})
		} finally {
			registerChatNavigator(null)
			boot.engine.dispose()
		}
	})
})
