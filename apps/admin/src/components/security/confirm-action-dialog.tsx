import { isValidAdminReason, MIN_ADMIN_REASON_LENGTH } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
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
import { Textarea } from '@huriro/ui/textarea'
import { ShieldAlert } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'

export interface ConfirmActionDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly title: string
	readonly description: string
	readonly confirmLabel: string
	readonly confirmPhrase?: string | undefined
	readonly isTier1?: boolean | undefined
	readonly tone?: 'default' | 'destructive' | undefined
	readonly pending?: boolean | undefined
	readonly error?: string | null | undefined
	readonly onConfirm: (reason: string) => void | Promise<void>
}

/**
 * Enforces mandatory audit reason (>= 8 chars) and optional typed confirmation
 * phrase on high-risk admin operations before issuing the API mutation.
 */
export function ConfirmActionDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel,
	confirmPhrase,
	isTier1 = false,
	tone = 'destructive',
	pending = false,
	error,
	onConfirm
}: ConfirmActionDialogProps) {
	const [reason, setReason] = useState('')
	const [typed, setTyped] = useState('')

	useEffect(() => {
		if (!open) {
			setReason('')
			setTyped('')
		}
	}, [open])

	const reasonValid = isValidAdminReason(reason)
	const phraseValid = !confirmPhrase || typed.trim() === confirmPhrase
	const canSubmit = reasonValid && phraseValid && !pending

	function handleSubmit(e: FormEvent) {
		e.preventDefault()
		if (!canSubmit) return
		void onConfirm(reason.trim())
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent closeLabel="Close">
				<DialogHeader>
					<div className="flex items-center gap-2">
						<DialogTitle>{title}</DialogTitle>
						{isTier1 ? (
							<Badge tone="warning" className="gap-1 text-[10px]">
								<ShieldAlert className="size-3" aria-hidden />
								Tier-1 Step-Up
							</Badge>
						) : null}
					</div>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="space-y-3">
					<div className="space-y-1.5">
						<label htmlFor="admin-action-reason" className="text-xs font-medium text-foreground">
							Audit reason (min {MIN_ADMIN_REASON_LENGTH} characters)
						</label>
						<Textarea
							id="admin-action-reason"
							value={reason}
							onChange={(e) => setReason(e.target.value)}
							placeholder="Ticket ID, incident reference, or billing authorization..."
							invalid={reason.length > 0 && !reasonValid}
							required
						/>
					</div>

					{confirmPhrase ? (
						<div className="space-y-1.5">
							<label htmlFor="admin-confirm-phrase" className="text-xs font-medium text-foreground">
								Type <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{confirmPhrase}</code>{' '}
								to confirm
							</label>
							<Input
								id="admin-confirm-phrase"
								value={typed}
								onChange={(e) => setTyped(e.target.value)}
								placeholder={confirmPhrase}
								autoComplete="off"
								invalid={typed.length > 0 && !phraseValid}
								required
							/>
						</div>
					) : null}

					{error ? (
						<p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
							{error}
						</p>
					) : null}

					<DialogFooter>
						<Button type="button" tone="outline" onClick={() => onOpenChange(false)} disabled={pending}>
							Cancel
						</Button>
						<Button type="submit" tone={tone} disabled={!canSubmit} loading={pending}>
							{confirmLabel}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}
