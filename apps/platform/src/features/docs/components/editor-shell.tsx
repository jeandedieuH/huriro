import type {
	DocHeadingDto,
	DocPageDetailDto,
	DocPageDto,
	SetDocVerificationBody,
	UpdateDocPageBody
} from '@huriro/contracts'
import {
	createHuriroExtensions,
	DOCUMENT_SIZE_WARN_BYTES,
	type EncodedAnchor,
	encodeProseMirrorAnchor,
	extractDocumentContent,
	getBuiltinDocTemplate
} from '@huriro/editor'
import { t } from '@huriro/i18n'
import type { Editor as TiptapEditor, Range as TiptapRange } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { AlertTriangle, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IndexeddbPersistence } from 'y-indexeddb'
import * as Y from 'yjs'
import { useSharedScopedAiAvailability } from '@/features/ai-assistant/scoped'
import { InlineTemplateStrip } from '@/features/templates/components/inline-template-strip'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { useHocuspocusProvider } from '@/lib/use-hocuspocus-provider'
import { cn } from '@/lib/utils'
import { type DocSidePanel, useUiStore } from '@/stores/ui-store'
import { DocsScopedAiControls, DocsScopedAiPanel } from './ai/docs-scoped-ai'
import { useDocsScopedAiStore } from './ai/docs-scoped-ai-store'
import { captureDocsScopedSelection } from './ai/docs-scoped-ai-utils'
import { BacklinksSection } from './backlinks-section'
import { BlockGutterMenu } from './block-gutter-menu'
import { createBookmarkNodeViewExtension } from './bookmark-node-view'
import { createButtonNodeViewExtension } from './button-node-view'
import { CalloutNodeViewExtension } from './callout-node-view'
import { ChildPagesSection } from './child-pages-section'
import { CodeBlockNodeViewExtension } from './code-block-node-view'
import { EditorTopBar } from './editor-top-bar'
import { createEmbedNodeViewExtension } from './embed-node-view'
import { FloatingToolbar } from './floating-toolbar'
import { LinkPreviewCard } from './link-preview-card'
import { createLinkedViewNodeViewExtension } from './linked-view-node-view'
import { MathBlockNodeViewExtension, MathInlineNodeViewExtension } from './math-node-view'
import { MermaidBlockNodeViewExtension } from './mermaid-node-view'
import { OutlineFloatingRail } from './outline-floating-rail'
import { PageHeaderControls } from './page-header-controls'
import { colorForUser } from './presence/presence-color'
import { useDocPresence } from './presence/use-doc-presence'
import { createSlashCommandExtension } from './slash-command-menu'
import { createSyncedBlockNodeViewExtension } from './synced-block-node-view'
import { TableToolbar } from './table-toolbar'
import { TocBlockNodeViewExtension } from './toc-node-view'
import { createWhiteboardEmbedNodeViewExtension } from './whiteboard-embed-node-view'

export interface EditorShellProps {
	readonly detail: DocPageDetailDto
	readonly api: TaskApiBridge
	readonly isPreview: boolean
	readonly userDisplayName: string
	readonly currentUserId?: string | undefined
	readonly pages?: readonly DocPageDto[] | undefined
	readonly openCommentCount?: number | undefined
	readonly openSuggestionCount?: number | undefined
	readonly hideTopBar?: boolean | undefined
	readonly compact?: boolean | undefined
	readonly hideBacklinks?: boolean | undefined
	readonly whiteboardsEnabled?: boolean | undefined
	readonly onAddChildPage?: (() => void) | undefined
	readonly onAddChildWhiteboard?: (() => void) | undefined
	readonly activePanelOverride?: DocSidePanel | undefined
	readonly onTogglePanelOverride?: ((panel: Exclude<DocSidePanel, null>) => void) | undefined
	readonly onConnStatusChange?: ((status: string) => void) | undefined
	readonly onWordCountChange?: ((count: number) => void) | undefined
	readonly onLocalYDocUpdate?: ((ydoc: Y.Doc) => void) | undefined
	readonly onSelectSlug?: ((slug: string) => void) | undefined
	readonly onUpdateTitle: (title: string) => Promise<void>
	readonly onToggleFavorite: (favorite: boolean) => Promise<void>
	readonly onExportMarkdown: () => Promise<void>
	readonly onExportHtml?: ((print: boolean) => Promise<void>) | undefined
	readonly onExportDocx?: (() => Promise<void>) | undefined
	readonly onExportZip?: (() => Promise<void>) | undefined
	readonly onOpenExportDialog?: (() => void) | undefined
	readonly onUpdatePageMeta?: ((patch: Omit<UpdateDocPageBody, 'version'>) => Promise<void>) | undefined
	readonly onVerifyPage?: ((body: SetDocVerificationBody) => Promise<void>) | undefined
	readonly onClearVerification?: (() => Promise<void>) | undefined
	readonly onSplitPage: (title: string) => Promise<void>
	readonly onStartAnchoredComment: (anchor: EncodedAnchor | null, selectedText: string) => void
	readonly onStartSuggestionFromSelection?:
		| ((selectedText: string, anchorBlockId: string | null) => void)
		| undefined
	readonly onHeadingsChange: (headings: DocHeadingDto[]) => void
}

