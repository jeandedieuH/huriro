import type { ReactNode } from 'react'
import { TileMark } from '@/components/brand/tile-mark'
import { cn } from '@/lib/utils'

export interface AppFrameProps {
	readonly children: ReactNode
	readonly className?: string
}

/**
 * Stylized app window shell for product mocks (§4.8 #1): traffic-light dots,
 * the tile mark, a command bar, and a labelled sidebar — Inbox, My work, the
 * ENG project, Docs, #eng, Mail — so the frame reads as a real product at
 * rest, not a skeleton. Semantic tokens only; never a pixel copy of the app.
 */
export function AppFrame({ children, className }: AppFrameProps) {
	return (
		<div className={cn('overflow-hidden rounded-xl border border-hairline bg-card shadow-float', className)}>
			<div className="flex h-9 items-center gap-1.5 border-b border-hairline bg-muted/50 px-3">
				<span className="size-2.5 rounded-full bg-foreground/15" aria-hidden />
				<span className="size-2.5 rounded-full bg-foreground/15" aria-hidden />
				<span className="size-2.5 rounded-full bg-foreground/15" aria-hidden />
				<span className="mx-auto flex h-5 w-44 items-center justify-center gap-1.5 rounded-md border border-hairline bg-background/70 font-mono text-[10px] text-muted-foreground">
					<span className="text-[9px]">⌘K</span> Search or command
				</span>
				<span className="size-5 rounded-full bg-brand-ink/25" aria-hidden />
			</div>
			<div className="flex">
				<div
					className="hidden w-36 shrink-0 flex-col border-e border-hairline bg-muted/30 py-2.5 sm:flex"
					aria-hidden
				>
					<div className="flex items-center gap-2 px-3 pb-2.5">
						<TileMark size={16} decorative />
						<span className="text-[11px] font-semibold">Huriro</span>
					</div>
					<SideItem label="Inbox" active />
					<SideItem label="My work" />
					<p className="mt-2.5 px-3 pb-1 text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
						Projects
					</p>
					<SideItem label="ENG" mono />
					<SideItem label="Docs" />
					<p className="mt-2.5 px-3 pb-1 text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
						Channels
					</p>
					<SideItem label="#eng" />
					<SideItem label="Mail" />
				</div>
				<div className="min-w-0 flex-1">{children}</div>
			</div>
		</div>
	)
}

function SideItem({
	label,
	active,
	mono
}: {
	readonly label: string
	readonly active?: boolean
	readonly mono?: boolean
}) {
	return (
		<span
			className={cn(
				'mx-1.5 flex items-center gap-2 rounded-md px-2 py-1 text-[11px]',
				active ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground',
				mono && 'font-mono'
			)}
		>
			<span className={cn('size-1.5 rounded-full', active ? 'bg-brand-ink' : 'bg-foreground/20')} />
			{label}
		</span>
	)
}
