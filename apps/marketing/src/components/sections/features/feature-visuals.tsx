import {
	BellRing,
	FileText,
	Inbox,
	ListTodo,
	MessagesSquare,
	Search,
	ShieldCheck,
	Smartphone
} from 'lucide-react'
import { ApprovalCardMock } from '@/components/product-mock/approval-card-mock'
import { Avatar, IssueCard, PEOPLE } from '@/components/product-mock/mock-primitives'
import { BoardMock, ChatMock, DocMock, InboxMock } from '@/components/product-mock/pillar-mocks'
import { TerminalMock } from '@/components/product-mock/terminal-mock'
import type { FeatureVisual } from '@/content/features'

/**
 * Code-rendered visuals for the features page (§6.2). Pillar sections reuse
 * the realistic pillar mocks; the remaining sections get purpose-built mocks
 * in the same fixture language (named people, real-looking work items).
 * Everything here is decorative — sections wrap visuals in aria-hidden.
 */

export function visualFor(visual: FeatureVisual): () => React.JSX.Element {
	switch (visual) {
		case 'tasks':
			return BoardMock
		case 'docs':
			return DocMock
		case 'chat':
			return ChatMock
		case 'inbox':
			return InboxMock
		case 'agents':
			return AgentsVisual
		case 'search':
			return SearchMock
		case 'automations':
			return AutomationsMock
		case 'mobile':
			return MobileMock
		case 'security':
			return SecurityMock
	}
}

function AgentsVisual() {
	return (
		<div className="space-y-3 p-3">
			<TerminalMock className="shadow-none" />
			<ApprovalCardMock className="shadow-none" />
		</div>
	)
}

function SearchMock() {
	return (
		<div className="p-3">
			<div className="flex items-center gap-2 rounded-lg border border-hairline bg-background px-3 py-2">
				<Search className="size-3.5 text-muted-foreground" aria-hidden />
				<span className="text-[12px] text-foreground">retry</span>
				<span className="h-3.5 w-px animate-pulse bg-brand-ink" aria-hidden />
				<span className="ms-auto rounded border border-hairline px-1 font-mono text-[9px] text-muted-foreground">
					⌘K
				</span>
			</div>
			<ul className="mt-2 space-y-1">
				<ResultRow
					icon={<ListTodo className="size-3.5 text-brand-ink" aria-hidden />}
					type="ENG-143"
					title="Rate-limit retries"
					meta="In progress · High"
				/>
				<ResultRow
					icon={<FileText className="size-3.5 text-brand-ink" aria-hidden />}
					type="Spec"
					title="Retry policy §2"
					meta="Edited by Amara · 2h ago"
				/>
				<ResultRow
					icon={<MessagesSquare className="size-3.5 text-brand-ink" aria-hidden />}
					type="#eng-platform"
					title="“…backoff never caps on 3G”"
					meta="Kalisa · 09:44"
				/>
				<ResultRow
					icon={<Inbox className="size-3.5 text-brand-ink" aria-hidden />}
					type="Email"
					title="Checkout fails on retry"
					meta="Aline — Kigali Tech"
				/>
			</ul>
		</div>
	)
}

function ResultRow({
	icon,
	type,
	title,
	meta
}: {
	readonly icon: React.ReactNode
	readonly type: string
	readonly title: string
	readonly meta: string
}) {
	return (
		<li className="flex items-center gap-2.5 rounded-md border border-hairline bg-card px-2.5 py-2">
			{icon}
			<div className="min-w-0 flex-1">
				<p className="truncate text-[11px] font-medium">{title}</p>
				<p className="truncate text-[10px] text-muted-foreground">{meta}</p>
			</div>
			<span className="tnum shrink-0 font-mono text-[9px] text-muted-foreground">{type}</span>
		</li>
	)
}

