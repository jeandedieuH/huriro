import type { ChatChannelDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useChatStore } from '../store/chat-store'

export function ChannelMembersDialog({
	api,
	channel
}: {
	readonly api: TaskApiBridge
	readonly channel: ChatChannelDto | null
}) {
	const open = useChatStore((s) => s.membersDialogOpen)
	const setOpen = useChatStore((s) => s.setMembersDialogOpen)
	const refreshChannelDetail = useChatStore((s) => s.refreshChannelDetail)

	const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMemberSummary[]>([])
	const [selectedUserId, setSelectedUserId] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const channelId = channel?.id ?? null

	useEffect(() => {
		if (!open || !channelId) return
		let cancelled = false
		setSelectedUserId('')
		setError(null)
		// listChannels() omits members for non-DM channels, so refresh the channel
		// detail on open alongside workspace candidates to avoid showing an empty list.
		void refreshChannelDetail(api, channelId).catch(() => {})
		void api
			.listMembers()
			.then((list) => {
				if (!cancelled) setWorkspaceMembers(list)
			})
			.catch((err) => {
				if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load workspace members')
			})
		return () => {
			cancelled = true
		}
	}, [api, channelId, open, refreshChannelDetail])

	if (!channel) return null

	const currentMembers = channel.members ?? []
	const candidates = workspaceMembers.filter((m) => !currentMembers.some((cm) => cm.principalId === m.userId))

	async function handleAdd() {
		if (!channel || !selectedUserId || busy) return
		setBusy(true)
		setError(null)
		try {
			await api.addChannelMember(channel.id, { principalId: selectedUserId })
			setSelectedUserId('')
			await refreshChannelDetail(api, channel.id)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to add member')
		} finally {
			setBusy(false)
		}
	}

	async function handleRemove(principalId: string) {
		if (!channel || busy) return
		setBusy(true)
		setError(null)
		try {
			await api.removeChannelMember(channel.id, principalId)
			await refreshChannelDetail(api, channel.id)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to remove member')
		} finally {
			setBusy(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t('chat.members.title')}</DialogTitle>
				</DialogHeader>

				<div className="min-w-0 space-y-3">
					{channel.kind !== 'dm' && candidates.length > 0 ? (
						<div className="flex min-w-0 items-center gap-2">
							<Select value={selectedUserId} onValueChange={setSelectedUserId}>
								{/* min-w-0 lets long display names truncate instead of overflowing the dialog */}
								<SelectTrigger aria-label={t('chat.members.add-label')} className="min-w-0 flex-1">
									<SelectValue placeholder={t('chat.members.add-label')} />
								</SelectTrigger>
								<SelectContent>
									{candidates.map((m) => (
										<SelectItem key={m.userId} value={m.userId}>
											{m.displayName} ({m.email})
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<Button
								type="button"
								className="shrink-0"
								disabled={!selectedUserId}
								loading={busy}
								onClick={() => void handleAdd()}
							>
								{t('chat.members.add-submit')}
							</Button>
						</div>
					) : null}

					{error ? (
						<p role="alert" className="text-xs text-destructive">
							{error}
						</p>
					) : null}

					<div className="max-h-60 space-y-1.5 overflow-y-auto">
						{currentMembers.map((m) => (
							<div
								key={m.principalId}
								className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs"
							>
								<div className="flex min-w-0 items-center gap-2">
									<span className="truncate font-medium">{m.displayName ?? m.principalId.slice(0, 8)}</span>
									<Badge tone="secondary" className="shrink-0">
										{m.role}
									</Badge>
								</div>
								{channel.kind !== 'dm' ? (
									<Button
										size="icon"
										tone="ghost"
										type="button"
										className="shrink-0"
										aria-label={t('chat.members.remove')}
										onClick={() => void handleRemove(m.principalId)}
									>
										<Trash2 className="size-3.5 text-destructive" aria-hidden />
									</Button>
								) : null}
							</div>
						))}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	)
}
