import { t } from '@huriro/i18n'
import { X } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import type { DocPeer } from './use-doc-presence'

const MAX_VISIBLE = 3

export interface PresenceStackProps {
	readonly peers: readonly DocPeer[]
	readonly followingPeerKey?: string | null | undefined
	readonly onToggleFollow?: ((peerKey: string) => void) | undefined
	readonly onStopFollowing?: (() => void) | undefined
}

function initialsOf(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean)
	const letters =
		parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}` : (parts[0]?.slice(0, 2) ?? '')
	return letters.toUpperCase() || '?'
}

function PeerAvatar({
	peer,
	isFollowing,
	onToggleFollow
}: {
	readonly peer: DocPeer
	readonly isFollowing: boolean
	readonly onToggleFollow?: ((peerKey: string) => void) | undefined
}) {
	const label = isFollowing
		? t('docs.presence.following-tooltip', { name: peer.name })
		: t('docs.presence.follow-tooltip', { name: peer.name })

	const avatar = (
		<Avatar
			className="size-6 ring-2 ring-background"
			style={isFollowing ? { boxShadow: `0 0 0 2px var(--background), 0 0 0 4px ${peer.color}` } : undefined}
		>
			<AvatarFallback
				className="text-[10px] font-semibold text-white"
				style={{ backgroundColor: peer.color }}
			>
				{initialsOf(peer.name)}
			</AvatarFallback>
		</Avatar>
	)

	if (!onToggleFollow) {
		return <span title={peer.name}>{avatar}</span>
	}

	return (
		<button
			type="button"
			aria-pressed={isFollowing}
			aria-label={label}
			title={label}
			onClick={() => onToggleFollow(peer.key)}
			className={cn(
				'relative rounded-full outline-none transition-transform hover:z-10 hover:scale-105 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring',
				isFollowing && 'z-10'
			)}
		>
			{avatar}
		</button>
	)
}

function formatTypingMessage(typingPeers: readonly DocPeer[]): string {
	const first = typingPeers[0]
	if (!first) return ''
	if (typingPeers.length === 1) {
		return t('docs.presence.typing-one', { name: first.name })
	}
	const second = typingPeers[1]
	if (typingPeers.length === 2 && second) {
		return t('docs.presence.typing-two', { first: first.name, second: second.name })
	}
	return t('docs.presence.typing-many', { name: first.name, count: typingPeers.length - 1 })
}

/**
 * Overlapping avatars of everyone else live in this document, plus live typing
 * indicator and click-to-follow pill. Overflow opens a full list.
 */
export function PresenceStack({
	peers,
	followingPeerKey,
	onToggleFollow,
	onStopFollowing
}: PresenceStackProps) {
	if (peers.length === 0) return null

	const visible = peers.slice(0, MAX_VISIBLE)
	const overflow = peers.slice(MAX_VISIBLE)
	const typingPeers = peers.filter((p) => p.isTyping)
	const followingPeer = followingPeerKey ? peers.find((p) => p.key === followingPeerKey) : undefined

	return (
		<div className="mr-1 flex items-center gap-1.5">
			{typingPeers.length > 0 ? (
				<span
					aria-live="polite"
					className="hidden items-center gap-1.5 rounded-full bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground md:inline-flex"
				>
					<span
						className="size-1.5 rounded-full bg-(--info) animate-pulse motion-reduce:animate-none"
						aria-hidden
					/>
					<span className="max-w-44 truncate">{formatTypingMessage(typingPeers)}</span>
				</span>
			) : null}

			{followingPeer ? (
				<span
					className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-accent/70 py-0.5 pl-2 pr-1 text-[11px] font-medium text-foreground"
					style={{ borderColor: followingPeer.color }}
				>
					<span className="max-w-28 truncate">
						{t('docs.presence.following', { name: followingPeer.name })}
					</span>
					<button
						type="button"
						aria-label={t('docs.presence.stop-following')}
						onClick={onStopFollowing}
						className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background/80 hover:text-foreground"
					>
						<X className="size-3" aria-hidden />
					</button>
				</span>
			) : null}

			<fieldset
				aria-label={t('docs.presence.label', { count: peers.length })}
				className="m-0 flex items-center -space-x-1.5 border-0 p-0"
			>
				{visible.map((peer) => (
					<PeerAvatar
						key={peer.key}
						peer={peer}
						isFollowing={followingPeerKey === peer.key}
						onToggleFollow={onToggleFollow}
					/>
				))}
				{overflow.length > 0 ? (
					<Popover>
						<PopoverTrigger asChild>
							<button
								type="button"
								aria-label={t('docs.presence.more', { count: overflow.length })}
								className="relative flex size-6 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground ring-2 ring-background transition-colors hover:bg-accent"
							>
								+{overflow.length}
							</button>
						</PopoverTrigger>
						<PopoverContent align="end" className="w-56 space-y-1 p-1.5">
							{overflow.map((peer) => {
								const isFollowing = followingPeerKey === peer.key
								return onToggleFollow ? (
									<button
										key={peer.key}
										type="button"
										aria-pressed={isFollowing}
										onClick={() => onToggleFollow(peer.key)}
										className={cn(
											'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors hover:bg-accent',
											isFollowing && 'bg-accent/70 font-medium'
										)}
									>
										<Avatar className="size-5 shrink-0">
											<AvatarFallback
												className="text-[9px] font-semibold text-white"
												style={{ backgroundColor: peer.color }}
											>
												{initialsOf(peer.name)}
											</AvatarFallback>
										</Avatar>
										<span className="min-w-0 flex-1 truncate">{peer.name}</span>
									</button>
								) : (
									<div key={peer.key} className="flex items-center gap-2 px-1.5 py-1 text-xs">
										<Avatar className="size-5 shrink-0">
											<AvatarFallback
												className="text-[9px] font-semibold text-white"
												style={{ backgroundColor: peer.color }}
											>
												{initialsOf(peer.name)}
											</AvatarFallback>
										</Avatar>
										<span className="truncate">{peer.name}</span>
									</div>
								)
							})}
						</PopoverContent>
					</Popover>
				) : null}
			</fieldset>
		</div>
	)
}
