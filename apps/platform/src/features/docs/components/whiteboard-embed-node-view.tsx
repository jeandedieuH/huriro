import { WhiteboardEmbedExtension } from '@huriro/editor'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import { ExternalLink, Pencil, Plus, Presentation } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { navigateToDoc } from '@/lib/navigation'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { useUiStore } from '@/stores/ui-store'
import { nodeViewBlockAttrs } from './node-view-attrs'

interface WhiteboardEmbedOptions {
	readonly api?: TaskApiBridge | undefined
	readonly parentPageId?: string | undefined
}

function detectDarkTheme(): boolean {
	return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
}

/** App-level renderer for the framework-free whiteboard embed atom. Metadata
 * is resolved per viewer; the document stores only the target page/frame ids. */
function WhiteboardEmbedNodeView(props: NodeViewProps) {
	const { api, parentPageId } = props.extension.options as WhiteboardEmbedOptions
	const engine = useSyncEngine()
	const pushToast = useUiStore((s) => s.pushToast)
	const pages = useCollectionItems(engine.collections.docPages)
	const pageId = String(props.node.attrs['pageId'] ?? '')
	const frameId = String(props.node.attrs['frameId'] ?? '')
	const boards = useMemo(
		() =>
			pages.filter(
				(page) => page.pageKind === 'whiteboard' && page.archivedAt === null && !page.canvasChannelId
			),
		[pages]
	)
	const selected = boards.find((page) => page.id === pageId)
	const [title, setTitle] = useState(selected?.title ?? '')
	const [newTitle, setNewTitle] = useState('')
	const [previewSvg, setPreviewSvg] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const [editing, setEditing] = useState(!pageId)
	const [refreshSeq, setRefreshSeq] = useState(0)
	const [isDark, setIsDark] = useState(detectDarkTheme)

	useEffect(() => {
		if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
		const observer = new MutationObserver(() => {
			setIsDark(detectDarkTheme())
		})
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
		return () => observer.disconnect()
	}, [])

	useSyncInvalidation(
		(change) => Boolean(pageId) && change.entity === 'doc_page' && change.id === pageId,
		() => setRefreshSeq((seq) => seq + 1)
	)

	useEffect(() => {
		void refreshSeq
		setTitle(selected?.title ?? '')
		if (!pageId) {
			setPreviewSvg(null)
			return
		}
		let cancelled = false

		// Fetch full visibility-scoped SVG (with sticky notes, frame titles, banners,
		// dark-mode styling, and optional frameId scoping) rather than the stripped thumbnail.
		const svgPromise = api?.exportBoardSvg
			? api.exportBoardSvg(pageId, { dark: isDark, ...(frameId ? { frameId } : {}) })
			: null

		if (svgPromise) {
			void svgPromise
				.then((svg) => {
					if (!cancelled) setPreviewSvg(svg?.trim().startsWith('<svg') ? svg : null)
				})
				.catch(() => {
					if (!cancelled) setPreviewSvg(null)
				})
		}

		// Resolve title when the board is not yet in the local collection, and serve
		// as fallback SVG source when an api bridge does not expose exportBoardSvg.
		if (api?.peekEntity && (!selected?.title || !svgPromise)) {
			void api
				.peekEntity('doc_page', pageId)
				.then((peek) => {
					if (cancelled || !peek) return
					setTitle((current) => current || peek.title)
					if (!svgPromise) {
						const svg = peek.meta['boardPreviewSvg']
						setPreviewSvg(typeof svg === 'string' && svg ? svg : null)
					}
				})
				.catch(() => {
					if (!cancelled && !svgPromise) setPreviewSvg(null)
				})
		} else if (!svgPromise) {
			setPreviewSvg(null)
		}

		return () => {
			cancelled = true
		}
	}, [api, pageId, frameId, selected?.title, refreshSeq, isDark])

	async function createBoard() {
		if (!api?.createWhiteboard || !props.editor.isEditable || busy) return
		setBusy(true)
		try {
			const page = await api.createWhiteboard({
				title: newTitle.trim() || t('whiteboard.untitled'),
				...(parentPageId ? { parentId: parentPageId } : {})
			})
			props.updateAttributes({ pageId: page.id })
			setNewTitle('')
			setEditing(false)
		} catch (error) {
			pushToast({
				tone: 'danger',
				title: error instanceof Error ? error.message : t('docs.whiteboard-embed.create-error')
			})
		} finally {
			setBusy(false)
		}
	}

	const openBoard = () => {
		if (selected?.slug) navigateToDoc(selected.slug)
		else if (pageId) navigateToDoc(pageId)
	}

	return (
		<NodeViewWrapper
			{...nodeViewBlockAttrs(props.node)}
			contentEditable={false}
			className="my-3"
			data-whiteboard-embed="true"
		>
			{!pageId && !props.editor.isEditable ? (
				<div className="flex items-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground">
					<Presentation className="size-4 shrink-0" aria-hidden />
					<span>{t('docs.whiteboard-embed.empty-readonly')}</span>
				</div>
			) : pageId && !editing ? (
				<div className="group relative overflow-hidden rounded-xl border border-border bg-card shadow-(--shadow-1)">
					<button
						type="button"
						className="block w-full text-left"
						onClick={openBoard}
						aria-label={t('docs.whiteboard-embed.open')}
					>
						{previewSvg ? (
							<img
								src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg)}`}
								alt=""
								className="block aspect-16/9 w-full border-b border-border/70 bg-muted/25 object-contain"
							/>
						) : (
							<div className="flex aspect-16/9 w-full items-center justify-center border-b border-border/70 bg-muted/35">
								<Presentation className="size-8 text-muted-foreground" aria-hidden />
							</div>
						)}
						<span className="flex items-center gap-2 px-3 py-2">
							<span className="min-w-0 flex-1 truncate text-sm font-medium">
								{title || t('whiteboard.untitled')}
							</span>
							<ExternalLink className="size-4 shrink-0 text-muted-foreground" aria-hidden />
						</span>
					</button>
					{props.editor.isEditable ? (
						<Button
							type="button"
							size="icon"
							tone="secondary"
							aria-label={t('docs.whiteboard-embed.change')}
							className="absolute top-2 right-2 size-7 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
							onClick={() => setEditing(true)}
						>
							<Pencil className="size-3.5" aria-hidden />
						</Button>
					) : null}
				</div>
			) : (
				<div className="space-y-3 rounded-xl border border-dashed border-border bg-muted/20 p-3">
					<div className="flex items-center justify-between gap-2 text-sm font-medium">
						<span className="flex items-center gap-2">
							<Presentation className="size-4 text-muted-foreground" aria-hidden />
							{t('docs.whiteboard-embed.title')}
						</span>
						{pageId ? (
							<Button type="button" size="sm" tone="ghost" onClick={() => setEditing(false)}>
								{t('common.cancel')}
							</Button>
						) : null}
					</div>
					{boards.length > 0 ? (
						<Select
							value={pageId || undefined}
							onValueChange={(value) => {
								props.updateAttributes({ pageId: value })
								setEditing(false)
							}}
						>
							<SelectTrigger aria-label={t('docs.whiteboard-embed.select')}>
								<SelectValue placeholder={t('docs.whiteboard-embed.select')} />
							</SelectTrigger>
							<SelectContent>
								{boards.map((board) => (
									<SelectItem key={board.id} value={board.id}>
										{board.icon ? `${board.icon} ` : ''}
										{board.title}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					) : null}
					<form
						className="flex gap-2"
						onSubmit={(ev) => {
							ev.preventDefault()
							void createBoard()
						}}
					>
						<Input
							value={newTitle}
							onChange={(ev) => setNewTitle(ev.target.value)}
							placeholder={t('docs.whiteboard-embed.new-placeholder')}
							className="h-8"
						/>
						<Button type="submit" size="sm" disabled={busy || !api?.createWhiteboard}>
							<Plus className="size-3.5" aria-hidden />
							{t('docs.whiteboard-embed.create')}
						</Button>
					</form>
				</div>
			)}
		</NodeViewWrapper>
	)
}

export function createWhiteboardEmbedNodeViewExtension(api: TaskApiBridge, parentPageId?: string) {
	return WhiteboardEmbedExtension.extend<WhiteboardEmbedOptions>({
		addOptions() {
			return { ...this.parent?.(), api, parentPageId }
		},
		addNodeView() {
			return ReactNodeViewRenderer(WhiteboardEmbedNodeView)
		}
	})
}
