import type { DocPageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { BUILTIN_BOARD_TEMPLATES } from '@huriro/whiteboard'
import { BookmarkPlus, LayoutTemplate } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export interface BoardTemplatesDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly isReadOnly: boolean
	readonly isCurrentTemplate: boolean
	readonly onInsertBuiltin: (templateId: string) => void
	readonly onInsertWorkspace: (pageId: string) => Promise<void>
	readonly onSaveAsTemplate: () => Promise<void>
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

	const workspaceTemplates = useMemo(
		() => allPages.filter((p) => p.pageKind === 'whiteboard' && p.isTemplate && p.archivedAt === null),
		[allPages]
	)

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-2xl">
				<DialogHeader>
					<div className="flex items-center justify-between gap-2 pr-6">
						<div>
							<DialogTitle>{t('whiteboard.templates.title')}</DialogTitle>
							<DialogDescription>
								Insert a built-in layout or reuse a workspace whiteboard template.
							</DialogDescription>
						</div>
						{!isReadOnly ? (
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

				<Tabs defaultValue="builtin" className="mt-1">
					<TabsList>
						<TabsTrigger value="builtin">{t('whiteboard.templates.builtin')}</TabsTrigger>
						<TabsTrigger value="workspace">
							{t('whiteboard.templates.workspace')} ({workspaceTemplates.length})
						</TabsTrigger>
					</TabsList>

					<TabsContent value="builtin" className="mt-3 max-h-96 overflow-y-auto pr-1">
						<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
							{BUILTIN_BOARD_TEMPLATES.map((tpl) => (
								<div
									key={tpl.id}
									className="flex flex-col justify-between rounded-xl border border-border/80 bg-muted/25 p-3"
								>
									<div className="space-y-1">
										<div className="flex items-center justify-between gap-2">
											<span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
												<LayoutTemplate className="size-3.5 text-primary" aria-hidden />
												{tpl.name}
											</span>
											<Badge tone="secondary" className="text-[10px] capitalize">
												{tpl.category}
											</Badge>
										</div>
										<p className="text-xs text-muted-foreground">{tpl.description}</p>
									</div>
									<div className="mt-3 flex justify-end">
										<Button
											type="button"
											size="sm"
											disabled={isReadOnly}
											onClick={() => {
												onInsertBuiltin(tpl.id)
												onOpenChange(false)
											}}
											className="h-7 text-xs"
										>
											{t('whiteboard.templates.insert')}
										</Button>
									</div>
								</div>
							))}
						</div>
					</TabsContent>

					<TabsContent value="workspace" className="mt-3 max-h-96 overflow-y-auto pr-1">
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
