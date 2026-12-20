/**
 * Full-window local App Lock overlay (desktop-app-v2-plan.md §5.4).
 * Rendered in the local shell while all hosted WebContentsViews are detached.
 */
import type { DesktopAppLockState, DesktopAppLockUnlockInput } from '@huriro/contracts/desktop'
import { type FormEvent, useState } from 'react'

export interface AppLockOverlayProps {
	readonly state: DesktopAppLockState
	readonly onUnlock: (input: DesktopAppLockUnlockInput) => Promise<DesktopAppLockState>
}

export function AppLockOverlay({ state, onUnlock }: AppLockOverlayProps) {
	const [passphrase, setPassphrase] = useState('')
	const [submitting, setSubmitting] = useState(false)
	const supportsBiometric = state.availableMethod === 'touch-id' || state.availableMethod === 'windows-hello'
	const biometricLabel =
		state.availableMethod === 'touch-id' ? 'Unlock with Touch ID' : 'Unlock with Biometrics'

	async function handleBiometric() {
		setSubmitting(true)
		try {
			await onUnlock({ useBiometric: true })
		} finally {
			setSubmitting(false)
		}
	}

	async function handlePassphraseSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault()
		if (!passphrase.trim()) return
		setSubmitting(true)
		try {
			const result = await onUnlock({ passphrase })
			if (result.locked) {
				setPassphrase('')
			}
		} finally {
			setSubmitting(false)
		}
	}

	return (
		<section
			data-testid="desktop-app-lock-overlay"
			className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center text-card-foreground shadow-sm"
		>
			<div className="mx-auto flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
				<svg
					aria-hidden
					className="size-5"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
					strokeLinecap="round"
					strokeLinejoin="round"
				>
					<rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
					<path d="M7 11V7a5 5 0 0 1 10 0v4" />
				</svg>
			</div>

			<h1 className="mt-4 text-lg font-semibold tracking-tight">Huriro is locked</h1>
			<p className="mt-1 text-xs text-muted-foreground">
				Verify your identity to view your workspaces and pending notifications.
			</p>

			{supportsBiometric ? (
				<button
					type="button"
					disabled={submitting}
					onClick={() => void handleBiometric()}
					className="mt-5 w-full rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
				>
					{submitting ? 'Verifying…' : biometricLabel}
				</button>
			) : null}

			{state.hasPassphrase ? (
				<form onSubmit={(e) => void handlePassphraseSubmit(e)} className="mt-4 space-y-2.5 text-left">
					<label htmlFor="app-lock-passphrase" className="block text-xs font-medium text-muted-foreground">
						Passphrase
					</label>
					<input
						id="app-lock-passphrase"
						type="password"
						autoComplete="current-password"
						value={passphrase}
						onChange={(e) => setPassphrase(e.target.value)}
						placeholder="Enter app lock passphrase"
						className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
					/>
					<button
						type="submit"
						disabled={submitting || !passphrase.trim()}
						className="w-full rounded-lg border border-border bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground transition-colors hover:bg-accent disabled:opacity-60"
					>
						{submitting ? 'Unlocking…' : 'Unlock'}
					</button>
				</form>
			) : null}

			{state.error ? (
				<p role="alert" className="mt-3 text-xs font-medium text-destructive">
					{state.error}
				</p>
			) : null}
		</section>
	)
}
