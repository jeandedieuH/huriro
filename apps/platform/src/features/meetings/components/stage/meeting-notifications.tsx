import { t } from '@huriro/i18n'
import { Hand, MessageSquare, MonitorUp, StickyNote, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MeetingNotificationItem } from './meeting-events'

export interface MeetingNotificationStackProps {
	readonly notifications: readonly MeetingNotificationItem[]
	readonly onDismiss: (id: string) => void
	readonly onAction?: ((action: NonNullable<MeetingNotificationItem['action']>) => void) | undefined
}

/** Transient in-call toast stack for unread chat, raised hands, screen share, and whiteboard events. */
export function MeetingNotificationStack({
	notifications,
	onDismiss,
	onAction
}: MeetingNotificationStackProps) {
	if (notifications.length === 0) return null

	return (
		<div
			aria-live="polite"
			data-testid="meeting-notifications"
			className="pointer-events-none absolute top-3 right-3 z-30 flex w-72 max-w-[calc(100%-1.5rem)] flex-col gap-2"
		>
			{notifications.map((item) => {
				const Icon =
					item.kind === 'chat'
						? MessageSquare
						: item.kind === 'hand'
							? Hand
							: item.kind === 'whiteboard'
								? StickyNote
								: MonitorUp
				const clickable = Boolean(item.action && onAction)
				return (
					<div
						key={item.id}
						role="status"
						className={cn(
							'pointer-events-auto flex items-start gap-2 rounded-xl border border-border bg-card/95 p-2.5 text-xs shadow-lg backdrop-blur-md',
							item.kind === 'hand' && 'border-amber-500/50'
						)}
					>
						<span
							className={cn(
								'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg',
								item.kind === 'hand'
									? 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
									: 'bg-primary/15 text-primary'
							)}
						>
							<Icon className="size-3.5" aria-hidden />
						</span>
						<div className="min-w-0 flex-1">
							{clickable && item.action ? (
								<button
									type="button"
									onClick={() => {
										if (item.action) onAction?.(item.action)
										onDismiss(item.id)
									}}
									className="block w-full text-start hover:underline"
								>
									<p className="truncate font-semibold text-foreground">{item.title}</p>
									{item.body ? (
										<p className="mt-0.5 line-clamp-2 text-muted-foreground">{item.body}</p>
									) : null}
								</button>
							) : (
								<>
									<p className="truncate font-semibold text-foreground">{item.title}</p>
									{item.body ? (
										<p className="mt-0.5 line-clamp-2 text-muted-foreground">{item.body}</p>
									) : null}
								</>
							)}
						</div>
						<button
							type="button"
							aria-label={t('meetings.notifications.dismiss')}
							onClick={() => onDismiss(item.id)}
							className="rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
						>
							<X className="size-3.5" aria-hidden />
						</button>
					</div>
				)
			})}
		</div>
	)
}
