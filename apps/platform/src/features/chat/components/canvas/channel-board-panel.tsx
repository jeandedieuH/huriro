import type { ChatChannelDto, DocPageDetailDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useEffect, useState } from 'react'
import { ErrorState } from '@/components/ui/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { BoardScreen } from '@/features/whiteboard/board-screen'
import { useWorkspace } from '@/lib/workspace'

export interface ChannelBoardPanelProps {
	readonly channel: ChatChannelDto
}

/** Channel board tab. Opening the tab lazily ensures the channel-scoped
 * whiteboard exists, then mounts the normal collaborative board surface. */
export function ChannelBoardPanel({ channel }: ChannelBoardPanelProps) {
	const { api, isPreview, currentUserId, userDisplayName } = useWorkspace()
	const [detail, setDetail] = useState<DocPageDetailDto | null>(null)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		setDetail(null)
		setError(null)
		void api
			.ensureChannelCanvas(channel.id, { kind: 'whiteboard' })
			.then(async (canvas) => {
				const nextDetail = canvas.detail ?? (await api.getDocDetail(canvas.pageId))
				if (!cancelled) setDetail(nextDetail)
			})
			.catch((err) => {
				if (!cancelled) setError(err instanceof Error ? err.message : t('chat.board.error'))
			})
		return () => {
			cancelled = true
		}
	}, [api, channel.id])

	if (error) {
		return (
			<div className="flex min-h-0 flex-1 items-center justify-center p-6">
				<ErrorState title={t('chat.board.error')} message={error} />
			</div>
		)
	}
	if (!detail) {
		return (
			<div className="min-h-0 flex-1 p-6">
				<Skeleton className="h-full w-full" />
			</div>
		)
	}
	return (
		<BoardScreen
			detail={detail}
			api={api}
			isPreview={isPreview}
			userDisplayName={userDisplayName}
			currentUserId={currentUserId}
		/>
	)
}
