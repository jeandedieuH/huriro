import type { MailConversationEventDto, MailNoteDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	ArrowRightLeft,
	CheckCircle2,
	GitMerge,
	Link2,
	Moon,
	Scissors,
	StickyNote,
	Tag,
	UserPlus
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { getAvatarToneClass, getInitials } from './mail-format-utils'

export function NoteCard({ note }: { readonly note: MailNoteDto }) {
	const authorLabel = note.authorName ?? note.authorId.slice(0, 8)
	return (
		<article className="ml-6 rounded-xl border border-(--warning)/35 bg-(--warning)/10 p-4 shadow-(--shadow-1)">
			<header className="flex flex-wrap items-center gap-2 text-xs">
				<Avatar className="size-6">
					<AvatarFallback className={getAvatarToneClass(note.authorId)}>
						{getInitials(note.authorName, authorLabel)}
					</AvatarFallback>
				</Avatar>
				<span className="font-semibold text-foreground">{authorLabel}</span>
				<Badge tone="warning" className="gap-1 text-[10px]">
					<StickyNote className="size-2.5" aria-hidden />
					<span>{t('mail.timeline.note-team-only')}</span>
				</Badge>
				<time className="ml-auto text-[11px] text-muted-foreground tabular-nums">
					{new Date(note.createdAt).toLocaleString()}
				</time>
			</header>
			<p className="mt-2.5 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-foreground">
				{note.bodyText}
			</p>
		</article>
	)
}

function eventIcon(kind: string) {
	if (kind.includes('assign')) return <UserPlus className="size-3" aria-hidden />
	if (kind.includes('status') || kind.includes('macro'))
		return <CheckCircle2 className="size-3" aria-hidden />
	if (kind.includes('snooz')) return <Moon className="size-3" aria-hidden />
	if (kind.includes('tag')) return <Tag className="size-3" aria-hidden />
	if (kind.includes('link') || kind.includes('convert')) return <Link2 className="size-3" aria-hidden />
	if (kind.includes('split')) return <Scissors className="size-3" aria-hidden />
	if (kind.includes('merg')) return <GitMerge className="size-3" aria-hidden />
	return <ArrowRightLeft className="size-3" aria-hidden />
}

function formatEventDescription(event: MailConversationEventDto): string {
	const payload = event.payload
	if (event.kind === 'status_changed' && typeof payload['to'] === 'string') {
		const from = typeof payload['from'] === 'string' ? payload['from'] : ''
		return from ? `changed status ${from} → ${payload['to']}` : `changed status to ${payload['to']}`
	}
	if (event.kind === 'tag_added' && typeof payload['name'] === 'string') {
		return `added tag ${payload['name']}`
	}
	if (event.kind === 'converted' && typeof payload['identifier'] === 'string') {
		return `converted to task ${payload['identifier']}`
	}
	return event.kind.replaceAll('_', ' ')
}

export function EventRow({ event }: { readonly event: MailConversationEventDto }) {
	const actor = event.actorName ?? t('mail.timeline.system')
	return (
		<div className="flex items-center gap-3 py-0.5 text-xs text-muted-foreground">
			<span aria-hidden className="h-px flex-1 bg-border/70" />
			<span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-[11px]">
				{eventIcon(event.kind)}
				<span className="font-medium text-foreground/80">{actor}</span>
				<span>{formatEventDescription(event)}</span>
				<span aria-hidden>·</span>
				<time className="tabular-nums">{new Date(event.createdAt).toLocaleString()}</time>
			</span>
			<span aria-hidden className="h-px flex-1 bg-border/70" />
		</div>
	)
}
