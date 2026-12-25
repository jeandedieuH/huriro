import type { DocDatabaseDto, DocPageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems } from '@huriro/sync-client'
import { useNavigate } from '@tanstack/react-router'
import { BookmarkPlus, Search, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { navigateToDoc } from '@/lib/navigation'
import { cn } from '@/lib/utils'
import { useOptionalWorkspace } from '@/lib/workspace'
import { type TemplateGalleryTab, useUiStore } from '@/stores/ui-store'
import {
	buildTemplateCatalog,
	type CatalogTemplateItem,
	filterTemplateCatalog,
	QUICK_CAPABILITY_FILTERS,
	TEMPLATE_CATEGORIES,
	type TemplateCategoryKey
} from '../catalog-index'
import { BoardTemplateThumbnail } from './board-thumbnail'
import { DatabaseTemplateThumbnail } from './database-thumbnail'
import { DocTemplateThumbnail } from './doc-thumbnail'
import { KitTemplateThumbnail } from './kit-thumbnail'
import { TemplateDetailPane } from './template-detail-pane'

const SURFACE_TABS: readonly { readonly key: TemplateGalleryTab; readonly label: string }[] = [
	{ key: 'all', label: 'All' },
	{ key: 'kits', label: 'Starter Kits' },
	{ key: 'docs', label: 'Docs' },
	{ key: 'whiteboards', label: 'Whiteboards' },
	{ key: 'databases', label: 'Databases' },
	{ key: 'workspace', label: 'Workspace' }
]

function WorkspaceTemplatesObserver({
	engine,
	onChange
}: {
	readonly engine: NonNullable<ReturnType<typeof useOptionalWorkspace>>['engine']
	readonly onChange: (pages: readonly DocPageDto[], dbs: readonly DocDatabaseDto[]) => void
}) {
	const pages = useCollectionItems(engine.collections.docPages)
	const dbs = useCollectionItems(engine.collections.docDatabases)
	useEffect(() => {
		onChange(pages, dbs)
	}, [pages, dbs, onChange])
	return null
}

export interface TemplateGalleryDialogProps {
	/** Optional controlled override (used by tests/stories). Defaults to `useUiStore`. */
	readonly open?: boolean
	readonly onOpenChange?: (open: boolean) => void
	readonly initialTab?: TemplateGalleryTab
	readonly boardInsertMode?: boolean
	readonly onInsertBoard?: (templateId: string, includeSampleContent: boolean) => void
}

export function TemplateGalleryDialog({
	open: openProp,
	onOpenChange: onOpenChangeProp,
	initialTab: initialTabProp,
	boardInsertMode: boardInsertModeProp,
	onInsertBoard
}: TemplateGalleryDialogProps = {}) {
	const navigate = useNavigate()
	const workspace = useOptionalWorkspace()
	const storeOpen = useUiStore((s) => s.templateGalleryOpen)
	const storeTab = useUiStore((s) => s.templateGalleryTab)
	const storeContext = useUiStore((s) => s.templateGalleryContext)
	const closeGallery = useUiStore((s) => s.closeTemplateGallery)
	const pushToast = useUiStore((s) => s.pushToast)

	const open = openProp ?? storeOpen
	const boardInsertMode = boardInsertModeProp ?? Boolean(storeContext?.onInsertBoardTemplate || onInsertBoard)

	const [tab, setTab] = useState<TemplateGalleryTab>(initialTabProp ?? storeTab)
	const [category, setCategory] = useState<TemplateCategoryKey>('all')
	const [query, setQuery] = useState('')
	const [capability, setCapability] = useState<string | null>(null)
	const [selectedUid, setSelectedUid] = useState<string | null>(null)
	const [customTitle, setCustomTitle] = useState('')
	const [includeSampleContent, setIncludeSampleContent] = useState(true)
	const [busy, setBusy] = useState(false)
	const [savedBoardNote, setSavedBoardNote] = useState(false)
	const searchRef = useRef<HTMLInputElement | null>(null)

	useEffect(() => {
		if (!open) return
		setTab(boardInsertMode ? 'whiteboards' : (initialTabProp ?? storeTab))
		setCategory('all')
		setQuery('')
		setCapability(null)
		setSavedBoardNote(false)
	}, [open, storeTab, initialTabProp, boardInsertMode])

	// `/` keyboard shortcut focuses the search input inside the open gallery
	useEffect(() => {
		if (!open) return
		function handleKey(ev: KeyboardEvent) {
			if (
				ev.key === '/' &&
				document.activeElement?.tagName !== 'INPUT' &&
				document.activeElement?.tagName !== 'TEXTAREA'
			) {
				ev.preventDefault()
				searchRef.current?.focus()
			}
		}
		window.addEventListener('keydown', handleKey)
		return () => window.removeEventListener('keydown', handleKey)
	}, [open])

	const [docPages, setDocPages] = useState<readonly DocPageDto[]>([])
	const [docDatabases, setDocDatabases] = useState<readonly DocDatabaseDto[]>([])
	const handleWorkspaceTemplatesChange = useCallback(
		(pages: readonly DocPageDto[], dbs: readonly DocDatabaseDto[]) => {
			setDocPages(pages)
			setDocDatabases(dbs)
		},
		[]
	)

	const catalog = useMemo(
		() =>
			buildTemplateCatalog({
				workspacePages: docPages,
				workspaceDatabases: docDatabases
			}),
		[docPages, docDatabases]
	)

	const filteredItems = useMemo(
		() =>
			filterTemplateCatalog({
				items: catalog,
				tab,
				category,
				query,
				capability,
				boardInsertMode
			}),
		[catalog, tab, category, query, capability, boardInsertMode]
	)

	const categoryCounts = useMemo(() => {
		const counts = new Map<TemplateCategoryKey, number>()
		for (const cat of TEMPLATE_CATEGORIES) {
			const list = filterTemplateCatalog({
				items: catalog,
				tab,
				category: cat.key,
				query,
				capability,
				boardInsertMode
			})
			counts.set(cat.key, list.length)
		}
		return counts
	}, [catalog, tab, query, capability, boardInsertMode])

	const selectedItem: CatalogTemplateItem | null = useMemo(() => {
		if (selectedUid) {
			const found = filteredItems.find((i) => i.uid === selectedUid)
			if (found) return found
		}
		return filteredItems[0] ?? null
	}, [filteredItems, selectedUid])

	useEffect(() => {
		setCustomTitle(selectedItem?.title ?? '')
	}, [selectedItem?.title])

	function handleClose() {
		if (onOpenChangeProp) onOpenChangeProp(false)
		else closeGallery()
	}

	async function handleUseSelected() {
		if (!selectedItem || busy) return
		const title = customTitle.trim() || selectedItem.title

		// Board-insert mode (opened directly inside an active whiteboard canvas)
		if (boardInsertMode) {
			if (selectedItem.kind === 'board') {
				if (onInsertBoard) onInsertBoard(selectedItem.id, includeSampleContent)
				else storeContext?.onInsertBoardTemplate?.(selectedItem.id, includeSampleContent)
				handleClose()
				return
			}
			if (selectedItem.kind === 'workspace-board' && storeContext?.onInsertWorkspaceBoardTemplate) {
				setBusy(true)
				try {
					await storeContext.onInsertWorkspaceBoardTemplate(selectedItem.id)
					handleClose()
				} finally {
					setBusy(false)
				}
				return
			}
		}

		if (!workspace) return
		const { engine, api } = workspace
		const parentId = storeContext?.parentId ?? null
		const teamspaceId = storeContext?.teamspaceId ?? null

		setBusy(true)
		try {
			if (selectedItem.kind === 'kit') {
				if (!api.instantiateStarterKit) {
					throw new Error('Starter kits are not available on this connection')
				}
				const res = await api.instantiateStarterKit({
					kitId: selectedItem.id,
					title,
					parentId,
					teamspaceId,
					includeSampleContent
				})
				engine.collections.docPagesManaged.upsertMany(res.pages)
				engine.collections.docDatabasesManaged.upsertMany(res.databases.map((d) => d.database))
				engine.collections.docDatabasePropertiesManaged.upsertMany(res.databases.flatMap((d) => d.properties))
				engine.collections.docDatabaseViewsManaged.upsertMany(res.databases.flatMap((d) => d.views))
				pushToast({
					tone: 'success',
					title: `Created "${res.hubPage.title}"`,
					description: `${res.pages.length} pages and ${res.databases.length} database${res.databases.length === 1 ? '' : 's'} linked.`
				})
				handleClose()
				navigateToDoc(res.hubPage.slug)
				return
			}

			if (selectedItem.kind === 'doc' || selectedItem.kind === 'workspace-doc') {
				const created = await engine.createDocPage({
					title,
					parentId,
					teamspaceId,
					templateId: selectedItem.id,
					includeSampleContent
				})
				pushToast({ tone: 'success', title: `Created "${created.title}"` })
				handleClose()
				navigateToDoc(created.slug)
				return
			}

			if (selectedItem.kind === 'board' || selectedItem.kind === 'workspace-board') {
				const created = await api.createWhiteboard({
					title,
					parentId,
					teamspaceId,
					templateId: selectedItem.id,
					includeSampleContent
				})
				engine.collections.docPagesManaged.upsertMany([created])
				pushToast({ tone: 'success', title: `Created whiteboard "${created.title}"` })
				handleClose()
				navigateToDoc(created.slug)
				return
			}

			if (selectedItem.kind === 'database' || selectedItem.kind === 'workspace-db') {
				if (!api.instantiateDatabaseTemplate) {
					throw new Error('Database templates are not available on this connection')
				}
				const res = await api.instantiateDatabaseTemplate({
					templateId: selectedItem.id,
					title,
					teamspaceId,
					includeSampleContent
				})
				engine.collections.docDatabasesManaged.upsertMany(res.databases.map((d) => d.database))
				engine.collections.docDatabasePropertiesManaged.upsertMany(res.databases.flatMap((d) => d.properties))
				engine.collections.docDatabaseViewsManaged.upsertMany(res.databases.flatMap((d) => d.views))
				const createdDb = res.databases.find((d) => d.database.id === res.primaryDatabaseId)
				pushToast({
					tone: 'success',
					title: `Created "${createdDb?.database.title ?? title}"`,
					description:
						res.databases.length > 1 ? `${res.databases.length} linked databases ready.` : undefined
				})
				handleClose()
				void navigate({
					to: '/docs/databases/$databaseId',
					params: { databaseId: res.primaryDatabaseId }
				})
			}
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: 'Could not create from template',
				description: err instanceof Error ? err.message : undefined
			})
		} finally {
			setBusy(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={(next) => (!next ? handleClose() : undefined)}>
			{workspace ? (
				<WorkspaceTemplatesObserver engine={workspace.engine} onChange={handleWorkspaceTemplatesChange} />
			) : null}
			<DialogContent className="flex h-[84vh] max-h-[820px] w-[96vw] max-w-6xl flex-col gap-0 overflow-hidden p-0">
				{/* Top header */}
				<DialogHeader className="shrink-0 space-y-3 border-border/70 border-b px-5 pt-4 pb-3">
					<div className="flex flex-wrap items-start justify-between gap-2 pr-8">
						<div>
							<DialogTitle className="flex items-center gap-2 text-lg">
								<Sparkles className="size-4.5 text-primary" aria-hidden />
								{boardInsertMode ? t('whiteboard.templates.title') : t('templates.gallery.title')}
							</DialogTitle>
							<DialogDescription className="text-xs">
								{boardInsertMode ? t('templates.gallery.board-subtitle') : t('templates.gallery.subtitle')}
							</DialogDescription>
						</div>
						{boardInsertMode &&
						!storeContext?.isBoardReadOnly &&
						storeContext?.onSaveCurrentBoardAsTemplate ? (
							<Button
								type="button"
								size="sm"
								tone="outline"
								onClick={async () => {
									await storeContext.onSaveCurrentBoardAsTemplate?.()
									setSavedBoardNote(true)
								}}
								className="h-7 gap-1.5 text-xs"
							>
								<BookmarkPlus className="size-3.5" aria-hidden />
								<span>
									{savedBoardNote || storeContext.isCurrentBoardTemplate
										? t('whiteboard.templates.saved')
										: t('whiteboard.templates.save-current')}
								</span>
							</Button>
						) : null}
					</div>

					{/* Surface tabs + search */}
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div className="flex flex-wrap items-center gap-1 rounded-lg bg-muted/60 p-0.5" role="tablist">
							{SURFACE_TABS.filter((st) =>
								boardInsertMode ? st.key === 'whiteboards' || st.key === 'workspace' : true
							).map((st) => {
								const isActive = tab === st.key
								return (
									<button
										key={st.key}
										type="button"
										role="tab"
										aria-selected={isActive}
										onClick={() => {
											setTab(st.key)
											setSelectedUid(null)
										}}
										className={cn(
											'rounded-md px-2.5 py-1 font-medium text-xs transition-colors',
											isActive
												? 'bg-background text-foreground shadow-2xs'
												: 'text-muted-foreground hover:text-foreground'
										)}
									>
										{st.label}
									</button>
								)
							})}
						</div>

						<div className="relative w-full sm:w-64">
							<Search
								className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
								aria-hidden
							/>
							<Input
								ref={searchRef}
								value={query}
								onChange={(ev) => setQuery(ev.target.value)}
								placeholder={t('templates.gallery.search-placeholder')}
								aria-label={t('templates.gallery.search-placeholder')}
								className="h-8 pr-7 pl-8 text-xs"
							/>
							{query ? (
								<button
									type="button"
									aria-label="Clear search"
									onClick={() => setQuery('')}
									className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
								>
									<X className="size-3.5" aria-hidden />
								</button>
							) : null}
						</div>
					</div>

					{/* Quick capability chips */}
					{!boardInsertMode ? (
						<div className="flex flex-wrap items-center gap-1.5">
							<span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
								Filter by capability:
							</span>
							{QUICK_CAPABILITY_FILTERS.map((cap) => {
								const active = capability === cap
								return (
									<button
										key={cap}
										type="button"
										onClick={() => setCapability(active ? null : cap)}
										className={cn(
											'rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors',
											active
												? 'border-primary bg-primary text-primary-foreground'
												: 'border-border/80 bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
										)}
									>
										{cap}
									</button>
								)
							})}
						</div>
					) : null}
				</DialogHeader>

				{/* 3-pane body: categories | visual card grid | detail preview */}
				<div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[176px_minmax(0,1fr)_320px]">
					{/* Category rail */}
					<nav
						aria-label="Template categories"
						className="hidden flex-col gap-0.5 overflow-y-auto border-border/70 border-r bg-muted/15 p-2.5 md:flex"
					>
						{TEMPLATE_CATEGORIES.map((cat) => {
							const count = categoryCounts.get(cat.key) ?? 0
							const isActive = category === cat.key
							return (
								<button
									key={cat.key}
									type="button"
									onClick={() => {
										setCategory(cat.key)
										setSelectedUid(null)
									}}
									className={cn(
										'flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
										isActive
											? 'bg-primary/12 font-semibold text-primary'
											: 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
									)}
								>
									<span className="truncate">{cat.label}</span>
									<span className="tabular-nums text-[10px] opacity-75">{count}</span>
								</button>
							)
						})}
					</nav>

					{/* Center scrollable card grid */}
					<div className="min-h-0 overflow-y-auto p-4">
						{filteredItems.length === 0 ? (
							<div className="flex h-full flex-col items-center justify-center gap-2 py-16 text-center">
								<p className="font-medium text-sm text-foreground">{t('templates.gallery.empty-title')}</p>
								<p className="max-w-xs text-muted-foreground text-xs">
									{t('templates.gallery.empty-description')}
								</p>
								<Button
									type="button"
									size="sm"
									tone="outline"
									onClick={() => {
										setCategory('all')
										setQuery('')
										setCapability(null)
									}}
									className="mt-2 h-7 text-xs"
								>
									Reset filters
								</Button>
							</div>
						) : (
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
								{filteredItems.map((item) => {
									const isSelected = selectedItem?.uid === item.uid
									return (
										<button
											key={item.uid}
											type="button"
											onClick={() => setSelectedUid(item.uid)}
											className={cn(
												'group flex flex-col gap-2.5 rounded-xl border bg-card p-2.5 text-left transition-all hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
												isSelected
													? 'border-primary ring-2 ring-primary/25'
													: 'border-border/80 hover:border-primary/40'
											)}
										>
											{item.doc ? <DocTemplateThumbnail template={item.doc} /> : null}
											{item.board ? <BoardTemplateThumbnail template={item.board} /> : null}
											{item.database ? <DatabaseTemplateThumbnail template={item.database} /> : null}
											{item.kit ? <KitTemplateThumbnail kit={item.kit} /> : null}
											{item.isWorkspace ? (
												<div className="flex h-32 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-muted/30">
													<span className="text-2xl" aria-hidden>
														{item.emoji}
													</span>
													<span className="text-[10px] text-muted-foreground">Workspace template</span>
												</div>
											) : null}

											<div className="min-w-0 space-y-1 px-0.5">
												<div className="flex items-start justify-between gap-2">
													<span className="truncate font-semibold text-xs text-foreground group-hover:text-primary">
														{item.title}
													</span>
													{item.featured ? (
														<Badge tone="secondary" className="shrink-0 px-1.5 py-0 text-[9px]">
															Popular
														</Badge>
													) : null}
												</div>
												<p className="line-clamp-2 text-[11px] text-muted-foreground leading-snug">
													{item.description}
												</p>
												<div className="flex flex-wrap gap-1 pt-0.5">
													{item.capabilities.slice(0, 2).map((cap) => (
														<span
															key={cap}
															className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground"
														>
															{cap}
														</span>
													))}
													{item.capabilities.length > 2 ? (
														<span className="rounded bg-muted px-1.5 py-0.5 text-[9px] text-muted-foreground">
															+{item.capabilities.length - 2}
														</span>
													) : null}
												</div>
											</div>
										</button>
									)
								})}
							</div>
						)}
					</div>

					{/* Right detail preview pane */}
					<TemplateDetailPane
						item={selectedItem}
						title={customTitle}
						includeSampleContent={includeSampleContent}
						boardInsertMode={boardInsertMode}
						disabled={Boolean(boardInsertMode && storeContext?.isBoardReadOnly)}
						busy={busy}
						onTitleChange={setCustomTitle}
						onIncludeSampleChange={setIncludeSampleContent}
						onUse={() => void handleUseSelected()}
					/>
				</div>
			</DialogContent>
		</Dialog>
	)
}
