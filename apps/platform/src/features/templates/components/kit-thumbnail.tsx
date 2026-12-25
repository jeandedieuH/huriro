import type { StarterKitDef } from '@huriro/domain'
import { Database, FileText, Layers, PenTool } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface KitTemplateThumbnailProps {
	readonly kit: StarterKitDef
	readonly size?: 'sm' | 'lg'
	readonly className?: string
}

/**
 * Layered 3-artifact card showing how a Starter Kit wires a Hub Doc,
 * embedded Whiteboard, and linked Database together automatically.
 */
export function KitTemplateThumbnail({ kit, size = 'sm', className }: KitTemplateThumbnailProps) {
	const isLg = size === 'lg'

	return (
		<div
			className={cn(
				'relative flex w-full flex-col justify-between overflow-hidden rounded-lg border border-primary/25 bg-gradient-to-br from-primary/8 via-card to-info/10 p-3 shadow-xs',
				isLg ? 'h-48 p-4' : 'h-32',
				className
			)}
		>
			<div className="flex items-center justify-between gap-2">
				<span className={cn('leading-none', isLg ? 'text-2xl' : 'text-lg')} aria-hidden>
					{kit.emoji}
				</span>
				<span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-background/85 px-2 py-0.5 text-[9px] font-semibold text-primary backdrop-blur-xs">
					<Layers className="size-2.5" aria-hidden />
					3-in-1 Live Kit
				</span>
			</div>

			{/* Connected 3-surface strip */}
			<div className="grid grid-cols-3 gap-1.5">
				<div className="flex flex-col gap-1 rounded-md border border-border/70 bg-card/95 p-1.5 shadow-2xs">
					<FileText className="size-3 text-primary" aria-hidden />
					<span className="truncate text-[9px] font-medium text-foreground">Hub Doc</span>
				</div>
				<div className="flex flex-col gap-1 rounded-md border border-border/70 bg-card/95 p-1.5 shadow-2xs">
					<PenTool className="size-3 text-info" aria-hidden />
					<span className="truncate text-[9px] font-medium text-foreground">Board</span>
				</div>
				<div className="flex flex-col gap-1 rounded-md border border-border/70 bg-card/95 p-1.5 shadow-2xs">
					<Database className="size-3 text-success" aria-hidden />
					<span className="truncate text-[9px] font-medium text-foreground">Database</span>
				</div>
			</div>
		</div>
	)
}
