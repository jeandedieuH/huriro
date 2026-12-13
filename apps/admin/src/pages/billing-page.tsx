import type {
	AdminActiveMeetingDto,
	AdminAiLedgerDto,
	AdminPaymentIntentDto,
	AdminPolarWebhookDto
} from '@huriro/contracts'
import { canPlatformAdmin } from '@huriro/domain'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@huriro/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@huriro/ui/tabs'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DataTable } from '@/components/data/data-table'
import { ConfirmActionDialog } from '@/components/security/confirm-action-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { formatDateTime, formatNumber, formatUsdCents } from '@/lib/format'
import { useAdminPosture } from '@/lib/use-posture'
import { useAdminUiStore } from '@/stores/admin-ui-store'

type BillingConfirm =
	| { readonly kind: 'reconcile'; readonly id: string; readonly txRef: string }
	| { readonly kind: 'replay_webhook'; readonly id: string }
	| {
			readonly kind: 'end_meeting'
			readonly workspaceId: string
			readonly meetingId: string
			readonly slug: string
	  }
	| null

export default function BillingPage() {
	const { data: posture } = useAdminPosture()
	const role = posture?.role
	const livePolling = useAdminUiStore((s) => s.livePolling)
	const openInspector = useAdminUiStore((s) => s.openInspector)
	const pushToast = useAdminUiStore((s) => s.pushToast)
	const queryClient = useQueryClient()

	const [tab, setTab] = useState('intents')
	const [intentStatus, setIntentStatus] = useState('all')
	const [intentOffset, setIntentOffset] = useState(0)
	const [failedOnly, setFailedOnly] = useState<'true' | 'false'>('true')
	const [webhookOffset, setWebhookOffset] = useState(0)
	const [ledgerOffset, setLedgerOffset] = useState(0)

	const [confirm, setConfirm] = useState<BillingConfirm>(null)
	const [pending, setPending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const intentsQuery = useQuery({
		queryKey: ['admin', 'intents', intentStatus, intentOffset],
		queryFn: () =>
			adminApi.listIntents({
				...(intentStatus !== 'all' ? { status: intentStatus } : {}),
				limit: 50,
				offset: intentOffset
			}),
		refetchInterval: livePolling && tab === 'intents' ? 20_000 : false
	})

	const webhooksQuery = useQuery({
		queryKey: ['admin', 'webhooks', failedOnly, webhookOffset],
		queryFn: () => adminApi.listWebhooks({ failedOnly, limit: 50, offset: webhookOffset }),
		enabled: tab === 'webhooks'
	})

	const ledgerQuery = useQuery({
		queryKey: ['admin', 'ai-ledger', ledgerOffset],
		queryFn: () => adminApi.listAiLedger({ limit: 50, offset: ledgerOffset }),
		enabled: tab === 'ai'
	})

	const meetingsQuery = useQuery({
		queryKey: ['admin', 'active-meetings'],
		queryFn: () => adminApi.listActiveMeetings(),
		enabled: tab === 'meetings',
		refetchInterval: livePolling && tab === 'meetings' ? 15_000 : false
	})

	async function executeConfirm(reason: string) {
		if (!confirm) return
		setPending(true)
		setError(null)
		try {
			if (confirm.kind === 'reconcile') {
				await adminApi.reconcileIntent(confirm.id, { reason })
				await queryClient.invalidateQueries({ queryKey: ['admin', 'intents'] })
				pushToast({ title: `Reconciled ${confirm.txRef}`, tone: 'success' })
			} else if (confirm.kind === 'replay_webhook') {
				await adminApi.replayWebhook(confirm.id, { reason })
				await queryClient.invalidateQueries({ queryKey: ['admin', 'webhooks'] })
				pushToast({ title: 'Polar webhook replayed', tone: 'success' })
			} else if (confirm.kind === 'end_meeting') {
				await adminApi.terminateMeeting(confirm.workspaceId, confirm.meetingId, { reason })
				await queryClient.invalidateQueries({ queryKey: ['admin', 'active-meetings'] })
				pushToast({ title: 'Active meeting terminated', tone: 'success' })
			}
			setConfirm(null)
		} catch (err) {
			setError(err instanceof AdminApiError ? err.message : 'Operation failed')
		} finally {
			setPending(false)
		}
	}

	const intentColumns = useMemo<ColumnDef<AdminPaymentIntentDto, unknown>[]>(
		() => [
			{
				accessorKey: 'txRef',
				header: 'Tx Ref',
				cell: ({ row }) => (
					<div>
						<p className="font-mono text-xs font-medium">{row.original.txRef}</p>
						<p className="text-xs text-muted-foreground">{row.original.workspaceSlug}</p>
					</div>
				)
			},
			{
				accessorKey: 'item',
				header: 'Item & Rail',
				cell: ({ row }) => (
					<div>
						<p className="text-xs font-medium">{row.original.item}</p>
						<p className="text-xs text-muted-foreground">
							{row.original.provider} · {row.original.countryCode ?? '—'} {row.original.network ?? ''}
						</p>
					</div>
				)
			},
			{
				accessorKey: 'expectedAmount',
				header: 'Amount',
				cell: ({ row }) => (
					<div className="tnum text-xs">
						<p className="font-medium">
							{row.original.expectedAmount} {row.original.expectedCurrency}
						</p>
						<p className="text-muted-foreground">{formatUsdCents(row.original.usdCents)}</p>
					</div>
				)
			},
			{
				accessorKey: 'status',
				header: 'Status',
				cell: ({ row }) => (
					<Badge
						tone={
							row.original.status === 'succeeded'
								? 'success'
								: row.original.status === 'failed' || row.original.status === 'expired'
									? 'danger'
									: 'warning'
						}
					>
						{row.original.status}
					</Badge>
				)
			},
			{
				accessorKey: 'createdAt',
				header: 'Created',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">{formatDateTime(row.original.createdAt)}</span>
				)
			},
			{
				id: 'actions',
				header: '',
				enableSorting: false,
				cell: ({ row }) =>
					row.original.provider === 'flutterwave' &&
					row.original.status !== 'succeeded' &&
					canPlatformAdmin(role, 'billing.reconcile') ? (
						<Button
							size="sm"
							tone="outline"
							onClick={(e) => {
								e.stopPropagation()
								setConfirm({ kind: 'reconcile', id: row.original.id, txRef: row.original.txRef })
							}}
						>
							Pull-Verify
						</Button>
					) : null
			}
		],
		[role]
	)

	const webhookColumns = useMemo<ColumnDef<AdminPolarWebhookDto, unknown>[]>(
		() => [
			{
				accessorKey: 'providerEventId',
				header: 'Event ID',
				cell: ({ row }) => <span className="font-mono text-xs">{row.original.providerEventId}</span>
			},
			{ accessorKey: 'eventType', header: 'Type' },
			{
				accessorKey: 'lastError',
				header: 'Error / Status',
				cell: ({ row }) =>
					row.original.lastError ? (
						<span className="text-xs text-destructive">{row.original.lastError}</span>
					) : (
						<Badge tone="success">Processed</Badge>
					)
			},
			{
				accessorKey: 'receivedAt',
				header: 'Received',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">
						{formatDateTime(row.original.receivedAt)}
					</span>
				)
			},
			{
				id: 'replay',
				header: '',
				enableSorting: false,
				cell: ({ row }) =>
					canPlatformAdmin(role, 'billing.reconcile') ? (
						<Button
							size="sm"
							tone="outline"
							onClick={() => setConfirm({ kind: 'replay_webhook', id: row.original.providerEventId })}
						>
							Replay
						</Button>
					) : null
			}
		],
		[role]
	)

	const ledgerColumns = useMemo<ColumnDef<AdminAiLedgerDto, unknown>[]>(
		() => [
			{
				accessorKey: 'workspaceSlug',
				header: 'Workspace',
				cell: ({ row }) => <span className="font-mono text-xs">{row.original.workspaceSlug}</span>
			},
			{
				accessorKey: 'entryType',
				header: 'Entry',
				cell: ({ row }) => <Badge tone="secondary">{row.original.entryType}</Badge>
			},
			{
				accessorKey: 'creditsDelta',
				header: 'Credits',
				cell: ({ row }) => (
					<span className={`tnum font-medium ${row.original.creditsDelta >= 0 ? 'text-success' : ''}`}>
						{row.original.creditsDelta > 0
							? `+${formatNumber(row.original.creditsDelta)}`
							: formatNumber(row.original.creditsDelta)}
					</span>
				)
			},
			{
				accessorKey: 'providerCostUsdMicros',
				header: 'Gateway Cost',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">
						{row.original.providerCostUsdMicros !== null
							? `$${(row.original.providerCostUsdMicros / 1_000_000).toFixed(4)}`
							: '—'}
					</span>
				)
			},
			{
				accessorKey: 'model',
				header: 'Model',
				cell: ({ row }) => <span className="font-mono text-xs">{row.original.model ?? '—'}</span>
			},
			{
				accessorKey: 'createdAt',
				header: 'Time',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">{formatDateTime(row.original.createdAt)}</span>
				)
			}
		],
		[]
	)

	const meetingColumns = useMemo<ColumnDef<AdminActiveMeetingDto, unknown>[]>(
		() => [
			{
				accessorKey: 'workspaceSlug',
				header: 'Workspace',
				cell: ({ row }) => <span className="font-mono text-xs">{row.original.workspaceSlug}</span>
			},
			{
				accessorKey: 'tier',
				header: 'Tier / Kind',
				cell: ({ row }) => (
					<Badge tone="secondary">
						{row.original.tier} · {row.original.kind}
					</Badge>
				)
			},
			{
				accessorKey: 'activeParticipants',
				header: 'Participants',
				cell: ({ row }) => <span className="tnum">{row.original.activeParticipants}</span>
			},
			{
				accessorKey: 'remainingMinutes',
				header: 'Minutes Left',
				cell: ({ row }) => (
					<Badge tone={row.original.remainingMinutes <= 5 ? 'danger' : 'outline'}>
						{row.original.remainingMinutes}m
					</Badge>
				)
			},
			{
				accessorKey: 'startedAt',
				header: 'Started',
				cell: ({ row }) => (
					<span className="tnum text-xs text-muted-foreground">{formatDateTime(row.original.startedAt)}</span>
				)
			},
			{
				id: 'end',
				header: '',
				enableSorting: false,
				cell: ({ row }) =>
					canPlatformAdmin(role, 'meetings.terminate') ? (
						<Button
							size="sm"
							tone="destructive"
							onClick={() =>
								setConfirm({
									kind: 'end_meeting',
									workspaceId: row.original.workspaceId,
									meetingId: row.original.id,
									slug: row.original.workspaceSlug
								})
							}
						>
							Terminate
						</Button>
					) : null
			}
		],
		[role]
	)

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold tracking-tight">Cloud Billing, MoMo &amp; AI/Meetings Ops</h1>
					<p className="text-sm text-muted-foreground">
						Pull-verify Flutterwave Mobile Money intents, replay failed Polar webhooks, monitor AI Smart
						Credits, and terminate runaway calls.
					</p>
				</div>
				<Button
					tone="outline"
					size="sm"
					onClick={() => {
						void intentsQuery.refetch()
						void webhooksQuery.refetch()
						void ledgerQuery.refetch()
						void meetingsQuery.refetch()
					}}
				>
					<RefreshCw className="size-3.5" aria-hidden />
					Refresh
				</Button>
			</div>

			<Tabs value={tab} onValueChange={setTab}>
				<TabsList>
					<TabsTrigger value="intents">Flutterwave MoMo Intents</TabsTrigger>
					<TabsTrigger value="webhooks">Polar Webhooks</TabsTrigger>
					<TabsTrigger value="ai">AI Credit Ledger</TabsTrigger>
					<TabsTrigger value="meetings">Active Cloud Calls</TabsTrigger>
				</TabsList>

				<TabsContent value="intents" className="mt-4 space-y-3">
					<div className="flex items-center gap-2">
						<Select
							value={intentStatus}
							onValueChange={(v) => {
								setIntentStatus(v)
								setIntentOffset(0)
							}}
						>
							<SelectTrigger className="w-44" aria-label="Filter intent status">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All statuses</SelectItem>
								<SelectItem value="pending">Pending</SelectItem>
								<SelectItem value="processing">Processing</SelectItem>
								<SelectItem value="awaiting_action">Awaiting Action</SelectItem>
								<SelectItem value="succeeded">Succeeded</SelectItem>
								<SelectItem value="failed">Failed</SelectItem>
							</SelectContent>
						</Select>
					</div>
					<DataTable
						data={intentsQuery.data?.data ?? []}
						columns={intentColumns}
						isLoading={intentsQuery.isLoading}
						error={intentsQuery.error ? (intentsQuery.error as Error).message : null}
						total={intentsQuery.data?.total}
						offset={intentOffset}
						onOffsetChange={setIntentOffset}
						onRowClick={(row) => openInspector({ kind: 'intent', id: row.id })}
					/>
				</TabsContent>

				<TabsContent value="webhooks" className="mt-4 space-y-3">
					<div className="flex items-center gap-2">
						<Select
							value={failedOnly}
							onValueChange={(v) => {
								setFailedOnly(v as 'true' | 'false')
								setWebhookOffset(0)
							}}
						>
							<SelectTrigger className="w-44" aria-label="Filter webhook errors">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="true">Failed only</SelectItem>
								<SelectItem value="false">All deliveries</SelectItem>
							</SelectContent>
						</Select>
					</div>
					<DataTable
						data={webhooksQuery.data?.data ?? []}
						columns={webhookColumns}
						isLoading={webhooksQuery.isLoading}
						error={webhooksQuery.error ? (webhooksQuery.error as Error).message : null}
						total={webhooksQuery.data?.total}
						offset={webhookOffset}
						onOffsetChange={setWebhookOffset}
					/>
				</TabsContent>

				<TabsContent value="ai" className="mt-4">
					<DataTable
						data={ledgerQuery.data?.data ?? []}
						columns={ledgerColumns}
						isLoading={ledgerQuery.isLoading}
						error={ledgerQuery.error ? (ledgerQuery.error as Error).message : null}
						total={ledgerQuery.data?.total}
						offset={ledgerOffset}
						onOffsetChange={setLedgerOffset}
					/>
				</TabsContent>

				<TabsContent value="meetings" className="mt-4">
					<DataTable
						data={meetingsQuery.data?.data ?? []}
						columns={meetingColumns}
						isLoading={meetingsQuery.isLoading}
						error={meetingsQuery.error ? (meetingsQuery.error as Error).message : null}
						emptyMessage="No active Cloud meetings at the moment."
					/>
				</TabsContent>
			</Tabs>

			<ConfirmActionDialog
				open={Boolean(confirm)}
				onOpenChange={(o) => {
					if (!o) {
						setConfirm(null)
						setError(null)
					}
				}}
				title={
					confirm?.kind === 'reconcile'
						? `Pull-verify Flutterwave ${confirm.txRef}`
						: confirm?.kind === 'replay_webhook'
							? `Replay Polar webhook ${confirm.id}`
							: `Terminate active meeting (${confirm?.slug ?? ''})`
				}
				description="This operational action is audited and requires a justification."
				confirmLabel="Run Action"
				tone={confirm?.kind === 'end_meeting' ? 'destructive' : 'default'}
				pending={pending}
				error={error}
				onConfirm={executeConfirm}
			/>
		</div>
	)
}
