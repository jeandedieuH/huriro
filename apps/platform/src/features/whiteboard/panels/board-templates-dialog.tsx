import type { DocPageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { type BoardTemplateCategory, BUILTIN_BOARD_TEMPLATES } from '@huriro/whiteboard'
import { BookmarkPlus, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { BoardTemplateThumbnail } from '@/features/templates/components/board-thumbnail'
import { cn } from '@/lib/utils'

const BOARD_CATS: readonly { readonly key: 'all' | BoardTemplateCategory; readonly label: string }[] = [
	{ key: 'all', label: 'All' },
	{ key: 'diagram', label: 'Diagrams' },
	{ key: 'planning', label: 'Planning' },
	{ key: 'product', label: 'Product' },
	{ key: 'strategy', label: 'Strategy' },
	{ key: 'workshop', label: 'Workshops' },
	{ key: 'creative', label: 'Creative' },
	{ key: 'education', label: 'Education' }
]

export interface BoardTemplatesDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly isReadOnly: boolean
	readonly isCurrentTemplate: boolean
	readonly onInsertBuiltin: (templateId: string, includeSampleContent?: boolean) => void
	readonly onInsertWorkspace: (pageId: string) => Promise<void>
	readonly onSaveAsTemplate?: (() => Promise<void>) | undefined
}

export function BoardTemplatesDialog({
	open,
	onOpenChange,
	isReadOnly,
	isCurrentTemplate,
	onInsertBuiltin,
	onInsertWorkspace,
	onSaveAsTemplate
}: BoardTemplatesDialogProps) {
	const engine = useSyncEngine()
	const allPages = useCollectionItems(engine.collections.docPages) as unknown as readonly DocPageDto[]
	const [busyId, setBusyId] = useState<string | null>(null)
	const [savedNote, setSavedNote] = useState(false)
	const [category, setCategory] = useState<'all' | BoardTemplateCategory>('all')
	const [query, setQuery] = useState('')
	const [includeSample, setIncludeSample] = useState(true)

	const workspaceTemplates = useMemo(
		() =>
			allPages.filter(
				(p) => p.pageKind === 'whiteboard' && p.isTemplate && p.archivedAt === null && !p.canvasChannelId
			),
		[allPages]
	)

	const filteredBuiltin = useMemo(() => {
		const needle = query.trim().toLowerCase()
		return BUILTIN_BOARD_TEMPLATES.filter((tpl) => {
			if (category !== 'all' && tpl.category !== category) return false
			if (needle) {
				const haystack = [tpl.name, tpl.description, tpl.category, ...tpl.capabilities]
					.join(' ')
					.toLowerCase()
				if (!haystack.includes(needle)) return false
			}
			return true
		})
	}, [category, query])

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="flex max-h-[85vh] max-w-4xl flex-col overflow-hidden">
				<DialogHeader className="shrink-0">
					<div className="flex flex-wrap items-center justify-between gap-2 pr-6">
						<div>
							<DialogTitle>{t('whiteboard.templates.title')}</DialogTitle>
							<DialogDescription>{t('templates.gallery.board-subtitle')}</DialogDescription>
						</div>
						{!isReadOnly && onSaveAsTemplate ? (
							<Button
								type="button"
								size="sm"
								tone="outline"
								disabled={busyId !== null}
								onClick={async () => {
									setBusyId('save')
									try {
										await onSaveAsTemplate()
										setSavedNote(true)
									} finally {
										setBusyId(null)
									}
								}}
								className="gap-1.5 text-xs"
							>
								<BookmarkPlus className="size-3.5" aria-hidden />
								<span>
									{savedNote || isCurrentTemplate
										? t('whiteboard.templates.saved')
										: t('whiteboard.templates.save-current')}
								</span>
							</Button>
						) : null}
					</div>
				</DialogHeader>

				<Tabs defaultValue="builtin" className="mt-1 flex min-h-0 flex-1 flex-col">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<TabsList>
							<TabsTrigger value="builtin">
								{t('whiteboard.templates.builtin')} ({BUILTIN_BOARD_TEMPLATES.length})
							</TabsTrigger>
							<TabsTrigger value="workspace">
								{t('whiteboard.templates.workspace')} ({workspaceTemplates.length})
							</TabsTrigger>
						</TabsList>

						<div className="flex items-center gap-3">
							<label
								htmlFor="board-tpl-sample"
								className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
							>
								<Checkbox
									id="board-tpl-sample"
									checked={includeSample}
									onCheckedChange={(c) => setIncludeSample(c === true)}
								/>
								<span>Sample stickies</span>
							</label>

							<div className="relative w-52">
								<Search
									className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
									aria-hidden
								/>
								<Input
									value={query}
									onChange={(ev) => setQuery(ev.target.value)}
									placeholder="Search boards…"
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
					</div>

					<div className="mt-2.5 flex flex-wrap gap-1.5">
						{BOARD_CATS.map((cat) => (
							<button
								key={cat.key}
								type="button"
								onClick={() => setCategory(cat.key)}
								className={cn(
									'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
									category === cat.key
										? 'border-primary bg-primary text-primary-foreground'
										: 'border-border/80 bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
								)}
							>
								{cat.label}
							</button>
						))}
					</div>

					<TabsContent value="builtin" className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
						{filteredBuiltin.length === 0 ? (
							<p className="py-12 text-center text-xs text-muted-foreground">
								{t('templates.gallery.empty-title')}
							</p>
						) : (
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
								{filteredBuiltin.map((tpl) => (
									<div
										key={tpl.id}
										className="flex flex-col justify-between gap-2 rounded-xl border border-border/80 bg-card p-2.5 transition-colors hover:border-primary/45"
									>
										<div className="space-y-2">
											<BoardTemplateThumbnail template={tpl} />
											<div className="space-y-1 px-0.5">
												<div className="flex items-center justify-between gap-2">
													<span className="truncate font-semibold text-xs text-foreground">{tpl.name}</span>
													<Badge tone="secondary" className="shrink-0 text-[9px] capitalize">
														{tpl.category}
													</Badge>
												</div>
												<p className="line-clamp-2 text-[11px] text-muted-foreground leading-snug">
													{tpl.description}
												</p>
											</div>
										</div>
										<div className="flex justify-end px-0.5">
											<Button
												type="button"
												size="sm"
												disabled={isReadOnly}
												onClick={() => {
													onInsertBuiltin(tpl.id, includeSample)
													onOpenChange(false)
												}}
												className="h-7 w-full text-xs"
											>
												{t('whiteboard.templates.insert')}
											</Button>
										</div>
									</div>
								))}
							</div>
						)}
					</TabsContent>

					<TabsContent value="workspace" className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
						{workspaceTemplates.length === 0 ? (
							<p className="py-10 text-center text-xs text-muted-foreground">
								{t('whiteboard.templates.none-workspace')}
							</p>
						) : (
							<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
								{workspaceTemplates.map((tpl) => (
									<div
										key={tpl.id}
										className="flex flex-col justify-between rounded-xl border border-border/80 bg-muted/25 p-3"
									>
										<div className="space-y-1">
											<span className="text-sm font-medium text-foreground">{tpl.title}</span>
											<p className="text-xs text-muted-foreground">/{tpl.slug}</p>
										</div>
										<div className="mt-3 flex justify-end">
											<Button
												type="button"
												size="sm"
												disabled={isReadOnly || busyId !== null}
												onClick={async () => {
													setBusyId(tpl.id)
													try {
														await onInsertWorkspace(tpl.id)
														onOpenChange(false)
													} finally {
														setBusyId(null)
													}
												}}
												className="h-7 text-xs"
											>
												{t('whiteboard.templates.insert')}
											</Button>
										</div>
									</div>
								))}
							</div>
						)}
					</TabsContent>
				</Tabs>
			</DialogContent>
		</Dialog>
	)
}
