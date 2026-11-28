import type { ChatChannelDto, DocHeadingDto, DocPageDetailDto } from '@huriro/contracts'
import { type EncodedAnchor, extractDocumentContent } from '@huriro/editor'
import { t } from '@huriro/i18n'
import { Lock, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { EditorShell } from '@/features/docs/components/editor-shell'
import { navigateToDoc } from '@/lib/navigation'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useWorkspace } from '@/lib/workspace'
import type { DocSidePanel } from '@/stores/ui-store'
import { useUiStore } from '@/stores/ui-store'
import { type ChatCanvasViewMode, useChatStore } from '../../store/chat-store'
import { CanvasEmptyState } from './canvas-empty-state'
import { type CanvasDrawerTab, CanvasHeaderBar } from './canvas-header-bar'
import { CanvasSideDrawer } from './canvas-side-drawer'

export interface ChannelCanvasPanelProps {
	readonly channel: ChatChannelDto
	readonly channelLabel: string
	readonly layout: 'split' | 'full'
	readonly membersById: ReadonlyMap<string, WorkspaceMemberSummary>
	readonly onSetLayout: (mode: ChatCanvasViewMode) => void
}

/** Lazy-loaded in-chat Canvas pane embedding EditorShell + Canvas header + drawer. */
export function ChannelCanvasPanel({
	channel,
	channelLabel,
	layout,
	membersById,
	onSetLayout
}: ChannelCanvasPanelProps) {
	const { api, isPreview, currentUserId, userDisplayName } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)

	const entry = useChatStore((s) => s.canvasByChannel[channel.id])
	const loadingCanvas = useChatStore((s) => s.loadingCanvas)
	const canvasError = useChatStore((s) => s.canvasError)
	const loadChannelCanvas = useChatStore((s) => s.loadChannelCanvas)
	const createChannelCanvas = useChatStore((s) => s.createChannelCanvas)
	const updateChannelCanvasMeta = useChatStore((s) => s.updateChannelCanvasMeta)
	const setChannelCanvasDetail = useChatStore((s) => s.setChannelCanvasDetail)

	const [activeDrawer, setActiveDrawer] = useState<CanvasDrawerTab | null>(null)
	const [headings, setHeadings] = useState<DocHeadingDto[]>([])
	const [connStatus, setConnStatus] = useState<string>(isPreview ? 'offline' : 'connecting')
	const [busyTemplateId, setBusyTemplateId] = useState<string | null>(null)
	const [metaBusy, setMetaBusy] = useState(false)
	const [draftAnchor, setDraftAnchor] = useState<EncodedAnchor | null>(null)
	const [draftQuote, setDraftQuote] = useState<string | null>(null)

	useEffect(() => {
		setDraftAnchor(null)
		setDraftQuote(null)
		if (!entry && !loadingCanvas && !canvasError) {
			void loadChannelCanvas(api, channel.id)
		}
	}, [api, canvasError, channel.id, entry, loadChannelCanvas, loadingCanvas])

	const detail: DocPageDetailDto | null = entry?.status === 'ready' ? entry.detail : null

	useEffect(() => {
		if (detail) {
			setHeadings([...detail.headings])
		} else {
			setHeadings([])
		}
	}, [detail])

	useEffect(() => {
		if (entry?.status === 'ready' && !entry.detail) {
			void api
				.getDocDetail(entry.canvas.pageId)
				.then((loaded) => setChannelCanvasDetail(channel.id, loaded))
				.catch(() => {})
		}
	}, [api, channel.id, entry, setChannelCanvasDetail])

	const handleLocalYDocUpdate = useCallback(
		(ydoc: Y.Doc) => {
			if (!isPreview || !api.savePreviewDocState || !detail) return
			const state = Y.encodeStateAsUpdate(ydoc)
			const extracted = extractDocumentContent(ydoc)
			api.savePreviewDocState(detail.page.id, state, extracted.plainText, extracted.headings)
		},
		[api, detail, isPreview]
	)

	function handleToggleDrawer(panel: CanvasDrawerTab) {
		setActiveDrawer((prev) => (prev === panel ? null : panel))
	}

	function handleEditorPanelToggle(panel: Exclude<DocSidePanel, null>) {
		if (panel === 'toc' || panel === 'comments' || panel === 'versions') {
			handleToggleDrawer(panel)
		}
	}

	async function handleSelectTemplate(templateId: string) {
		if (busyTemplateId) return
		setBusyTemplateId(templateId)
		try {
			await createChannelCanvas(api, channel.id, { templateId })
		} catch (err) {
			pushToast({
				title: t('chat.canvas.error-load'),
				description: err instanceof Error ? err.message : undefined,
				tone: 'danger'
			})
		} finally {
			setBusyTemplateId(null)
		}
	}

	async function handleExportMarkdown() {
		if (!detail) return
		try {
			const exported = await api.exportDocMarkdown(detail.page.id)
			if (typeof URL.createObjectURL === 'function') {
				const blob = new Blob([exported.markdown], { type: 'text/markdown;charset=utf-8' })
				const url = URL.createObjectURL(blob)
				const a = document.createElement('a')
				a.href = url
				a.download = `${exported.slug}.md`
				a.click()
				URL.revokeObjectURL(url)
			}
			pushToast({ title: t('chat.canvas.export-md'), tone: 'success' })
		} catch (err) {
			pushToast({
				title: t('chat.canvas.export-md'),
				description: err instanceof Error ? err.message : undefined,
				tone: 'danger'
			})
		}
	}

	if (canvasError && !entry) {
		return (
			<section
				aria-label={t('chat.canvas.view-canvas')}
				className="flex h-full min-h-0 flex-col bg-background p-4"
			>
				<div className="flex justify-end">
					<Button
						size="icon"
						tone="ghost"
						type="button"
						aria-label={t('chat.canvas.close')}
						onClick={() => onSetLayout('messages')}
					>
						<X className="size-4" aria-hidden />
					</Button>
				</div>
				<ErrorState
					className="m-auto max-w-md"
					title={t('chat.canvas.error-load')}
					message={canvasError}
					action={
						<Button
							size="sm"
							tone="outline"
							type="button"
							onClick={() => void loadChannelCanvas(api, channel.id)}
						>
							{t('error.retry')}
						</Button>
					}
				/>
			</section>
		)
	}

	if ((loadingCanvas && !entry) || (entry?.status === 'ready' && !detail)) {
		return (
			<section
				aria-label={t('chat.canvas.view-canvas')}
				className="flex h-full min-h-0 flex-col space-y-4 bg-background p-6"
			>
				<Skeleton className="h-9 w-full" />
				<Skeleton className="h-8 w-2/3" />
				<Skeleton className="h-48 w-full" />
			</section>
		)
	}

	if (!entry || entry.status === 'empty') {
		return (
			<section
				aria-label={t('chat.canvas.view-canvas')}
				className="flex h-full min-h-0 flex-col bg-background"
			>
				<div className="flex items-center justify-between border-b border-border bg-card/60 px-3 py-2">
					<span className="text-xs font-medium text-muted-foreground">{t('chat.canvas.view-canvas')}</span>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						aria-label={t('chat.canvas.close')}
						onClick={() => onSetLayout('messages')}
					>
						<X className="size-3.5" aria-hidden />
					</Button>
				</div>
				<CanvasEmptyState
					channelLabel={channelLabel}
					canCreate={entry?.canCreate ?? false}
					isArchived={Boolean(channel.archivedAt)}
					busyTemplateId={busyTemplateId}
					onSelectTemplate={(tplId) => void handleSelectTemplate(tplId)}
				/>
			</section>
		)
	}

	if (!detail) return null

	const openCommentCount = detail.comments.filter((c) => c.deletedAt === null && c.resolvedAt === null).length

	return (
		<section
			aria-label={detail.page.title || t('chat.canvas.view-canvas')}
			className="flex h-full min-h-0 flex-col bg-background"
		>
			<CanvasHeaderBar
				page={detail.page}
				canWrite={detail.canWrite}
				canVerify={detail.canVerify ?? false}
				connStatus={connStatus}
				layout={layout}
				activeDrawer={activeDrawer}
				openCommentCount={openCommentCount}
				metaBusy={metaBusy}
				onUpdateTitle={async (title) => {
					setMetaBusy(true)
					try {
						await updateChannelCanvasMeta(api, channel.id, detail.page.id, {
							title,
							version: detail.page.version
						})
					} finally {
						setMetaBusy(false)
					}
				}}
				onUpdateIcon={async (icon) => {
					setMetaBusy(true)
					try {
						await updateChannelCanvasMeta(api, channel.id, detail.page.id, {
							icon,
							version: detail.page.version
						})
					} finally {
						setMetaBusy(false)
					}
				}}
				onToggleLock={async () => {
					setMetaBusy(true)
					try {
						await updateChannelCanvasMeta(api, channel.id, detail.page.id, {
							isLocked: !(detail.page.isLocked ?? false),
							version: detail.page.version
						})
					} finally {
						setMetaBusy(false)
					}
				}}
				onToggleDrawer={handleToggleDrawer}
				onExportMarkdown={handleExportMarkdown}
				onOpenInDocs={() => navigateToDoc(detail.page.slug)}
				onToggleLayout={() => onSetLayout(layout === 'split' ? 'canvas' : 'split')}
				onClose={() => onSetLayout('messages')}
			/>

			{detail.page.isLocked ? (
				<div
					role="status"
					className="flex items-center gap-2 border-b border-(--warning)/30 bg-(--warning)/10 px-3 py-1.5 text-xs text-warning"
				>
					<Lock className="size-3.5 shrink-0" aria-hidden />
					<span>{t('chat.canvas.locked-banner')}</span>
				</div>
			) : null}

			<div className="flex min-h-0 flex-1 overflow-hidden">
				<EditorShell
					key={detail.page.id}
					detail={detail}
					api={api}
					isPreview={isPreview}
					userDisplayName={userDisplayName}
					currentUserId={currentUserId}
					openCommentCount={openCommentCount}
					hideTopBar
					compact={layout === 'split'}
					hideBacklinks
					activePanelOverride={activeDrawer}
					onTogglePanelOverride={handleEditorPanelToggle}
					onConnStatusChange={setConnStatus}
					onLocalYDocUpdate={handleLocalYDocUpdate}
					onSelectSlug={(slug) => navigateToDoc(slug)}
					onUpdateTitle={async (title) => {
						await updateChannelCanvasMeta(api, channel.id, detail.page.id, {
							title,
							version: detail.page.version
						})
					}}
					onToggleFavorite={async () => {}}
					onExportMarkdown={handleExportMarkdown}
					onSplitPage={async () => {}}
					onStartAnchoredComment={(anchor, selectedText) => {
						setDraftAnchor(anchor)
						setDraftQuote(selectedText || null)
						setActiveDrawer('comments')
					}}
					onHeadingsChange={setHeadings}
				/>

				{activeDrawer ? (
					<CanvasSideDrawer
						activePanel={activeDrawer}
						detail={detail}
						headings={headings}
						membersById={membersById}
						currentUserId={currentUserId}
						api={api}
						draftAnchor={draftAnchor}
						draftQuote={draftQuote}
						onClearDraftAnchor={() => {
							setDraftAnchor(null)
							setDraftQuote(null)
						}}
						onSelectPanel={setActiveDrawer}
						onCommentsChange={(comments) => {
							setChannelCanvasDetail(channel.id, { ...detail, comments })
						}}
						onDetailRestored={(restored) => {
							setChannelCanvasDetail(channel.id, restored)
						}}
						onClose={() => setActiveDrawer(null)}
					/>
				) : null}
			</div>
		</section>
	)
}
