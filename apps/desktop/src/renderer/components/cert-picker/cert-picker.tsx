/**
 * Local mTLS client certificate picker modal (desktop-app-v2-plan.md §5.2).
 * Lazy-loaded via `React.lazy` in `app.tsx`.
 */
import type { DesktopClientCertPickerState, DesktopClientCertSelection } from '@huriro/contracts/desktop'
import { useState } from 'react'

export interface CertPickerProps {
	readonly state: DesktopClientCertPickerState
	readonly onSelect: (selection: DesktopClientCertSelection) => Promise<void>
	readonly onCancel: () => Promise<void>
}

function formatExpiry(epochSeconds: number): string {
	if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) return 'Unknown'
	try {
		return new Date(epochSeconds * 1000).toLocaleDateString()
	} catch {
		return 'Unknown'
	}
}

export function CertPicker({ state, onSelect, onCancel }: CertPickerProps) {
	const [selectedFp, setSelectedFp] = useState<string>(state.certificates[0]?.fingerprint ?? '')
	const [remember, setRemember] = useState(true)

	return (
		<main className="flex h-screen w-screen flex-col justify-between bg-background p-5 text-foreground">
			<div className="space-y-4 overflow-y-auto">
				<header>
					<h1 className="text-base font-semibold">Select a client certificate</h1>
					<p className="mt-1 text-xs text-muted-foreground">
						<span className="font-mono text-foreground">{state.host}</span> requested mutual TLS
						authentication. Choose a certificate to present.
					</p>
				</header>

				<ul className="space-y-2" aria-label="Available client certificates">
					{state.certificates.map((cert) => {
						const active = cert.fingerprint === selectedFp
						return (
							<li key={cert.fingerprint}>
								<button
									type="button"
									onClick={() => setSelectedFp(cert.fingerprint)}
									className={`w-full rounded-xl border p-3 text-left transition-colors ${
										active
											? 'border-primary bg-primary/5 ring-1 ring-primary'
											: 'border-border bg-card hover:bg-accent/50'
									}`}
								>
									<p className="truncate text-sm font-medium">{cert.subjectName}</p>
									<p className="mt-0.5 truncate text-xs text-muted-foreground">Issuer: {cert.issuerName}</p>
									<div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-muted-foreground">
										<span>Serial: {cert.serialNumber || '—'}</span>
										<span>Expires: {formatExpiry(cert.validExpiry)}</span>
										<span className="truncate">FP: {cert.fingerprint.slice(0, 16)}…</span>
									</div>
								</button>
							</li>
						)
					})}
				</ul>
			</div>

			<footer className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
				<label className="flex items-center gap-2 text-xs text-muted-foreground">
					<input
						type="checkbox"
						checked={remember}
						onChange={(e) => setRemember(e.target.checked)}
						className="size-3.5 rounded border-border"
					/>
					Remember choice for this server
				</label>

				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => void onCancel()}
						className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent"
					>
						Cancel
					</button>
					<button
						type="button"
						disabled={!selectedFp}
						onClick={() => {
							if (!selectedFp) return
							void onSelect({ fingerprint: selectedFp, remember })
						}}
						className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
					>
						Use Certificate
					</button>
				</div>
			</footer>
		</main>
	)
}
