import type { DocTemplate } from '@huriro/editor/templates'
import { getCoverGradient } from '@/features/docs/components/cover-gradients'
import { cn } from '@/lib/utils'

export interface DocTemplateThumbnailProps {
	readonly template: DocTemplate
	readonly size?: 'sm' | 'lg'
	readonly className?: string
}

/**
 * Stylized miniature document preview reflecting the template's real cover
 * gradient, emoji icon, typography mode, and block structure wireframe.
 */
export function DocTemplateThumbnail({ template, size = 'sm', className }: DocTemplateThumbnailProps) {
	const gradient = getCoverGradient(template.coverGradient)
	const isLg = size === 'lg'
	const blocks = [...new Set(template.previewBlocks.filter((b) => b !== 'cover'))].slice(0, isLg ? 6 : 4)

	return (
		<div
			className={cn(
				'relative flex w-full flex-col overflow-hidden rounded-lg border border-border/70 bg-card shadow-xs',
				isLg ? 'h-48' : 'h-32',
				className
			)}
		>
			{/* Cover strip */}
			<div
				className={cn('relative w-full shrink-0', isLg ? 'h-12' : 'h-8')}
				style={gradient ? { background: gradient.background } : { background: 'var(--muted)' }}
			>
				<span
					className={cn(
						'absolute left-3 flex items-center justify-center rounded-md border border-border/40 bg-card shadow-xs',
						isLg ? '-bottom-4 size-9 text-lg' : '-bottom-3 size-6 text-xs'
					)}
					aria-hidden
				>
					{template.emoji}
				</span>
				{template.fontStyle !== 'sans' ? (
					<span className="absolute top-1.5 right-2 rounded bg-background/80 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-foreground backdrop-blur-xs">
						{template.fontStyle}
					</span>
				) : null}
			</div>

			{/* Wireframe body */}
			<div className={cn('flex flex-1 flex-col gap-1.5 px-3 pb-2.5', isLg ? 'pt-6' : 'pt-4')}>
				<div className={cn('h-2 w-3/5 rounded-full bg-foreground/75', isLg && 'h-2.5')} />
				<div className="flex flex-col gap-1">
					{blocks.map((block) => {
						if (block === 'columns-2') {
							return (
								<div key={block} className="grid grid-cols-2 gap-1.5">
									<div className="h-5 rounded bg-muted/80" />
									<div className="h-5 rounded bg-muted/80" />
								</div>
							)
						}
						if (block === 'columns-3') {
							return (
								<div key={block} className="grid grid-cols-3 gap-1">
									<div className="h-5 rounded bg-muted/80" />
									<div className="h-5 rounded bg-muted/80" />
									<div className="h-5 rounded bg-muted/80" />
								</div>
							)
						}
						if (block === 'callout') {
							return (
								<div
									key={block}
									className="flex h-3.5 items-center gap-1 rounded border-l-2 border-primary bg-primary/10 px-1.5"
								>
									<div className="h-1 w-2/3 rounded-full bg-primary/50" />
								</div>
							)
						}
						if (block === 'mermaid') {
							return (
								<div
									key={block}
									className="flex h-5 items-center justify-center gap-1 rounded border border-dashed border-info/50 bg-info/10 px-2"
								>
									<span className="size-1.5 rounded-full bg-info/70" />
									<span className="h-0.5 w-3 bg-info/50" />
									<span className="h-2 w-4 rounded-xs bg-info/60" />
									<span className="h-0.5 w-3 bg-info/50" />
									<span className="size-1.5 rotate-45 bg-info/70" />
								</div>
							)
						}
						if (block === 'math') {
							return (
								<div
									key={block}
									className="flex h-4 items-center justify-center rounded bg-muted/60 font-serif text-[10px] italic text-muted-foreground"
								>
									∑ f(x) = y
								</div>
							)
						}
						if (block === 'table') {
							return (
								<div
									key={block}
									className="grid grid-cols-3 gap-px overflow-hidden rounded border border-border/60 bg-border/60"
								>
									<div className="h-2 bg-muted" />
									<div className="h-2 bg-muted" />
									<div className="h-2 bg-muted" />
									<div className="h-2 bg-card" />
									<div className="h-2 bg-card" />
									<div className="h-2 bg-card" />
								</div>
							)
						}
						if (block === 'button') {
							return (
								<div key={block} className="flex items-center">
									<span className="rounded bg-primary/85 px-2 py-0.5 text-[8px] font-semibold text-primary-foreground">
										+ Add Entry
									</span>
								</div>
							)
						}
						if (block === 'code') {
							return (
								<div key={block} className="h-4 rounded bg-slate-900/85 px-1.5 py-1 dark:bg-slate-800">
									<div className="h-1 w-1/2 rounded-full bg-emerald-400/70" />
								</div>
							)
						}
						if (block === 'checklist') {
							return (
								<div key={block} className="flex items-center gap-1.5">
									<span className="size-2 rounded-xs border border-primary/60 bg-primary/15" />
									<span className="h-1 w-2/5 rounded-full bg-muted-foreground/40" />
								</div>
							)
						}
						return (
							<div key={block} className="flex items-center gap-1">
								<span className="h-1 w-full rounded-full bg-muted-foreground/25" />
							</div>
						)
					})}
				</div>
			</div>
		</div>
	)
}
