import { mt } from '@huriro/i18n/marketing'
import { ArrowRight, FileText, GitPullRequest, Inbox, ListTodo, MessagesSquare } from 'lucide-react'
import { useState } from 'react'
import { GRAPH_EDGES, GRAPH_NODES } from '@/content/landing'
import { cn } from '@/lib/utils'

/**
 * Connected graph (§6.1 S5): email → issue → doc section → chat thread →
 * pull request, edges labelled with the product's real relation types
 * (ADR-0033). Lines are drawn in SVG with percentage coordinates; nodes and
 * labels are HTML, so type never scales or overlaps oddly. Hover/focus/tap a
 * node for the peek card. On mobile the graph degrades to a vertical chain.
 */

const NODE_ICONS = {
	email: Inbox,
	issue: ListTodo,
	doc: FileText,
	chat: MessagesSquare,
	pr: GitPullRequest
} as const

export function ConnectedGraph() {
	return (
		<>
			<GraphCanvas className="hidden md:block" />
			<ChainList className="md:hidden" />
		</>
	)
}

function nodeIcon(key: string) {
	return NODE_ICONS[key as keyof typeof NODE_ICONS] ?? ListTodo
}

function GraphCanvas({ className }: { readonly className?: string }) {
	const [active, setActive] = useState<string | null>(null)
	const nodeByKey = new Map(GRAPH_NODES.map((n) => [n.key, n]))

	return (
		<div className={cn('relative h-80', className)}>
			{/* edge lines — percentage coordinates so they scale with the canvas */}
			<svg className="absolute inset-0 size-full" aria-hidden>
				{GRAPH_EDGES.map((edge) => {
					const from = nodeByKey.get(edge.from)
					const to = nodeByKey.get(edge.to)
					if (!from || !to) return null
					return (
						<line
							key={`${edge.from}-${edge.to}`}
							x1={`${from.x}%`}
							y1={`${from.y}%`}
							x2={`${to.x}%`}
							y2={`${to.y}%`}
							className="stroke-foreground/20"
							strokeWidth={1.5}
							strokeDasharray="4 4"
						/>
					)
				})}
			</svg>
			{/* relation pills at edge midpoints, nudged off the line */}
			{GRAPH_EDGES.map((edge) => {
				const from = nodeByKey.get(edge.from)
				const to = nodeByKey.get(edge.to)
				if (!from || !to) return null
				const midX = (from.x + to.x) / 2 + edge.labelDx
				const midY = (from.y + to.y) / 2 + edge.labelDy
				return (
					<span
						key={`${edge.from}-${edge.to}-label`}
						className="absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-hairline bg-card px-2 py-0.5 font-mono text-[10px] text-muted-foreground shadow-sm"
						style={{ insetInlineStart: `${midX}%`, top: `${midY}%` }}
					>
						{edge.relation}
					</span>
				)
			})}
			{/* nodes: proper cards with icon + type + title, focusable for the peek */}
			{GRAPH_NODES.map((node) => {
				const Icon = nodeIcon(node.key)
				return (
					<button
						key={node.key}
						type="button"
						onMouseEnter={() => setActive(node.key)}
						onMouseLeave={() => setActive(null)}
						onFocus={() => setActive(node.key)}
						onBlur={() => setActive(null)}
						onClick={() => setActive(active === node.key ? null : node.key)}
						className={cn(
							'absolute w-36 -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-card p-2 text-start shadow-sm transition-colors',
							active === node.key ? 'border-brand-ink/40' : 'border-hairline'
						)}
						style={{ insetInlineStart: `${node.x}%`, top: `${node.y}%` }}
					>
						<span className="flex items-center gap-1.5">
							<Icon className="size-3.5 shrink-0 text-brand-ink" aria-hidden />
							<span className="tnum truncate font-mono text-[10px] text-muted-foreground">{node.type}</span>
						</span>
						<span className="mt-1 block truncate text-[11px] font-medium">{node.title}</span>
					</button>
				)
			})}
			{/* peek card: the same peek you get in the product */}
			{active && (
				<div className="pointer-events-none absolute start-1/2 top-0 z-20 w-56 -translate-x-1/2 rounded-lg border border-hairline bg-popover p-3 shadow-float">
					<p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
						{mt('landing.connected.peek')}
					</p>
					<p className="tnum mt-1 font-mono text-xs text-brand-ink">{nodeByKey.get(active)?.type}</p>
					<p className="mt-0.5 text-xs font-medium">{nodeByKey.get(active)?.title}</p>
					<p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
						Linked across the workspace — open it anywhere without losing your place.
					</p>
				</div>
			)}
		</div>
	)
}

/** Mobile fallback: the same graph as a vertical chain (no overlapping layout). */
function ChainList({ className }: { readonly className?: string }) {
	return (
		<ol className={cn('space-y-2', className)}>
			{GRAPH_NODES.map((node, i) => {
				const Icon = nodeIcon(node.key)
				const edge = GRAPH_EDGES.find((e) => e.to === node.key)
				return (
					<li key={node.key} className="flex items-center gap-3">
						<span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-hairline bg-card">
							<Icon className="size-4 text-brand-ink" aria-hidden />
						</span>
						<div className="min-w-0 flex-1 rounded-lg border border-hairline bg-card p-2.5">
							<p className="tnum font-mono text-[10px] text-muted-foreground">{node.type}</p>
							<p className="truncate text-xs font-medium">{node.title}</p>
							{edge && i > 0 ? (
								<p className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
									<ArrowRight className="size-3" aria-hidden /> {edge.relation}
								</p>
							) : null}
						</div>
					</li>
				)
			})}
		</ol>
	)
}
