import type { AdminInvitePreviewDto } from '@huriro/contracts'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@huriro/ui/card'
import { Input } from '@huriro/ui/input'
import { Skeleton } from '@huriro/ui/skeleton'
import { ShieldAlert, ShieldCheck, UserPlus } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { AdminApiError, adminApi } from '@/lib/api'
import { adminEnv } from '@/lib/env'
import { formatDateTime } from '@/lib/format'

export interface AcceptInvitePageProps {
	readonly token?: string | undefined
	readonly onAccepted: (password?: string) => void
	readonly onBackToSignIn: () => void
}

export default function AcceptInvitePage({
	token: propToken,
	onAccepted,
	onBackToSignIn
}: AcceptInvitePageProps) {
	const token =
		propToken ??
		(typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('token') ?? '') : '')
	const [preview, setPreview] = useState<AdminInvitePreviewDto | null>(null)
	const [loading, setLoading] = useState(Boolean(token))
	const [loadError, setLoadError] = useState<string | null>(
		token ? null : 'Missing staff invite token in URL.'
	)

	const [displayName, setDisplayName] = useState('')
	const [password, setPassword] = useState('')
	const [confirmPassword, setConfirmPassword] = useState('')
	const [totpCode, setTotpCode] = useState('')
	const [needsTotp, setNeedsTotp] = useState(false)
	const [pending, setPending] = useState(false)
	const [submitError, setSubmitError] = useState<string | null>(null)

	useEffect(() => {
		if (!token) return
		let cancelled = false
		setLoading(true)
		setLoadError(null)
		adminApi
			.previewInvite(token)
			.then((res) => {
				if (!cancelled) setPreview(res)
			})
			.catch((err) => {
				if (!cancelled) {
					setLoadError(err instanceof AdminApiError ? err.message : 'Invite link is invalid or expired')
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [token])

	async function handleSubmit(e: FormEvent) {
		e.preventDefault()
		if (pending || !preview) return
		if (needsTotp) {
			setPending(true)
			setSubmitError(null)
			try {
				await adminApi.verifyTotpSignIn(totpCode.trim())
				onAccepted(password)
			} catch (err) {
				setSubmitError(err instanceof AdminApiError ? err.message : 'Invalid authenticator code')
			} finally {
				setPending(false)
			}
			return
		}

		if (!preview.userExists) {
			if (password.length < 8) {
				setSubmitError('Password must be at least 8 characters')
				return
			}
			if (password !== confirmPassword) {
				setSubmitError('Passwords do not match')
				return
			}
		}

		setPending(true)
		setSubmitError(null)
		try {
			await adminApi.acceptInvite({
				token,
				...(!preview.userExists ? { displayName: displayName.trim() } : {}),
				password
			})
			const signInRes = await adminApi.signInEmail({ email: preview.email, password })
			if (signInRes.twoFactorRedirect) {
				setNeedsTotp(true)
				setPending(false)
				return
			}
			onAccepted(password)
		} catch (err) {
			setSubmitError(err instanceof AdminApiError ? err.message : 'Failed to accept staff invite')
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
						<CardTitle>Staff Invite Acceptance</CardTitle>
						<CardDescription>Accept your Huriro Cloud operations console invitation.</CardDescription>
					</CardHeader>
					<CardContent>
						{loading ? (
							<div className="space-y-3">
								<Skeleton className="h-5 w-2/3" />
								<Skeleton className="h-10 w-full" />
								<Skeleton className="h-10 w-full" />
							</div>
						) : loadError || !preview ? (
							<div className="space-y-4">
								<p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
									{loadError ?? 'Invite unavailable'}
								</p>
								<Button type="button" tone="outline" className="w-full" onClick={onBackToSignIn}>
									Go to Staff Sign-In
								</Button>
							</div>
						) : (
							<form onSubmit={handleSubmit} className="space-y-4">
								<div className="space-y-1.5 rounded-lg border border-border bg-surface-1 p-3 text-xs">
									<div className="flex items-center justify-between gap-2">
										<span className="font-medium text-foreground">{preview.email}</span>
										<Badge tone="secondary">{preview.role}</Badge>
									</div>
									<p className="text-muted-foreground">Expires {formatDateTime(preview.expiresAt)}</p>
								</div>

								{needsTotp ? (
									<div className="space-y-1.5">
										<label htmlFor="invite-totp" className="text-xs font-medium">
											Authenticator Code (TOTP)
										</label>
										<Input
											id="invite-totp"
											inputMode="numeric"
											autoComplete="one-time-code"
											value={totpCode}
											onChange={(e) => setTotpCode(e.target.value)}
											placeholder="123456"
											autoFocus
											required
										/>
									</div>
								) : (
									<>
										{!preview.userExists ? (
											<div className="space-y-1.5">
												<label htmlFor="invite-name" className="text-xs font-medium">
													Full Name
												</label>
												<Input
													id="invite-name"
													type="text"
													autoComplete="name"
													value={displayName}
													onChange={(e) => setDisplayName(e.target.value)}
													placeholder="Alex Rivera"
													required
												/>
											</div>
										) : (
											<p className="text-xs text-muted-foreground">
												An account already exists for this email. Enter its password to verify and accept this
												staff role.
											</p>
										)}

										<div className="space-y-1.5">
											<label htmlFor="invite-password" className="text-xs font-medium">
												{preview.userExists ? 'Account Password' : 'Password (min 8 characters)'}
											</label>
											<Input
												id="invite-password"
												type="password"
												autoComplete={preview.userExists ? 'current-password' : 'new-password'}
												value={password}
												onChange={(e) => setPassword(e.target.value)}
												minLength={8}
												required
											/>
										</div>

										{!preview.userExists ? (
											<div className="space-y-1.5">
												<label htmlFor="invite-confirm" className="text-xs font-medium">
													Confirm Password
												</label>
												<Input
													id="invite-confirm"
													type="password"
													autoComplete="new-password"
													value={confirmPassword}
													onChange={(e) => setConfirmPassword(e.target.value)}
													minLength={8}
													required
												/>
											</div>
										) : null}
									</>
								)}

								{submitError ? (
									<p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
										{submitError}
									</p>
								) : null}

								<Button type="submit" className="w-full" loading={pending}>
									{needsTotp ? (
										<>
											<ShieldCheck className="size-4" aria-hidden />
											Verify &amp; Continue
										</>
									) : (
										<>
											<UserPlus className="size-4" aria-hidden />
											Accept Invite &amp; Sign In
										</>
									)}
								</Button>
							</form>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	)
}
