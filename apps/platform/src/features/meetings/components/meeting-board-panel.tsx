import type { DocPageDetailDto, MeetingBoardDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Plus, RefreshCw, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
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
}

/** Meeting-stage whiteboard panel: attaches/creates the meeting board and embeds the normal collaborative board surface. */
export function MeetingBoardPanel({
	meetingId,
	api,
	isPreview,
	currentUserId,
	userDisplayName
}: MeetingBoardPanelProps) {
	const [boards, setBoards] = useState<readonly MeetingBoardDto[]>([])
	const [selectedPageId, setSelectedPageId] = useState<string | null>(null)
	const [detail, setDetail] = useState<DocPageDetailDto | null>(null)
	const [attachPageId, setAttachPageId] = useState('')
	const [error, setError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)

	const refresh = useCallback(async () => {
		if (!api.listMeetingBoards) return
		try {
			const rows = await api.listMeetingBoards(meetingId)
			setBoards(rows)
			setSelectedPageId((current) => current ?? rows[0]?.pageId ?? null)
			setError(null)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to load meeting boards')
		}
	}, [api, meetingId])

	useEffect(() => {
		void refresh()
	}, [refresh])

	useEffect(() => {
		if (!selectedPageId) {
			setDetail(null)
			return
		}
		let cancelled = false
		api
			.getDocDetail(selectedPageId)
			.then((next) => {
				if (!cancelled) setDetail(next)
			})
			.catch((err) => {
				if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to open board')
			})
		return () => {
			cancelled = true
		}
	}, [api, selectedPageId])

	async function createBoard() {
		if (!api.createMeetingBoard) return
		setBusy(true)
		try {
			const created = await api.createMeetingBoard(meetingId, {})
			setBoards((prev) => [created, ...prev.filter((board) => board.pageId !== created.pageId)])
			setSelectedPageId(created.pageId)
			setError(null)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to create board')
		} finally {
			setBusy(false)
		}
	}

	async function attachBoard() {
		const pageId = attachPageId.trim()
		if (!pageId || !api.attachMeetingBoard) return
		setBusy(true)
		try {
			const attached = await api.attachMeetingBoard(meetingId, pageId)
			setBoards((prev) => [attached, ...prev.filter((board) => board.pageId !== attached.pageId)])
			setSelectedPageId(attached.pageId)
			setAttachPageId('')
			setError(null)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to attach board')
		} finally {
			setBusy(false)
		}
	}

	return (
		<section
			aria-label={t('meetings.board.open')}
			className="flex h-full min-h-0 flex-col rounded-xl border border-border bg-card"
		>
			<div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2 py-2">
				<Select
					value={selectedPageId ?? ''}
					onValueChange={(value) => setSelectedPageId(value || null)}
					disabled={boards.length === 0}
				>
					<SelectTrigger aria-label={t('meetings.board.open-board')} className="h-8 min-w-36 flex-1 text-xs">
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
				<Button type="button" size="icon" tone="ghost" className="size-8" onClick={() => void refresh()}>
					<RefreshCw className="size-3.5" aria-hidden />
				</Button>
				{api.createMeetingBoard ? (
					<Button type="button" size="sm" tone="outline" disabled={busy} onClick={() => void createBoard()}>
						<Plus className="size-3.5" aria-hidden />
						{t('meetings.board.new')}
					</Button>
				) : null}
			</div>

			{api.attachMeetingBoard ? (
				<form
					className="flex gap-1.5 border-b border-border px-2 py-2"
					onSubmit={(ev) => {
						ev.preventDefault()
						void attachBoard()
					}}
				>
					<Input
						value={attachPageId}
						onChange={(ev) => setAttachPageId(ev.target.value)}
						placeholder={t('meetings.board.attach-placeholder')}
						className="h-8 text-xs"
					/>
					<Button type="submit" size="sm" tone="outline" disabled={busy || attachPageId.trim().length === 0}>
						{t('meetings.board.share-existing')}
					</Button>
				</form>
			) : null}

			{error ? <p className="border-b border-border px-3 py-1.5 text-destructive text-xs">{error}</p> : null}

			<div className="min-h-0 flex-1">
				{detail ? (
					<BoardScreen
						detail={detail}
						api={api}
						isPreview={isPreview}
						forceReadOnly={!detail.canWrite}
						userDisplayName={userDisplayName}
						currentUserId={currentUserId}
					/>
				) : (
					<div className="flex h-full min-h-64 items-center justify-center p-6 text-center text-muted-foreground text-xs">
						{t('meetings.board.empty')}
					</div>
				)}
			</div>
		</section>
	)
}

export function MeetingBoardCloseButton({ onClose }: { readonly onClose: () => void }) {
	return (
		<Button type="button" size="icon" tone="ghost" aria-label={t('meetings.board.close')} onClick={onClose}>
			<X className="size-4" aria-hidden />
		</Button>
	)
}
