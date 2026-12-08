import type { BoardGhostProposalDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Check, Sparkles, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export interface BoardGhostBarProps {
	readonly proposals: readonly BoardGhostProposalDto[]
	readonly isReadOnly: boolean
	readonly onAccept: (proposalId: string) => void
	readonly onDiscard: (proposalId: string) => void
}

export function BoardGhostBar({ proposals, isReadOnly, onAccept, onDiscard }: BoardGhostBarProps) {
	const active = proposals[0]
	if (!active || isReadOnly) return null

	return (
		<section
			aria-label={t('whiteboard.ghost.badge')}
			className="pointer-events-auto absolute bottom-20 left-1/2 z-30 flex max-w-[min(92vw,540px)] -translate-x-1/2 items-center gap-3 rounded-xl border border-primary/40 bg-card/95 px-3 py-2 shadow-lg backdrop-blur-md"
		>
			<Badge tone="default" className="shrink-0 gap-1">
				<Sparkles className="size-3" aria-hidden />
				<span>{t('whiteboard.ghost.badge')}</span>
			</Badge>
			<div className="min-w-0 flex-1">
				<p className="truncate text-xs font-medium text-foreground">{active.summary}</p>
				<p className="text-[11px] text-muted-foreground">
					{t('whiteboard.ghost.pending-count', { count: proposals.length })}
				</p>
			</div>
			<div className="flex shrink-0 items-center gap-1.5">
				<Button
					type="button"
					size="sm"
					tone="ghost"
					onClick={() => onDiscard(active.id)}
					className="h-7 gap-1 px-2 text-xs"
				>
					<Trash2 className="size-3.5" aria-hidden />
					<span>{t('whiteboard.ghost.discard')}</span>
				</Button>
				<Button
					type="button"
					size="sm"
					onClick={() => onAccept(active.id)}
					className="h-7 gap-1 px-2.5 text-xs"
				>
					<Check className="size-3.5" aria-hidden />
					<span>{t('whiteboard.ghost.accept')}</span>
				</Button>
			</div>
		</section>
	)
}