function AutomationsMock() {
	return (
		<div className="space-y-2 p-3">
			<RuleRow when="Email mentions “billing”" then="Assign to Keza · label finance" active />
			<RuleRow when="Customer thread idle 48h" then="Escalate to #support-leads" active />
			<RuleRow when="Issue created from email" then="Ask Agent to draft a reply" beta />
		</div>
	)
}

function RuleRow({
	when,
	then,
	active,
	beta
}: {
	readonly when: string
	readonly then: string
	readonly active?: boolean
	readonly beta?: boolean
}) {
	return (
		<div className="rounded-lg border border-hairline bg-card p-2.5">
			<div className="flex items-center justify-between">
				<p className="text-[11px] font-medium">{when}</p>
				<span
					className={`rounded px-1.5 py-px text-[9px] font-medium ${beta ? 'bg-warning/15 [color:color-mix(in_oklch,var(--warning)_45%,var(--foreground))]' : 'bg-success/15 [color:color-mix(in_oklch,var(--success)_45%,var(--foreground))]'}`}
				>
					{beta ? 'beta' : active ? 'on' : ''}
				</span>
			</div>
			<p className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
				<span aria-hidden>→</span> {then}
			</p>
		</div>
	)
}

function MobileMock() {
	return (
		<div className="flex items-center justify-center gap-4 p-4">
			{/* phone frame */}
			<div className="w-40 overflow-hidden rounded-2xl border border-hairline bg-background shadow-float">
				<div className="flex h-5 items-center justify-center border-b border-hairline bg-muted/50">
					<span className="h-1 w-8 rounded-full bg-foreground/15" aria-hidden />
				</div>
				<div className="space-y-1.5 p-2">
					<div className="flex items-center gap-1.5 rounded-md border border-hairline bg-card p-1.5">
						<BellRing className="size-3 text-brand-ink" aria-hidden />
						<div className="min-w-0">
							<p className="truncate text-[10px] font-medium">Amara assigned you</p>
							<p className="tnum truncate font-mono text-[9px] text-muted-foreground">ENG-143</p>
						</div>
					</div>
					<IssueCard id="ENG-139" title="Offline queue retries" priority="urgent" labels={['sync']} />
					<div className="flex items-center gap-1.5 px-1">
						<Smartphone className="size-3 text-muted-foreground" aria-hidden />
						<span className="rounded bg-warning/15 px-1 py-px text-[9px] font-medium [color:color-mix(in_oklch,var(--warning)_45%,var(--foreground))]">
							offline — 2 queued
						</span>
					</div>
				</div>
			</div>
		</div>
	)
}

function SecurityMock() {
	return (
		<div className="space-y-1.5 p-3">
			<p className="flex items-center gap-1.5 px-1 pb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
				<ShieldCheck className="size-3.5 text-brand-ink" aria-hidden /> Audit log
			</p>
			<AuditRow who="Uwase" what="approved agent write on ENG-143" when="09:52" />
			<AuditRow who="Agent · for Uwase" what="set priority High on ENG-143" when="09:52" agent />
			<AuditRow who="Kalisa" what="moved ENG-139 to In progress" when="09:31" />
			<AuditRow who="Amara" what="commented on Retry policy §2" when="09:12" />
		</div>
	)
}

function AuditRow({
	who,
	what,
	when,
	agent
}: {
	readonly who: string
	readonly what: string
	readonly when: string
	readonly agent?: boolean
}) {
	return (
		<div className="flex items-center gap-2 rounded-md border border-hairline bg-card px-2.5 py-2">
			<Avatar person={PEOPLE.kalisa} size="xs" className={agent ? 'bg-agent/20 text-agent-ink' : undefined} />
			<div className="min-w-0 flex-1">
				<p className="truncate text-[11px]">
					<span className="font-medium">{who}</span> <span className="text-muted-foreground">{what}</span>
				</p>
			</div>
			<span className="tnum shrink-0 font-mono text-[9px] text-muted-foreground">{when}</span>
		</div>
	)
}
