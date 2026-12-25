import { ArrowRight, LayoutTemplate } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface InlineTemplateChip {
	readonly id: string
	readonly title: string
	readonly subtitle?: string | undefined
	readonly emoji: string
	readonly badge?: string | undefined
}

export interface InlineTemplateStripProps {
	readonly title: string
	readonly subtitle?: string | undefined
	readonly items: readonly InlineTemplateChip[]
	readonly browseLabel: string
	readonly onSelect: (id: string) => void
	readonly onBrowseAll: () => void
	readonly compact?: boolean | undefined
	readonly className?: string | undefined
}

/**
 * Lightweight, zero-heavy-import quick-start template strip used on empty Docs,
 * empty Whiteboards, Database Home, and Workspace Home.
 */
export function InlineTemplateStrip({
	title,
	subtitle,
	items,
	browseLabel,
	onSelect,
	onBrowseAll,
	compact = false,
	className
}: InlineTemplateStripProps) {
	return (
		<section
			aria-label={title}
			className={cn('rounded-xl border border-border/70 bg-muted/25', compact ? 'p-3' : 'p-4', className)}
		>
			<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
				<div className="min-w-0">
					<h2 className="flex items-center gap-1.5 font-semibold text-sm text-foreground">
						<LayoutTemplate className="size-4 text-primary" aria-hidden />
						<span>{title}</span>
					</h2>
					{subtitle ? <p className="mt-0.5 text-muted-foreground text-xs">{subtitle}</p> : null}
				</div>
				<Button type="button" size="sm" tone="ghost" onClick={onBrowseAll} className="h-7 gap-1 text-xs">
					<span>{browseLabel}</span>
					<ArrowRight className="size-3.5" aria-hidden />
				</Button>
			</div>

			<div
				className={cn(
					'grid gap-2',
					compact ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
				)}
			>
				{items.map((item) => (
					<button
						key={item.id}
						type="button"
						onClick={() => onSelect(item.id)}
						className="group flex items-start gap-2.5 rounded-lg border border-border/70 bg-card p-2.5 text-left transition-all hover:border-primary/45 hover:bg-accent/35 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						<span className="mt-0.5 shrink-0 text-base leading-none" aria-hidden>
							{item.emoji}
						</span>
						<span className="min-w-0 flex-1">
							<span className="flex items-center gap-1.5">
								<span className="truncate font-medium text-xs text-foreground group-hover:text-primary">
									{item.title}
								</span>
								{item.badge ? (
									<Badge tone="secondary" className="px-1 py-0 text-[9px]">
										{item.badge}
									</Badge>
								) : null}
							</span>
							{item.subtitle ? (
								<span className="mt-0.5 line-clamp-1 block text-[11px] text-muted-foreground">
									{item.subtitle}
								</span>
							) : null}
						</span>
					</button>
				))}
			</div>
		</section>
	)
}
