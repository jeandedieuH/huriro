import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { Input } from '@huriro/ui/input'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { AdminApiError, adminApi } from '@/lib/api'
import { adminEnv } from '@/lib/env'

export interface SignInPageProps {
	readonly blockedCode?: 'mfa_required' | 'admin_forbidden' | 'account_suspended' | 'admin_cloud_only' | null
	readonly onAuthenticated: () => void
	readonly onSignOut?: (() => void) | undefined
}

export function SignInPage({ blockedCode, onAuthenticated, onSignOut }: SignInPageProps) {
	const [email, setEmail] = useState('')
	const [password, setPassword] = useState('')
	const [totpCode, setTotpCode] = useState('')
	const [needsTotp, setNeedsTotp] = useState(false)
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	async function handleSignIn(e: FormEvent) {
		e.preventDefault()
		if (pending) return
		setPending(true)
		setError(null)
		try {
			if (!needsTotp) {
				const res = await adminApi.signInEmail({ email: email.trim(), password })
				if ((res as { twoFactorRedirect?: boolean }).twoFactorRedirect) {
					setNeedsTotp(true)
					setPending(false)
					return
				}
			} else {
				await adminApi.verifyTotpSignIn(totpCode.trim())
			}
			onAuthenticated()
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Sign-in failed')
		} finally {
			setPending(false)
		}
	}

	return (
		<div className="flex min-h-dvh flex-col items-center justify-center bg-background p-6">
			<div className="w-full max-w-md space-y-4">
				<div className="flex items-center justify-center gap-2">
					<Badge tone="danger" className="gap-1.5 font-mono text-xs uppercase">
						<ShieldAlert className="size-3.5" aria-hidden />
						{adminEnv.VITE_ADMIN_ENV_LABEL}
					</Badge>
				</div>

				<Card>
					<CardHeader>
						<CardTitle>{blockedCode ? 'Access Restricted' : 'Staff Sign-In'}</CardTitle>
						<CardDescription>
							Internal Huriro Cloud operations console. Requires an active platform admin role and MFA.
						</CardDescription>
					</CardHeader>
					<CardContent>
						{blockedCode ? (
							<div className="space-y-4">
								<div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
									{blockedCode === 'mfa_required' ? (
										<p>
											Your staff account has not enrolled TOTP MFA or a WebAuthn passkey. Enable 2FA in Huriro
											Platform Settings before accessing the Cloud admin console.
										</p>
									) : blockedCode === 'admin_cloud_only' ? (
										<p>
											This server is running in <code>selfhost</code> mode. The Cloud admin API is disabled.
										</p>
									) : blockedCode === 'account_suspended' ? (
										<p>This account has been suspended by Cloud operations.</p>
									) : (
										<p>
											Your account does not hold an active <code>platform_admins</code> role. Ask a{' '}
											<code>super_admin</code> or run <code>huriro create-admin --email ...</code>.
										</p>
									)}
								</div>
								{onSignOut ? (
									<Button tone="outline" className="w-full" onClick={onSignOut}>
										Sign out and switch account
									</Button>
								) : null}
							</div>
						) : (
							<form onSubmit={handleSignIn} className="space-y-4">
								{!needsTotp ? (
									<>
										<div className="space-y-1.5">
											<label htmlFor="admin-email" className="text-xs font-medium">
												Staff Email
											</label>
											<Input
												id="admin-email"
												type="email"
												autoComplete="email"
												value={email}
												onChange={(e) => setEmail(e.target.value)}
												placeholder="ops@huriro.xyz"
												required
											/>
										</div>
										<div className="space-y-1.5">
											<label htmlFor="admin-password" className="text-xs font-medium">
												Password
											</label>
											<Input
												id="admin-password"
												type="password"
												autoComplete="current-password"
												value={password}
												onChange={(e) => setPassword(e.target.value)}
												required
											/>
										</div>
									</>
								) : (
									<div className="space-y-1.5">
										<label htmlFor="admin-totp" className="text-xs font-medium">
											Authenticator Code (TOTP)
										</label>
										<Input
											id="admin-totp"
											inputMode="numeric"
											autoComplete="one-time-code"
											value={totpCode}
											onChange={(e) => setTotpCode(e.target.value)}
											placeholder="123456"
											autoFocus
											required
										/>
									</div>
								)}

								{error ? (
									<p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
										{error}
									</p>
								) : null}

								<Button type="submit" className="w-full" loading={pending}>
									<ShieldCheck className="size-4" aria-hidden />
									{needsTotp ? 'Verify Code' : 'Sign In'}
								</Button>
							</form>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	)
}
