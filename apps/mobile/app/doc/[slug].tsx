import type { DocCommentDto, DocPageDetailDto, DocSuggestionDto, DocVersionDto } from '@huriro/contracts'
import { useCollectionItems, useSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
	ArrowLeft,
	Edit3,
	FileText,
	Lock,
	MessageSquare,
	MoreHorizontal,
	ShieldCheck,
	Sparkles
} from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, Share, Text, View } from 'react-native'
import type { StyleState } from 'react-native-enriched-markdown'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { DocCoverBanner } from '../../src/components/docs/doc-cover-banner'
import {
	extractMarkdownHeadings,
	mergeSyncedDocPage,
	verificationBadgeMeta
} from '../../src/components/docs/doc-helpers'
import {
	DocMarkdownEditor,
	type DocMarkdownEditorHandle,
	DocMarkdownReader
} from '../../src/components/docs/doc-native-editor'
import {
	DocCommentsSheet,
	DocOverflowSheet,
	DocSuggestionsSheet,
	NativeEditorToolbar
} from '../../src/components/docs/doc-sheets'
import { EmptyStateView, Pill, SkeletonList, StatusBadge } from '../../src/components/ui'
import { MobileBoardScreen } from '../../src/components/whiteboard/mobile-board-screen'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function DocReaderEditorScreen() {
	const {
		slug,
		fromChannel,
		boardKind,
		title: previewTitle
	} = useLocalSearchParams<{
		slug: string
		fromChannel?: string
		boardKind?: string
		title?: string
	}>()
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const setActiveContextLabel = useMobileUiStore((s) => s.setActiveContextLabel)

	const pages = useCollectionItems(engine.collections.docPages)
	const replicaPage = useMemo(
		() => pages.find((p) => p.slug === slug || p.id === slug) ?? null,
		[pages, slug]
	)
	const replicaPageRef = useRef(replicaPage)
	replicaPageRef.current = replicaPage
	const loadSeqRef = useRef(0)

	const [detail, setDetail] = useState<DocPageDetailDto | null>(null)
	const [markdown, setMarkdown] = useState('')
	const [comments, setComments] = useState<DocCommentDto[]>([])
	const [suggestions, setSuggestions] = useState<DocSuggestionDto[]>([])
	const [versions, setVersions] = useState<DocVersionDto[]>([])
	const [loading, setLoading] = useState(true)

	// Reader-first default (§1.3): keyboard closed until user taps Edit or content.
	const [isEditing, setIsEditing] = useState(false)
	const [commandSignal, setCommandSignal] = useState<{ seq: number; command: string } | undefined>(undefined)
	const [editorStyleState, setEditorStyleState] = useState<StyleState | null>(null)
	const editorRef = useRef<DocMarkdownEditorHandle>(null)
	const [busy, setBusy] = useState(false)
	const [saveError, setSaveError] = useState<string | null>(null)
	const [markdownExport, setMarkdownExport] = useState<string | null>(null)
	const [showComments, setShowComments] = useState(false)
	const [showSuggestions, setShowSuggestions] = useState(false)
	const [showOverflow, setShowOverflow] = useState(false)

	const loadDoc = useCallback(async () => {
		if (!slug || !runtime) return
		const seq = ++loadSeqRef.current
		const currentReplicaPage = replicaPageRef.current
		setLoading(true)
		try {
			if (runtime.isPreview) {
				if (currentReplicaPage?.canvasChannelId && currentReplicaPage.canvasChannelId !== fromChannel) {
					router.replace(`/chat/${encodeURIComponent(currentReplicaPage.canvasChannelId)}` as never)
					return
				}
				if (fromChannel && boardKind === 'whiteboard') {
					const nowIso = new Date().toISOString()
					setDetail({
						page: {
							id: `preview-board-${fromChannel}`,
							workspaceId: engine.workspaceId,
							parentId: null,
							teamspaceId: null,
							path: `preview-board-${fromChannel}`,
							depth: 0,
							slug,
							title: previewTitle ?? 'Channel Board',
							icon: '🧩',
							coverFileId: null,
							coverGradient: null,
							coverPositionY: 50,
							fontStyle: 'sans',
							fullWidth: false,
							smallText: false,
							isLocked: false,
							lockedBy: null,
							lockedAt: null,
							visibility: 'private',
							pageKind: 'whiteboard',
							isTemplate: false,
							isFavorite: false,
							canvasChannelId: fromChannel,
							position: 'a0',
							createdBy: engine.currentUserId,
							archivedAt: null,
							createdAt: nowIso,
							updatedAt: nowIso,
							version: 1,
							byteSize: 0
						},
						stateBase64: '',
						stateVectorBase64: '',
						byteSize: 0,
						plainText: '',
						headings: [],
						comments: [],
						canWrite: true,
						canComment: true,
						canShare: false,
						canVerify: false,
						canPublish: false,
						verification: null,
						publicShare: null,
						suggestions: []
					})
					return
				}
				const fallbackMd = [
					`# ${currentReplicaPage?.title ?? 'Engineering Handbook'}`,
					'',
					'Reader-first mobile documentation powered by `@huriro/editor` and local SQLite sync.',
					'',
					'## Architecture Pillars',
					'- Cache-first cold boot (`<= 1 frame`)',
					'- Suggestion Mode & anchored inline comments',
					'- Native keyboard-docked formatting toolbar'
				].join('\n')
				setMarkdown((prev) => prev || fallbackMd)
				if (currentReplicaPage) {
					setDetail({
						page: currentReplicaPage,
						stateBase64: '',
						stateVectorBase64: '',
						byteSize: currentReplicaPage.byteSize,
						plainText: fallbackMd,
						headings: [],
						comments: [
							{
								id: 'preview-comment-1',
								workspaceId: engine.workspaceId,
								pageId: currentReplicaPage.id,
								parentId: null,
								authorType: 'user',
								authorId: engine.currentUserId,
								anchorFrom: null,
								anchorTo: null,
								anchorQuote: 'Cache-first cold boot (<= 1 frame)',
								anchorBlockId: null,
								anchorOrphaned: false,
								body: {},
								bodyText: 'Verified cold start on iOS Simulator and Android emulator.',
								resolvedAt: null,
								resolvedBy: null,
								createdAt: currentReplicaPage.createdAt,
								updatedAt: currentReplicaPage.updatedAt,
								deletedAt: null,
								version: 1
							}
						],
						canWrite: true,
						canComment: true,
						canShare: true,
						canVerify: true,
						verification: null,
						publicShare: null,
						suggestions: [
							{
								id: 'preview-sugg-1',
								workspaceId: engine.workspaceId,
								pageId: currentReplicaPage.id,
								groupId: 'grp-1',
								kind: 'replace',
								authorType: 'agent',
								authorId: engine.currentUserId,
								anchorBlockId: null,
								beforeText: 'light edits',
								afterText: 'native keyboard-docked rich editing',
								status: 'open',
								resolvedBy: null,
								resolvedAt: null,
								createdAt: currentReplicaPage.createdAt,
								updatedAt: currentReplicaPage.updatedAt,
								version: 1
							}
						]
					})
					setComments([
						{
							id: 'preview-comment-1',
							workspaceId: engine.workspaceId,
							pageId: currentReplicaPage.id,
							parentId: null,
							authorType: 'user',
							authorId: engine.currentUserId,
							anchorFrom: null,
							anchorTo: null,
							anchorQuote: 'Cache-first cold boot (<= 1 frame)',
							anchorBlockId: null,
							anchorOrphaned: false,
							body: {},
							bodyText: 'Verified cold start on iOS Simulator and Android emulator.',
							resolvedAt: null,
							resolvedBy: null,
							createdAt: currentReplicaPage.createdAt,
							updatedAt: currentReplicaPage.updatedAt,
							deletedAt: null,
							version: 1
						}
					])
					setSuggestions([
						{
							id: 'preview-sugg-1',
							workspaceId: engine.workspaceId,
							pageId: currentReplicaPage.id,
							groupId: 'grp-1',
							kind: 'replace',
							authorType: 'agent',
							authorId: engine.currentUserId,
							anchorBlockId: null,
							beforeText: 'light edits',
							afterText: 'native keyboard-docked rich editing',
							status: 'open',
							resolvedBy: null,
							resolvedAt: null,
							createdAt: currentReplicaPage.createdAt,
							updatedAt: currentReplicaPage.updatedAt,
							version: 1
						}
					])
				}
				return
			}

			const fetched = /^[0-9a-f-]{36}$/i.test(slug)
				? await runtime.api.getDocById(slug)
				: await runtime.api.getDocBySlug(slug)
			if (seq !== loadSeqRef.current) return
			// Chat-owned canvases and boards are only accessible from their owning
			// channel/DM — redirect back to Chat if opened directly via Docs.
			if (fetched.page.canvasChannelId && fetched.page.canvasChannelId !== fromChannel) {
				router.replace(`/chat/${encodeURIComponent(fetched.page.canvasChannelId)}` as never)
				return
			}
			setDetail(fetched)
			setComments(fetched.comments)
			setSuggestions(fetched.suggestions ?? [])
			const exported = await runtime.api.exportDocMarkdown(fetched.page.id).catch(() => null)
			if (seq !== loadSeqRef.current) return
			setMarkdown(exported?.markdown ?? fetched.plainText)
			const vers = await runtime.api.listDocVersions(fetched.page.id).catch(() => [])
			if (seq !== loadSeqRef.current) return
			setVersions(vers)
		} catch {
			if (seq === loadSeqRef.current && currentReplicaPage) {
				setMarkdown((prev) => prev || `# ${currentReplicaPage.title}\n`)
			}
		} finally {
			if (seq === loadSeqRef.current) {
				setLoading(false)
			}
		}
		// Keep replicaPage out of deps: whiteboard ops and doc saves bump doc_pages.updated_at
		// via sync, and re-running loadDoc sets loading=true which unmounts BoardSkiaView.
	}, [boardKind, engine.currentUserId, engine.workspaceId, fromChannel, previewTitle, router, runtime, slug])

	useEffect(() => {
		void loadDoc()
	}, [loadDoc])

	const detailPageId = detail?.page.id ?? null
	// Sync metadata updates (title, lock, updatedAt) in place without touching stateBase64 or remounting.
	useEffect(() => {
		if (!detailPageId || !replicaPage || replicaPage.id !== detailPageId) return
		setDetail((prev) => mergeSyncedDocPage(prev, replicaPage))
	}, [detailPageId, replicaPage])

	// Refresh comments & remote board updates silently without setting loading=true (which unmounts Skia).
	useSyncInvalidation(
		(c) =>
			Boolean(detailPageId) &&
			((c.entity === 'doc_comment' && c.scope.includes(`doc_page:${detailPageId}`)) ||
				(c.entity === 'doc_page' && c.id === detailPageId)),
		() => {
			if (!detailPageId || !runtime || runtime.isPreview) return
			void runtime.api
				.getDocById(detailPageId)
				.then((fetched) => {
					setDetail(fetched)
					setComments(fetched.comments)
				})
				.catch(() => {
					// Preserve current board view on transient refresh errors.
				})
		}
	)

	const activePage = detail?.page ?? replicaPage
	const activePageTitle = activePage?.title ?? null
	const childPages = useMemo(
		() => (activePage ? pages.filter((p) => p.parentId === activePage.id && p.archivedAt === null) : []),
		[activePage, pages]
	)
	useEffect(() => {
		if (!activePageTitle) return
		setActiveContextLabel(`Doc: ${activePageTitle}`)
		return () => setActiveContextLabel(null)
	}, [activePageTitle, setActiveContextLabel])

	async function handleAddSubpage() {
		if (!activePage || busy) return
		setBusy(true)
		try {
			const slug = `sub-${Date.now()}`
			await engine.createDocPage({
				title: 'Untitled subpage',
				slug,
				parentId: activePage.id,
				...(activePage.teamspaceId ? { teamspaceId: activePage.teamspaceId } : {})
			})
			void hapticSuccess()
			router.push(`/doc/${slug}` as never)
		} finally {
			setBusy(false)
		}
	}

	const headings = useMemo(() => extractMarkdownHeadings(markdown), [markdown])
	const verifMeta = verificationBadgeMeta(
		detail?.verification?.status ?? activePage?.verificationStatus,
		detail?.verification?.expiresAt ?? activePage?.verificationExpiresAt
	)
	const openSuggestionsCount = suggestions.filter((s) => s.status === 'open').length
	const activeCommentsCount = comments.filter((c) => c.deletedAt === null && c.resolvedAt === null).length

	function sendEditorCommand(command: string) {
		setCommandSignal((prev) => ({ seq: (prev?.seq ?? 0) + 1, command }))
	}

	async function handleDoneEditing() {
		try {
			await editorRef.current?.save()
		} finally {
			setIsEditing(false)
			setEditorStyleState(null)
		}
	}

	async function handleSaveMarkdown(nextMd: string) {
		setMarkdown(nextMd)
		setSaveError(null)
		if (!activePage) return
		try {
			if (runtime && !runtime.isPreview) {
				// Persist the edited markdown through the content endpoint — the server
				// is the authority and returns the fresh detail (version, suggestions).
				const updated = await runtime.api.updateDocContent(activePage.id, {
					markdown: nextMd,
					origin: 'mobile:edit'
				})
				setDetail(updated)
				setSuggestions(updated.suggestions ?? [])
				setComments(updated.comments)
			} else {
				await engine.updateDocPage(activePage.id, { title: activePage.title })
			}
			void hapticSuccess()
		} catch (err) {
			setSaveError(err instanceof Error ? err.message : 'Unable to save document changes.')
		}
	}

	async function handleAddComment(
		bodyText: string,
		pin?: { readonly x: number; readonly y: number; readonly elementId?: string }
	) {
		if (!activePage || busy) return
		setBusy(true)
		try {
			if (runtime && !runtime.isPreview) {
				const created = await runtime.api.createDocComment(activePage.id, {
					bodyText,
					...(pin
						? {
								anchorKind: 'board' as const,
								boardX: pin.x,
								boardY: pin.y,
								...(pin.elementId ? { boardElementId: pin.elementId } : {})
							}
						: {})
				})
				setComments((prev) => [created, ...prev])
			} else {
				const now = new Date().toISOString()
				setComments((prev) => [
					{
						id: `c-${Date.now()}`,
						workspaceId: engine.workspaceId,
						pageId: activePage.id,
						parentId: null,
						authorType: 'user',
						authorId: engine.currentUserId,
						anchorFrom: null,
						anchorTo: null,
						anchorQuote: '',
						anchorBlockId: null,
						anchorOrphaned: false,
						...(pin
							? {
									anchorKind: 'board' as const,
									boardX: pin.x,
									boardY: pin.y,
									boardElementId: pin.elementId ?? null
								}
							: {}),
						body: {},
						bodyText,
						resolvedAt: null,
						resolvedBy: null,
						createdAt: now,
						updatedAt: now,
						deletedAt: null,
						version: 1
					},
					...prev
				])
			}
			void hapticSuccess()
		} finally {
			setBusy(false)
		}
	}

	async function handleToggleResolveComment(comment: DocCommentDto) {
		if (!activePage) return
		const nextResolved = !comment.resolvedAt
		setComments((prev) =>
			prev.map((c) =>
				c.id === comment.id ? { ...c, resolvedAt: nextResolved ? new Date().toISOString() : null } : c
			)
		)
		if (runtime && !runtime.isPreview) {
			await runtime.api.resolveDocComment(activePage.id, comment.id, nextResolved).catch(() => {})
		}
	}

	async function handleDecideSuggestion(groupId: string, decision: 'accept' | 'reject') {
		if (!activePage || busy) return
		setBusy(true)
		try {
			setSuggestions((prev) =>
				prev.map((s) =>
					s.groupId === groupId ? { ...s, status: decision === 'accept' ? 'accepted' : 'rejected' } : s
				)
			)
			if (runtime && !runtime.isPreview) {
				await runtime.api.decideDocSuggestion(activePage.id, groupId, decision)
				void loadDoc()
			}
		} finally {
			setBusy(false)
		}
	}

	async function handleDecideAllSuggestions(decision: 'accept' | 'reject') {
		if (!activePage || busy) return
		setBusy(true)
		try {
			setSuggestions((prev) =>
				prev.map((s) =>
					s.status === 'open' ? { ...s, status: decision === 'accept' ? 'accepted' : 'rejected' } : s
				)
			)
			if (runtime && !runtime.isPreview) {
				await runtime.api.decideAllDocSuggestions(activePage.id, decision)
				void loadDoc()
			}
		} finally {
			setBusy(false)
		}
	}

	async function handleVerifyPage() {
		if (!activePage) return
		void hapticSuccess()
		if (runtime && !runtime.isPreview) {
			const updated = await runtime.api.setDocVerification(activePage.id, {
				status: 'verified',
				ttlDays: 90
			})
			setDetail((prev) => (prev ? { ...prev, verification: updated } : prev))
		} else {
			setDetail((prev) =>
				prev
					? {
							...prev,
							page: { ...prev.page, verificationStatus: 'verified' }
						}
					: prev
			)
		}
	}

	async function handleToggleLock() {
		if (!activePage) return
		const nextLocked = !activePage.isLocked
		await engine.updateDocPage(activePage.id, { isLocked: nextLocked })
		setDetail((prev) => (prev ? { ...prev, page: { ...prev.page, isLocked: nextLocked } } : prev))
		if (nextLocked) setIsEditing(false)
	}

	async function handleCreateCheckpoint(label: string) {
		if (!activePage) return
		if (runtime && !runtime.isPreview) {
			const v = await runtime.api.createDocVersion(activePage.id, label)
			setVersions((prev) => [v, ...prev])
		} else {
			setVersions((prev) => [
				{
					id: `v-${Date.now()}`,
					workspaceId: engine.workspaceId,
					pageId: activePage.id,
					kind: 'named',
					label,
					byteSize: markdown.length,
					plainText: markdown,
					authors: [engine.currentUserId],
					createdBy: engine.currentUserId,
					createdAt: new Date().toISOString()
				},
				...prev
			])
		}
		void hapticSuccess()
	}

	async function handleRestoreVersion(versionId: string) {
		if (!activePage) return
		if (runtime && !runtime.isPreview) {
			const res = await runtime.api.restoreDocVersion(activePage.id, versionId)
			setDetail(res.detail)
			const exported = await runtime.api.exportDocMarkdown(activePage.id).catch(() => null)
			if (exported) setMarkdown(exported.markdown)
		}
		setShowOverflow(false)
		void hapticSuccess()
	}

	async function handleExportMarkdown() {
		if (!activePage) return
		if (runtime && !runtime.isPreview) {
			const res = await runtime.api.exportDocMarkdown(activePage.id).catch(() => null)
			setMarkdownExport(res?.markdown ?? markdown)
		} else {
			setMarkdownExport(markdown)
		}
	}

	async function handleShareMarkdown() {
		if (!activePage) return
		let content = markdownExport ?? markdown
		if (runtime && !runtime.isPreview) {
			const res = await runtime.api.exportDocMarkdown(activePage.id).catch(() => null)
			if (res?.markdown) {
				content = res.markdown
				setMarkdownExport(res.markdown)
			}
		}
		await Share.share({ title: activePage.title, message: content }).catch(() => {})
	}

	async function handleTogglePublish() {
		if (!activePage || !runtime || runtime.isPreview) return
		const current = detail?.publicShare ?? null
		if (current && !current.isExpired) {
			await runtime.api.revokeDocPublicShare(activePage.id).catch(() => {})
			setDetail((prev) => (prev ? { ...prev, publicShare: null } : prev))
			void hapticSuccess()
			return
		}
		const share = await runtime.api
			.upsertDocPublicShare(activePage.id, { publicSlug: activePage.slug })
			.catch(() => null)
		if (share) {
			setDetail((prev) => (prev ? { ...prev, publicShare: share } : prev))
			void hapticSuccess()
		}
	}

	async function handleSharePublicLink() {
		const share = detail?.publicShare
		if (!activePage || !share || !runtime) return
		let wsSlug = runtime.workspaceSlug
		if (!wsSlug && !runtime.isPreview) {
			const wsList = await runtime.api.listWorkspaces().catch(() => null)
			wsSlug = wsList?.workspaces.find((w) => w.id === runtime.workspaceId)?.slug
		}
		const resolvedSlug = wsSlug ?? 'default'
		const base = runtime.api.getServerUrl().replace(/\/+$/, '')
		const url = `${base}/p/${encodeURIComponent(resolvedSlug)}/${encodeURIComponent(share.publicSlug)}`
		await Share.share({ title: activePage.title, message: url, url }).catch(() => {})
	}

	if (!loading && activePage?.pageKind === 'whiteboard') {
		return (
			<MobileBoardScreen
				page={activePage}
				detail={detail}
				comments={comments}
				onAddComment={handleAddComment}
				onToggleResolveComment={handleToggleResolveComment}
				onBack={() => router.back()}
			/>
		)
	}

	return (
		<View className="flex-1" style={{ backgroundColor: colors.background }}>
			{/* Header */}
			<View
				className="border-b px-3 pb-2.5 gap-2"
				style={{
					paddingTop: Math.max(insets.top, 10) + 4,
					backgroundColor: colors.surface,
					borderBottomColor: colors.border
				}}
			>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2 flex-1">
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Back"
							hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
							onPress={() => router.back()}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<ArrowLeft size={18} color={colors.foreground} />
						</Pressable>
						<Text
							className="text-base font-semibold flex-1"
							style={{ color: colors.foreground }}
							numberOfLines={1}
						>
							{activePage ? `${activePage.icon ? `${activePage.icon} ` : ''}${activePage.title}` : 'Document'}
						</Text>
					</View>

					<View className="flex-row items-center gap-1.5">
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Document tools"
							hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
							onPress={() => setShowOverflow(true)}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<MoreHorizontal size={18} color={colors.foreground} />
						</Pressable>
					</View>
				</View>

				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerClassName="gap-2 items-center"
				>
					<StatusBadge
						label={verifMeta.label}
						tone={
							verifMeta.tone === 'success' ? 'success' : verifMeta.tone === 'warning' ? 'warning' : 'default'
						}
						icon={
							<ShieldCheck
								size={11}
								color={
									verifMeta.tone === 'success'
										? colors.success
										: verifMeta.tone === 'warning'
											? colors.warning
											: colors.muted
								}
							/>
						}
					/>
					<Pill
						label={`Comments (${activeCommentsCount})`}
						tabularNums
						icon={<MessageSquare size={12} color={colors.foreground} />}
						onPress={() => setShowComments(true)}
					/>
					<Pill
						label={`Suggestions (${openSuggestionsCount})`}
						tabularNums
						tone={openSuggestionsCount > 0 ? 'ai' : 'default'}
						icon={<Sparkles size={12} color={openSuggestionsCount > 0 ? colors.ai : colors.muted} />}
						onPress={() => setShowSuggestions(true)}
					/>
					{activePage?.isLocked ? (
						<StatusBadge label="Locked" icon={<Lock size={11} color={colors.muted} />} />
					) : null}
				</ScrollView>
			</View>

			{/* Body */}
			{loading ? (
				<View className="p-4 flex-1">
					<SkeletonList rows={4} />
				</View>
			) : !activePage ? (
				<EmptyStateView
					icon={<FileText size={22} color={colors.muted} />}
					title="Document not found"
					description="This page may not be synced yet."
				/>
			) : (
				<ScrollView
					className="flex-1"
					contentContainerClassName="pb-28"
					keyboardShouldPersistTaps="handled"
					automaticallyAdjustKeyboardInsets
				>
					<DocCoverBanner
						coverGradient={activePage.coverGradient}
						coverPositionY={activePage.coverPositionY}
						compact={isEditing}
					/>

					{saveError ? (
						<View
							className="mx-4 mt-3 rounded-xl px-3.5 py-2.5 border"
							style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}40` }}
						>
							<Text className="text-xs font-medium" style={{ color: colors.danger }}>
								{saveError}
							</Text>
						</View>
					) : null}

					<View className="pt-3">
						{isEditing && !activePage.isLocked && detail?.canWrite !== false ? (
							<DocMarkdownEditor
								ref={editorRef}
								docId={activePage.id}
								initialMarkdown={markdown}
								commandSignal={commandSignal}
								onStyleStateChange={setEditorStyleState}
								onSaveMarkdown={handleSaveMarkdown}
							/>
						) : (
							<DocMarkdownReader markdown={markdown} />
						)}
					</View>

					{/* Nested Subpages (hidden for chat-owned canvases) */}
					{!activePage.canvasChannelId ? (
						<View className="px-4 pt-6 gap-2">
							<View className="flex-row items-center justify-between">
								<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
									Subpages ({childPages.length})
								</Text>
								{!activePage.isLocked && detail?.canWrite !== false ? (
									<Pill label="+ Subpage" tone="primary" onPress={() => void handleAddSubpage()} />
								) : null}
							</View>
							{childPages.map((child) => (
								<Pressable
									key={child.id}
									accessibilityRole="button"
									onPress={() => router.push(`/doc/${child.slug}` as never)}
									className="flex-row items-center gap-2.5 rounded-2xl px-3.5 py-3 border"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<Text className="text-sm">
										{child.icon ?? (child.pageKind === 'whiteboard' ? '🧩' : '📄')}
									</Text>
									<Text
										numberOfLines={1}
										className="text-sm font-medium flex-1"
										style={{ color: colors.foreground }}
									>
										{child.title}
									</Text>
								</Pressable>
							))}
						</View>
					) : null}
				</ScrollView>
			)}

			{/* Floating Edit Pill in Reader Mode OR Native Keyboard-Docked Editor Toolbar */}
			{activePage && !activePage.isLocked && detail?.canWrite !== false ? (
				isEditing ? (
					<NativeEditorToolbar
						styleState={editorStyleState}
						onCommand={sendEditorCommand}
						onDone={() => void handleDoneEditing()}
					/>
				) : (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Edit document"
						onPress={() => {
							void hapticSelection()
							setIsEditing(true)
						}}
						className="absolute inset-e-5 rounded-full px-4 h-12 flex-row items-center gap-2"
						style={{
							bottom: Math.max(insets.bottom, 16) + 8,
							backgroundColor: colors.accent
						}}
					>
						<Edit3 size={16} color={colors.accentForeground} />
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							Edit
						</Text>
					</Pressable>
				)
			) : null}

			{/* Sheets */}
			<DocCommentsSheet
				visible={showComments}
				comments={comments}
				busy={busy}
				onAddComment={(text) => void handleAddComment(text)}
				onToggleResolve={(comment) => void handleToggleResolveComment(comment)}
				onClose={() => setShowComments(false)}
			/>

			<DocSuggestionsSheet
				visible={showSuggestions}
				suggestions={suggestions}
				busy={busy}
				onDecide={(groupId, decision) => void handleDecideSuggestion(groupId, decision)}
				onDecideAll={(decision) => void handleDecideAllSuggestions(decision)}
				onClose={() => setShowSuggestions(false)}
			/>

			<DocOverflowSheet
				visible={showOverflow}
				headings={headings}
				versions={versions}
				verificationStatus={detail?.verification?.status ?? activePage?.verificationStatus}
				isLocked={Boolean(activePage?.isLocked)}
				markdownPreview={markdownExport}
				publicShare={detail?.publicShare ?? null}
				canPublish={Boolean(
					!activePage?.canvasChannelId && detail?.canPublish && runtime && !runtime.isPreview
				)}
				onVerify={() => void handleVerifyPage()}
				onToggleLock={() => void handleToggleLock()}
				onCreateCheckpoint={(lbl) => void handleCreateCheckpoint(lbl)}
				onRestoreVersion={(vid) => void handleRestoreVersion(vid)}
				onExportMarkdown={() => void handleExportMarkdown()}
				onShareMarkdown={() => void handleShareMarkdown()}
				onTogglePublish={() => void handleTogglePublish()}
				onSharePublicLink={() => void handleSharePublicLink()}
				onClose={() => setShowOverflow(false)}
			/>
		</View>
	)
}
