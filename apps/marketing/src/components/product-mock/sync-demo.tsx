import { mt } from '@huriro/i18n/marketing'
import { useState } from 'react'
import { IssueCard, PEOPLE } from './mock-primitives'

/**
 * Speed mini-demo (§6.1 S6): two side-by-side "browsers". Moving a card in
 * yours makes it appear in the teammate's, with a ms counter — a SIMULATED
 * latency chosen small enough to feel instant, and labelled as simulated
 * because no real sync has been measured yet (claims register is empty).
 * The offline toggle queues the write with a pending badge until reconnect.
 */

const SIMULATED_SYNC_MS = 120

export function SyncDemo() {
	const [moved, setMoved] = useState(false)
	const [offline, setOffline] = useState(false)
	const [pending, setPending] = useState(false)
	const [lastSync, setLastSync] = useState<number | null>(null)

	function moveCard() {
		if (offline) {
			// queued locally — reconciles when the network comes back
			setPending(true)
			return
		}
		setMoved(true)
		setLastSync(SIMULATED_SYNC_MS)
	}

	function toggleOffline() {
		if (offline && pending) {
			// reconnecting reconciles the queue
			setPending(false)
			setMoved(true)
			setLastSync(SIMULATED_SYNC_MS)
		}
		setOffline(!offline)
	}

	return (
		<div>
			<div className="mb-3 flex flex-wrap items-center gap-2">
				<button
					type="button"
					onClick={moveCard}
					className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
				>
					{mt('landing.speed.move-card')}
				</button>
				<button
					type="button"
					onClick={toggleOffline}
					aria-pressed={offline}
					className="rounded-md border border-hairline px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
				>
					{offline ? mt('landing.speed.go-online') : mt('landing.speed.go-offline')}
				</button>
				<span className="ms-auto rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
					{mt('landing.speed.simulated')}
				</span>
			</div>
			<div className="grid gap-3 sm:grid-cols-2">
				<MiniBrowser label={mt('landing.speed.you')}>
					<CardStrip done={moved || pending} pending={pending} />
				</MiniBrowser>
				<MiniBrowser label={mt('landing.speed.teammate')}>
					<CardStrip done={moved} pending={false} />
				</MiniBrowser>
			</div>
			<p className="tnum mt-3 font-mono text-xs text-muted-foreground" aria-live="polite">
				{lastSync !== null ? `+${lastSync} ms` : '—'}
			</p>
		</div>
	)
}

function MiniBrowser({ label, children }: { readonly label: string; readonly children: React.ReactNode }) {
	return (
		<div className="overflow-hidden rounded-lg border border-hairline bg-card">
			<div className="flex h-6 items-center gap-1.5 border-b border-hairline bg-muted/50 px-2.5">
				<span className="size-1.5 rounded-full bg-foreground/15" aria-hidden />
				<span className="text-[10px] text-muted-foreground">{label}</span>
			</div>
			<div className="p-2.5">{children}</div>
		</div>
	)
}

function CardStrip({ done, pending }: { readonly done: boolean; readonly pending: boolean }) {
	// a real board column at rest — the moved card is the same one everywhere
	return (
		<div className="rounded-md bg-muted/50 p-1.5">
			<p className="mb-1.5 flex items-center justify-between text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
				{done ? 'Done' : 'In progress'}
				{pending && (
					<span className="rounded bg-warning/15 px-1.5 py-0.5 text-[9px] font-medium normal-case [color:color-mix(in_oklch,var(--warning)_45%,var(--foreground))]">
						{mt('landing.speed.pending')}
					</span>
				)}
			</p>
			<div className="transition-all duration-500 ease-(--ease-showcase)">
				<IssueCard
					id="ENG-139"
					title="Offline queue retries"
					assignee={PEOPLE.kalisa}
					priority="urgent"
					labels={['sync']}
					done={done}
				/>
			</div>
			<div className="mt-1.5 opacity-80">
				<IssueCard id="ENG-144" title="Thread read states" assignee={PEOPLE.amara} priority="medium" />
			</div>
		</div>
	)
}
