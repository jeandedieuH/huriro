import { Avatar, IssueCard, LabelChip, PEOPLE } from './mock-primitives'

/**
 * Static stylized mocks for the pillars showcase (§6.1 S4) — code-rendered,
 * theme-aware, realistic content at rest: named people, real-looking issue
 * titles, timestamps, hierarchy. Not pixel copies of the app (§4.8 #1).
 * All decorative: wrapped in aria-hidden by the showcase.
 */

export function BoardMock() {
	return (
		<div className="grid grid-cols-3 gap-2 p-3">
			<div className="rounded-lg bg-muted/50 p-2">
				<ColumnHead title="Todo" count={3} />
				<div className="space-y-1.5">
					<IssueCard
						id="ENG-152"
						title="Rate-limit public API"
						assignee={PEOPLE.jean}
						priority="high"
						labels={['api']}
					/>
					<IssueCard id="ENG-157" title="Import mapping for Jira epics" priority="medium" />
				</div>
			</div>
			<div className="rounded-lg bg-muted/50 p-2">
				<ColumnHead title="In progress" count={2} />
				<div className="space-y-1.5">
					<IssueCard
						id="ENG-139"
						title="Offline queue retries"
						assignee={PEOPLE.kalisa}
						priority="urgent"
						labels={['sync']}
					/>
					<IssueCard
						id="ENG-144"
						title="Thread read states"
						assignee={PEOPLE.amara}
						priority="medium"
						labels={['chat']}
					/>
				</div>
			</div>
			<div className="rounded-lg bg-muted/50 p-2">
				<ColumnHead title="Done" count={4} />
				<div className="space-y-1.5">
					<IssueCard
						id="ENG-131"
						title="Passkey enrollment flow"
						assignee={PEOPLE.uwase}
						done
						labels={['auth']}
					/>
					<IssueCard id="ENG-128" title="S3 backup schedule" done priority="low" />
				</div>
			</div>
		</div>
	)
}

function ColumnHead({ title, count }: { readonly title: string; readonly count: number }) {
	return (
		<p className="mb-2 flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
			{title}
			<span className="tnum rounded bg-background/70 px-1 font-mono text-[9px]">{count}</span>
		</p>
	)
}

export function DocMock() {
	return (
		<div className="p-4">
			<div className="mb-1 flex items-center justify-end gap-1">
				<Avatar person={PEOPLE.amara} size="xs" />
				<Avatar person={PEOPLE.uwase} size="xs" />
			</div>
			<h3 className="text-[13px] font-semibold tracking-tight">Retry policy</h3>
			<p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
				Failed writes retry with exponential backoff. The queue persists in IndexedDB, so a restart never
				loses a pending change.
			</p>
			<div className="relative mt-2">
				{/* inline comment bubble anchored to the second paragraph */}
				<div className="absolute -end-1 top-0 w-36 rounded-md border border-hairline bg-popover p-2 shadow-sm">
					<div className="flex items-center gap-1.5">
						<Avatar person={PEOPLE.amara} size="xs" />
						<span className="text-[10px] font-medium">Amara</span>
						<span className="ms-auto text-[9px] text-muted-foreground">2h</span>
					</div>
					<p className="mt-1 text-[10px] leading-snug text-muted-foreground">
						Should the cap be 5 retries or unlimited with jitter?
					</p>
				</div>
				<p className="w-3/5 text-[11px] leading-relaxed text-muted-foreground">
					§2 Backoff starts at 250ms and doubles per attempt.{' '}
					{/* suggestion: strikethrough removed, insertion highlighted */}
					<del className="text-destructive decoration-destructive/50">Retry forever</del>{' '}
					<span className="rounded-sm bg-success/15 box-decoration-clone [color:color-mix(in_oklch,var(--success)_45%,var(--foreground))]">
						Cap at five attempts, then surface the conflict in the inbox
					</span>{' '}
					before alerting the author.
				</p>
			</div>
		</div>
	)
}

