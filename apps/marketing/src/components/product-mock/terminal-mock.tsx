import { cn } from '@/lib/utils'

/**
 * Terminal mock (§6.1 S7 left): an MCP client connecting via OAuth, then a
 * CLI query with typed-out output. Commands/output are product literals —
 * constants, not catalog copy.
 */
const LINES: readonly { readonly text: string; readonly kind: 'cmd' | 'out' | 'ok' }[] = [
	{ text: '$ claude mcp add huriro --transport oauth', kind: 'cmd' },
	{ text: '✓ OAuth handshake complete — scopes: read, write:approved', kind: 'ok' },
	{ text: '$ huriro issue list --assignee me', kind: 'cmd' },
	{ text: 'ENG-142  Rate-limit retries        In progress   High', kind: 'out' },
	{ text: 'ENG-143  Import fails on CSV       Backlog       Medium', kind: 'out' },
	{ text: 'ENG-147  Inline math in specs     Todo          Low', kind: 'out' }
]

export function TerminalMock({ className }: { readonly className?: string }) {
	return (
		<div className={cn('overflow-hidden rounded-xl border border-hairline bg-card shadow-float', className)}>
			<div className="flex h-7 items-center gap-1.5 border-b border-hairline bg-muted/50 px-3">
				<span className="size-2 rounded-full bg-foreground/15" aria-hidden />
				<span className="size-2 rounded-full bg-foreground/15" aria-hidden />
				<span className="size-2 rounded-full bg-foreground/15" aria-hidden />
			</div>
			<div className="space-y-1.5 overflow-hidden p-3.5 font-mono text-[11px] leading-relaxed">
				{LINES.map((line) => (
					<p
						key={line.text}
						className={cn(
							'whitespace-nowrap',
							line.kind === 'cmd' && 'text-foreground',
							line.kind === 'out' && 'tnum text-muted-foreground',
							line.kind === 'ok' && 'text-agent-ink'
						)}
					>
						{line.text}
					</p>
				))}
				<span className="inline-block h-3 w-1.5 animate-pulse bg-foreground/50" aria-hidden />
			</div>
		</div>
	)
}
