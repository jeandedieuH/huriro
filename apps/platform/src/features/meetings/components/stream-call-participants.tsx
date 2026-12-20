import { t } from '@huriro/i18n'
import {
	hasAudio,
	hasScreenShare,
	ParticipantView,
	type StreamVideoParticipant
} from '@stream-io/video-react-sdk'
import { MicOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

/** Visual participant tiles only; remote audio is rendered once by ParticipantsAudio in the parent. */
export function ParticipantGrid(args: {
	readonly participants: readonly StreamVideoParticipant[]
	readonly videoEnabled: boolean
}) {
	const count = args.participants.length
	return (
		<div
			className={cn(
				'grid gap-3',
				count <= 1
					? 'mx-auto max-w-3xl grid-cols-1'
					: count === 2
						? 'sm:grid-cols-2'
						: 'sm:grid-cols-2 xl:grid-cols-3'
			)}
		>
			{args.participants.map((participant) => {
				const sharing = hasScreenShare(participant)
				const muted = !hasAudio(participant)
				return (
					<div
						key={participant.sessionId}
						className={cn(
							'relative overflow-hidden rounded-xl border bg-muted/30 p-2',
							participant.isSpeaking ? 'border-primary ring-2 ring-primary/30' : 'border-border'
						)}
					>
						{args.videoEnabled ? (
							<ParticipantView
								muteAudio
								participant={participant}
								trackType={sharing ? 'screenShareTrack' : 'videoTrack'}
								ParticipantViewUI={null}
								className="aspect-video w-full overflow-hidden rounded-lg"
							/>
						) : (
							<div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg bg-muted/40">
								<div
									className={cn(
										'flex size-12 items-center justify-center rounded-full text-sm font-semibold',
										participant.isSpeaking
											? 'bg-primary text-primary-foreground ring-4 ring-primary/30'
											: 'bg-secondary text-secondary-foreground'
									)}
								>
									{(participant.name || participant.userId).slice(0, 2).toUpperCase()}
								</div>
							</div>
						)}
						<div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
							<span className="truncate font-medium text-foreground">
								{participant.name || participant.userId}
							</span>
							<Badge tone={muted ? 'danger' : participant.isSpeaking ? 'default' : 'secondary'}>
								{muted ? <MicOff className="size-3" aria-hidden /> : null}
								{participant.isSpeaking
									? t('meetings.participants.speaking')
									: muted
										? t('meetings.participants.muted')
										: t('meetings.participants.connected')}
							</Badge>
						</div>
					</div>
				)
			})}
		</div>
	)
}
