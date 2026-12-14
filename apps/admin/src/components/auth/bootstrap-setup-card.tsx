import { Button } from '@huriro/ui/button'
import { Input } from '@huriro/ui/input'
import { ShieldPlus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { AdminApiError, adminApi } from '@/lib/api'

export interface BootstrapSetupCardProps {
	readonly hasBootstrapToken: boolean
	readonly onCompleted: (password?: string) => void
	readonly onSwitchToSignIn: () => void
}

/**
 * First-admin bootstrap registration card shown only when zero active
 * `platform_admins` exist in the database.
 */
export function BootstrapSetupCard({
	hasBootstrapToken,
	onCompleted,
	onSwitchToSignIn
}: BootstrapSetupCardProps) {
	const [token, setToken] = useState('')
	const [displayName, setDisplayName] = useState('')
	const [email, setEmail] = useState('')
	const [password, setPassword] = useState('')
	const [confirmPassword, setConfirmPassword] = useState('')
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	async function handleSubmit(e: FormEvent) {
		e.preventDefault()
		if (pending) return
		if (password.length < 8) {
			setError('Password must be at least 8 characters')
			return
		}
		if (password !== confirmPassword) {
			setError('Passwords do not match')
			return
		}
		setPending(true)
		setError(null)
		try {
			const cleanEmail = email.trim()
			await adminApi.completeBootstrap({
				token: token.trim(),
				email: cleanEmail,
				displayName: displayName.trim(),
				password
			})
			await adminApi.signInEmail({ email: cleanEmail, password })
			onCompleted(password)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Failed to create initial super admin')
		} finally {
			setPending(false)
		}
	}

	return (
		<div className="space-y-4">
			<div className="rounded-lg border border-border bg-surface-1 p-3 text-xs text-muted-foreground">
				{hasBootstrapToken ? (
					<p>
						No platform admin exists yet. Enter the one-time bootstrap token printed in the server terminal
						(or issue a new one with <code>bun run admin-bootstrap-token</code>) to register the first{' '}
						<code>super_admin</code>.
					</p>
				) : (
					<div className="space-y-1.5">
						<p className="font-medium text-foreground">No admin bootstrap token is active yet.</p>
						<p>Run either command on the server host:</p>
						<pre className="overflow-x-auto rounded bg-background p-2 font-mono text-[11px] text-foreground">
							bun run admin-bootstrap-token
						</pre>
						<p>Or create the admin directly via CLI:</p>
						<pre className="overflow-x-auto rounded bg-background p-2 font-mono text-[11px] text-foreground">
							bun --cwd apps/server src/index.ts create-admin --email ops@huriro.xyz --password ...
						</pre>
					</div>
				)}
			</div>

			<form onSubmit={handleSubmit} className="space-y-3">
				<div className="space-y-1.5">
					<label htmlFor="bootstrap-token" className="text-xs font-medium">
						One-Time Bootstrap Token
					</label>
					<Input
						id="bootstrap-token"
						type="password"
						autoComplete="off"
						value={token}
						onChange={(e) => setToken(e.target.value)}
						placeholder="Paste bootstrap token"
						required
					/>
				</div>

				<div className="space-y-1.5">
					<label htmlFor="bootstrap-name" className="text-xs font-medium">
						Full Name
					</label>
					<Input
						id="bootstrap-name"
						type="text"
						autoComplete="name"
						value={displayName}
						onChange={(e) => setDisplayName(e.target.value)}
						placeholder="Platform Lead"
						required
					/>
				</div>

				<div className="space-y-1.5">
					<label htmlFor="bootstrap-email" className="text-xs font-medium">
						Staff Email
					</label>
					<Input
						id="bootstrap-email"
						type="email"
						autoComplete="email"
						value={email}
						onChange={(e) => setEmail(e.target.value)}
						placeholder="ops@huriro.xyz"
						required
					/>
				</div>

				<div className="space-y-1.5">
					<label htmlFor="bootstrap-password" className="text-xs font-medium">
						Password (min 8 characters)
					</label>
					<Input
						id="bootstrap-password"
						type="password"
						autoComplete="new-password"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
						minLength={8}
						required
					/>
				</div>

				<div className="space-y-1.5">
					<label htmlFor="bootstrap-confirm" className="text-xs font-medium">
						Confirm Password
					</label>
					<Input
						id="bootstrap-confirm"
						type="password"
						autoComplete="new-password"
						value={confirmPassword}
						onChange={(e) => setConfirmPassword(e.target.value)}
						minLength={8}
						required
					/>
				</div>

				{error ? (
					<p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
						{error}
					</p>
				) : null}

				<Button type="submit" className="w-full" loading={pending}>
					<ShieldPlus className="size-4" aria-hidden />
					Create Super Admin &amp; Continue
				</Button>
			</form>

			<Button type="button" tone="ghost" size="sm" className="w-full text-xs" onClick={onSwitchToSignIn}>
				Already created an admin via CLI? Sign in instead
			</Button>
		</div>
	)
}
