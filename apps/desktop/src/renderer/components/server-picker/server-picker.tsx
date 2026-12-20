import type {
	DesktopAddServerFailureReason,
	DesktopAddServerInput,
	DesktopAddServerResult,
	DesktopServerProfile
} from '@huriro/contracts/desktop'
import { type FormEvent, useState } from 'react'

export interface ServerPickerProps {
	readonly servers: readonly DesktopServerProfile[]
	readonly activeServerId: string | null
	readonly allowLocalHttp: boolean
	readonly allowUserAddedServers?: boolean
	readonly canDismiss: boolean
	readonly onConnect: (serverId: string) => Promise<void>
	readonly onAdd: (input: DesktopAddServerInput) => Promise<DesktopAddServerResult>
	readonly onRemove: (serverId: string, clearData: boolean) => Promise<void>
	readonly onDismiss: () => Promise<void>
}

const ERROR_MESSAGES: Record<DesktopAddServerFailureReason, string> = {
	'invalid-url': 'Enter a valid HTTPS server URL (without credentials).',
	duplicate: 'That server is already in your list.',
	'limit-reached': 'Maximum number of servers reached. Remove one before adding another.',
	'policy-blocked': 'Adding custom servers is disabled by your organization.',
	'cloud-disabled': 'Huriro Cloud is disabled by your organization policy.'
}

export function ServerPicker({
	servers,
	activeServerId,
	allowLocalHttp,
	allowUserAddedServers = true,
	canDismiss,
	onConnect,
	onAdd,
	onRemove,
	onDismiss
}: ServerPickerProps) {
	const [url, setUrl] = useState('')
	const [label, setLabel] = useState('')
	const [error, setError] = useState<string | null>(null)
	const [isAdding, setIsAdding] = useState(false)
	const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null)
	const [clearData, setClearData] = useState(true)

	async function handleAdd(event: FormEvent<HTMLFormElement>) {
		event.preventDefault()
		const trimmedUrl = url.trim()
		if (!trimmedUrl) {
			setError('Enter a server URL to continue.')
			return
		}
		setIsAdding(true)
		setError(null)
		try {
			const trimmedLabel = label.trim()
			const result = await onAdd({
				url: trimmedUrl,
				...(trimmedLabel ? { label: trimmedLabel } : {})
			})
			if (!result.ok) {
				setError(ERROR_MESSAGES[result.reason])
				return
			}
			setUrl('')
			setLabel('')
		} finally {
			setIsAdding(false)
		}
	}

	async function handleConfirmRemove(serverId: string) {
		await onRemove(serverId, clearData)
		setPendingRemoveId(null)
		setClearData(true)
	}

	return (
		<section className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
			<div className="flex items-start justify-between gap-4">
				<div>
					<h1 className="text-lg font-semibold tracking-tight">Choose a Huriro workspace</h1>
					<p className="mt-1 text-sm text-muted-foreground">
						Each server runs in its own isolated session partition.
					</p>
				</div>
				{canDismiss ? (
					<button
						type="button"
						onClick={() => void onDismiss()}
						className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
					>
						Back to workspace
					</button>
				) : null}
			</div>

			<ul className="mt-5 space-y-2" aria-label="Configured Huriro servers">
				{servers.map((server) => {
					const isActive = server.id === activeServerId
					const isConfirming = pendingRemoveId === server.id
					return (
						<li key={server.id} className="rounded-xl border border-border bg-background p-3">
							<div className="flex items-center justify-between gap-3">
								<div className="min-w-0">
									<div className="flex items-center gap-2">
										<span className="truncate text-sm font-medium">{server.label}</span>
										{server.isCloud ? (
											<span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
												Cloud
											</span>
										) : null}
										{server.isManaged ? (
											<span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
												Managed
											</span>
										) : null}
										{server.customCaFingerprint ? (
											<span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
												Custom CA
											</span>
										) : null}
										{isActive ? (
											<span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
												Last used
											</span>
										) : null}
									</div>
									<p className="truncate text-xs text-muted-foreground">{server.origin}</p>
								</div>

								<div className="flex shrink-0 items-center gap-2">
									<button
										type="button"
										onClick={() => void onConnect(server.id)}
										className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
									>
										Connect
									</button>
									{!server.isManaged ? (
										<button
											type="button"
											aria-label={`Remove ${server.label}`}
											onClick={() => setPendingRemoveId(isConfirming ? null : server.id)}
											className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
										>
											Remove
										</button>
									) : null}
								</div>
							</div>

							{isConfirming ? (
								<div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
									<label className="flex items-center gap-2 text-xs text-muted-foreground">
										<input
											type="checkbox"
											checked={clearData}
											onChange={(e) => setClearData(e.target.checked)}
											className="size-3.5 rounded border-border"
										/>
										Also clear cached data and cookies
									</label>
									<div className="flex items-center gap-2">
										<button
											type="button"
											onClick={() => setPendingRemoveId(null)}
											className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent"
										>
											Cancel
										</button>
										<button
											type="button"
											onClick={() => void handleConfirmRemove(server.id)}
											className="rounded-md bg-destructive px-2.5 py-1 text-xs font-medium text-destructive-foreground hover:opacity-90"
										>
											Confirm remove
										</button>
									</div>
								</div>
							) : null}
						</li>
					)
				})}
				{servers.length === 0 ? (
					<li className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
						No servers configured yet. Add a Huriro instance below.
					</li>
				) : null}
			</ul>

			{allowUserAddedServers ? (
				<form onSubmit={(e) => void handleAdd(e)} className="mt-5 space-y-3 border-t border-border pt-5">
					<h2 className="text-sm font-medium">Add self-hosted server</h2>
					<div className="space-y-2">
						<div>
							<label htmlFor="server-url" className="block text-xs font-medium text-muted-foreground">
								Server URL
							</label>
							<input
								id="server-url"
								type="url"
								required
								value={url}
								onChange={(e) => setUrl(e.target.value)}
								placeholder={
									allowLocalHttp
										? 'https://huriro.example.com or http://127.0.0.1:3000'
										: 'https://huriro.example.com'
								}
								className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
							/>
						</div>
						<div>
							<label htmlFor="server-label" className="block text-xs font-medium text-muted-foreground">
								Display name (optional)
							</label>
							<input
								id="server-label"
								type="text"
								maxLength={80}
								value={label}
								onChange={(e) => setLabel(e.target.value)}
								placeholder="Acme HQ"
								className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
							/>
						</div>
					</div>

					{error ? (
						<p role="alert" className="text-xs font-medium text-destructive">
							{error}
						</p>
					) : null}

					{allowLocalHttp ? (
						<p className="text-xs text-muted-foreground">
							Development mode: loopback HTTP (<code className="font-mono">localhost</code> /{' '}
							<code className="font-mono">127.0.0.1</code>) is allowed.
						</p>
					) : null}

					<button
						type="submit"
						disabled={isAdding}
						className="w-full rounded-lg border border-border bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground transition-colors hover:bg-accent disabled:opacity-60"
					>
						{isAdding ? 'Adding…' : 'Add server'}
					</button>
				</form>
			) : (
				<div className="mt-5 rounded-xl border border-border bg-muted/40 p-3 text-center text-xs text-muted-foreground">
					Server connections are managed by your organization.
				</div>
			)}
		</section>
	)
}
