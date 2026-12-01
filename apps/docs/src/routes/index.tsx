import { createFileRoute, Link } from '@tanstack/react-router'
import { HomeLayout } from 'fumadocs-ui/layouts/home'
import { ArrowRight } from 'lucide-react'
import { baseOptions } from '@/lib/layout.shared'
import { buildHead } from '@/lib/seo'

export const Route = createFileRoute('/')({
	head: () =>
		buildHead({
			title: 'Huriro documentation',
			description:
				'Task-oriented product guides, operator runbooks, API references, CLI documentation, and MCP integration guidance for Huriro.',
			path: '/'
		}),
	component: HomePage
})

const paths = [
	{
		title: 'Use Huriro',
		href: '/guides',
		description: 'Tasks, docs, chat, inbox, agents, search, and mobile workflows.',
		meta: 'For workspace members'
	},
	{
		title: 'Operate Huriro',
		href: '/self-host',
		description: 'Install, configure, secure, monitor, back up, and restore an instance.',
		meta: 'For operators'
	},
	{
		title: 'Build on Huriro',
		href: '/developers',
		description: 'Authentication, errors, webhooks, REST operations, CLI, and MCP tools.',
		meta: 'For developers'
	}
] as const

const directory = [
	{
		heading: 'Product',
		links: [
			['Quickstart', '/quickstart'],
			['Concepts', '/concepts'],
			['Tasks', '/guides/tasks'],
			['Docs collaboration', '/guides/docs-collaboration'],
			['Chat and inbox', '/guides/chat']
		]
	},
	{
		heading: 'Operations',
		links: [
			['Install', '/self-host/install'],
			['Configure', '/self-host/configure'],
			['Operate', '/self-host/operate'],
			['Backup and restore', '/self-host/backup-restore'],
			['Security', '/self-host/security']
		]
	},
	{
		heading: 'Developer',
		links: [
			['Authentication', '/developers/authentication'],
			['API reference', '/api'],
			['Errors', '/developers/errors'],
			['CLI reference', '/cli'],
			['MCP integration', '/mcp']
		]
	}
] as const

function DocsLink({
	href,
	className,
	children
}: {
	readonly href: string
	readonly className?: string
	readonly children: React.ReactNode
}) {
	return (
		<Link to="/$" params={{ _splat: href.slice(1) }} className={className}>
			{children}
		</Link>
	)
}

function HomePage() {
	return (
		<HomeLayout {...baseOptions()}>
			<main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 py-12 md:py-16">
				<section className="grid gap-10 border-b border-fd-border pb-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
					<div className="max-w-2xl">
						<h1 className="text-balance text-4xl font-semibold tracking-[-0.03em] md:text-6xl">
							Answers for using, running, and extending Huriro.
						</h1>
						<p className="mt-5 max-w-xl text-pretty text-lg leading-8 text-fd-muted-foreground">
							Product guides, operator runbooks, and generated references in one static, searchable
							documentation site.
						</p>
						<div className="mt-8 flex flex-wrap items-center gap-3">
							<DocsLink
								href="/quickstart"
								className="inline-flex h-10 items-center rounded-lg bg-fd-primary px-4 text-sm font-medium text-fd-primary-foreground transition-colors hover:bg-fd-primary/90"
							>
								Start the quickstart
							</DocsLink>
							<DocsLink
								href="/api"
								className="inline-flex h-10 items-center rounded-lg border border-fd-border px-4 text-sm font-medium transition-colors hover:bg-fd-accent"
							>
								Browse the API
							</DocsLink>
						</div>
					</div>

					<nav aria-label="Start with your role" className="self-end">
						<h2 className="text-sm font-medium text-fd-muted-foreground">
							Start with the job you need to do
						</h2>
						<div className="mt-3 border-t border-fd-border">
							{paths.map((path) => (
								<DocsLink
									key={path.href}
									href={path.href}
									className="group grid gap-1 border-b border-fd-border py-5 transition-colors hover:bg-fd-accent/40 sm:grid-cols-[1fr_auto] sm:gap-6 sm:px-2"
								>
									<span>
										<span className="block text-base font-medium text-fd-foreground">{path.title}</span>
										<span className="mt-1 block max-w-xl text-sm leading-6 text-fd-muted-foreground">
											{path.description}
										</span>
									</span>
									<span className="flex items-center gap-2 text-sm text-fd-muted-foreground transition-colors group-hover:text-fd-primary">
										<span>{path.meta}</span>
										<ArrowRight
											aria-hidden
											className="size-4 transition-transform group-hover:translate-x-0.5"
										/>
									</span>
								</DocsLink>
							))}
						</div>
					</nav>
				</section>

				<section className="py-10" aria-labelledby="documentation-map">
					<div className="flex flex-wrap items-end justify-between gap-3">
						<h2 id="documentation-map" className="text-2xl font-semibold tracking-tight">
							Documentation map
						</h2>
						<p className="text-sm text-fd-muted-foreground">
							Curated guides plus source-generated references.
						</p>
					</div>
					<div className="mt-8 grid gap-8 md:grid-cols-3">
						{directory.map((group) => (
							<section key={group.heading} aria-labelledby={`group-${group.heading.toLowerCase()}`}>
								<h3
									id={`group-${group.heading.toLowerCase()}`}
									className="text-sm font-medium text-fd-muted-foreground"
								>
									{group.heading}
								</h3>
								<ul className="mt-3 space-y-2 border-t border-fd-border pt-4">
									{group.links.map(([label, href]) => (
										<li key={href}>
											<DocsLink
												href={href}
												className="inline-flex items-center gap-2 text-sm font-medium text-fd-foreground underline-offset-4 hover:text-fd-primary hover:underline"
											>
												{label}
											</DocsLink>
										</li>
									))}
								</ul>
							</section>
						))}
					</div>
				</section>
			</main>
		</HomeLayout>
	)
}
