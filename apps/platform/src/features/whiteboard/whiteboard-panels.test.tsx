import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { applyBoardTemplate, createEmptyBoardYDoc, listBoardElements } from '@huriro/whiteboard'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { BoardCommentsPanel } from './panels/board-comments-panel'
import { BoardExportDialog } from './panels/board-export-dialog'
import { BoardInspector } from './panels/board-inspector'
import { BoardMinimap } from './panels/board-minimap'
import { BoardOutlinePanel } from './panels/board-outline-panel'
import { BoardTemplatesDialog } from './panels/board-templates-dialog'
import { BoardToolbar } from './panels/board-toolbar'
import { useBoardStore } from './stores/use-board-store'

activateI18n('en')

describe('Whiteboard W2 interactive panels & a11y', () => {
	it('renders toolbar, outline tree, inspector, and minimap with zero axe violations', async () => {
		const ydoc = createEmptyBoardYDoc()
		applyBoardTemplate(ydoc, 'flowchart')
		const elements = listBoardElements(ydoc)
		const frame = elements.find((e) => e.type === 'frame')!
		const selected = elements.filter((e) => e.type === 'shape').slice(0, 1)
		const onSelectAndFocus = vi.fn()

		const { container } = render(
			<TooltipProvider>
				<div className="relative h-96 w-full">
					<BoardToolbar
						title="Sprint Board"
						connStatus="connected"
						isReadOnly={false}
						canComment={true}
						canUndo={true}
						canRedo={false}
						commentCount={2}
						peers={[
							{
								clientId: 7,
								state: {
									user: { id: 'u7', name: 'Sam', color: '#16a34a' },
									cursor: { x: 100, y: 100 },
									selection: [],
									viewport: { x: 0, y: 0, zoom: 1 },
									tool: 'select'
								}
							}
						]}
						onUndo={vi.fn()}
						onRedo={vi.fn()}
						onUploadImage={vi.fn()}
						onTriggerReaction={vi.fn()}
					/>
					<BoardOutlinePanel
						ydoc={ydoc}
						elements={elements}
						selectedIds={[frame.id]}
						onSelectAndFocus={onSelectAndFocus}
						onClose={vi.fn()}
					/>
					<BoardInspector ydoc={ydoc} selectedElements={selected} isReadOnly={false} />
					<BoardMinimap
						elements={elements}
						camera={{ x: 0, y: 0, zoom: 1 }}
						viewportSize={{ width: 1280, height: 800 }}
						onPanToWorld={vi.fn()}
						onZoomToFit={vi.fn()}
					/>
				</div>
			</TooltipProvider>
		)

		await expectNoViolations(container)

		// Keyboard / click walkthrough on outline tree and toolbar tools
		const tree = screen.getByRole('tree', { name: 'Board outline' })
		expect(tree).toBeInTheDocument()
		const firstItem = screen.getAllByRole('treeitem')[0]
		expect(firstItem).toBeDefined()
		if (firstItem) fireEvent.click(firstItem)
		expect(onSelectAndFocus).toHaveBeenCalledTimes(1)

		const connectorBtn = screen.getByRole('button', { name: 'Connector (C)' })
		fireEvent.click(connectorBtn)
		expect(useBoardStore.getState().tool).toBe('connector')

		const followBtn = screen.getByRole('button', { name: 'Click to follow Sam' })
		fireEvent.click(followBtn)
		expect(useBoardStore.getState().followingClientId).toBe(7)
		ydoc.destroy()
	})

	it('renders comments panel, templates dialog, and export dialog with zero axe violations', async () => {
		const boot = await createPreviewWorkspace()
		const ydoc = createEmptyBoardYDoc()
		applyBoardTemplate(ydoc, 'kanban')
		const elements = listBoardElements(ydoc)
		const onInsertBuiltin = vi.fn()

		try {
			const { container } = render(
				<SyncProvider engine={boot.engine}>
					<div>
						<BoardCommentsPanel
							comments={[
								{
									id: '018f7c9e-0000-7000-8000-000000000010',
									workspaceId: boot.workspaceId,
									pageId: '018f7c9e-0000-7000-8000-000000000011',
									parentId: null,
									authorType: 'user',
									authorId: boot.currentUserId,
									anchorFrom: null,
									anchorTo: null,
									anchorQuote: '',
									anchorBlockId: null,
									anchorOrphaned: true,
									anchorKind: 'board',
									boardElementId: 'deleted-el',
									boardX: 120,
									boardY: 200,
									body: null,
									bodyText: 'Check this sticky note',
									resolvedAt: null,
									resolvedBy: null,
									createdAt: new Date().toISOString(),
									updatedAt: new Date().toISOString(),
									deletedAt: null,
									version: 1
								}
							]}
							activeCommentId={null}
							canComment={true}
							currentUserId={boot.currentUserId}
							onFocusComment={vi.fn()}
							onReply={vi.fn(async () => {})}
							onResolveToggle={vi.fn(async () => {})}
							onDelete={vi.fn(async () => {})}
							onClose={vi.fn()}
						/>
						<BoardTemplatesDialog
							open={true}
							onOpenChange={vi.fn()}
							isReadOnly={false}
							isCurrentTemplate={false}
							onInsertBuiltin={onInsertBuiltin}
							onInsertWorkspace={vi.fn(async () => {})}
							onSaveAsTemplate={vi.fn(async () => {})}
						/>
						<BoardExportDialog
							open={false}
							onOpenChange={vi.fn()}
							elements={elements}
							selectedIds={[elements[0]!.id]}
							dark={false}
							onExport={vi.fn()}
						/>
					</div>
				</SyncProvider>
			)

			await expectNoViolations(container)
			expect(screen.getByText('Target element deleted')).toBeInTheDocument()
			const insertButtons = screen.getAllByRole('button', { name: 'Insert on board' })
			expect(insertButtons.length).toBe(10)
			fireEvent.click(insertButtons[0]!)
			expect(onInsertBuiltin).toHaveBeenCalledWith('flowchart')
		} finally {
			ydoc.destroy()
			boot.engine.dispose()
		}
	})
})
