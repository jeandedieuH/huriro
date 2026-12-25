import type { DocCoverGradient, DocPageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	Download,
	ExternalLink,
	History,
	Image as ImageIcon,
	ListTree,
	Lock,
	Maximize2,
	MessageSquare,
	Minimize2,
	Unlock,
	X
} from 'lucide-react'
import { type KeyboardEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CoverPicker } from '@/components/ui/cover-picker'
import { Input } from '@/components/ui/input'
import { PageIconPicker } from '@/features/docs/components/page-icon-picker'
import { cn } from '@/lib/utils'

export type CanvasDrawerTab = 'comments' | 'versions' | 'toc'

export interface CanvasHeaderBarProps {
	readonly page: DocPageDto
	readonly canWrite: boolean
	readonly canVerify: boolean
	readonly connStatus: string
	readonly layout: 'split' | 'full'
	readonly activeDrawer: CanvasDrawerTab | null
	readonly openCommentCount: number
	readonly metaBusy: boolean
	readonly onUpdateTitle: (title: string) => Promise<void>
	readonly onUpdateIcon: (icon: string | null) => Promise<void>
	readonly onUpdateCover: (coverGradient: DocCoverGradient | null) => Promise<void>
	readonly onToggleLock: () => Promise<void>
	readonly onToggleDrawer: (drawer: CanvasDrawerTab) => void
	readonly onExportMarkdown: () => Promise<void>
	readonly onOpenInDocs: () => void
	readonly onToggleLayout: () => void
	readonly onClose: () => void
}

