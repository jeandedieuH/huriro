import type { MeetingGuestRequestDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Check, UserPlus, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export interface WaitingRoomDrawerProps {
	readonly requests: readonly MeetingGuestRequestDto[]
	readonly onAdmit: (requestId: string) => Promise<void> | void
	readonly onDeny: (requestId: string) => Promise<void> | void
}

export function WaitingRoomDrawer({ requests, onAdmit, onDeny }: WaitingRoomDrawerProps) {
	return (
		<div className="space-y-2 rounded-xl border border-border bg-card p-3">
			<div className="flex items-center justify-between gap-2">
				<div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
					<UserPlus className="size-3.5 text-primary" aria-hidden />
					<span>{t('meetings.waiting-room.title')}</span>
				</div>
				<Badge tone={requests.length > 0 ? 'default' : 'secondary'}>{requests.length}</Badge>
			</div>

			{requests.length === 0 ? (
				<p className="text-xs text-muted-foreground">{t('meetings.waiting-room.empty')}</p>
			) : (
				<ul className="space-y-1.5">
					{requests.map((req) => (
						<li
							key={req.id}
							className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background px-2.5 py-1.5"
						>
							<span className="truncate text-xs font-medium text-foreground">{req.displayName}</span>
							<div className="flex items-center gap-1">
								<Button
									type="button"
									size="sm"
									tone="default"
									aria-label={`${t('meetings.waiting-room.admit')} ${req.displayName}`}
									onClick={() => void onAdmit(req.id)}
								>
									<Check className="size-3" aria-hidden />
									<span>{t('meetings.waiting-room.admit')}</span>
								</Button>
								<Button
									type="button"
									size="sm"
									tone="ghost"
									aria-label={`${t('meetings.waiting-room.deny')} ${req.displayName}`}
									onClick={() => void onDeny(req.id)}
								>
									<X className="size-3" aria-hidden />
									<span>{t('meetings.waiting-room.deny')}</span>
								</Button>
							</div>
						</li>
					))}
				</ul>
			)}
		</div>
	)
}
