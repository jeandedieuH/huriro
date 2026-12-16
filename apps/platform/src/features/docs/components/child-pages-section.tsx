import type { DocPageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { ChevronRight, FileText, PenTool, Plus } from 'lucide-react'
import { listChildPages } from './sidebar/docs-sidebar-tree'

export interface ChildPagesSectionProps {
	/** Page whose direct children are listed. */
	readonly pageId: string
	/** All pages known to the workspace replica (filtered to direct children here). */
	readonly pages: readonly DocPageDto[]
	readonly onSelectSlug?: ((slug: string) => void) | undefined
	readonly canWrite?: boolean | undefined
	readonly whiteboardsEnabled?: boolean | undefined
	readonly onAddPage?: (() => void) | undefined
	readonly onAddWhiteboard?: (() => void) | undefined
}

/**
 * Notion-style subpage list shown at the bottom of a page. Whiteboards are
 * doc pages too, so they appear alongside rich-text children with a distinct icon.
 */
export function ChildPagesSection({
	pageId,
	pages,
	onSelectSlug,
	canWrite = false,
	whiteboardsEnabled = false,
	onAddPage,
	onAddWhiteboard
}: ChildPagesSectionProps) {
	const children = listChildPages(pages, pageId)
	if (children.length === 0) return null

	const canAddPage = canWrite && Boolean(onAddPage)
	const canAddWhiteboard = canWrite && whiteboardsEnabled && Boolean(onAddWhiteboard)

	return (
		<section aria-label={t('docs.child-pages.title')} className="mt-10">
			<div className="flex flex-wrap items-center justify-between gap-2 px-1">
				<h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
					{t('docs.child-pages.title')}
					<span className="sr-only"> {t('docs.child-pages.count', { count: children.length })}</span>
				</h2>
				{canAddPage || canAddWhiteboard ? (
					<div className="flex items-center gap-1">
						{canAddPage ? (
							<button
								type="button"
								onClick={onAddPage}
								className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							>
								<Plus className="size-3.5" aria-hidden />
								<span>{t('docs.child-pages.add-page')}</span>
							</button>
						) : null}
						{canAddWhiteboard ? (
							<button
								type="button"
								onClick={onAddWhiteboard}
								className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							>
								<PenTool className="size-3.5" aria-hidden />
								<span>{t('docs.child-pages.add-whiteboard')}</span>
							</button>
						) : null}
					</div>
				) : null}
			</div>

			<ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
				{children.map((child) => (
					<li key={child.id}>
						<button
							type="button"
							disabled={!onSelectSlug}
							onClick={() => onSelectSlug?.(child.slug)}
							className="group flex w-full items-center gap-2.5 rounded-xl border border-border/70 bg-card/60 px-3 py-2 text-left transition-colors hover:border-border hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default disabled:hover:border-border/70 disabled:hover:bg-card/60"
						>
							<span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-background text-sm">
								{child.icon ? (
									<span aria-hidden>{child.icon}</span>
								) : child.pageKind === 'whiteboard' ? (
									<PenTool className="size-3.5 text-muted-foreground" aria-hidden />
								) : (
									<FileText className="size-3.5 text-muted-foreground" aria-hidden />
								)}
							</span>
							<span className="min-w-0 flex-1">
								<span className="block truncate text-sm font-medium text-foreground">{child.title}</span>
								{child.pageKind === 'whiteboard' ? (
									<span className="block text-[11px] text-muted-foreground">
										{t('docs.child-pages.type-whiteboard')}
									</span>
								) : null}
							</span>
							<ChevronRight
								className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
								aria-hidden
							/>
						</button>
					</li>
				))}
			</ul>
		</section>
	)
}
