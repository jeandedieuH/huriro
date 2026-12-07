import type { DocCommentDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { AlertTriangle, Check, RotateCcw, Send, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface BoardCommentsPanelProps {
	readonly comments: readonly DocCommentDto[]
	readonly activeCommentId: string | null
	readonly canComment: boolean
	readonly currentUserId: string
	readonly onFocusComment: (comment: DocCommentDto) => void
	readonly onReply: (parentId: string, bodyText: string) => Promise<void>
	readonly onResolveToggle: (commentId: string, resolved: boolean) => Promise<void>
	readonly onDelete: (commentId: string) => Promise<void>
	readonly onClose: () => void
}

export function BoardCommentsPanel({
	comments,
	activeCommentId,
	canComment,
	currentUserId,
	onFocusComment,
	onReply,
	onResolveToggle,
	onDelete,
	onClose
}: BoardCommentsPanelProps) {
	const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
	const [busyId, setBusyId] = useState<string | null>(null)

	const { roots, repliesByParent } = useMemo(() => {
		const live = comments.filter((c) => !c.deletedAt)
		const r: DocCommentDto[] = []
		const rep = new Map<string, DocCommentDto[]>()
		for (const c of live) {
			if (c.parentId) {
				const list = rep.get(c.parentId) ?? []
				list.push(c)
				rep.set(c.parentId, list)
			} else {
				r.push(c)
			}
		}
		return { roots: r, repliesByParent: rep }
	}, [comments])

	return (
		<aside
			aria-label={t('whiteboard.comments.title')}
			className="absolute top-16 right-3 bottom-20 z-20 flex w-72 flex-col rounded-xl border border-border/80 bg-card/95 shadow-lg backdrop-blur-md"
		>
			<div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
				<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
					{t('whiteboard.comments.title')} ({roots.length})
				</h2>
				<Button
					type="button"
					size="icon"
					tone="ghost"
					aria-label="Close comments"
					onClick={onClose}
					className="size-6"
				>
					<X className="size-3.5" aria-hidden />
				</Button>
			</div>

			<div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
				{roots.length === 0 ? (
					<p className="py-6 text-center text-xs text-muted-foreground">{t('whiteboard.comments.empty')}</p>
				) : (
					roots.map((thread) => {
						const replies = repliesByParent.get(thread.id) ?? []
						const draft = replyDrafts[thread.id] ?? ''
						const active = thread.id === activeCommentId
						return (
							<div
								key={thread.id}
								className={cn(
									'rounded-lg border p-2.5 text-xs transition-colors',
									active ? 'border-primary bg-primary/5' : 'border-border/70 bg-background/60'
								)}
							>
								<div className="flex items-start justify-between gap-2">
									<button
										type="button"
										onClick={() => onFocusComment(thread)}
										className="flex-1 text-left font-medium text-foreground hover:underline"
									>
										{thread.bodyText}
									</button>
									<div className="flex shrink-0 items-center gap-0.5">
										<Button
											type="button"
											size="icon"
											tone="ghost"
											disabled={busyId !== null}
											title={
												thread.resolvedAt ? t('whiteboard.comments.reopen') : t('whiteboard.comments.resolve')
											}
											aria-label={
												thread.resolvedAt ? t('whiteboard.comments.reopen') : t('whiteboard.comments.resolve')
											}
											onClick={async () => {
												setBusyId(thread.id)
												try {
													await onResolveToggle(thread.id, !thread.resolvedAt)
												} finally {
													setBusyId(null)
												}
											}}
											className="size-6"
										>
											{thread.resolvedAt ? <RotateCcw className="size-3" /> : <Check className="size-3" />}
										</Button>
										{thread.authorId === currentUserId ? (
											<Button
												type="button"
												size="icon"
												tone="ghost"
												disabled={busyId !== null}
												title={t('whiteboard.comments.delete')}
												aria-label={t('whiteboard.comments.delete')}
												onClick={async () => {
													setBusyId(thread.id)
													try {
														await onDelete(thread.id)
													} finally {
														setBusyId(null)
													}
												}}
												className="size-6 text-destructive"
											>
												<Trash2 className="size-3" />
											</Button>
										) : null}
									</div>
								</div>

								{thread.anchorOrphaned ? (
									<Badge tone="warning" className="mt-1.5 gap-1 text-[10px]">
										<AlertTriangle className="size-3" aria-hidden />
										<span>{t('whiteboard.comments.orphaned')}</span>
									</Badge>
								) : null}

								{replies.length > 0 ? (
									<div className="mt-2 space-y-1 border-l-2 border-border pl-2">
										{replies.map((rep) => (
											<p key={rep.id} className="text-[11px] text-muted-foreground">
												{rep.bodyText}
											</p>
										))}
									</div>
								) : null}

								{canComment ? (
									<form
										className="mt-2 flex items-center gap-1"
										onSubmit={async (ev) => {
											ev.preventDefault()
											if (!draft.trim()) return
											setBusyId(thread.id)
											try {
												await onReply(thread.id, draft.trim())
												setReplyDrafts((prev) => ({ ...prev, [thread.id]: '' }))
											} finally {
												setBusyId(null)
											}
										}}
									>
										<Input
											value={draft}
											placeholder={t('whiteboard.comments.reply')}
											onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))}
											className="h-7 text-[11px]"
										/>
										<Button
											type="submit"
											size="icon"
											tone="ghost"
											disabled={busyId !== null || !draft.trim()}
											aria-label={t('whiteboard.comments.reply')}
											className="size-7 shrink-0"
										>
											<Send className="size-3" />
										</Button>
									</form>
								) : null}
							</div>
						)
					})
				)}
			</div>
		</aside>
	)
}
