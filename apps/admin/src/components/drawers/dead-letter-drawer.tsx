import { canPlatformAdmin, type PlatformAdminRole } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@huriro/ui/sheet'
import { Skeleton } from '@huriro/ui/skeleton'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useAdminUiStore } from '@/stores/admin-ui-store'

export function DeadLetterDrawer({
	deadLetterId,
	role,
	onClose
}: {
	readonly deadLetterId: string | null
	readonly role: PlatformAdminRole
	readonly onClose: () => void
}) {
	const queryClient = useQueryClient()
	const pushToast = useAdminUiStore((s) => s.pushToast)
	const [confirmOpen, setConfirmOpen] = useState(false)
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const detailQuery = useQuery({
		queryKey: ['admin', 'dead-letter', deadLetterId],
		queryFn: () => {
			if (!deadLetterId) throw new Error('Missing dead-letter id')
			return adminApi.getDeadLetter(deadLetterId)
		},
		enabled: Boolean(deadLetterId)
	})

	async function handleReplay(reason: string) {
		if (!deadLetterId) return
		setPending(true)
		setError(null)
		try {
			await adminApi.replayDeadLetters({ ids: [deadLetterId], reason })
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ['admin', 'dead-letters'] }),
				queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] })
			])
			pushToast({ title: 'Dead-letter event re-armed for draining', tone: 'success' })
			setConfirmOpen(false)
			onClose()
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Replay failed')
		} finally {
			setPending(false)
		}
	}

	const row = detailQuery.data

	return (
		<>
			<Sheet open={Boolean(deadLetterId)} onOpenChange={(open) => !open && onClose()}>
				<SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
					<SheetHeader className="border-b border-border px-6 py-4 pr-12">
						<SheetTitle>Dead-Letter Event</SheetTitle>
						<SheetDescription className="font-mono text-xs">{deadLetterId}</SheetDescription>
					</SheetHeader>

					<div className="px-6 py-5 pb-8">
						{detailQuery.isLoading ? (
							<Skeleton className="h-40 w-full" />
						) : row ? (
							<div className="space-y-4 text-xs">
								<div className="flex flex-wrap gap-2">
									<Badge tone="secondary">{row.eventType}</Badge>
									<Badge tone="danger">{row.attempts} attempts</Badge>
								</div>
								<div className="space-y-1 rounded-md border border-border p-3">
									<p>
										<span className="text-muted-foreground">Workspace:</span>{' '}
										<span className="font-mono">{row.workspaceId ?? 'instance'}</span>
									</p>
									<p>
										<span className="text-muted-foreground">Dead-lettered:</span>{' '}
										{formatDateTime(row.deadLetteredAt)}
									</p>
									<p className="text-destructive">{row.lastError ?? 'No error text recorded'}</p>
								</div>
								<div>
									<p className="mb-1.5 font-semibold text-muted-foreground uppercase">Outbox Payload</p>
									<pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-[11px]">
										{JSON.stringify(row.payload, null, 2)}
									</pre>
								</div>
								{canPlatformAdmin(role, 'ops.replay_dead_letters') ? (
									<Button size="sm" onClick={() => setConfirmOpen(true)}>
										Replay This Event
									</Button>
								) : null}
							</div>
						) : null}
					</div>
				</SheetContent>
			</Sheet>

			<ConfirmActionDialog
				open={confirmOpen}
				onOpenChange={setConfirmOpen}
				title="Replay dead-letter outbox event"
				description="Resets attempts and schedules the event for immediate worker draining."
				confirmLabel="Replay Event"
				tone="default"
				pending={pending}
				error={error}
				onConfirm={handleReplay}
			/>
		</>
	)
}
