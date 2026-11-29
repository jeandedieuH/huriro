import { mt } from '@huriro/i18n/marketing'
import { cn } from '@/lib/utils'

/**
 * ApprovalCard mock (§6.1 S7 right): a diff-style preview of a proposed write
 * with Approve/Reject and attribution — "human approval for writes" made visible.
 */
export function ApprovalCardMock({ className }: { readonly className?: string }) {
	return (
		<div
			className={cn('overflow-hidden rounded-xl border border-agent-ink/25 bg-card shadow-float', className)}
		>
			<div className="flex items-center gap-2 border-b border-hairline px-3.5 py-2.5">
				{/* agent badge — cyan is reserved for agent moments (§4.1) */}
				<span className="rounded bg-agent/15 px-1.5 py-0.5 text-[10px] font-semibold text-agent-ink">
					Agent
				</span>
				<p className="text-xs font-medium">{mt('landing.agents.approval.title')}</p>
			</div>
			<div className="space-y-1 p-3.5 font-mono text-[10.5px] leading-relaxed">
				<p className="text-muted-foreground">+ title: "Rate-limit retries"</p>
				<p className="text-muted-foreground">+ priority: High</p>
				<p className="text-muted-foreground">+ assignee: Kalisa</p>
				<p className="text-muted-foreground">+ labels: backend, reliability</p>
			</div>
			<div className="flex items-center gap-2 border-t border-hairline px-3.5 py-2.5">
				<span className="rounded-md bg-agent-ink px-2.5 py-1 text-[11px] font-medium text-background">
					{mt('landing.agents.approval.approve')}
				</span>
				<span className="rounded-md border border-hairline px-2.5 py-1 text-[11px] text-muted-foreground">
					{mt('landing.agents.approval.reject')}
				</span>
				<span className="ms-auto text-[10px] text-muted-foreground">
					{mt('landing.agents.approval.attribution')}
				</span>
			</div>
		</div>
	)
}
