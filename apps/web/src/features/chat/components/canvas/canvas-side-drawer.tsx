import type { DocCommentDto, DocHeadingDto, DocPageDetailDto, DocVersionDto } from '@huriro/contracts'
import type { EncodedAnchor } from '@huriro/editor'
import { t } from '@huriro/i18n'
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CommentThreadPanel } from '@/features/docs/components/comment-thread-panel'
import { TocRail } from '@/features/docs/components/toc-rail'
import { VersionTimelinePanel } from '@/features/docs/components/version-timeline-panel'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useUiStore } from '@/stores/ui-store'
import type { CanvasDrawerTab } from './canvas-header-bar'

export interface CanvasSideDrawerProps {
	readonly activePanel: CanvasDrawerTab
	readonly detail: DocPageDetailDto
	readonly headings: readonly DocHeadingDto[]
	readonly membersById: ReadonlyMap<string, WorkspaceMemberSummary>
	readonly currentUserId: string
	readonly api: TaskApiBridge
	readonly draftAnchor: EncodedAnchor | null
	readonly draftQuote: string | null
	readonly onClearDraftAnchor: () => void
	readonly onSelectPanel: (panel: CanvasDrawerTab) => void
	readonly onCommentsChange: (comments: DocCommentDto[]) => void
	readonly onDetailRestored: (detail: DocPageDetailDto) => void
	readonly onClose: () => void
}

/** Right-hand drawer inside Channel Canvas reusing shared Outline, Comments, and Versions panels. */
export function CanvasSideDrawer({
	activePanel,
	detail,
	headings,
	membersById,
	currentUserId,
	api,
	draftAnchor,
	draftQuote,
	onClearDraftAnchor,
	onSelectPanel,
	onCommentsChange,
	onDetailRestored,
	onClose
}: CanvasSideDrawerProps) {
	const pushToast = useUiStore((s) => s.pushToast)
	const [versions, setVersions] = useState<DocVersionDto[]>([])

	useEffect(() => {
		if (activePanel !== 'versions') return
		let cancelled = false
		void api
			.listDocVersions(detail.page.id)
			.then((rows) => {
				if (!cancelled) setVersions(rows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [activePanel, api, detail.page.id])

	function handleJumpToBlock(blockId: string) {
		const el = document.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`)
		if (el instanceof HTMLElement) {
			el.scrollIntoView({ behavior: 'smooth', block: 'center' })
			el.classList.add('huriro-block-flash')
			window.setTimeout(() => el.classList.remove('huriro-block-flash'), 1600)
		}
	}

	return (
		<aside
			aria-label={t(`chat.canvas.${activePanel === 'toc' ? 'outline' : activePanel}`)}
			className="flex h-full w-76 shrink-0 flex-col border-s border-border bg-card/60"
		>
			<Tabs
				value={activePanel}
				onValueChange={(value) => onSelectPanel(value as CanvasDrawerTab)}
				className="flex min-h-0 flex-1 flex-col"
			>
				<div className="flex items-center gap-1 border-b border-border px-2.5 py-2">
					<TabsList className="grid h-8 flex-1 grid-cols-3">
						<TabsTrigger value="toc" className="px-1.5 text-xs">
							{t('docs.panel.toc')}
						</TabsTrigger>
						<TabsTrigger value="comments" className="px-1.5 text-xs">
							{t('docs.panel.comments')}
						</TabsTrigger>
						<TabsTrigger value="versions" className="px-1.5 text-xs">
							{t('docs.panel.versions')}
						</TabsTrigger>
					</TabsList>
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={t('docs.panel.close')}
						onClick={onClose}
						className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
					>
						<X className="size-3.5" aria-hidden />
					</Button>
				</div>

				<TabsContent value="toc" className="mt-0 min-h-0 flex-1 overflow-y-auto">
					<TocRail headings={headings} onJumpToBlock={handleJumpToBlock} />
				</TabsContent>

				<TabsContent value="comments" className="mt-0 min-h-0 flex-1 overflow-y-auto">
					<CommentThreadPanel
						comments={detail.comments}
						membersById={membersById}
						currentUserId={currentUserId}
						activeDraftQuote={draftQuote}
						onCreateComment={async (bodyText, parentId) => {
							const created = await api.createDocComment(detail.page.id, {
								bodyText,
								parentId: parentId ?? null,
								...(parentId
									? {}
									: draftAnchor
										? {
												anchorFrom: draftAnchor.anchorFrom,
												anchorTo: draftAnchor.anchorTo,
												anchorQuote: draftAnchor.anchorQuote,
												anchorBlockId: draftAnchor.anchorBlockId
											}
										: {})
							})
							onCommentsChange([...detail.comments, created])
							if (!parentId) onClearDraftAnchor()
						}}
						onResolveComment={async (commentId, resolved) => {
							const updated = await api.resolveDocComment(detail.page.id, commentId, resolved)
							onCommentsChange(detail.comments.map((c) => (c.id === updated.id ? updated : c)))
						}}
						onDeleteComment={async (commentId) => {
							await api.deleteDocComment(detail.page.id, commentId)
							onCommentsChange(detail.comments.filter((c) => c.id !== commentId))
						}}
					/>
				</TabsContent>

				<TabsContent value="versions" className="mt-0 min-h-0 flex-1 overflow-y-auto">
					<VersionTimelinePanel
						versions={versions}
						canWrite={detail.canWrite && !(detail.page.isLocked ?? false)}
						onLoadDiff={(versionId) => api.getDocVersionDetail(detail.page.id, versionId)}
						onSaveSnapshot={async (label) => {
							const version = await api.createDocVersion(detail.page.id, label)
							setVersions((prev) => [version, ...prev])
						}}
						onRestore={async (versionId) => {
							const res = await api.restoreDocVersion(detail.page.id, versionId)
							onDetailRestored(res.detail)
							setVersions((prev) => [res.checkpointVersion, ...prev])
							pushToast({ tone: 'success', title: t('docs.versions.restored-toast') })
						}}
					/>
				</TabsContent>
			</Tabs>
		</aside>
	)
}