function base64ToUint8Array(b64: string): Uint8Array {
	if (!b64) return new Uint8Array()
	const binary = atob(b64)
	const out = new Uint8Array(binary.length)
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i)
	}
	return out
}

function scrollAndFlashHashBlock() {
	if (typeof window === 'undefined' || !window.location.hash.startsWith('#block-')) return
	const blockId = window.location.hash.slice('#block-'.length)
	if (!blockId) return
	const el = document.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`)
	if (el instanceof HTMLElement) {
		el.scrollIntoView({ behavior: 'smooth', block: 'center' })
		el.classList.add('huriro-block-flash')
		window.setTimeout(() => el.classList.remove('huriro-block-flash'), 1600)
	}
}

export function EditorShell({
	detail,
	api,
	isPreview,
	userDisplayName,
	currentUserId,
	pages = [],
	openCommentCount = 0,
	openSuggestionCount = 0,
	hideTopBar = false,
	compact = false,
	hideBacklinks = false,
	whiteboardsEnabled = false,
	onAddChildPage,
	onAddChildWhiteboard,
	activePanelOverride,
	onTogglePanelOverride,
	onConnStatusChange,
	onWordCountChange,
	onLocalYDocUpdate,
	onSelectSlug,
	onUpdateTitle,
	onToggleFavorite,
	onExportMarkdown,
	onExportHtml,
	onExportDocx,
	onExportZip,
	onOpenExportDialog,
	onUpdatePageMeta,
	onVerifyPage,
	onClearVerification,
	onSplitPage,
	onStartAnchoredComment,
	onStartSuggestionFromSelection,
	onHeadingsChange
}: EditorShellProps) {
	const storeActivePanel = useUiStore((s) => s.activeDocSidePanel)
	const setActivePanel = useUiStore((s) => s.setActiveDocSidePanel)
	const activePanel = activePanelOverride !== undefined ? activePanelOverride : storeActivePanel
	const setShareOpen = useUiStore((s) => s.setDocShareOpen)
	const setPublishOpen = useUiStore((s) => s.setDocPublishOpen)
	const pushToast = useUiStore((s) => s.pushToast)
	const scopedAiAvailability = useSharedScopedAiAvailability(api)

	const [titleDraft, setTitleDraft] = useState(detail.page.title)
	const [connStatus, setConnStatus] = useState<string>(isPreview ? 'offline' : 'connecting')
	const [byteSize, setByteSize] = useState(detail.byteSize)
	const [suggestingMode, setSuggestingMode] = useState(false)
	const [liveHeadings, setLiveHeadings] = useState<readonly DocHeadingDto[]>(detail.headings)
	const [wordCount, setWordCount] = useState(() => {
		const trimmed = detail.plainText.trim()
		return trimmed ? trimmed.split(/\s+/).length : 0
	})
	const [followingPeerKey, setFollowingPeerKey] = useState<string | null>(null)
	const scrollContainerRef = useRef<HTMLDivElement>(null)
	const canvasRef = useRef<HTMLDivElement>(null)
	const bottomSpacerRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		setTitleDraft(detail.page.title)
	}, [detail.page.title])

	useEffect(() => {
		setLiveHeadings(detail.headings)
	}, [detail.headings])

	// The Y.Doc is the collab identity of the room: exactly one per page id,
	// seeded once, then incrementally reseeded by the effect below.
	const lastSeededStateRef = useRef<string>(detail.stateBase64)
	// biome-ignore lint/correctness/useExhaustiveDependencies: stateBase64 seeds once per page id, reseeds flow through the effect below
	const ydoc = useMemo(() => {
		const doc = new Y.Doc({ guid: detail.page.id })
		const raw = base64ToUint8Array(detail.stateBase64)
		if (raw.byteLength > 0) {
			Y.applyUpdate(doc, raw, 'huriro:seed')
		}
		// Re-key the seed tracker whenever the doc identity changes so the
		// reseed effect below doesn't apply the same snapshot a second time.
		lastSeededStateRef.current = detail.stateBase64
		return doc
	}, [detail.page.id])

	// StrictMode mounts, cleans up, and re-mounts with the SAME memoized doc:
	// deferring the destroy by a tick lets the remount cancel it, so the doc
	// only really dies when the component stays unmounted.
	const destroyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	useEffect(() => {
		if (destroyTimerRef.current !== null) {
			clearTimeout(destroyTimerRef.current)
			destroyTimerRef.current = null
		}
		return () => {
			destroyTimerRef.current = setTimeout(() => {
				destroyTimerRef.current = null
				ydoc.destroy()
			}, 0)
		}
	}, [ydoc])

	// Offline/preview restores refresh stateBase64 after mount: apply the new
	// snapshot into the existing doc instead of recreating it (which would drop
	// the live Hocuspocus binding).
	useEffect(() => {
		if (detail.stateBase64 === lastSeededStateRef.current) return
		lastSeededStateRef.current = detail.stateBase64
		const raw = base64ToUint8Array(detail.stateBase64)
		if (raw.byteLength > 0) {
			Y.applyUpdate(ydoc, raw, 'huriro:seed')
		}
	}, [detail.stateBase64, ydoc])

	// Bind offline IndexedDB persistence when browser indexedDB is available.
	useEffect(() => {
		if (typeof indexedDB === 'undefined') return
		const persistence = new IndexeddbPersistence(`huriro-doc:${detail.page.id}`, ydoc)
		return () => {
			void persistence.destroy()
		}
	}, [detail.page.id, ydoc])

	// Bind live Hocuspocus /collab WebSocket synchronization outside preview mode.
	const provider = useHocuspocusProvider({
		enabled: !isPreview,
		documentName: `${detail.page.workspaceId}:${detail.page.id}`,
		document: ydoc,
		getToken: async () => {
			const issued = await api.issueCollabTicket(detail.page.id)
			return issued.ticket
		},
		onStatus: setConnStatus
	})

	// Other people currently in this document (from Yjs awareness).
	const peers = useDocPresence(provider)
	const peersRef = useRef(peers)
	peersRef.current = peers

	useEffect(() => {
		onConnStatusChange?.(connStatus)
	}, [connStatus, onConnStatusChange])

	useEffect(() => {
		onWordCountChange?.(wordCount)
	}, [onWordCountChange, wordCount])

	useEffect(() => {
		// Full-document encode + extraction is expensive: debounce it while
		// keystrokes stream in, but keep the local-update callback synchronous
		// so tests/callers observe every transaction.
		let debounceTimer: ReturnType<typeof setTimeout> | null = null
		const runHeavySync = () => {
			debounceTimer = null
			setByteSize(Y.encodeStateAsUpdate(ydoc).byteLength)
			const extracted = extractDocumentContent(ydoc)
			setLiveHeadings(extracted.headings)
			onHeadingsChange(extracted.headings)
		}
		const handleUpdate = (_update: Uint8Array, origin: unknown) => {
			if (origin !== 'huriro:seed' && origin !== 'huriro:load') {
				onLocalYDocUpdate?.(ydoc)
			}
			if (debounceTimer !== null) clearTimeout(debounceTimer)
			debounceTimer = setTimeout(runHeavySync, 250)
		}
		ydoc.on('update', handleUpdate)
		return () => {
			if (debounceTimer !== null) clearTimeout(debounceTimer)
			ydoc.off('update', handleUpdate)
		}
	}, [onHeadingsChange, onLocalYDocUpdate, ydoc])

	const effectiveEditable = detail.canWrite && !detail.page.isLocked
	const authorId = currentUserId ?? detail.page.createdBy

	// Publish ephemeral typing timestamps into Yjs awareness on local edits.
	useEffect(() => {
		const awareness = provider?.awareness
		if (!awareness || !effectiveEditable) return

		let lastSentAt = 0
		let clearTimer: ReturnType<typeof setTimeout> | null = null

		const handleLocalEdit = (_update: Uint8Array, origin: unknown) => {
			if (origin === 'huriro:seed' || origin === 'huriro:load' || origin === provider) return
			const now = Date.now()
			if (now - lastSentAt >= 1000) {
				lastSentAt = now
				awareness.setLocalStateField('typing', { at: now })
			}
			if (clearTimer !== null) clearTimeout(clearTimer)
			clearTimer = setTimeout(() => {
				clearTimer = null
				awareness.setLocalStateField('typing', null)
			}, 2500)
		}

		ydoc.on('update', handleLocalEdit)
		return () => {
			if (clearTimer !== null) clearTimeout(clearTimer)
			ydoc.off('update', handleLocalEdit)
			awareness.setLocalStateField('typing', null)
		}
	}, [effectiveEditable, provider, ydoc])

	// Follow-a-collaborator: keep viewport centered on the followed peer's caret
	// until the page changes, they leave, or the user manually scrolls/edits.
	const followedPeer = useMemo(
		() => (followingPeerKey ? peers.find((p) => p.key === followingPeerKey) : undefined),
		[followingPeerKey, peers]
	)
	const followedCursorSignature = followedPeer?.cursorSignature ?? null

	useEffect(() => {
		if (!detail.page.id) return
		setFollowingPeerKey(null)
	}, [detail.page.id])

	useEffect(() => {
		if (followingPeerKey && !followedPeer) {
			setFollowingPeerKey(null)
		}
	}, [followedPeer, followingPeerKey])

	const scrollToPeerCaret = useCallback((peerKey: string) => {
		const container = canvasRef.current
		if (!container) return
		const peer = peersRef.current.find((p) => p.key === peerKey)
		const escapeAttr = (value: string) =>
			typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
				? CSS.escape(value)
				: value.replace(/["\\]/g, '\\$&')

		let target = container.querySelector<HTMLElement>(`[data-collab-user="${escapeAttr(peerKey)}"]`)
		if (!target && peer && peerKey.startsWith('client:')) {
			target = container.querySelector<HTMLElement>(`[data-collab-user="${escapeAttr(peer.name)}"]`)
		}
		if (target && typeof target.scrollIntoView === 'function') {
			target.scrollIntoView({ behavior: 'smooth', block: 'center' })
		}
	}, [])

	function handleToggleFollow(peerKey: string) {
		if (followingPeerKey === peerKey) {
			setFollowingPeerKey(null)
			return
		}
		setFollowingPeerKey(peerKey)
		scrollToPeerCaret(peerKey)
	}

	useEffect(() => {
		if (!followingPeerKey || !followedCursorSignature) return
		scrollToPeerCaret(followingPeerKey)
	}, [followedCursorSignature, followingPeerKey, scrollToPeerCaret])

	useEffect(() => {
		if (!followingPeerKey) return
		const stopFollow = () => setFollowingPeerKey(null)
		const scroller = scrollContainerRef.current
		const canvas = canvasRef.current
		scroller?.addEventListener('wheel', stopFollow, { passive: true })
		scroller?.addEventListener('touchmove', stopFollow, { passive: true })
		canvas?.addEventListener('pointerdown', stopFollow, { passive: true })
		canvas?.addEventListener('keydown', stopFollow)
		return () => {
			scroller?.removeEventListener('wheel', stopFollow)
			scroller?.removeEventListener('touchmove', stopFollow)
			canvas?.removeEventListener('pointerdown', stopFollow)
			canvas?.removeEventListener('keydown', stopFollow)
		}
	}, [followingPeerKey])

	const slashAiItem = useMemo(
		() => ({
			id: 'ai',
			label: t('docs.slash.ai'),
			description: t('docs.slash.desc.ai'),
			category: 'advanced' as const,
			keywords: ['ai', 'assistant', 'draft', 'write'],
			icon: Sparkles,
			apply: (editor: TiptapEditor, range?: TiptapRange) => {
				const chain = editor.chain().focus()
				const command = range ? chain.deleteRange(range) : chain
				command.run()
				useDocsScopedAiStore.getState().openAction(detail.page.id, {
					action: 'docs.draft',
					insertPos: editor.state.selection.anchor
				})
			}
		}),
		[detail.page.id]
	)

	const extensions = useMemo(
		() => [
			...createHuriroExtensions({
				collaborative: true,
				ydoc,
				field: 'default',
				provider: provider ?? undefined,
				user: provider
					? { name: userDisplayName, color: colorForUser(authorId), userId: authorId }
					: undefined,
				suggestionAuthor: { authorType: 'user', authorId },
				placeholder: t('docs.editor.placeholder'),
				toggleLabels: { arrow: t('docs.editor.toggle-arrow'), summary: t('docs.editor.toggle-summary') },
				columnsLabels: {
					resize: (left, right) => t('docs.columns.resize', { left, right }),
					addColumn: t('docs.columns.add'),
					removeColumn: t('docs.columns.remove'),
					equalize: t('docs.columns.equalize'),
					unwrap: t('docs.columns.unwrap')
				},
				nodeViewOverrides: [
					CalloutNodeViewExtension,
					CodeBlockNodeViewExtension,
					MermaidBlockNodeViewExtension,
					MathBlockNodeViewExtension,
					MathInlineNodeViewExtension,
					TocBlockNodeViewExtension,
					createBookmarkNodeViewExtension(api),
					createEmbedNodeViewExtension(api),
					createWhiteboardEmbedNodeViewExtension(api, detail.page.id),
					createButtonNodeViewExtension({ api, pageId: detail.page.id }),
					createLinkedViewNodeViewExtension({ pageId: detail.page.id }),
					createSyncedBlockNodeViewExtension({
						api,
						workspaceId: detail.page.workspaceId,
						pageId: detail.page.id,
						isPreview,
						userDisplayName
					})
				]
			}),
			// "/" block picker lives in the app layer — the shared schema stays headless.
			createSlashCommandExtension({ extraItems: [slashAiItem] })
		],
		[
			api,
			authorId,
			detail.page.id,
			detail.page.workspaceId,
			isPreview,
			provider,
			slashAiItem,
			userDisplayName,
			ydoc
		]
	)

	const editor = useEditor(
		{
			immediatelyRender: false,
			editable: effectiveEditable,
			editorProps: {
				attributes: {
					'aria-label': detail.page.title || t('docs.sidebar.title')
				}
			},
			extensions
		},
		// Only re-create the editor when the extension bundle itself changes —
		// editable state and the accessible label sync through passive effects
		// so typing never loses cursor/selection on a lock or title change.
		[extensions]
	)

	useEffect(() => {
		if (!editor || editor.isDestroyed) return
		editor.setEditable(effectiveEditable)
	}, [editor, effectiveEditable])

	useEffect(() => {
		if (!editor || editor.isDestroyed) return
		editor.view.dom.setAttribute('aria-label', detail.page.title || t('docs.sidebar.title'))
	}, [editor, detail.page.title])

	useEffect(() => {
		if (!editor || editor.isDestroyed) return
		const updateWordCount = () => {
			// TipTap may recreate the editor when collaborative extensions change;
			// passive effects from the previous commit can still reference the destroyed instance.
			if (editor.isDestroyed) return
			const text = editor.getText().trim()
			setWordCount(text ? text.split(/\s+/).length : 0)
		}
		updateWordCount()
		editor.on('update', updateWordCount)
		return () => {
			editor.off('update', updateWordCount)
		}
	}, [editor])

	useEffect(() => {
		if (!editor || editor.isDestroyed) return
		editor.commands.setSuggestionMode(suggestingMode && effectiveEditable, {
			authorType: 'user',
			authorId
		})
	}, [authorId, editor, effectiveEditable, suggestingMode])

	useEffect(() => {
		if (!editor) return
		scrollAndFlashHashBlock()
		if (typeof window === 'undefined') return
		window.addEventListener('hashchange', scrollAndFlashHashBlock)
		return () => {
			window.removeEventListener('hashchange', scrollAndFlashHashBlock)
		}
	}, [editor])

	useEffect(() => {
		const spacer = bottomSpacerRef.current
		if (!spacer || !editor || editor.isDestroyed || !effectiveEditable) return
		const handleSpacerClick = (ev: MouseEvent) => {
			if (ev.target !== spacer || editor.isDestroyed) return
			const lastNode = editor.state.doc.lastChild
			// If the document ends on a container or atom (e.g. columns, table, embed),
			// append a fresh paragraph so clicking below lets the writer continue seamlessly.
			if (lastNode?.type.name !== 'paragraph' || lastNode.content.size > 0) {
				const endPos = editor.state.doc.content.size
				editor
					.chain()
					.focus()
					.insertContentAt(endPos, { type: 'paragraph' })
					.setTextSelection(endPos + 1)
					.run()
				return
			}
			editor.commands.focus('end')
		}
		spacer.addEventListener('click', handleSpacerClick)
		return () => spacer.removeEventListener('click', handleSpacerClick)
	}, [editor, effectiveEditable])

	function togglePanel(panel: Exclude<DocSidePanel, null>) {
		if (onTogglePanelOverride) {
			onTogglePanelOverride(panel)
			return
		}
		setActivePanel(activePanel === panel ? null : panel)
	}

	function handleStartComment() {
		if (!editor || editor.isDestroyed) {
			onStartAnchoredComment(null, '')
			return
		}
		const { from, to } = editor.state.selection
		const selected = editor.state.doc.textBetween(from, to, ' ')
		const encoded = from < to ? encodeProseMirrorAnchor(editor.state, ydoc, from, to) : null
		onStartAnchoredComment(encoded, selected)
	}

	function handleSuggestSelection() {
		if (!editor || editor.isDestroyed || !onStartSuggestionFromSelection) return
		const scoped = captureDocsScopedSelection(editor, detail.page.id)
		if (scoped) {
			onStartSuggestionFromSelection(scoped.targetText, scoped.blockId)
			return
		}
		const { from, to } = editor.state.selection
		const selected = editor.state.doc.textBetween(from, to, ' ').trim()
		if (!selected) return
		onStartSuggestionFromSelection(selected, null)
	}

	function handleCommitTitle() {
		const clean = titleDraft.trim()
		if (clean && clean !== detail.page.title && effectiveEditable) {
			void onUpdateTitle(clean)
		}
	}

	function handleSplitPage() {
		const sel =
			editor && !editor.isDestroyed
				? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, '\n')
				: ''
		const splitTitle = sel.trim().slice(0, 80) || `${detail.page.title} (Split)`
		void onSplitPage(splitTitle)
	}

	const articleMaxWidth = detail.page.fullWidth ? 'max-w-5xl' : 'max-w-3xl'

	const handleRewriteSelection = useCallback(() => {
		if (!editor) return
		const selection = captureDocsScopedSelection(editor, detail.page.id)
		if (!selection) {
			pushToast({ tone: 'warning', title: t('ai.scoped.docs.empty-selection') })
			return
		}
		useDocsScopedAiStore.getState().openAction(detail.page.id, { action: 'docs.rewrite', selection })
	}, [detail.page.id, editor, pushToast])

	return (
		<div className="flex min-h-0 flex-1 flex-col bg-background">
			{!hideTopBar ? (
				<EditorTopBar
					page={detail.page}
					pages={pages}
					titleDraft={titleDraft}
					effectiveEditable={effectiveEditable}
					canShare={detail.canShare}
					canWrite={detail.canWrite}
					canPublish={detail.canPublish ?? detail.canShare}
					publicShare={detail.publicShare ?? null}
					isPreview={isPreview}
					connStatus={connStatus}
					peers={peers}
					followingPeerKey={followingPeerKey}
					onToggleFollow={handleToggleFollow}
					onStopFollowing={() => setFollowingPeerKey(null)}
					suggestingMode={suggestingMode}
					activePanel={activePanel}
					openCommentCount={openCommentCount}
					openSuggestionCount={openSuggestionCount}
					wordCount={wordCount}
					onSelectSlug={onSelectSlug}
					onToggleSuggesting={() => setSuggestingMode((prev) => !prev)}
					onToggleFavorite={() => void onToggleFavorite(!detail.page.isFavorite)}
					onOpenShare={() => setShareOpen(true)}
					onTogglePanel={togglePanel}
					onUpdateMeta={onUpdatePageMeta ?? (async () => {})}
					onSplitPage={handleSplitPage}
					onExportMarkdown={onExportMarkdown}
					onExportHtml={onExportHtml ?? (async () => {})}
					onExportDocx={onExportDocx}
					onExportZip={onExportZip ?? (async () => {})}
					onOpenExportDialog={onOpenExportDialog}
					onOpenPublish={() => setPublishOpen(true)}
				/>
			) : null}

			{byteSize > DOCUMENT_SIZE_WARN_BYTES ? (
				<div
					role="status"
					className="flex items-center gap-2 border-b border-(--warning)/40 bg-(--warning)/10 px-4 py-2 text-xs text-warning"
				>
					<AlertTriangle className="size-4 shrink-0" aria-hidden />
					<span>{t('docs.editor.size-warn')}</span>
				</div>
			) : null}

			<div ref={scrollContainerRef} className="relative min-h-0 flex-1 overflow-y-auto">
				{!hideTopBar ? (
					<PageHeaderControls
						page={detail.page}
						verification={detail.verification ?? null}
						canWrite={detail.canWrite}
						canShare={detail.canShare}
						canVerify={detail.canVerify ?? detail.canWrite}
						canPublish={detail.canPublish ?? detail.canShare}
						titleDraft={titleDraft}
						onTitleChange={setTitleDraft}
						onTitleCommit={handleCommitTitle}
						onTitleEnter={() => editor?.commands.focus('start')}
						onAddComment={handleStartComment}
						headerActions={
							<DocsScopedAiControls
								pageId={detail.page.id}
								editor={editor}
								canWrite={effectiveEditable}
								availability={scopedAiAvailability}
							/>
						}
						articleMaxWidth={articleMaxWidth}
						showStandaloneUtilities={false}
						onUpdateMeta={onUpdatePageMeta ?? (async () => {})}
						onVerify={onVerifyPage ?? (async () => {})}
						onClearVerification={onClearVerification ?? (async () => {})}
						onExportMarkdown={onExportMarkdown}
						onExportHtml={onExportHtml ?? (async () => {})}
						onExportZip={onExportZip ?? (async () => {})}
						onOpenPublish={() => setPublishOpen(true)}
					/>
				) : null}

				{hideTopBar ? (
					<section className="mx-auto mb-3 max-w-3xl px-4">
						<DocsScopedAiControls
							pageId={detail.page.id}
							editor={editor}
							canWrite={effectiveEditable}
							availability={scopedAiAvailability}
						/>
					</section>
				) : null}

				<DocsScopedAiPanel
					pageId={detail.page.id}
					pageTitle={detail.page.title || t('docs.editor.title-placeholder')}
					editor={editor}
					ydoc={ydoc}
					canWrite={effectiveEditable}
					suggestingMode={suggestingMode}
					availability={scopedAiAvailability}
				/>

				<div
					ref={canvasRef}
					className={cn(
						'relative mx-auto',
						compact ? 'px-5 pt-3 pb-16 sm:px-8' : 'px-12 pt-2 pb-44 sm:px-16',
						articleMaxWidth
					)}
				>
					<BlockGutterMenu
						editor={editor}
						canWrite={effectiveEditable && !suggestingMode}
						containerRef={canvasRef}
						ydoc={ydoc}
						onStartAnchoredComment={onStartAnchoredComment}
						pages={pages}
						currentPageId={detail.page.id}
						onMoveBlockToPage={async (targetPageId, nodes) => {
							await api.appendDocPage(targetPageId, { nodes: [...nodes], origin: 'block-menu:move' })
						}}
					/>
					<TableToolbar
						editor={editor}
						canWrite={effectiveEditable && !suggestingMode}
						containerRef={canvasRef}
					/>

					<div
						data-font-style={detail.page.fontStyle ?? 'sans'}
						data-small-text={detail.page.smallText ? 'true' : undefined}
						className="huriro-editor text-foreground"
					>
						<EditorContent editor={editor} />
					</div>

					{/* Bottom canvas hit target lets writers click below the last block to continue writing. */}
					<div ref={bottomSpacerRef} className={cn('cursor-text', compact ? 'min-h-12' : 'min-h-24')} />

					{effectiveEditable &&
					!compact &&
					!detail.page.isTemplate &&
					!detail.page.canvasChannelId &&
					editor &&
					editor.getText().trim().length === 0 ? (
						<InlineTemplateStrip
							className="mb-8"
							compact
							title="Quick-start templates"
							subtitle="Apply a structured layout to this empty page or browse all 40 document templates."
							items={[
								{ id: 'rfc', title: 'Engineering RFC', subtitle: 'Mermaid · Columns', emoji: '🧭' },
								{ id: 'product-spec', title: 'Product Spec (PRD)', subtitle: 'KaTeX · Mermaid', emoji: '✨' },
								{ id: 'meeting-notes', title: 'Meeting Notes', subtitle: 'Action button', emoji: '📅' },
								{ id: 'company-wiki-home', title: 'Company Wiki', subtitle: '3-col · TOC', emoji: '🏛️' },
								{
									id: 'personal-dashboard',
									title: 'Weekly Planner',
									subtitle: 'Habits · Daily btn',
									emoji: '☀️'
								}
							]}
							browseLabel={t('templates.docs.browse-gallery')}
							onSelect={(tplId) => {
								const tpl = getBuiltinDocTemplate(tplId)
								if (!tpl) return
								const docJson = tpl.buildDocument({ includeSampleContent: true })
								editor.commands.setContent(docJson as unknown as Record<string, unknown>)
								if (onUpdatePageMeta) {
									void onUpdatePageMeta({
										icon: tpl.emoji,
										coverGradient: tpl.coverGradient,
										fontStyle: tpl.fontStyle,
										fullWidth: tpl.fullWidth
									})
								}
							}}
							onBrowseAll={() =>
								useUiStore.getState().openTemplateGallery({
									tab: 'docs',
									context: { parentId: detail.page.parentId ?? null }
								})
							}
						/>
					) : null}

					{!hideBacklinks ? (
						<ChildPagesSection
							pageId={detail.page.id}
							pages={pages}
							onSelectSlug={onSelectSlug}
							canWrite={detail.canWrite && !detail.page.isLocked}
							whiteboardsEnabled={whiteboardsEnabled}
							onAddPage={onAddChildPage}
							onAddWhiteboard={onAddChildWhiteboard}
						/>
					) : null}

					{!hideBacklinks ? (
						<BacklinksSection
							api={api}
							pageId={detail.page.id}
							pages={pages}
							onSelectSlug={(slug) => onSelectSlug?.(slug)}
						/>
					) : null}
				</div>

				<OutlineFloatingRail headings={liveHeadings} hidden={compact || activePanel !== null} />
			</div>

			<FloatingToolbar
				editor={editor}
				canWrite={effectiveEditable}
				canComment={(detail.canComment ?? detail.canWrite) && !detail.page.isLocked}
				suggestingMode={suggestingMode}
				onAddComment={handleStartComment}
				onRewriteSelection={effectiveEditable ? handleRewriteSelection : undefined}
				onSuggestSelection={
					!effectiveEditable && onStartSuggestionFromSelection ? handleSuggestSelection : undefined
				}
			/>
			<LinkPreviewCard editor={editor} />
		</div>
	)
}
