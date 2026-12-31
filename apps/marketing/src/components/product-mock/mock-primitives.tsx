import { cn } from '@/lib/utils'

/**
 * Shared fixture primitives for the code-rendered product mocks (§4.8 #1).
 * The people and work items are demo fixture data — proper-noun style
 * constants, not user-facing copy — and every mock is aria-hidden, so these
 * strings intentionally live here rather than in the i18n catalog.
 * Type inside mocks stays in the 11–13px range (§4.8) with real hierarchy:
 * hairline borders, layered surfaces, muted metadata.
 */

export interface Person {
	readonly name: string
	readonly initials: string
	readonly portrait?: string
	/** tailwind bg class for the avatar chip — muted, theme-aware */
	readonly chip: string
}

export const PEOPLE = {
	amara: {
		name: 'Amara',
		initials: 'A',
		chip: 'bg-brand-ink/25 text-brand-ink',
		portrait: '/images/amara.webp'
	},
	kalisa: {
		name: 'Kalisa',
		initials: 'K',
		chip: 'bg-foreground/15 text-foreground',
		portrait: '/images/kalisa.webp'
	},
	uwase: {
		name: 'Uwase',
		initials: 'U',
		chip: 'bg-foreground/12 text-foreground',
		portrait: '/images/uwase.webp'
	},
	jean: {
		name: 'Jean',
		initials: 'J',
		chip: 'bg-brand-ink/18 text-brand-ink',
		portrait: '/images/jean.webp'
	},
	keza: { name: 'Keza', initials: 'K', chip: 'bg-foreground/10 text-foreground' }
} as const satisfies Record<string, Person>

export function Avatar({
	person,
	size = 'sm',
	className
}: {
	readonly person: Person
	readonly size?: 'xs' | 'sm' | 'md'
	readonly className?: string | undefined
}) {
	return (
		<span
			className={cn(
				'flex shrink-0 items-center justify-center rounded-full font-semibold',
				size === 'xs' && 'size-4 text-[8px]',
				size === 'sm' && 'size-5 text-[9px]',
				size === 'md' && 'size-6 text-[10px]',
				person.chip,
				className
			)}
		>
			{person.portrait ? (
				<img
					src={person.portrait}
					alt={person.name}
					width={80}
					height={80}
					className="size-full rounded-full"
				/>
			) : (
				person.initials
			)}
		</span>
	)
}

export function PriorityIcon({ level }: { readonly level: 'urgent' | 'high' | 'medium' | 'low' }) {
	// signal-bar priority glyphs like real trackers
	const bars = level === 'urgent' ? 4 : level === 'high' ? 3 : level === 'medium' ? 2 : 1
	return (
		<span className="flex items-end gap-px" aria-hidden>
			{[1, 2, 3].map((bar) => (
				<span
					key={bar}
					className={cn('w-0.5 rounded-sm', bar === 1 ? 'h-1' : bar === 2 ? 'h-1.5' : 'h-2', {
						'bg-foreground/60': bar <= bars,
						'bg-foreground/15': bar > bars
					})}
				/>
			))}
		</span>
	)
}

export function LabelChip({
	children,
	tone = 'muted'
}: {
	readonly children: string
	readonly tone?: 'muted' | 'brand'
}) {
	return (
		<span
			className={cn(
				'rounded px-1 py-px text-[9px] font-medium leading-relaxed',
				tone === 'brand' ? 'bg-brand-ink/10 text-brand-ink' : 'bg-muted text-muted-foreground'
			)}
		>
			{children}
		</span>
	)
}

/** A board card the way the real product renders it: id, title, meta row. */
export function TaskCard({
	id,
	title,
	assignee,
	priority = 'medium',
	labels,
	done,
	className
}: {
	readonly id: string
	readonly title: string
	readonly assignee?: Person
	readonly priority?: 'urgent' | 'high' | 'medium' | 'low'
	readonly labels?: readonly string[]
	readonly done?: boolean
	readonly className?: string | undefined
}) {
	return (
		<div
			className={cn(
				'rounded-md border bg-card p-2 shadow-sm',
				done ? 'border-brand-ink/30' : 'border-hairline',
				className
			)}
		>
			<div className="flex items-center gap-1.5">
				<PriorityIcon level={priority} />
				<span className="tnum font-mono text-[9px] text-muted-foreground">{id}</span>
				{assignee ? <Avatar person={assignee} size="xs" className="ms-auto" /> : null}
			</div>
			<p className="mt-1 text-[11px] font-medium leading-snug">{title}</p>
			{labels && labels.length > 0 ? (
				<div className="mt-1.5 flex flex-wrap gap-1">
					{labels.map((label) => (
						<LabelChip key={label} tone={label === 'sync' ? 'brand' : 'muted'}>
							{label}
						</LabelChip>
					))}
				</div>
			) : null}
		</div>
	)
}
