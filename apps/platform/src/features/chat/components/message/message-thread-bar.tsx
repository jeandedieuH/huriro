import { t } from '@huriro/i18n'
import { ChevronRight, MessageSquareReply } from 'lucide-react'
import { formatMessageTime } from './message-utils'

export interface MessageThreadBarProps {
	readonly replyCount: number
	readonly lastReplyAt?: string | null | undefined
	readonly onOpenThread: () => void
}

/** Interactive thread summary strip below a channel message with replies. */
export function MessageThreadBar({ replyCount, lastReplyAt, onOpenThread }: MessageThreadBarProps) {
	if (replyCount <= 0) return null

	const replyLabel =
		replyCount === 1
			? t('chat.message.reply-count-one')
			: t('chat.message.replies-count', { count: replyCount })

	return (
		<button
			type="button"
			onClick={onOpenThread}
			className="group/thread -ms-2 mt-2 inline-flex max-w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1 text-xs transition-all duration-(--motion-duration-fast) hover:border-border/80 hover:bg-card hover:shadow-(--shadow-1)"
		>
			<span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/12 text-primary">
				<MessageSquareReply className="size-3" aria-hidden />
			</span>
			<span className="font-semibold text-primary tnum">{replyLabel}</span>
			{lastReplyAt ? (
				<span className="truncate text-muted-foreground tnum">
					{t('chat.message.last-reply', { time: formatMessageTime(lastReplyAt) })}
				</span>
			) : null}
			<span className="inline-flex items-center gap-0.5 text-muted-foreground opacity-0 transition-opacity duration-(--motion-duration-fast) group-hover/thread:opacity-100 group-focus-visible/thread:opacity-100">
				<span>{t('chat.message.view-thread')}</span>
				<ChevronRight
					className="size-3.5 transition-transform duration-(--motion-duration-fast) group-hover/thread:translate-x-0.5"
					aria-hidden
				/>
			</span>
		</button>
	)
}
