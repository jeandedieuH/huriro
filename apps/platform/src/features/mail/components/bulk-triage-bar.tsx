import type { MailBulkTriageBody, MailTagDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { CheckCheck, Sparkles, UserCheck, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { WorkspaceMemberSummary } from '@/lib/api-bridge'

export interface BulkTriageBarProps {
	readonly selectedCount: number
	readonly tags: readonly MailTagDto[]
	readonly members: readonly WorkspaceMemberSummary[]
	readonly currentUserId: string
	readonly onBulkTriage: (body: Omit<MailBulkTriageBody, 'conversationIds'>) => Promise<void>
	readonly onClear: () => void
	readonly onRunScopedAiTriage?: (() => void) | undefined
	readonly scopedAiDisabled?: boolean | undefined
	readonly scopedAiActive?: boolean | undefined
}

/**
 * Floating/sticky toolbar rendered when one or more conversations are checked in
 * the conversation list for atomic status, assignee, or tag triage.
 */
export function BulkTriageBar({
	selectedCount,
	tags,
	members,
	currentUserId,
	onBulkTriage,
	onClear,
	onRunScopedAiTriage,
	scopedAiDisabled = false,
	scopedAiActive = false
}: BulkTriageBarProps) {
	const [busy, setBusy] = useState(false)
	const [selectedTagId, setSelectedTagId] = useState('')
	const [selectedMemberId, setSelectedMemberId] = useState('')

	if (selectedCount === 0) return null

	const runBulk = async (body: Omit<MailBulkTriageBody, 'conversationIds'>) => {
		if (busy) return
		setBusy(true)
		try {
			await onBulkTriage(body)
		} finally {
			setBusy(false)
		}
	}

	return (
		<div
			className="flex flex-wrap items-center gap-1.5 border-b border-border bg-accent/40 px-3 py-2 text-xs"
			data-testid="bulk-triage-bar"
		>
			<span className="font-medium text-foreground">{t('mail.bulk.selected', { count: selectedCount })}</span>
			<Button
				size="sm"
				tone="outline"
				type="button"
				disabled={busy}
				onClick={() => void runBulk({ status: 'closed' })}
			>
				<CheckCheck className="size-3.5" aria-hidden />
				<span>{t('mail.action.close')}</span>
			</Button>
			<Button
				size="sm"
				tone="outline"
				type="button"
				disabled={busy}
				onClick={() => void runBulk({ status: 'pending' })}
			>
				<span>{t('mail.conv.status.pending')}</span>
			</Button>
			<Button
				size="sm"
				tone="outline"
				type="button"
				disabled={busy}
				onClick={() => void runBulk({ assigneeId: currentUserId })}
			>
				<UserCheck className="size-3.5" aria-hidden />
				<span>{t('mail.action.assign-to-me')}</span>
			</Button>
			{members.length > 0 ? (
				<Select
					value={selectedMemberId}
					disabled={busy}
					onValueChange={(value) => {
						setSelectedMemberId('')
						if (value) void runBulk({ assigneeId: value })
					}}
				>
					<SelectTrigger aria-label={t('mail.bulk.assign')} className="h-8 w-auto min-w-32 text-xs">
						<SelectValue placeholder={t('mail.bulk.assign')} />
					</SelectTrigger>
					<SelectContent>
						{members.map((m) => (
							<SelectItem key={m.userId} value={m.userId}>
								{m.displayName}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			) : null}
			{tags.length > 0 ? (
				<Select
					value={selectedTagId}
					disabled={busy}
					onValueChange={(value) => {
						setSelectedTagId('')
						if (value) void runBulk({ addTagIds: [value] })
					}}
				>
					<SelectTrigger aria-label={t('mail.bulk.tag')} className="h-8 w-auto min-w-28 text-xs">
						<SelectValue placeholder={t('mail.bulk.tag')} />
					</SelectTrigger>
					<SelectContent>
						{tags.map((tag) => (
							<SelectItem key={tag.id} value={tag.id}>
								{tag.name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			) : null}
			{onRunScopedAiTriage ? (
				<Button
					size="sm"
					tone={scopedAiActive ? 'default' : 'outline'}
					type="button"
					aria-pressed={scopedAiActive}
					disabled={busy || scopedAiDisabled || selectedCount > 10}
					onClick={onRunScopedAiTriage}
				>
					<Sparkles className="size-3.5" aria-hidden />
					<span>{t('ai.scoped.mail.triage')}</span>
				</Button>
			) : null}
			<Button size="sm" tone="ghost" type="button" onClick={onClear} className="ml-auto">
				<X className="size-3.5" aria-hidden />
				<span>{t('mail.bulk.clear')}</span>
			</Button>
		</div>
	)
}
