import { Button } from '@huriro/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@huriro/ui/dialog'
import { Input } from '@huriro/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@huriro/ui/tabs'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { AdminApiError, adminApi } from '@/lib/api'
import { useAdminUiStore } from '@/stores/admin-ui-store'

/**
 * Interactive 15-minute MFA/password step-up challenge modal triggered automatically
 * whenever a Tier-1 admin mutation responds with `403 mfa_step_up_required`.
 */
export function StepUpDialog() {
	const open = useAdminUiStore((s) => s.stepUpModalOpen)
	const resolveStepUp = useAdminUiStore((s) => s.resolveStepUp)
	const queryClient = useQueryClient()

	const [method, setMethod] = useState<'totp' | 'password'>('totp')
	const [secret, setSecret] = useState('')
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	async function handleSubmit(e: FormEvent) {
		e.preventDefault()
		if (!secret.trim() || pending) return
		setPending(true)
		setError(null)
		try {
			await adminApi.stepUp({ method, secret: secret.trim() })
			await queryClient.invalidateQueries({ queryKey: ['admin', 'me'] })
			setSecret('')
			resolveStepUp(true)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Verification failed')
		} finally {
			setPending(false)
		}
	}

	function handleOpenChange(next: boolean) {
		if (!next) {
			setSecret('')
			setError(null)
			resolveStepUp(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent closeLabel="Cancel step-up">
				<DialogHeader>
					<div className="flex items-center gap-2">
						<KeyRound className="size-4 text-warning" aria-hidden />
						<DialogTitle>Confirm identity for Tier-1 action</DialogTitle>
					</div>
					<DialogDescription>
						High-risk Cloud admin mutations require fresh verification every 15 minutes.
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="space-y-4">
					<Tabs value={method} onValueChange={(v) => setMethod(v as 'totp' | 'password')}>
						<TabsList className="w-full">
							<TabsTrigger value="totp" className="flex-1">
								Authenticator TOTP
							</TabsTrigger>
							<TabsTrigger value="password" className="flex-1">
								Account Password
							</TabsTrigger>
						</TabsList>
						<TabsContent value="totp" className="mt-3 space-y-1.5">
							<label htmlFor="step-up-totp" className="text-xs font-medium">
								6-digit authenticator code
							</label>
							<Input
								id="step-up-totp"
								inputMode="numeric"
								autoComplete="one-time-code"
								placeholder="123456"
								value={method === 'totp' ? secret : ''}
								onChange={(e) => setSecret(e.target.value)}
								autoFocus
								required
							/>
						</TabsContent>
						<TabsContent value="password" className="mt-3 space-y-1.5">
							<label htmlFor="step-up-password" className="text-xs font-medium">
								Current password
							</label>
							<Input
								id="step-up-password"
								type="password"
								autoComplete="current-password"
								placeholder="Enter your password"
								value={method === 'password' ? secret : ''}
								onChange={(e) => setSecret(e.target.value)}
								autoFocus
								required
							/>
						</TabsContent>
					</Tabs>

					{error ? (
						<p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
							{error}
						</p>
					) : null}

					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => handleOpenChange(false)} disabled={pending}>
							Cancel
						</Button>
						<Button type="submit" loading={pending} disabled={!secret.trim()}>
							Verify &amp; Continue
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}
