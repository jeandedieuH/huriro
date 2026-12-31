import type { DocPageDetailDto, DocPageDto, MeetingBoardDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useOptionalSyncEngine, useSyncInvalidation } from '@huriro/sync-client'
import { Eye, EyeOff, Pencil, Plus, RefreshCw, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { BoardScreen } from '@/features/whiteboard/board-screen'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'

export interface MeetingBoardPanelProps {
	readonly meetingId: string
	readonly api: TaskApiBridge
	readonly isPreview: boolean
	readonly currentUserId: string
	readonly userDisplayName: string
	/** Controlled active whiteboard page synced across meeting participants. */
	readonly activePageId?: string | null | undefined
	/** Display name of the participant who started the shared whiteboard session. */
	readonly startedByName?: string | null | undefined
	/** True when the current user can end the shared whiteboard session for everyone. */
	readonly canManageSession?: boolean | undefined
	/** Fired when this user creates, attaches, or switches a board so everyone sees it. */
	readonly onBoardActivated?:
		| ((board: { readonly pageId: string; readonly title: string }) => void)
		| undefined
	/** Fired when the linked boards list loads (enables late-joiner whiteboard discovery). */
	readonly onBoardsLoaded?: ((boards: readonly MeetingBoardDto[]) => void) | undefined
	/** Hides the prominent whiteboard locally without ending the session for others. */
	readonly onHideLocal?: (() => void) | undefined
	/** Ends the shared whiteboard session for all participants. */
	readonly onEndForAll?: (() => void) | undefined
}

type LoadStatus = 'loading' | 'error' | 'ready'

/**
 * Prominent meeting-stage whiteboard panel.
 * Creates/attaches collaborative whiteboards, surfaces edit vs. view-only rights,
 * and notifies parent stage so every participant sees the active session.
 */
export function MeetingBoardPanel({
	meetingId,
	api,
	isPreview,
	currentUserId,
	userDisplayName,
	activePageId,
	startedByName,
	canManageSession,
	onBoardActivated,
	onBoardsLoaded,
	onHideLocal,
	onEndForAll
}: MeetingBoardPanelProps) {
	const [boards, setBoards] = useState<readonly MeetingBoardDto[]>([])
	const [selectedPageId, setSelectedPageId] = useState<string | null>(activePageId ?? null)
	const [detail, setDetail] = useState<DocPageDetailDto | null>(null)
	const [attachPageId, setAttachPageId] = useState('')
	const [listStatus, setListStatus] = useState<LoadStatus>('loading')
	const [listErrorStatus, setListErrorStatus] = useState<number | null>(null)
	const [detailStatus, setDetailStatus] = useState<LoadStatus>('loading')
	const [detailAttempt, setDetailAttempt] = useState(0)
	const [mutationError, setMutationError] = useState(false)
	const [busy, setBusy] = useState(false)
	const refreshSeqRef = useRef(0)
	const onBoardsLoadedRef = useRef(onBoardsLoaded)
	onBoardsLoadedRef.current = onBoardsLoaded

	const refresh = useCallback(
		async (opts?: { readonly silent?: boolean }) => {
			if (!api.listMeetingBoards) return
			const silent = opts?.silent === true
			const refreshSeq = ++refreshSeqRef.current
			if (!silent) {
				setListStatus('loading')
				setListErrorStatus(null)
				setMutationError(false)
			}
			try {
				const rows = await api.listMeetingBoards(meetingId)
				if (refreshSeqRef.current !== refreshSeq) return
				setBoards(rows)
				setListStatus('ready')
				onBoardsLoadedRef.current?.(rows)
				setSelectedPageId((current) => {
					if (activePageId && rows.some((board) => board.pageId === activePageId)) return activePageId
					if (current && rows.some((board) => board.pageId === current)) return current
					return rows[0]?.pageId ?? null
				})
				if (rows.length === 0) {
					setDetail(null)
					setDetailStatus('ready')
				} else if (!silent) {
					setDetailAttempt((attempt) => attempt + 1)
				}
			} catch (err) {
				if (refreshSeqRef.current !== refreshSeq || silent) return
				setListErrorStatus((err as { status?: number }).status ?? null)
				setListStatus('error')
				setDetail(null)
				setDetailStatus('error')
			}
		},
		[activePageId, api, meetingId]
	)

	useEffect(() => {
		void refresh()
	}, [refresh])

	// Sync remote whiteboard selection into local state and refresh if the board isn't loaded yet.
	useEffect(() => {
		if (!activePageId) return
		setSelectedPageId(activePageId)
		if (listStatus === 'ready' && !boards.some((board) => board.pageId === activePageId)) {
			void refresh({ silent: true })
		}
	}, [activePageId, boards, listStatus, refresh])

	// Live meeting-board attach/detach updates via the entity_link sync scope (null-safe when no SyncProvider is mounted).
	const syncEngine = useOptionalSyncEngine()
	useEffect(() => {
		if (!syncEngine || isPreview) return
		const scope = `links:meeting:${meetingId}`
		void syncEngine.subscribeScope(scope).catch(() => {})
		return () => syncEngine.releaseScope(scope)
	}, [isPreview, meetingId, syncEngine])
	useSyncInvalidation(
		(change) =>
			!isPreview && change.entity === 'entity_link' && change.scope.includes(`links:meeting:${meetingId}`),
		() => {
			void refresh({ silent: true })
		}
	)

	// biome-ignore lint/correctness/useExhaustiveDependencies: detailAttempt intentionally retries an inaccessible board detail.
	useEffect(() => {
		if (listStatus !== 'ready' || !selectedPageId) {
			setDetail(null)
			setDetailStatus(listStatus === 'loading' ? 'loading' : listStatus === 'error' ? 'error' : 'ready')
			return
		}
		let cancelled = false
		setDetail(null)
		setDetailStatus('loading')
		api
			.getDocDetail(selectedPageId)
			.then((next) => {
				if (cancelled) return
				setDetail(next)
				setDetailStatus('ready')
			})
			.catch(() => {
				if (cancelled) return
				// ACL or read-only state can change while the call is open; never keep a stale board visible.
				setDetail(null)
				setDetailStatus('error')
			})
		return () => {
			cancelled = true
		}
	}, [api, detailAttempt, listStatus, selectedPageId])

	async function createBoard() {
		if (!api.createMeetingBoard || busy) return
		setBusy(true)
		setMutationError(false)
		try {
			const created = await api.createMeetingBoard(meetingId, {})
			setBoards((prev) => [created, ...prev.filter((board) => board.pageId !== created.pageId)])
			setSelectedPageId(created.pageId)
			onBoardActivated?.({ pageId: created.pageId, title: created.title })
		} catch {
			setMutationError(true)
		} finally {
			setBusy(false)
		}
	}

	const trimmedAttachPageId = attachPageId.trim()
	const duplicateAttach = boards.some((board) => board.pageId === trimmedAttachPageId)

	async function attachBoard(pageIdOverride?: string) {
		const targetId = (pageIdOverride ?? trimmedAttachPageId).trim()
		if (!targetId || boards.some((board) => board.pageId === targetId) || !api.attachMeetingBoard || busy) {
			return
		}
		setBusy(true)
		setMutationError(false)
		try {
			const attached = await api.attachMeetingBoard(meetingId, targetId)
			setBoards((prev) => [attached, ...prev.filter((board) => board.pageId !== attached.pageId)])
			setSelectedPageId(attached.pageId)
			if (!pageIdOverride) setAttachPageId('')
			onBoardActivated?.({ pageId: attached.pageId, title: attached.title })
		} catch {
			setMutationError(true)
		} finally {
			setBusy(false)
		}
	}

	function handleSelectBoard(nextPageId: string) {
		const nextId = nextPageId || null
		setSelectedPageId(nextId)
		if (nextId) {
			const board = boards.find((item) => item.pageId === nextId)
			if (board) onBoardActivated?.({ pageId: board.pageId, title: board.title })
		}
	}

	const workspaceBoards: readonly DocPageDto[] = (syncEngine?.collections.docPages.toArray ?? []).filter(
		(page) => page.pageKind === 'whiteboard' && !page.archivedAt
	)
	const attachableWorkspaceBoards = workspaceBoards.filter(
		(candidate) => !boards.some((attached) => attached.pageId === candidate.id)
	)

	let content: React.ReactNode
	if (listStatus === 'loading' && boards.length === 0) {
		content = <PanelMessage>{t('meetings.board.loading')}</PanelMessage>
	} else if (listStatus === 'error') {
		content = (
			<PanelMessage error>
				<span>
					{listErrorStatus === 403 ? t('meetings.board.access-denied') : t('meetings.board.load-error')}
				</span>
				<Button type="button" size="sm" tone="outline" onClick={() => void refresh()}>
					{t('meetings.controls.retry')}
				</Button>
			</PanelMessage>
		)
	} else if (detailStatus === 'loading' && selectedPageId) {
		content = <PanelMessage>{t('meetings.board.loading')}</PanelMessage>
	} else if (detailStatus === 'error' && selectedPageId) {
		content = (
			<PanelMessage error>
				<span>{t('meetings.board.detail-error')}</span>
				<Button
					type="button"
					size="sm"
					tone="outline"
					onClick={() => setDetailAttempt((attempt) => attempt + 1)}
				>
					{t('meetings.controls.retry')}
				</Button>
			</PanelMessage>
		)
	} else if (detail) {
		content = (
			<BoardScreen
				detail={detail}
				api={api}
				isPreview={isPreview}
				userDisplayName={userDisplayName}
				currentUserId={currentUserId}
			/>
		)
	} else {
		content = <PanelMessage>{t('meetings.board.empty')}</PanelMessage>
	}

	return (
		<section
			data-testid="meeting-whiteboard-stage"
			aria-label={t('meetings.board.open')}
			className="flex h-full min-h-[20rem] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-primary/35 bg-card shadow-sm"
		>
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2">
				<div className="flex min-w-0 flex-wrap items-center gap-2">
					{startedByName ? (
						<span className="truncate text-xs font-semibold text-foreground">
							{t('meetings.board.presenting', { name: startedByName })}
						</span>
					) : null}
					<Select
						value={selectedPageId ?? ''}
						onValueChange={handleSelectBoard}
						disabled={listStatus !== 'ready' || busy || boards.length === 0}
					>
						<SelectTrigger
							aria-label={t('meetings.board.open-board')}
							className="h-8 min-w-40 max-w-60 text-xs"
						>
							<SelectValue placeholder={t('meetings.board.empty')} />
						</SelectTrigger>
						<SelectContent>
							{boards.map((board) => (
								<SelectItem key={board.pageId} value={board.pageId}>
									{board.title}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					{detail ? (
						<Badge tone={detail.canWrite ? 'default' : 'secondary'}>
							{detail.canWrite ? (
								<Pencil className="mr-1 size-3" aria-hidden />
							) : (
								<Eye className="mr-1 size-3" aria-hidden />
							)}
							{detail.canWrite ? t('meetings.board.can-edit') : t('meetings.board.view-only')}
						</Badge>
					) : null}
				</div>

				<div className="flex flex-wrap items-center gap-1.5">
					<Button
						type="button"
						size="icon"
						tone="ghost"
						className="size-8"
						aria-label={t('meetings.board.refresh')}
						disabled={listStatus === 'loading' || busy}
						onClick={() => void refresh()}
					>
						<RefreshCw className="size-3.5" aria-hidden />
					</Button>
					{api.createMeetingBoard ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							disabled={busy || listStatus !== 'ready'}
							onClick={() => void createBoard()}
						>
							<Plus className="size-3.5" aria-hidden />
							{t('meetings.board.new')}
						</Button>
					) : null}
					{onHideLocal ? (
						<Button type="button" size="sm" tone="ghost" onClick={onHideLocal}>
							<EyeOff className="size-3.5" aria-hidden />
							<span className="hidden sm:inline">{t('meetings.board.hide-for-me')}</span>
						</Button>
					) : null}
					{canManageSession && onEndForAll ? (
						<Button type="button" size="sm" tone="destructive" onClick={onEndForAll}>
							<X className="size-3.5" aria-hidden />
							<span>{t('meetings.board.end-session')}</span>
						</Button>
					) : null}
				</div>
			</div>

			{api.attachMeetingBoard ? (
				<div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-1.5">
					{attachableWorkspaceBoards.length > 0 ? (
						<Select
							value=""
							onValueChange={(value) => {
								if (value) void attachBoard(value)
							}}
							disabled={listStatus !== 'ready' || busy}
						>
							<SelectTrigger aria-label={t('meetings.board.pick-existing')} className="h-8 w-56 text-xs">
								<SelectValue placeholder={t('meetings.board.pick-existing')} />
							</SelectTrigger>
							<SelectContent>
								{attachableWorkspaceBoards.map((board) => (
									<SelectItem key={board.id} value={board.id}>
										{board.title}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					) : null}
					<form
						className="flex min-w-48 flex-1 gap-1.5"
						onSubmit={(ev) => {
							ev.preventDefault()
							void attachBoard()
						}}
					>
						<Input
							value={attachPageId}
							onChange={(ev) => setAttachPageId(ev.target.value)}
							placeholder={t('meetings.board.attach-placeholder')}
							aria-label={t('meetings.board.attach-placeholder')}
							disabled={listStatus !== 'ready' || busy}
							className="h-8 text-xs"
						/>
						<Button
							type="submit"
							size="sm"
							tone="outline"
							disabled={busy || listStatus !== 'ready' || trimmedAttachPageId.length === 0 || duplicateAttach}
						>
							{t('meetings.board.share-existing')}
						</Button>
					</form>
				</div>
			) : null}

			{mutationError ? (
				<p className="border-b border-border px-3 py-1.5 text-destructive text-xs">
					{t('meetings.device.action-failed')}
				</p>
			) : null}
			<div className="min-h-0 flex-1">{content}</div>
		</section>
	)
}

function PanelMessage({ children, error }: { readonly children: React.ReactNode; readonly error?: boolean }) {
	return (
		<div
			role={error ? 'alert' : undefined}
			className={`flex h-full min-h-64 flex-col items-center justify-center gap-2 p-6 text-center text-xs ${error ? 'text-destructive' : 'text-muted-foreground'}`}
		>
			{children}
		</div>
	)
}

export function MeetingBoardCloseButton({ onClose }: { readonly onClose: () => void }) {
	return (
		<Button type="button" size="icon" tone="ghost" aria-label={t('meetings.board.close')} onClick={onClose}>
			<X className="size-4" aria-hidden />
		</Button>
	)
}
