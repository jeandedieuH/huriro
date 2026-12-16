import type { ProjectStatusDto } from '@huriro/contracts'
import { type MessageId, t } from '@huriro/i18n'
import {
	AlertOctagon,
	ArrowDown,
	ArrowUp,
	CheckCircle2,
	Circle,
	CircleDashed,
	CircleDot,
	Minus,
	XCircle
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const PRIORITY_META: Record<
	number,
	{ labelId: MessageId; tone: 'outline' | 'secondary' | 'info' | 'warning' | 'danger' }
> = {
	0: { labelId: 'tasks.priority.0', tone: 'outline' },
	1: { labelId: 'tasks.priority.1', tone: 'secondary' },
	2: { labelId: 'tasks.priority.2', tone: 'info' },
	3: { labelId: 'tasks.priority.3', tone: 'warning' },
	4: { labelId: 'tasks.priority.4', tone: 'danger' }
}

/**
 * Four ascending bars — filled to the priority level (0–4). Decorative: the
 * adjacent priority label always carries the meaning (§17.10 — never encode by
 * color or shape alone). `bg-current` inherits the badge tone's text color so
 * both active and inactive bars stay legible in light and dark themes.
 */
export function PriorityBars({
	priority,
	className
}: {
	readonly priority: number
	readonly className?: string
}) {
	const value = Number.isFinite(priority) ? Math.max(0, Math.min(4, Math.round(priority))) : 0
	return (
		<span className={cn('inline-flex items-end gap-0.5', className)} aria-hidden>
			{([1, 2, 3, 4] as const).map((level) => (
				<span
					key={level}
					className={cn(
						'w-1 rounded-sm',
						level === 1 ? 'h-1.5' : level === 2 ? 'h-2' : level === 3 ? 'h-2.5' : 'h-3',
						level <= value ? 'bg-current' : 'bg-current/25'
					)}
				/>
			))}
		</span>
	)
}

/** Icon + label always (§17.10 — never encode status or priority by color alone). */
export function PriorityBadge({
	priority,
	showBars = false
}: {
	readonly priority: number
	readonly showBars?: boolean
}) {
	const meta = PRIORITY_META[priority] ?? {
		labelId: 'tasks.priority.0' as MessageId,
		tone: 'outline' as const
	}
	return (
		<Badge tone={meta.tone} className="shrink-0 gap-1.5" data-priority={priority}>
			{showBars ? (
				<PriorityBars priority={priority} />
			) : priority === 4 ? (
				<AlertOctagon className="size-3" aria-hidden />
			) : priority === 3 ? (
				<ArrowUp className="size-3" aria-hidden />
			) : priority === 2 ? (
				<Minus className="size-3" aria-hidden />
			) : priority === 1 ? (
				<ArrowDown className="size-3" aria-hidden />
			) : (
				<CircleDashed className="size-3" aria-hidden />
			)}
			<span>{t(meta.labelId)}</span>
		</Badge>
	)
}

const STATUS_TONE: Record<
	ProjectStatusDto['category'],
	'outline' | 'info' | 'warning' | 'success' | 'danger'
> = {
	backlog: 'outline',
	unstarted: 'info',
	started: 'warning',
	completed: 'success',
	cancelled: 'danger'
}

export function StatusIcon({ category }: { readonly category: ProjectStatusDto['category'] }) {
	switch (category) {
		case 'backlog':
			return <CircleDashed className="size-3.5 text-muted-foreground" aria-hidden />
		case 'unstarted':
			return <Circle className="size-3.5 text-info" aria-hidden />
		case 'started':
			return <CircleDot className="size-3.5 text-warning" aria-hidden />
		case 'completed':
			return <CheckCircle2 className="size-3.5 text-success" aria-hidden />
		case 'cancelled':
			return <XCircle className="size-3.5 text-destructive" aria-hidden />
	}
}

export function StatusBadge({ status }: { readonly status: ProjectStatusDto | undefined }) {
	if (!status) {
		return (
			<Badge tone="outline">
				<CircleDashed className="size-3" aria-hidden />
				<span>—</span>
			</Badge>
		)
	}
	return (
		<Badge tone={STATUS_TONE[status.category]} className="shrink-0">
			<StatusIcon category={status.category} />
			<span>{status.name}</span>
		</Badge>
	)
}
