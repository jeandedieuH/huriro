import { createFileRoute, Link } from '@tanstack/react-router'
import { HomeLayout } from 'fumadocs-ui/layouts/home'
import { baseOptions } from '@/lib/layout.shared'

export const Route = createFileRoute('/')({
	component: HomePage
})

const cards = [
	['Quickstart', '/quickstart', 'Create a workspace and complete your first task.'],
	['Use Huriro', '/guides', 'Tasks, docs, chat, inbox, agents, search, and mobile.'],
	['Self-host', '/self-host', 'Install, configure, secure, back up, and operate Huriro.'],
	['API reference', '/api', 'Authenticate and explore every REST operation.'],
	['CLI', '/cli', 'Use Huriro from a terminal or coding agent.'],
	['MCP', '/mcp', 'Connect MCP clients with scoped, auditable agent tools.']
] as const

function HomePage() {
	return (
		<HomeLayout {...baseOptions()}>
			<main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-12 px-6 py-16 md:py-24">
				<section className="max-w-3xl">
					<p className="mb-3 text-sm font-medium text-fd-primary">Huriro documentation</p>
					<h1 className="text-balance text-4xl font-semibold tracking-tight md:text-6xl">
						Answers for using, running, and extending Huriro.
					</h1>
					<p className="mt-5 max-w-2xl text-pretty text-lg text-fd-muted-foreground">
						Task-oriented product guides, operator runbooks, and interactive API reference — static, fast, and
						searchable.
					</p>
				</section>
				<section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Documentation sections">
					{cards.map(([title, href, description]) => (
						<Link
							key={href}
							to="/$"
							params={{ _splat: href.slice(1) }}
							className="rounded-xl border border-fd-border bg-fd-card p-5 transition-colors hover:border-fd-primary/50 hover:bg-fd-accent"
						>
							<h2 className="font-medium">{title}</h2>
							<p className="mt-2 text-sm text-fd-muted-foreground">{description}</p>
						</Link>
					))}
				</section>
			</main>
		</HomeLayout>
	)
}
