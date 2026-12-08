import { activateI18n } from '@huriro/i18n'
import { SyncProvider } from '@huriro/sync-client'
import { applyBoardTemplate, createEmptyBoardYDoc, listBoardElements } from '@huriro/whiteboard'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type BootstrappedWorkspace, createPreviewWorkspace } from '@/lib/sync-bootstrap'
import { WorkspaceProvider } from '@/lib/workspace'
import { BoardAiPanel } from './ai/board-ai-panel'
import { BoardGhostBar } from './ai/board-ghost-bar'
import { BoardCommentsPanel } from './panels/board-comments-panel'
import { BoardExportDialog } from './panels/board-export-dialog'
import { BoardImportDialog } from './panels/board-import-dialog'
import { BoardInspector } from './panels/board-inspector'
import { BoardMinimap } from './panels/board-minimap'
import { BoardOutlinePanel } from './panels/board-outline-panel'
import { BoardTemplatesDialog } from './panels/board-templates-dialog'
import { BoardToolbar } from './panels/board-toolbar'
import { WhiteboardPublicViewer } from './public-viewer'

activateI18n('en')

function WhiteboardPanelsShowcase({
	panel
}: {
	readonly panel:
		| 'toolbar-inspector-outline'
		| 'comments'
		| 'templates'
		| 'export'
		| 'ai-and-ghost'
		| 'import'
		| 'public-viewer'
}) {
	const [boot, setBoot] = useState<BootstrappedWorkspace | null>(null)
	const [ydoc] = useState(() => {
		const doc = createEmptyBoardYDoc()
		applyBoardTemplate(doc, 'flowchart')
		return doc
	})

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

	useEffect(() => () => ydoc.destroy(), [ydoc])

	if (!boot) return null
	const elements = listBoardElements(ydoc)
	const selected = elements.slice(1, 2)

	return (
		<TooltipProvider>
			<WorkspaceProvider boot={boot}>
				<SyncProvider engine={boot.engine}>
					<div className="relative h-144 w-full overflow-hidden rounded-xl border border-border bg-background text-foreground">
						<BoardToolbar
							title="Q1 Architecture"
							connStatus="connected"
							isReadOnly={false}
							canComment={true}
							canUndo={true}
							canRedo={false}
							commentCount={1}
							peers={[
								{
									clientId: 2,
									state: {
										user: { id: 'u2', name: 'Ana', color: '#2563eb' },
										cursor: { x: 240, y: 180 },
										selection: [],
										viewport: { x: 0, y: 0, zoom: 1 },
										tool: 'select'
									}
								}
							]}
							onUndo={() => {}}
							onRedo={() => {}}
							onUploadImage={() => {}}
							onTriggerReaction={() => {}}
						/>

						{panel === 'toolbar-inspector-outline' ? (
							<>
								<BoardOutlinePanel
									ydoc={ydoc}
									elements={elements}
									selectedIds={selected.map((e) => e.id)}
									onSelectAndFocus={() => {}}
									onClose={() => {}}
								/>
								<BoardInspector ydoc={ydoc} selectedElements={selected} isReadOnly={false} />
								<BoardMinimap
									elements={elements}
									camera={{ x: 0, y: 0, zoom: 1 }}
									viewportSize={{ width: 1000, height: 640 }}
									onPanToWorld={() => {}}
									onZoomToFit={() => {}}
								/>
							</>
						) : null}

						{panel === 'comments' ? (
							<BoardCommentsPanel
								comments={[
									{
										id: '018f7c9e-0000-7000-8000-000000000001',
										workspaceId: boot.workspaceId,
										pageId: '018f7c9e-0000-7000-8000-000000000002',
										parentId: null,
										authorType: 'user',
										authorId: boot.currentUserId,
										anchorFrom: null,
										anchorTo: null,
										anchorQuote: '',
										anchorBlockId: null,
										anchorOrphaned: false,
										anchorKind: 'board',
										boardElementId: selected[0]?.id ?? null,
										boardX: 180,
										boardY: 160,
										body: null,
										bodyText: 'Should this gateway handle rate limiting too?',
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
								onFocusComment={() => {}}
								onReply={async () => {}}
								onResolveToggle={async () => {}}
								onDelete={async () => {}}
								onClose={() => {}}
							/>
						) : null}

						{panel === 'templates' ? (
							<BoardTemplatesDialog
								open={true}
								onOpenChange={() => {}}
								isReadOnly={false}
								isCurrentTemplate={false}
								onInsertBuiltin={() => {}}
								onInsertWorkspace={async () => {}}
								onSaveAsTemplate={async () => {}}
							/>
						) : null}

						{panel === 'export' ? (
							<BoardExportDialog
								open={true}
								onOpenChange={() => {}}
								elements={elements}
								selectedIds={selected.map((e) => e.id)}
								dark={false}
								onExport={() => {}}
							/>
						) : null}

						{panel === 'ai-and-ghost' ? (
							<>
								<BoardAiPanel
									open={true}
									onClose={() => {}}
									ydoc={ydoc}
									pageId="018f7c9e-0000-7000-8000-000000000002"
									pageTitle="Q1 Architecture"
									api={boot.api}
									aiEnabled={true}
									selectedIds={selected.map((e) => e.id)}
									currentUserId={boot.currentUserId}
									viewportCenter={{ x: 400, y: 300 }}
									onStopUndoCapture={() => {}}
								/>
								<BoardGhostBar
									proposals={[
										{
											id: 'ghost-1',
											kind: 'generate_diagram',
											summary: 'Auth login flow diagram',
											createdBy: boot.currentUserId,
											createdAt: Date.now(),
											ops: []
										}
									]}
									isReadOnly={false}
									onAccept={() => {}}
									onDiscard={() => {}}
								/>
							</>
						) : null}

						{panel === 'import' ? (
							<BoardImportDialog
								open={true}
								onOpenChange={() => {}}
								ydoc={ydoc}
								api={boot.api}
								importEnabled={true}
								currentUserId={boot.currentUserId}
								viewportCenter={{ x: 400, y: 300 }}
								onStopUndoCapture={() => {}}
							/>
						) : null}

						{panel === 'public-viewer' ? (
							<WhiteboardPublicViewer
								title="Published System Architecture"
								boardSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 180"><rect x="20" y="20" width="140" height="70" rx="12" fill="#dbeafe" stroke="#2563eb"/><text x="90" y="60" text-anchor="middle" font-size="14" fill="#1e293b">API Gateway</text></svg>'
							/>
						) : null}
					</div>
				</SyncProvider>
			</WorkspaceProvider>
		</TooltipProvider>
	)
}

const meta: Meta<typeof WhiteboardPanelsShowcase> = {
	title: 'Features/Whiteboard/W2Panels',
	component: WhiteboardPanelsShowcase
}

export default meta
type Story = StoryObj<typeof WhiteboardPanelsShowcase>

export const ToolbarInspectorOutline: Story = {
	args: { panel: 'toolbar-inspector-outline' }
}

export const CommentsDrawer: Story = {
	args: { panel: 'comments' }
}

export const TemplatesModal: Story = {
	args: { panel: 'templates' }
}

export const ExportModal: Story = {
	args: { panel: 'export' }
}

export const AiPanelAndGhostBar: Story = {
	args: { panel: 'ai-and-ghost' }
}

export const ImportModal: Story = {
	args: { panel: 'import' }
}

export const PublicSnapshotViewer: Story = {
	args: { panel: 'public-viewer' }
}
