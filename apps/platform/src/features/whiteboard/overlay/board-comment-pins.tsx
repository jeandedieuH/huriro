import type { DocCommentDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import type { BoardElement } from '@huriro/whiteboard'
import { MessageSquare, Send, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { BoardCamera } from '../stores/use-board-store'

export interface PendingBoardComment {
	readonly worldX: number
	readonly worldY: number
	readonly boardElementId: string | null
}

export interface BoardCommentPinsProps {
	readonly comments: readonly DocCommentDto[]
	readonly elementsById: ReadonlyMap<string, BoardElement>
	readonly camera: BoardCamera
	readonly activeCommentId: string | null
	readonly pendingPin: PendingBoardComment | null
	readonly onSelectComment: (commentId: string) => void
	readonly onCreateComment: (bodyText: string, pin: PendingBoardComment) => Promise<void>
	readonly onCancelPending: () => void
}

export function resolveCommentWorldPos(
	comment: DocCommentDto,
	elementsById: ReadonlyMap<string, BoardElement>
): { readonly x: number; readonly y: number } {
	if (comment.boardElementId) {
		const el = elementsById.get(comment.boardElementId)
		if (el) {
			return { x: el.x + el.w, y: el.y }
		}
	}
	return { x: comment.boardX ?? 0, y: comment.boardY ?? 0 }
}

export function BoardCommentPins({
	comments,
	elementsById,
	camera,
	activeCommentId,
	pendingPin,
	onSelectComment,
	onCreateComment,
	onCancelPending
}: BoardCommentPinsProps) {
	const [draft, setDraft] = useState('')
	const [submitting, setSubmitting] = useState(false)

	const roots = comments.filter(
		(c) =>
			!c.parentId && !c.deletedAt && !c.resolvedAt && (c.anchorKind === 'board' || c.boardX !== undefined)
	)

	return (
		<>
			{roots.map((c, idx) => {
				const world = resolveCommentWorldPos(c, elementsById)
				const sx = world.x * camera.zoom + camera.x
				const sy = world.y * camera.zoom + camera.y
				const active = c.id === activeCommentId
				return (
					<button
						key={c.id}
						type="button"
						aria-label={`Comment ${idx + 1}: ${c.bodyText.slice(0, 40)}`}
						onPointerDown={(ev) => ev.stopPropagation()}
						onClick={() => onSelectComment(c.id)}
						className={cn(
							'absolute z-20 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-xs font-semibold shadow-md transition-transform hover:scale-110',
							c.anchorOrphaned
								? 'border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100'
								: active
									? 'border-primary bg-primary text-primary-foreground'
									: 'border-border bg-card text-foreground'
						)}
						style={{ left: `${sx}px`, top: `${sy}px` }}
					>
						{idx + 1}
					</button>
				)
			})}

			{pendingPin ? (
				<div
					onPointerDown={(ev) => ev.stopPropagation()}
					className="absolute z-30 w-64 rounded-xl border border-border bg-popover p-2.5 shadow-lg"
					style={{
						left: `${pendingPin.worldX * camera.zoom + camera.x}px`,
						top: `${pendingPin.worldY * camera.zoom + camera.y}px`
					}}
				>
					<div className="mb-1.5 flex items-center justify-between text-xs font-medium text-muted-foreground">
						<span className="flex items-center gap-1">
							<MessageSquare className="size-3.5" aria-hidden />
							{t('whiteboard.add-comment' in {} ? 'whiteboard.comments.title' : 'whiteboard.comments.title')}
						</span>
						<button
							type="button"
							aria-label="Cancel comment"
							onClick={() => {
								setDraft('')
								onCancelPending()
							}}
							className="rounded p-0.5 hover:bg-muted"
						>
							<X className="size-3.5" />
						</button>
					</div>
					<Textarea
						autoFocus
						rows={2}
						value={draft}
						placeholder={t('whiteboard.comments.placeholder')}
						onChange={(e) => setDraft(e.target.value)}
						className="min-h-14 text-xs"
					/>
					<div className="mt-2 flex justify-end">
						<Button
							type="button"
							size="sm"
							disabled={submitting || draft.trim().length === 0}
							onClick={async () => {
								setSubmitting(true)
								try {
									await onCreateComment(draft.trim(), pendingPin)
									setDraft('')
								} finally {
									setSubmitting(false)
								}
							}}
							className="h-7 gap-1 text-xs"
						>
							<Send className="size-3" aria-hidden />
							<span>{t('whiteboard.comments.post')}</span>
						</Button>
					</div>
				</div>
			) : null}
		</>
	)
}
