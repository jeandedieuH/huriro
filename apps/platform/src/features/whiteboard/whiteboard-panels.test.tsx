import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import {
	applyBoardTemplate,
	createElement,
	createEmptyBoardYDoc,
	listBoardElements,
	readBoardSummon,
	startBoardTimer
} from '@huriro/whiteboard'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { expectNoViolations } from '@/lib/test-setup'
import { BoardAiPanel } from './ai/board-ai-panel'
import { BoardGhostBar } from './ai/board-ghost-bar'
import { BoardCommentsPanel } from './panels/board-comments-panel'
import { BoardContextMenu } from './panels/board-context-menu'
import { BoardExportDialog } from './panels/board-export-dialog'
import { BoardFacilitationPanel } from './panels/board-facilitation-panel'
import { BoardImportDialog } from './panels/board-import-dialog'
import { BoardInspector } from './panels/board-inspector'
import { BoardMinimap } from './panels/board-minimap'
import { BoardOutlinePanel } from './panels/board-outline-panel'
import { BoardSelectionBar } from './panels/board-selection-bar'
import { BoardTemplatesDialog } from './panels/board-templates-dialog'
import { BoardToolbar } from './panels/board-toolbar'
import { BoardVotingPanel } from './panels/board-voting-panel'
import { WhiteboardPublicViewer } from './public-viewer'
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

	it('lists child pages from the board toolbar subpages popover', async () => {
		const onSelectPage = vi.fn()
		const onAddSubpage = vi.fn()
		const onAddWhiteboard = vi.fn()
		const subpages = [
			{
				id: 'child-board',
				title: 'Child Board',
				slug: 'child-board',
				pageKind: 'whiteboard',
				icon: null
			}
		] as never
		render(
			<TooltipProvider>
				<div className="relative h-96 w-full">
					<BoardToolbar
						title="Sprint Board"
						connStatus="connected"
						isReadOnly={false}
						canComment={true}
						canUndo={true}
						canRedo={false}
						commentCount={0}
						peers={[]}
						onUndo={vi.fn()}
						onRedo={vi.fn()}
						onUploadImage={vi.fn()}
						onTriggerReaction={vi.fn()}
						subpages={subpages}
						onSelectPage={onSelectPage}
						canAddSubpage
						whiteboardsEnabled
						onAddSubpage={onAddSubpage}
						onAddWhiteboard={onAddWhiteboard}
					/>
				</div>
			</TooltipProvider>
		)

		fireEvent.click(screen.getByRole('button', { name: 'Subpages' }))
		fireEvent.click(await screen.findByRole('button', { name: /Child Board/ }))
		expect(onSelectPage).toHaveBeenCalledWith('child-board')

		fireEvent.click(screen.getByRole('button', { name: 'Subpages' }))
		fireEvent.click(await screen.findByRole('button', { name: 'New whiteboard' }))
		expect(onAddWhiteboard).toHaveBeenCalledTimes(1)
	})

	it('renders selection bar, context menu, shape picker, and inspector controls with zero axe violations', async () => {
		const ydoc = createEmptyBoardYDoc()
		applyBoardTemplate(ydoc, 'flowchart')
		const elements = listBoardElements(ydoc)
		const byId = new Map(elements.map((e) => [e.id, e]))
		const selected = elements.filter((e) => e.type === 'shape').slice(0, 2)
		const onSelectIds = vi.fn()
		const onDeleteSelected = vi.fn()

		const { container } = render(
			<TooltipProvider>
				<div className="relative h-96 w-full">
					<BoardToolbar
						title="Design Board"
						connStatus="connected"
						isReadOnly={false}
						canComment={true}
						canUndo={true}
						canRedo={true}
						commentCount={0}
						peers={[]}
						background="dots"
						onBackgroundChange={vi.fn()}
						onZoomToFit={vi.fn()}
						onZoomToSelection={vi.fn()}
						hasSelection={true}
						showVotingButton={true}
						votingStatus="open"
						onUndo={vi.fn()}
						onRedo={vi.fn()}
						onUploadImage={vi.fn()}
						onTriggerReaction={vi.fn()}
					/>
					<BoardSelectionBar
						ydoc={ydoc}
						selectedElements={selected}
						elementsById={byId}
						isReadOnly={false}
						currentUserId="u1"
						onSelectIds={onSelectIds}
						onDeleteSelected={onDeleteSelected}
						onStopUndoCapture={vi.fn()}
					/>
					<BoardInspector ydoc={ydoc} selectedElements={selected} isReadOnly={false} />
					<BoardContextMenu
						state={{ x: 40, y: 40, worldX: 40, worldY: 40 }}
						ydoc={ydoc}
						elements={elements}
						elementsById={byId}
						selectedElements={selected}
						isReadOnly={false}
						currentUserId="u1"
						snapEnabled={true}
						background="dots"
						onClose={vi.fn()}
						onSelectIds={onSelectIds}
						onEditElement={vi.fn()}
						onCopy={vi.fn()}
						onCut={vi.fn()}
						onZoomToFit={vi.fn()}
						onResetZoom={vi.fn()}
						onToggleSnap={vi.fn()}
						onStopUndoCapture={vi.fn()}
					/>
				</div>
			</TooltipProvider>
		)

		await expectNoViolations(container)

		const shapePickerBtn = screen.getByRole('button', { name: 'Choose shape' })
		fireEvent.click(shapePickerBtn)
		const diamondOpt = screen.getByRole('button', { name: 'Diamond' })
		fireEvent.click(diamondOpt)
		expect(useBoardStore.getState().shapeKind).toBe('diamond')
		expect(useBoardStore.getState().tool).toBe('shape')

		const dupBtn = screen.getByRole('button', { name: 'Duplicate (⌘D)' })
		fireEvent.click(dupBtn)
		expect(onSelectIds).toHaveBeenCalledTimes(1)
		expect(listBoardElements(ydoc).length).toBeGreaterThan(elements.length)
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
			expect(insertButtons.length).toBe(35)
			fireEvent.click(insertButtons[0]!)
			expect(onInsertBuiltin).toHaveBeenCalledWith('flowchart', true)
		} finally {
			ydoc.destroy()
			boot.engine.dispose()
		}
	})

	it('renders W5 AI panel, ghost proposal bar, import dialog, and public viewer with zero axe violations', async () => {
		const boot = await createPreviewWorkspace()
		const ydoc = createEmptyBoardYDoc()
		applyBoardTemplate(ydoc, 'flowchart')
		const onAccept = vi.fn()
		const onDiscard = vi.fn()

		try {
			const { container } = render(
				<SyncProvider engine={boot.engine}>
					<div className="relative h-96 w-full">
						<BoardAiPanel
							open={true}
							onClose={vi.fn()}
							ydoc={ydoc}
							pageId="018f7c9e-0000-7000-8000-000000000020"
							pageTitle="Architecture"
							api={boot.api}
							aiEnabled={true}
							selectedIds={[]}
							currentUserId={boot.currentUserId}
							viewportCenter={{ x: 200, y: 200 }}
							onStopUndoCapture={vi.fn()}
						/>
						<BoardGhostBar
							proposals={[
								{
									id: 'ghost-1',
									kind: 'generate_diagram',
									summary: 'Auth login sequence',
									createdBy: boot.currentUserId,
									createdAt: Date.now(),
									ops: []
								}
							]}
							isReadOnly={false}
							onAccept={onAccept}
							onDiscard={onDiscard}
						/>
						<BoardImportDialog
							open={false}
							onOpenChange={vi.fn()}
							ydoc={ydoc}
							api={boot.api}
							importEnabled={true}
							currentUserId={boot.currentUserId}
							viewportCenter={{ x: 200, y: 200 }}
							onStopUndoCapture={vi.fn()}
						/>
						<WhiteboardPublicViewer
							title="Public Architecture Snapshot"
							boardSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="100" height="60" x="10" y="10" /></svg>'
						/>
					</div>
				</SyncProvider>
			)

			await expectNoViolations(container)
			expect(screen.getByText('Auth login sequence')).toBeInTheDocument()
			fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
			expect(onAccept).toHaveBeenCalledWith('ghost-1')
			fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
			expect(onDiscard).toHaveBeenCalledWith('ghost-1')
			expect(screen.getByRole('region', { name: 'Public Architecture Snapshot' })).toBeInTheDocument()
		} finally {
			ydoc.destroy()
			boot.engine.dispose()
		}
	})

	it('renders toolbar realtime status states, +N collaborator popover with Editing badge, and minimap peer viewports', async () => {
		const ydoc = createEmptyBoardYDoc()
		const peers = Array.from({ length: 6 }, (_, i) => ({
			clientId: i + 1,
			state: {
				user: { id: `u-${i}`, name: `Peer ${i}`, color: '#2563eb' },
				cursor: { x: 100 + i * 20, y: 120 },
				selection: [],
				viewport: i === 0 ? { x: -40, y: -20, zoom: 1, width: 640, height: 480 } : { x: 0, y: 0, zoom: 1 },
				tool: 'select',
				...(i === 5 ? { editingElementId: 'el-1' } : {})
			}
		}))

		const baseProps = {
			title: 'Realtime Board',
			isReadOnly: false,
			canComment: true,
			canUndo: false,
			canRedo: false,
			commentCount: 0,
			peers,
			onUndo: vi.fn(),
			onRedo: vi.fn(),
			onUploadImage: vi.fn(),
			onTriggerReaction: vi.fn()
		}

		const { rerender, container } = render(
			<TooltipProvider>
				<div className="relative h-96 w-full">
					<BoardToolbar {...baseProps} connStatus="connected" unsyncedChanges={2} />
					<BoardMinimap
						elements={[]}
						camera={{ x: 0, y: 0, zoom: 1 }}
						viewportSize={{ width: 1280, height: 800 }}
						peers={peers}
						onPanToWorld={vi.fn()}
						onZoomToFit={vi.fn()}
					/>
				</div>
			</TooltipProvider>
		)

		expect(screen.getByText('Saving…')).toBeInTheDocument()
		// Peer 0 renders a viewport rect; other peers without dimensions render cursor dots
		expect(container.querySelectorAll('circle').length).toBeGreaterThanOrEqual(1)

		fireEvent.click(screen.getByRole('button', { name: '+1 more collaborators' }))
		expect(await screen.findByText('Peer 5')).toBeInTheDocument()
		expect(screen.getByText('Editing')).toBeInTheDocument()

		rerender(
			<TooltipProvider>
				<BoardToolbar {...baseProps} connStatus="offline" isSynced={false} unsyncedChanges={1} />
			</TooltipProvider>
		)
		expect(screen.getByText('Offline (unsaved)')).toBeInTheDocument()

		rerender(
			<TooltipProvider>
				<BoardToolbar {...baseProps} connStatus="offline" accessRevoked />
			</TooltipProvider>
		)
		expect(screen.getByText('Access revoked')).toBeInTheDocument()
		ydoc.destroy()
	})

	it('writes viewport dimensions on facilitator summon and triggers timer chime on expiry', async () => {
		const ydoc = createEmptyBoardYDoc()
		const vibrate = vi.fn()
		const origVibrate = navigator.vibrate
		Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })

		try {
			startBoardTimer(ydoc, { durationMs: 50, by: 'u1', now: Date.now() - 100 })
			render(
				<BoardFacilitationPanel
					ydoc={ydoc}
					revision={1}
					camera={{ x: 50, y: 80, zoom: 1.25 }}
					viewportSize={{ width: 1440, height: 900 }}
					currentUserId="u1"
					isReadOnly={false}
				/>
			)
			fireEvent.click(screen.getByRole('button', { name: 'Bring everyone' }))
			const summon = readBoardSummon(ydoc)
			expect(summon?.viewport).toEqual({ x: 50, y: 80, zoom: 1.25, width: 1440, height: 900 })
			await waitFor(() => expect(vibrate).toHaveBeenCalled())
		} finally {
			Object.defineProperty(navigator, 'vibrate', { value: origVibrate, configurable: true })
			ydoc.destroy()
		}
	})

	it('fetches voting status on mount, refreshes on voteSignalSeq, and skips locked stickies when sorting', async () => {
		const boot = await createPreviewWorkspace()
		const ydoc = createEmptyBoardYDoc()
		const unlockedA = createElement(ydoc, { id: 's-a', type: 'sticky', x: 0, y: 0, w: 120, h: 120 })
		const unlockedB = createElement(ydoc, { id: 's-b', type: 'sticky', x: 160, y: 0, w: 120, h: 120 })
		const lockedId = createElement(ydoc, {
			id: 's-lock',
			type: 'sticky',
			x: 500,
			y: 500,
			w: 120,
			h: 120,
			locked: true
		})
		const elements = listBoardElements(ydoc)
		const onStatusChange = vi.fn()
		const onStopUndoCapture = vi.fn()
		const listBoardVoteSessions = vi.fn(async () => [
			{
				id: '018f7c9e-0000-7000-8000-000000000088',
				pageId: '018f7c9e-0000-7000-8000-000000000099',
				title: 'Prioritize',
				votesPerUser: 3,
				anonymous: true,
				status: 'revealed' as const,
				frameElementId: null,
				createdBy: boot.currentUserId,
				createdAt: new Date().toISOString(),
				revealedAt: new Date().toISOString(),
				closedAt: null,
				myVotes: [],
				results: [
					{ elementId: unlockedA, voteCount: 1, voterIds: null },
					{ elementId: unlockedB, voteCount: 5, voterIds: null },
					{ elementId: lockedId, voteCount: 9, voterIds: null }
				],
				totalVotes: 15,
				voterCount: 3
			}
		])
		boot.api.listBoardVoteSessions = listBoardVoteSessions

		try {
			const { rerender } = render(
				<BoardVotingPanel
					ydoc={ydoc}
					pageId="018f7c9e-0000-7000-8000-000000000099"
					api={boot.api}
					elements={elements}
					canWrite
					canComment
					origin="huriro:board-local"
					open={false}
					voteSignalSeq={0}
					connStatus="connected"
					onStopUndoCapture={onStopUndoCapture}
					onStatusChange={onStatusChange}
				/>
			)
			await waitFor(() => expect(listBoardVoteSessions).toHaveBeenCalledTimes(1))
			await waitFor(() => expect(onStatusChange).toHaveBeenCalledWith('revealed'))

			rerender(
				<BoardVotingPanel
					ydoc={ydoc}
					pageId="018f7c9e-0000-7000-8000-000000000099"
					api={boot.api}
					elements={elements}
					canWrite
					canComment
					origin="huriro:board-local"
					open={true}
					voteSignalSeq={1}
					connStatus="connected"
					onStopUndoCapture={onStopUndoCapture}
					onStatusChange={onStatusChange}
				/>
			)
			await waitFor(() => expect(listBoardVoteSessions.mock.calls.length).toBeGreaterThanOrEqual(2))
			fireEvent.click(await screen.findByRole('button', { name: 'Sort stickies by votes' }))

			const after = new Map(listBoardElements(ydoc).map((el) => [el.id, el]))
			expect(after.get(lockedId)?.x).toBe(500)
			expect(after.get(lockedId)?.y).toBe(500)
			expect(after.get(unlockedB)?.x).toBe(0)
			expect(onStopUndoCapture).toHaveBeenCalledTimes(1)
		} finally {
			ydoc.destroy()
			boot.engine.dispose()
		}
	})
})