export function ChatMock() {
	return (
		<div className="space-y-3 p-3">
			<div className="flex gap-2">
				<Avatar person={PEOPLE.uwase} />
				<div className="min-w-0 flex-1">
					<p className="flex items-baseline gap-1.5 text-[11px]">
						<span className="font-medium">Uwase</span>
						<span className="tnum text-[9px] text-muted-foreground">09:41</span>
					</p>
					<p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
						Customer in Kigali hits the retry loop again — screen recording in thread.
					</p>
				</div>
			</div>
			<div className="flex gap-2">
				<Avatar person={PEOPLE.amara} />
				<div className="min-w-0 flex-1">
					<p className="flex items-baseline gap-1.5 text-[11px]">
						<span className="font-medium">Amara</span>
						<span className="tnum text-[9px] text-muted-foreground">09:44</span>
					</p>
					<p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
						That’s{' '}
						<span className="rounded bg-brand-ink/10 px-1 font-mono text-[10px] font-medium text-brand-ink">
							ENG-143
						</span>{' '}
						— assigning to Kalisa now.
					</p>
					{/* thread preview with reply count */}
					<div className="ms-2 mt-1.5 border-s-2 border-hairline ps-2">
						<div className="flex items-center gap-1.5">
							<Avatar person={PEOPLE.kalisa} size="xs" />
							<span className="text-[10px] font-medium">Kalisa</span>
							<span className="text-[9px] text-muted-foreground">
								Can reproduce on 3G — backoff never caps.
							</span>
						</div>
						<button type="button" tabIndex={-1} className="mt-1 text-[10px] font-medium text-brand-ink">
							2 replies
						</button>
					</div>
				</div>
			</div>
		</div>
	)
}

export function InboxMock() {
	return (
		<div className="space-y-1.5 p-3">
			<div className="flex items-center gap-2.5 rounded-lg border border-hairline bg-card p-2.5">
				<Avatar person={{ name: 'Aline', initials: 'A', chip: 'bg-foreground/15 text-foreground' }} />
				<div className="min-w-0 flex-1">
					<div className="flex items-baseline gap-2">
						<span className="text-[11px] font-medium">Aline — Kigali Tech</span>
						<span className="tnum ms-auto text-[9px] text-muted-foreground">09:12</span>
					</div>
					<p className="truncate text-[11px] font-medium">Checkout fails on retry</p>
					<p className="truncate text-[10px] text-muted-foreground">
						When the payment times out, the second attempt charges twice…
					</p>
				</div>
				{/* collision avatars: two teammates in the same thread */}
				<div className="flex shrink-0 flex-col items-end gap-1">
					<span className="flex -space-x-1.5">
						<Avatar person={PEOPLE.amara} size="xs" className="ring-2 ring-card" />
						<Avatar person={PEOPLE.keza} size="xs" className="ring-2 ring-card" />
					</span>
					<span className="rounded bg-brand-ink/10 px-1 text-[9px] font-medium text-brand-ink">
						Amara is replying
					</span>
				</div>
			</div>
			<div className="flex items-center gap-2.5 rounded-lg border border-hairline bg-card p-2.5">
				<Avatar person={{ name: 'Patrick', initials: 'P', chip: 'bg-foreground/12 text-foreground' }} />
				<div className="min-w-0 flex-1">
					<div className="flex items-baseline gap-2">
						<span className="text-[11px] font-medium">Patrick</span>
						<span className="tnum ms-auto text-[9px] text-muted-foreground">08:53</span>
					</div>
					<p className="truncate text-[11px] font-medium">SSO for our team?</p>
					<p className="truncate text-[10px] text-muted-foreground">
						We’re evaluating workspaces and need SAML…
					</p>
				</div>
				<LabelChip>ENG-143</LabelChip>
			</div>
			<div className="flex items-center gap-2.5 rounded-lg border border-hairline bg-card p-2.5">
				<Avatar person={{ name: 'Divine', initials: 'D', chip: 'bg-foreground/10 text-foreground' }} />
				<div className="min-w-0 flex-1">
					<div className="flex items-baseline gap-2">
						<span className="text-[11px] font-medium">Divine</span>
						<span className="tnum ms-auto text-[9px] text-muted-foreground">Tue</span>
					</div>
					<p className="truncate text-[11px]">Invoice for March</p>
					<p className="truncate text-[10px] text-muted-foreground">Could you re-send the receipt for…</p>
				</div>
				<Avatar person={PEOPLE.uwase} size="xs" />
			</div>
		</div>
	)
}
