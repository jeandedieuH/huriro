import type { DesktopConnectionError } from '@huriro/contracts/desktop'

export interface OfflineScreenProps {
	readonly error: DesktopConnectionError | null
	readonly onRetry: () => Promise<void>
	readonly onSwitchServer: () => void
}

export function OfflineScreen({ error, onRetry, onSwitchServer }: OfflineScreenProps) {
	return (
		<section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
			<h1 className="text-lg font-semibold tracking-tight">Unable to reach Huriro</h1>
			<p className="mt-2 text-sm text-muted-foreground">
				{error?.isTlsError
					? 'The server presented an untrusted or invalid TLS certificate. Check your system certificate store or contact your administrator.'
					: 'Check your network connection and verify the server is running, then try again.'}
			</p>

			<div className="mt-5 flex items-center gap-2">
				<button
					type="button"
					onClick={() => void onRetry()}
					className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
				>
					Retry
				</button>
				<button
					type="button"
					onClick={onSwitchServer}
					className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
				>
					Switch server
				</button>
			</div>

			{error ? (
				<details className="mt-5 rounded-xl border border-border bg-background p-3">
					<summary className="cursor-pointer text-xs font-medium text-muted-foreground">
						Network Diagnostics
					</summary>
					<dl className="mt-3 space-y-1.5 text-xs">
						<div className="flex justify-between gap-4">
							<dt className="text-muted-foreground">Host</dt>
							<dd className="truncate font-mono text-foreground">{error.host}</dd>
						</div>
						<div className="flex justify-between gap-4">
							<dt className="text-muted-foreground">Error code</dt>
							<dd className="font-mono text-foreground">{error.code}</dd>
						</div>
						<div className="flex justify-between gap-4">
							<dt className="text-muted-foreground">Reason</dt>
							<dd className="truncate font-mono text-foreground">{error.description}</dd>
						</div>
						<div className="flex justify-between gap-4">
							<dt className="text-muted-foreground">TLS error</dt>
							<dd className="text-foreground">{error.isTlsError ? 'Yes' : 'No'}</dd>
						</div>
						<div className="flex justify-between gap-4">
							<dt className="text-muted-foreground">Time</dt>
							<dd className="font-mono text-foreground">{error.occurredAt}</dd>
						</div>
					</dl>
				</details>
			) : null}
		</section>
	)
}