/** Compact top toolbar for an active in-chat Canvas. */
export function CanvasHeaderBar({
	page,
	canWrite,
	canVerify,
	connStatus,
	layout,
	activeDrawer,
	openCommentCount,
	metaBusy,
	onUpdateTitle,
	onUpdateIcon,
	onUpdateCover,
	onToggleLock,
	onToggleDrawer,
	onExportMarkdown,
	onOpenInDocs,
	onToggleLayout,
	onClose
}: CanvasHeaderBarProps) {
	const [titleDraft, setTitleDraft] = useState(page.title)

	useEffect(() => {
		setTitleDraft(page.title)
	}, [page.title])

	const editableMeta = canWrite && !(page.isLocked ?? false)

	function commitTitle() {
		const trimmed = titleDraft.trim()
		if (!trimmed) {
			setTitleDraft(page.title)
			return
		}
		if (trimmed !== page.title && editableMeta) {
			void onUpdateTitle(trimmed)
		}
	}

	function handleTitleKeyDown(ev: KeyboardEvent<HTMLInputElement>) {
		if (ev.key === 'Enter') {
			ev.currentTarget.blur()
		} else if (ev.key === 'Escape') {
			setTitleDraft(page.title)
			ev.currentTarget.blur()
		}
	}

	const statusLabel =
		connStatus === 'connected'
			? t('chat.canvas.badge.synced')
			: connStatus === 'connecting'
				? t('chat.canvas.badge.syncing')
				: t('chat.canvas.badge.local')

	return (
		<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/80 px-3 py-2">
			<div className="flex min-w-0 flex-1 items-center gap-1.5">
				<PageIconPicker
					icon={page.icon}
					disabled={!editableMeta || metaBusy}
					onSelect={(icon) => void onUpdateIcon(icon)}
					trigger={
						<button
							type="button"
							disabled={!editableMeta || metaBusy}
							aria-label={t('chat.canvas.icon-label')}
							className="flex size-7 shrink-0 items-center justify-center rounded-md text-base hover:bg-muted disabled:cursor-default disabled:opacity-70"
						>
							{page.icon ?? '📋'}
						</button>
					}
				/>

				<Input
					value={titleDraft}
					disabled={!editableMeta || metaBusy}
					aria-label={t('chat.canvas.title-placeholder')}
					placeholder={t('chat.canvas.title-placeholder')}
					onChange={(ev) => setTitleDraft(ev.target.value)}
					onBlur={commitTitle}
					onKeyDown={handleTitleKeyDown}
					className={cn(
						'h-7 min-w-0 flex-1 border-transparent bg-transparent px-1.5 text-sm font-semibold shadow-none',
						'focus-visible:border-border focus-visible:bg-background'
					)}
				/>

				<Badge tone={connStatus === 'connected' ? 'success' : 'secondary'} className="shrink-0">
					{statusLabel}
				</Badge>
			</div>

			<div className="flex shrink-0 items-center gap-1">
				{editableMeta ? (
					<CoverPicker
						value={page.coverGradient ?? null}
						disabled={metaBusy}
						align="end"
						labels={{
							label: t('docs.cover.choose'),
							remove: t('docs.cover.remove')
						}}
						onSelect={(cover) => void onUpdateCover(cover)}
						trigger={
							<Button
								size="icon"
								tone={page.coverGradient ? 'secondary' : 'ghost'}
								type="button"
								disabled={metaBusy}
								aria-label={page.coverGradient ? t('chat.canvas.cover-label') : t('chat.canvas.cover-add')}
								title={page.coverGradient ? t('chat.canvas.cover-label') : t('chat.canvas.cover-add')}
							>
								<ImageIcon className="size-3.5" aria-hidden />
							</Button>
						}
					/>
				) : null}

				{canVerify ? (
					<Button
						size="icon"
						tone={page.isLocked ? 'secondary' : 'ghost'}
						type="button"
						disabled={metaBusy}
						aria-label={page.isLocked ? t('chat.canvas.unlock') : t('chat.canvas.lock')}
						aria-pressed={Boolean(page.isLocked)}
						title={page.isLocked ? t('chat.canvas.unlock') : t('chat.canvas.lock')}
						onClick={() => void onToggleLock()}
					>
						{page.isLocked ? (
							<Lock className="size-3.5" aria-hidden />
						) : (
							<Unlock className="size-3.5" aria-hidden />
						)}
					</Button>
				) : null}

				<Button
					size="icon"
					tone={activeDrawer === 'toc' ? 'secondary' : 'ghost'}
					type="button"
					aria-label={t('chat.canvas.outline')}
					aria-pressed={activeDrawer === 'toc'}
					title={t('chat.canvas.outline')}
					onClick={() => onToggleDrawer('toc')}
				>
					<ListTree className="size-3.5" aria-hidden />
				</Button>

				<Button
					size="sm"
					tone={activeDrawer === 'comments' ? 'secondary' : 'ghost'}
					type="button"
					className="h-7 gap-1 px-2"
					aria-label={t('chat.canvas.comments')}
					aria-pressed={activeDrawer === 'comments'}
					title={t('chat.canvas.comments')}
					onClick={() => onToggleDrawer('comments')}
				>
					<MessageSquare className="size-3.5" aria-hidden />
					{openCommentCount > 0 ? <Badge tone="secondary">{openCommentCount}</Badge> : null}
				</Button>

				<Button
					size="icon"
					tone={activeDrawer === 'versions' ? 'secondary' : 'ghost'}
					type="button"
					aria-label={t('chat.canvas.versions')}
					aria-pressed={activeDrawer === 'versions'}
					title={t('chat.canvas.versions')}
					onClick={() => onToggleDrawer('versions')}
				>
					<History className="size-3.5" aria-hidden />
				</Button>

				<Button
					size="icon"
					tone="ghost"
					type="button"
					aria-label={t('chat.canvas.export-md')}
					title={t('chat.canvas.export-md')}
					onClick={() => void onExportMarkdown()}
				>
					<Download className="size-3.5" aria-hidden />
				</Button>

				<Button
					size="icon"
					tone="ghost"
					type="button"
					aria-label={t('chat.canvas.open-in-docs')}
					title={t('chat.canvas.open-in-docs')}
					onClick={onOpenInDocs}
				>
					<ExternalLink className="size-3.5" aria-hidden />
				</Button>

				<Button
					size="icon"
					tone="ghost"
					type="button"
					aria-label={layout === 'split' ? t('chat.canvas.full-view') : t('chat.canvas.split-view')}
					title={layout === 'split' ? t('chat.canvas.full-view') : t('chat.canvas.split-view')}
					onClick={onToggleLayout}
				>
					{layout === 'split' ? (
						<Maximize2 className="size-3.5" aria-hidden />
					) : (
						<Minimize2 className="size-3.5" aria-hidden />
					)}
				</Button>

				<Button
					size="icon"
					tone="ghost"
					type="button"
					aria-label={t('chat.canvas.close')}
					title={t('chat.canvas.close')}
					onClick={onClose}
				>
					<X className="size-3.5" aria-hidden />
				</Button>
			</div>
		</div>
	)
}
