import { mt } from '@huriro/i18n/marketing'
import { Link } from '@tanstack/react-router'
import { CircleCheck, CircleDashed, CircleDot, MessageSquare } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Avatar, PEOPLE, type Person } from './mock-primitives'

const columns = [
	{ key: 'todo', Icon: CircleDashed, color: 'text-muted-foreground' },
	{ key: 'progress', Icon: CircleDot, color: 'text-warning' },
	{ key: 'done', Icon: CircleCheck, color: 'text-success' }
] as const

const labels = {
	design: 'bg-brand-ink/10 text-brand-ink',
	marketing: 'bg-info/15 [color:color-mix(in_oklch,var(--info)_45%,var(--foreground))]',
	engineering: 'bg-success/15 [color:color-mix(in_oklch,var(--success)_45%,var(--foreground))]'
}

interface Task {
	readonly status: (typeof columns)[number]['key']
	readonly title: 'copy' | 'review' | 'page' | 'analytics' | 'research' | 'assets'
	readonly team: keyof typeof labels
	readonly owner: Person
	readonly comments: number
	readonly week: number
}

export const TASKS: readonly Task[] = [
	{ status: 'todo', title: 'copy', team: 'marketing', owner: PEOPLE.uwase, comments: 2, week: 4 },
	{ status: 'todo', title: 'review', team: 'design', owner: PEOPLE.amara, comments: 3, week: 3 },
	{ status: 'progress', title: 'page', team: 'design', owner: PEOPLE.amara, comments: 5, week: 3 },
	{ status: 'progress', title: 'analytics', team: 'engineering', owner: PEOPLE.jean, comments: 1, week: 3 },
	{ status: 'done', title: 'research', team: 'marketing', owner: PEOPLE.kalisa, comments: 4, week: 1 },
	{ status: 'done', title: 'assets', team: 'design', owner: PEOPLE.uwase, comments: 3, week: 2 }
]

interface TasksProps {
	readonly tasks: readonly Task[]
}

export function ProjectBoard({ tasks }: TasksProps) {
	return (
		// Cards link to the feature deep-dive so the scrollable board keeps focusable content (axe scrollable-region-focusable).
		<div className="flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto p-4 sm:grid sm:grid-cols-3 sm:gap-4 sm:p-5">
			{columns.map(({ key, Icon, color }) => {
				const items = tasks.filter((task) => task.status === key)
				if (!items.length) return null
				return (
					<div key={key} className="flex min-w-0 shrink-0 snap-start flex-col gap-3 max-sm:w-[85%]">
						<h3 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
							<Icon className={cn('size-4', color)} aria-hidden />
							{mt(`preview.${key}`)}
							<span className="rounded-md bg-foreground/5 px-1.5 text-xs font-medium text-muted-foreground">
								{items.length}
							</span>
						</h3>
						{items.map((task) => (
							<div key={task.title} className="rounded-xl border border-hairline bg-card p-3.5 shadow-xs">
								<span
									className={cn(
										'inline-block rounded-md px-2 py-1 text-[0.6875rem] font-medium',
										labels[task.team]
									)}
								>
									{mt(`preview.${task.team}`)}
								</span>
								<p className="mt-2.5 text-sm font-medium tracking-tight">
									<Link
										to="/features"
										hash="tasks"
										className="rounded-sm outline-offset-2 transition-colors hover:text-brand-ink"
									>
										{mt(`preview.${task.title}`)}
									</Link>
								</p>
								<div className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
									<MessageSquare className="size-3.5" aria-hidden />
									<span aria-hidden>{task.comments}</span>
									<span className="sr-only">{mt('preview.comments', { count: task.comments })}</span>
									<Avatar person={task.owner} className="ms-auto" />
								</div>
							</div>
						))}
					</div>
				)
			})}
		</div>
	)
}

export function ProjectRows({ tasks, timeline }: TasksProps & { readonly timeline: boolean }) {
	const rows = timeline ? tasks.toSorted((a, b) => a.week - b.week) : tasks
	return (
		<ul className="divide-y divide-hairline px-4 py-2 sm:px-6">
			{rows.map((task) => (
				<li key={task.title} className="flex min-h-13 items-center gap-3 py-2 text-xs sm:text-sm">
					<Avatar person={task.owner} />
					<span className="flex-1 font-medium">{mt(`preview.${task.title}`)}</span>
					{timeline ? (
						<span className="grid w-1/3 grid-cols-4 sm:w-1/2">
							<span
								className="whitespace-nowrap rounded-md bg-brand-ink/10 px-2 py-1 text-center text-xs text-brand-ink max-sm:col-span-full sm:col-start-(--week)"
								style={{ '--week': task.week } as React.CSSProperties}
							>
								{mt('preview.week', { number: task.week })}
							</span>
						</span>
					) : (
						<span className="text-muted-foreground">{mt(`preview.${task.status}`)}</span>
					)}
				</li>
			))}
		</ul>
	)
}
