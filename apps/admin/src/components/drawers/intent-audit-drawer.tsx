import { Badge } from '@huriro/ui/badge'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@huriro/ui/sheet'
import { Skeleton } from '@huriro/ui/skeleton'
import { useQuery } from '@tanstack/react-query'
import { adminApi } from '@/lib/api'
import { formatDateTime } from '@/lib/format'

export function IntentAuditDrawer({
	intentId,
	onClose
}: {
	readonly intentId: string | null
	readonly onClose: () => void
}) {
	const auditQuery = useQuery({
		queryKey: ['admin', 'intent-audit', intentId],
		queryFn: () => {
			if (!intentId) throw new Error('Missing intent id')
			return adminApi.getIntentAudit(intentId)
		},
		enabled: Boolean(intentId)
	})

	return (
		<Sheet open={Boolean(intentId)} onOpenChange={(open) => !open && onClose()}>
			<SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
				<SheetHeader className="border-b border-border px-6 py-4 pr-12">
					<SheetTitle>Payment Intent Audit Trail</SheetTitle>
					<SheetDescription className="font-mono text-xs">{intentId}</SheetDescription>
				</SheetHeader>

				<div className="space-y-3 px-6 py-5 pb-8">
					{auditQuery.isLoading ? (
						<Skeleton className="h-32 w-full" />
					) : auditQuery.data?.data.length ? (
						auditQuery.data.data.map((ev) => (
							<div key={ev.id} className="space-y-1.5 rounded-lg border border-border p-3 text-xs">
								<div className="flex items-center justify-between">
									<Badge tone="secondary">{ev.eventKind}</Badge>
									<span className="tnum text-muted-foreground">{formatDateTime(ev.createdAt)}</span>
								</div>
								{ev.providerStatus ? (
									<p className="text-muted-foreground">Provider status: {ev.providerStatus}</p>
								) : null}
								<pre className="max-h-40 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px]">
									{JSON.stringify(ev.redactedPayload, null, 2)}
								</pre>
							</div>
						))
					) : (
						<p className="text-sm text-muted-foreground">No audit events recorded for this intent.</p>
					)}
				</div>
			</SheetContent>
		</Sheet>
	)
}
