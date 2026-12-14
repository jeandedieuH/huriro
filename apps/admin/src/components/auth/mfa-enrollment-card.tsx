import { Button } from '@huriro/ui/button'
import { Input } from '@huriro/ui/input'
import { Check, Copy, KeyRound, ShieldCheck } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { AdminApiError, adminApi } from '@/lib/api'
import { QrCodeSvg } from './qr-code-svg'

export interface MfaEnrollmentCardProps {
	readonly initialPassword?: string | undefined
	readonly onEnrolled: () => void
	readonly onSignOut?: (() => void) | undefined
}

function extractTotpSecret(uri: string): string | null {
	try {
		return new URL(uri).searchParams.get('secret')
	} catch {
		return null
	}
}

/**
 * Inline TOTP MFA enrollment card shown when a Cloud staff member signs in
 * without MFA/passkey posture (`403 mfa_required`).
 */
export function MfaEnrollmentCard({ initialPassword, onEnrolled, onSignOut }: MfaEnrollmentCardProps) {
	const [password, setPassword] = useState(initialPassword ?? '')
	const [totpURI, setTotpURI] = useState<string | null>(null)
	const [backupCodes, setBackupCodes] = useState<readonly string[]>([])
	const [code, setCode] = useState('')
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [copiedSecret, setCopiedSecret] = useState(false)
	const [copiedCodes, setCopiedCodes] = useState(false)

	const manualSecret = useMemo(() => (totpURI ? extractTotpSecret(totpURI) : null), [totpURI])

	async function handleStartSetup(e: FormEvent) {
		e.preventDefault()
		if (pending || !password) return
		setPending(true)
		setError(null)
		try {
			const res = await adminApi.enableTwoFactor({ password, issuer: 'Huriro Admin' })
			if (!res.totpURI) {
				throw new Error('Server did not return a TOTP enrollment URI')
			}
			setTotpURI(res.totpURI)
			setBackupCodes(res.backupCodes ?? [])
			setPassword('')
		} catch (err) {
			setError(
				err instanceof AdminApiError
					? err.message
					: err instanceof Error
						? err.message
						: 'Failed to start MFA setup'
			)
		} finally {
			setPending(false)
		}
	}

	async function handleVerify(e: FormEvent) {
		e.preventDefault()
		if (pending || !code.trim()) return
		setPending(true)
		setError(null)
		try {
			await adminApi.verifyTotpSignIn(code.trim())
			onEnrolled()
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Invalid authenticator code')
		} finally {
			setPending(false)
		}
	}

	async function copyText(text: string, which: 'secret' | 'codes') {
		try {
			await navigator.clipboard.writeText(text)
			if (which === 'secret') {
				setCopiedSecret(true)
				setTimeout(() => setCopiedSecret(false), 1800)
			} else {
				setCopiedCodes(true)
				setTimeout(() => setCopiedCodes(false), 1800)
			}
		} catch {
			// Clipboard API may be unavailable in restricted contexts.
		}
	}

	return (
		<div className="space-y-4">
			<div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
				<p className="font-medium">Two-Factor Authentication Required</p>
				<p className="mt-1 text-muted-foreground">
					Enroll an authenticator app (TOTP) to unlock the Huriro Cloud admin console.
				</p>
			</div>

			{!totpURI ? (
				<form onSubmit={handleStartSetup} className="space-y-3">
					<div className="space-y-1.5">
						<label htmlFor="mfa-enroll-password" className="text-xs font-medium">
							Confirm account password
						</label>
						<Input
							id="mfa-enroll-password"
							type="password"
							autoComplete="current-password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							placeholder="Enter your password"
							required
						/>
					</div>

					{error ? (
						<p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
							{error}
						</p>
					) : null}

					<Button type="submit" className="w-full" loading={pending} disabled={!password}>
						<KeyRound className="size-4" aria-hidden />
						Generate Authenticator QR
					</Button>
				</form>
			) : (
				<form onSubmit={handleVerify} className="space-y-4">
					<div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface-1 p-4">
						<QrCodeSvg value={totpURI} />
						{manualSecret ? (
							<div className="flex w-full items-center justify-between gap-2 rounded border border-border bg-background px-2.5 py-1.5">
								<code className="truncate font-mono text-[11px]">{manualSecret}</code>
								<Button
									type="button"
									tone="ghost"
									size="sm"
									onClick={() => void copyText(manualSecret, 'secret')}
									className="h-6 shrink-0 px-2 text-xs"
								>
									{copiedSecret ? (
										<Check className="size-3" aria-hidden />
									) : (
										<Copy className="size-3" aria-hidden />
									)}
									{copiedSecret ? 'Copied' : 'Copy'}
								</Button>
							</div>
						) : null}
					</div>

					{backupCodes.length > 0 ? (
						<div className="space-y-2 rounded-lg border border-border bg-surface-1 p-3">
							<div className="flex items-center justify-between">
								<p className="text-xs font-medium">Backup Recovery Codes</p>
								<Button
									type="button"
									tone="ghost"
									size="sm"
									onClick={() => void copyText(backupCodes.join('\n'), 'codes')}
									className="h-6 px-2 text-xs"
								>
									{copiedCodes ? (
										<Check className="size-3" aria-hidden />
									) : (
										<Copy className="size-3" aria-hidden />
									)}
									{copiedCodes ? 'Copied' : 'Copy all'}
								</Button>
							</div>
							<p className="text-[11px] text-muted-foreground">
								Store these one-time recovery codes in your password manager before continuing.
							</p>
							<div className="grid grid-cols-2 gap-1 font-mono text-[11px]">
								{backupCodes.map((b) => (
									<span key={b} className="rounded bg-background px-2 py-1 text-center">
										{b}
									</span>
								))}
							</div>
						</div>
					) : null}

					<div className="space-y-1.5">
						<label htmlFor="mfa-enroll-code" className="text-xs font-medium">
							6-digit verification code
						</label>
						<Input
							id="mfa-enroll-code"
							inputMode="numeric"
							autoComplete="one-time-code"
							value={code}
							onChange={(e) => setCode(e.target.value)}
							placeholder="123456"
							autoFocus
							required
						/>
					</div>

					{error ? (
						<p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
							{error}
						</p>
					) : null}

					<Button type="submit" className="w-full" loading={pending} disabled={!code.trim()}>
						<ShieldCheck className="size-4" aria-hidden />
						Verify &amp; Enter Console
					</Button>
				</form>
			)}

			{onSignOut ? (
				<Button type="button" tone="outline" className="w-full" onClick={onSignOut}>
					Sign out and switch account
				</Button>
			) : null}
		</div>
	)
}
