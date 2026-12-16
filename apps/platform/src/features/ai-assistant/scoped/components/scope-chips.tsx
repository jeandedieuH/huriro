import { t } from '@huriro/i18n'
import { X } from 'lucide-react'
import { useId } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface ScopedAiChip {
	readonly id: string
	readonly label: string
	readonly title?: string
	readonly tone?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'danger' | 'info'
	readonly onRemove?: (() => void) | undefined
}

export interface ScopeChipsProps {
	readonly chips: readonly ScopedAiChip[]
	readonly label?: string
	readonly className?: string
}

/** Compact named scope/source chips; removal stays a real button for keyboard and touch users. */
export function ScopeChips({ chips, label, className }: ScopeChipsProps) {
	const labelId = useId()
	if (chips.length === 0) return null

	return (
		<section className={cn('space-y-1.5', className)} aria-labelledby={label ? labelId : undefined}>
			{label ? (
				<p id={labelId} className="text-xs font-medium text-muted-foreground">
					{label}
				</p>
			) : null}
			<ul className="flex flex-wrap gap-1.5">
				{chips.map((chip) => (
					<li key={chip.id} className="flex items-center">
						<Badge
							tone={chip.tone ?? 'secondary'}
							title={chip.title ?? chip.label}
							className="max-w-56 gap-1 px-2 py-1"
						>
							<span className="truncate">{chip.label}</span>
							{chip.onRemove ? (
								<Button
									type="button"
									tone="ghost"
									size="sm"
									aria-label={t('ai.scoped.sources.remove', { label: chip.label })}
									onClick={chip.onRemove}
									className="-my-3 -mr-2 ml-0.5 min-h-11 min-w-11 rounded-sm hover:bg-background/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									<X className="size-3" aria-hidden="true" />
								</Button>
							) : null}
						</Badge>
					</li>
				))}
			</ul>
		</section>
	)
}
