import { mt } from '@huriro/i18n/marketing'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@huriro/ui/tabs'
import { Link } from '@tanstack/react-router'
import {
	ChartNoAxesGantt,
	CircleCheckBig,
	FileText,
	Inbox,
	List,
	MessagesSquare,
	PanelsTopLeft,
	Rocket,
	SlidersHorizontal,
	SquareKanban
} from 'lucide-react'
import { useState } from 'react'
import { TileMark } from '@/components/brand/tile-mark'
import { cn } from '@/lib/utils'
import { Avatar, PEOPLE } from './mock-primitives'
import { ProjectBoard, ProjectRows, TASKS } from './project-views'

const members = [PEOPLE.amara, PEOPLE.jean, PEOPLE.uwase, PEOPLE.kalisa]
const views = [
	{ key: 'board', Icon: SquareKanban },
	{ key: 'list', Icon: List },
	{ key: 'timeline', Icon: ChartNoAxesGantt }
] as const

/** All views use the same six tasks, so a filter survives changing the layout. */
export function WorkspacePreview() {
	const [owner, setOwner] = useState('')
	const tasks = owner ? TASKS.filter((task) => task.owner.name === owner) : TASKS

	return (
		<section
			aria-label={mt('preview.label')}
			className="flex overflow-hidden rounded-2xl bg-card text-card-foreground shadow-sm ring-1 ring-hairline"
		>
			<WorkspaceSidebar />
			<Tabs defaultValue="board" className="min-w-0 flex-1">
				<div className="flex items-center gap-2.5 px-4 pt-5 md:px-6 md:pt-6">
					<span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-ink/10 text-brand-ink">
						<Rocket className="size-4.5" aria-hidden />
					</span>
					<h2 className="text-base font-semibold tracking-tight sm:text-xl">{mt('preview.launch')}</h2>
					<div className="ms-auto hidden -space-x-1.5 min-[370px]:flex" aria-hidden>
						{members.map((person) => (
							<Avatar person={person} key={person.name} size="md" className="ring-2 ring-card" />
						))}
					</div>
				</div>
				<div className="mt-3 flex items-center justify-between gap-1 border-b border-hairline ps-2 pe-3 sm:px-6">
					<TabsList className="h-11 gap-0 bg-transparent p-0 sm:gap-4" aria-label={mt('preview.views')}>
						{views.map(({ key, Icon }) => (
							<TabsTrigger
								key={key}
								value={key}
								className="h-full gap-1.5 rounded-none border-b-2 border-transparent px-1.5 text-xs transition-colors data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-brand-ink data-[state=active]:shadow-none sm:text-[0.8125rem]"
							>
								<Icon className="hidden size-4 min-[400px]:block" aria-hidden />
								{mt(`preview.${key}`)}
							</TabsTrigger>
						))}
					</TabsList>
					<label
						className={cn(
							'relative flex min-h-8 items-center gap-1.5 rounded-lg border border-hairline px-2 text-xs font-medium max-sm:min-h-10 hover:bg-accent focus-within:ring-2 focus-within:ring-ring',
							owner && 'bg-brand-ink/10 text-brand-ink'
						)}
					>
						<SlidersHorizontal className="size-3.5" aria-hidden />
						<span className="hidden sm:inline">{owner || mt('preview.all')}</span>
						<select
							aria-label={mt('preview.filter')}
							className="absolute inset-0 size-full text-base opacity-0"
							value={owner}
							onChange={(event) => setOwner(event.target.value)}
						>
							<option value="">{mt('preview.everyone')}</option>
							{members.map(({ name }) => (
								<option key={name}>{name}</option>
							))}
						</select>
					</label>
				</div>
				{views.map(({ key }) => (
					<TabsContent key={key} value={key} className="mt-0 min-h-83 bg-surface-2/70">
						{key === 'board' ? (
							<ProjectBoard tasks={tasks} />
						) : (
							<ProjectRows tasks={tasks} timeline={key === 'timeline'} />
						)}
					</TabsContent>
				))}
			</Tabs>
		</section>
	)
}

const links = [
	{ key: 'inbox', Icon: Inbox },
	{ key: 'tasks', Icon: CircleCheckBig },
	{ key: 'docs', Icon: FileText },
	{ key: 'chat', Icon: MessagesSquare }
] as const

function WorkspaceSidebar() {
	return (
		<div className="hidden w-1/5 min-w-44 max-w-52 flex-col gap-1 border-e border-hairline bg-surface-2 px-3 py-6 text-[0.8125rem] font-medium lg:flex">
			<div className="mb-5 flex items-center gap-2 px-2 text-[1.0625rem] font-semibold tracking-tight">
				<TileMark size={22} /> Huriro
				<PanelsTopLeft aria-hidden className="ms-auto size-4 text-muted-foreground" />
			</div>
			<p className="mb-1 px-2 text-xs text-muted-foreground">{mt('preview.workspace')}</p>
			{links.map(({ key, Icon }) => (
				<Link
					key={key}
					to="/features"
					hash={key}
					className="flex min-h-9 items-center gap-2.5 rounded-lg px-2 text-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
				>
					<Icon className="size-4" aria-hidden />
					{mt(`menu.pillar.${key}`)}
					{key === 'inbox' && (
						<span className="ms-auto rounded-md bg-muted px-1.5 text-xs" aria-hidden>
							3
						</span>
					)}
				</Link>
			))}
			<p className="mt-5 mb-1 px-2 text-xs text-muted-foreground">{mt('preview.projects')}</p>
			<div className="flex items-center gap-2.5 rounded-lg bg-brand-ink/8 px-2 py-2.5 text-brand-ink">
				<Rocket className="size-4" aria-hidden /> {mt('preview.launch')}
			</div>
		</div>
	)
}
