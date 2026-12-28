import type { BoardVoteSessionDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	type BoardElement,
	getElementPlainText,
	isElementEffectivelyLocked,
	moveElements
} from '@huriro/whiteboard'
import { BarChart3, Eye, Plus, Vote, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'

export interface BoardVotingPanelProps {
	readonly ydoc: Y.Doc
	readonly pageId: string
	readonly api: TaskApiBridge
	readonly elements: readonly BoardElement[]
	readonly canWrite: boolean
	readonly canComment: boolean
	readonly origin: string
	readonly open?: boolean | undefined
	readonly voteSignalSeq?: number | undefined
	readonly connStatus?: string | undefined
	readonly onStopUndoCapture?: (() => void) | undefined
	readonly onOpenChange?: ((open: boolean) => void) | undefined
	readonly onStatusChange?: ((status: string | undefined) => void) | undefined
}

function elementLabel(ydoc: Y.Doc, el: BoardElement): string {
	if (el.type === 'frame') return el.title || 'Frame'
	const text = getElementPlainText(ydoc, el.id).trim()
	if (text) return text.slice(0, 64)
	if (el.type === 'sticky') return 'Sticky note'
	if (el.type === 'shape') return `Shape (${el.shape})`
	return el.type
}

function isInsideFrame(el: BoardElement, frameId: string, byId: ReadonlyMap<string, BoardElement>): boolean {
	let parentId = el.parentId
	const seen = new Set<string>()
	while (parentId && !seen.has(parentId)) {
		if (parentId === frameId) return true
		seen.add(parentId)
		parentId = byId.get(parentId)?.parentId ?? null
	}
	return false
}

/** Voting is server-mediated: other participants' dots stay hidden until the SQL reveal path. */
export function BoardVotingPanel({
	ydoc,
	pageId,
	api,
	elements,
	canWrite,
	canComment,
	origin,
	open: openProp,
	voteSignalSeq = 0,
	connStatus,
	onStopUndoCapture,
	onOpenChange,
	onStatusChange
}: BoardVotingPanelProps) {
	const [internalOpen, setInternalOpen] = useState(false)
	const isControlled = openProp !== undefined
	const open = isControlled ? openProp : internalOpen
	const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
		const resolved = typeof next === 'function' ? next(open) : next
		if (isControlled) onOpenChange?.(resolved)
		else setInternalOpen(resolved)
	}
	const [sessions, setSessions] = useState<readonly BoardVoteSessionDto[]>([])
	const [creating, setCreating] = useState(false)
	const [title, setTitle] = useState('')
	const [votesPerUser, setVotesPerUser] = useState(3)
	const [anonymous, setAnonymous] = useState(true)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const refresh = useCallback(async () => {
		if (!api.listBoardVoteSessions) return
		try {
			const rows = await api.listBoardVoteSessions(pageId)
			setSessions(rows)
			setError(null)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to load vote sessions')
		}
	}, [api, pageId])

	// Fetch once on mount so the toolbar open-vote indicator lights up without opening the panel.
	useEffect(() => {
		void refresh()
	}, [refresh])

	// Server broadcasts `collab_signal` ('votes') on session open/reveal/close (never on casts).
	useEffect(() => {
		if (voteSignalSeq > 0) void refresh()
	}, [voteSignalSeq, refresh])

	useEffect(() => {
		if (!open) return
		void refresh()
		if (connStatus === 'connected') return
		const interval = window.setInterval(() => void refresh(), 15_000)
		return () => window.clearInterval(interval)
	}, [connStatus, open, refresh])

	const session = useMemo(
		() =>
			sessions.find((row) => row.status === 'open') ??
			sessions.find((row) => row.status === 'revealed') ??
			sessions[0] ??
			null,
		[sessions]
	)
	useEffect(() => {
		onStatusChange?.(session?.status)
	}, [onStatusChange, session?.status])
	const elementsById = useMemo(() => new Map(elements.map((el) => [el.id, el])), [elements])
	const candidates = useMemo(
		() =>
			elements.filter((el) => {
				if (!['sticky', 'text', 'shape'].includes(el.type)) return false
				if (!session?.frameElementId) return true
				return el.id !== session.frameElementId && isInsideFrame(el, session.frameElementId, elementsById)
			}),
		[elements, elementsById, session?.frameElementId]
	)
	const myVoteSet = useMemo(
		() => new Set(session?.myVotes.map((vote) => vote.elementId) ?? []),
		[session?.myVotes]
	)
	const resultByElement = useMemo(
		() => new Map(session?.results.map((result) => [result.elementId, result]) ?? []),
		[session?.results]
	)
	const remainingVotes = session ? Math.max(0, session.votesPerUser - session.myVotes.length) : 0

	async function mutate(fn: () => Promise<BoardVoteSessionDto>) {
		setBusy(true)
		try {
			const updated = await fn()
			setSessions((prev) => [updated, ...prev.filter((row) => row.id !== updated.id)])
			setError(null)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Vote action failed')
		} finally {
			setBusy(false)
		}
	}

	function sortStickiesByVotes() {
		if (!session) return
		const ranked = candidates
			.filter((el) => el.type === 'sticky' && !isElementEffectivelyLocked(el, elementsById))
			.map((el) => ({ el, votes: resultByElement.get(el.id)?.voteCount ?? 0 }))
			.sort((a, b) => b.votes - a.votes || a.el.y - b.el.y || a.el.x - b.el.x)
		if (ranked.length < 2) return
		const minX = Math.min(...ranked.map(({ el }) => el.x))
		const minY = Math.min(...ranked.map(({ el }) => el.y))
		const columns = Math.max(1, Math.ceil(Math.sqrt(ranked.length)))
		moveElements(
			ydoc,
			ranked.map(({ el }, index) => ({
				id: el.id,
				x: minX + (index % columns) * (el.w + 24),
				y: minY + Math.floor(index / columns) * (el.h + 24)
			})),
			origin
		)
		onStopUndoCapture?.()
	}

	if (!api.listBoardVoteSessions) return null
	if (isControlled && !open) return null

	return (
		<div className="absolute top-16 right-3 z-20 flex flex-col items-end gap-2">
			{!isControlled ? (
				<Button
					type="button"
					size="sm"
					tone={open ? 'secondary' : 'outline'}
					onClick={() => setOpen((value) => !value)}
				>
					<Vote className="size-3.5" aria-hidden />
					<span>{t('whiteboard.voting.title')}</span>
					{session ? <Badge tone="secondary">{session.status}</Badge> : null}
				</Button>
			) : null}

			{open ? (
				<aside
					aria-label={t('whiteboard.voting.title')}
					className="flex max-h-[calc(100vh-10rem)] w-80 flex-col rounded-xl border border-border bg-card/95 shadow-lg backdrop-blur-md"
				>
					<div className="flex items-center justify-between border-b border-border px-3 py-2">
						<div className="flex items-center gap-2">
							<BarChart3 className="size-4 text-primary" aria-hidden />
							<h2 className="text-sm font-semibold text-foreground">{t('whiteboard.voting.title')}</h2>
						</div>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							aria-label="Close voting"
							className="size-6"
							onClick={() => setOpen(false)}
						>
							<X className="size-3.5" aria-hidden />
						</Button>
					</div>

					<div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
						{error ? <p className="text-destructive text-xs">{error}</p> : null}
						{!session ? (
							<p className="text-muted-foreground text-xs">{t('whiteboard.voting.empty')}</p>
						) : (
							<section className="space-y-2">
								<div className="flex items-start justify-between gap-2">
									<div>
										<h3 className="font-semibold text-sm">{session.title}</h3>
										<p className="text-muted-foreground text-xs">
											{t('whiteboard.voting.votes-remaining', { count: remainingVotes })}
										</p>
									</div>
									<Badge tone={session.status === 'open' ? 'info' : 'success'}>{session.status}</Badge>
								</div>

								{canWrite ? (
									<div className="flex gap-1.5">
										{session.status === 'open' ? (
											<Button
												type="button"
												size="sm"
												tone="outline"
												disabled={busy || !api.updateBoardVoteSession}
												onClick={() => {
													const updateSession = api.updateBoardVoteSession
													if (updateSession) void mutate(() => updateSession(pageId, session.id, 'reveal'))
												}}
											>
												<Eye className="size-3.5" aria-hidden />
												{t('whiteboard.voting.reveal')}
											</Button>
										) : null}
										{session.status !== 'closed' ? (
											<Button
												type="button"
												size="sm"
												tone="ghost"
												disabled={busy || !api.updateBoardVoteSession}
												onClick={() => {
													const updateSession = api.updateBoardVoteSession
													if (updateSession) void mutate(() => updateSession(pageId, session.id, 'close'))
												}}
											>
												{t('whiteboard.voting.close')}
											</Button>
										) : null}
									</div>
								) : null}

								<div className="space-y-1">
									{candidates.length === 0 ? (
										<p className="text-muted-foreground text-xs">{t('whiteboard.voting.no-targets')}</p>
									) : (
										candidates.slice(0, 100).map((el) => {
											const mine = myVoteSet.has(el.id)
											const result = resultByElement.get(el.id)
											const canVote = canComment && session.status === 'open' && (mine || remainingVotes > 0)
											return (
												<div
													key={el.id}
													className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-2 py-1.5"
												>
													<div className="min-w-0 flex-1">
														<p className="truncate text-xs font-medium text-foreground">
															{elementLabel(ydoc, el)}
														</p>
														{result ? (
															<p className="text-muted-foreground text-[11px]">
																{t('whiteboard.voting.vote-count', { count: result.voteCount })}
															</p>
														) : mine ? (
															<p className="text-primary text-[11px]">{t('whiteboard.voting.your-vote')}</p>
														) : null}
													</div>
													{session.status === 'open' && canComment ? (
														<Button
															type="button"
															size="sm"
															tone={mine ? 'secondary' : 'outline'}
															disabled={busy || !canVote}
															onClick={() => {
																if (mine && api.removeBoardVote) {
																	const removeVote = api.removeBoardVote
																	void mutate(() => removeVote(pageId, session.id, el.id))
																} else if (api.castBoardVote) {
																	const castVote = api.castBoardVote
																	void mutate(() => castVote(pageId, session.id, el.id))
																}
															}}
														>
															{mine ? t('whiteboard.voting.remove') : t('whiteboard.voting.vote')}
														</Button>
													) : null}
												</div>
											)
										})
									)}
								</div>

								{session.status !== 'open' && canWrite ? (
									<Button type="button" size="sm" tone="outline" onClick={sortStickiesByVotes}>
										{t('whiteboard.voting.sort-stickies')}
									</Button>
								) : null}
							</section>
						)}

						{canWrite ? (
							<section className="border-t border-border pt-3">
								{!creating ? (
									<Button type="button" size="sm" tone="outline" onClick={() => setCreating(true)}>
										<Plus className="size-3.5" aria-hidden />
										{t('whiteboard.voting.new-session')}
									</Button>
								) : (
									<form
										className="space-y-2"
										onSubmit={(ev) => {
											ev.preventDefault()
											const trimmed = title.trim()
											if (!trimmed || !api.createBoardVoteSession) return
											const createSession = api.createBoardVoteSession
											void mutate(() =>
												createSession(pageId, { title: trimmed, votesPerUser, anonymous })
											).then(() => {
												setCreating(false)
												setTitle('')
											})
										}}
									>
										<Input
											value={title}
											onChange={(ev) => setTitle(ev.target.value)}
											placeholder={t('whiteboard.voting.session-title-placeholder')}
											maxLength={200}
										/>
										<label
											htmlFor="board-votes-per-user"
											className="flex items-center justify-between gap-2 text-xs"
										>
											<span>{t('whiteboard.voting.votes-per-user')}</span>
											<Input
												id="board-votes-per-user"
												type="number"
												min={1}
												max={100}
												value={votesPerUser}
												onChange={(ev) =>
													setVotesPerUser(Math.max(1, Math.min(100, Number(ev.target.value) || 1)))
												}
												className="w-20"
											/>
										</label>
										<label className="flex items-center gap-2 text-xs">
											<input
												type="checkbox"
												checked={anonymous}
												onChange={(ev) => setAnonymous(ev.target.checked)}
											/>
											<span>{t('whiteboard.voting.anonymous')}</span>
										</label>
										<div className="flex gap-1.5">
											<Button type="submit" size="sm" disabled={busy || title.trim().length === 0}>
												{t('whiteboard.voting.start')}
											</Button>
											<Button type="button" size="sm" tone="ghost" onClick={() => setCreating(false)}>
												{t('whiteboard.voting.cancel')}
											</Button>
										</div>
									</form>
								)}
							</section>
						) : null}
					</div>
				</aside>
			) : null}
		</div>
	)
}
