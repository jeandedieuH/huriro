import type {
	ChatAttachmentDto,
	ChatLinkPreviewDto,
	ChatMessageDto,
	ChatRichLinkDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	CheckSquare,
	Download,
	ExternalLink,
	FileIcon,
	FileText,
	Headphones,
	Mail,
	Mic,
	ShieldAlert,
	Video
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatByteSize, formatMessageTime, getAuthorInitials } from './message-utils'

export interface MessageQuoteBlockProps {
	readonly quotedMessage: ChatMessageDto
	readonly authorName: string
	readonly onJumpToMessage?: ((messageId: string) => void) | undefined
}

/** Bordered reply-quote preview card with optional click-to-jump behavior. */
export function MessageQuoteBlock({ quotedMessage, authorName, onJumpToMessage }: MessageQuoteBlockProps) {
	const inner = (
		<>
			<div className="flex items-center gap-1.5">
				<span
					aria-hidden
					className="flex size-4 shrink-0 items-center justify-center rounded bg-primary/15 text-[9px] font-semibold text-primary"
				>
					{getAuthorInitials(authorName)}
				</span>
				<span className="truncate font-semibold text-foreground">{authorName}</span>
				<span className="text-[11px] text-muted-foreground tnum">
					{formatMessageTime(quotedMessage.createdAt)}
				</span>
			</div>
			<p className="mt-1 line-clamp-2 text-muted-foreground">{quotedMessage.bodyText}</p>
		</>
	)

	if (onJumpToMessage) {
		return (
			<button
				type="button"
				aria-label={t('chat.message.jump-to-quoted')}
				onClick={() => onJumpToMessage(quotedMessage.id)}
				className="mt-1.5 block w-full max-w-xl rounded-e-lg rounded-s-xs border-s-2 border-primary/60 bg-surface-2/80 px-3 py-2 text-start text-xs transition-colors hover:bg-surface-2"
			>
				{inner}
			</button>
		)
	}

	return (
		<blockquote className="mt-1.5 max-w-xl rounded-e-lg rounded-s-xs border-s-2 border-primary/60 bg-surface-2/80 px-3 py-2 text-xs">
			{inner}
		</blockquote>
	)
}

export interface MessageRichLinksProps {
	readonly richLinks: readonly ChatRichLinkDto[]
	readonly onSelectRichLink: (link: ChatRichLinkDto) => void
}

/** Tactile entity mention chips for issues, docs, and mail conversations. */
export function MessageRichLinks({ richLinks, onSelectRichLink }: MessageRichLinksProps) {
	if (richLinks.length === 0) return null

	return (
		<div className="mt-2 flex flex-wrap gap-1.5">
			{richLinks.map((rl) => {
				const Icon = rl.kind === 'issue' ? CheckSquare : rl.kind === 'doc_page' ? FileText : Mail
				return (
					<button
						key={`${rl.kind}:${rl.ref}`}
						type="button"
						onClick={() => onSelectRichLink(rl)}
						className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 py-1 text-xs shadow-(--shadow-0) transition-colors hover:border-border hover:bg-accent"
					>
						<Icon className="size-3.5 shrink-0 text-primary" aria-hidden />
						<Badge tone="secondary" className="px-1.5 py-0 text-[11px]">
							{rl.ref}
						</Badge>
						<span className="max-w-52 truncate font-medium text-foreground">{rl.title}</span>
						{rl.subtitle ? (
							<span className="hidden max-w-32 truncate text-muted-foreground sm:inline">
								· {rl.subtitle}
							</span>
						) : null}
					</button>
				)
			})}
		</div>
	)
}

export interface MessageAttachmentsProps {
	readonly attachments: readonly ChatAttachmentDto[]
}

/** Elevated media players (video, audio, non-SVG images) and file attachment cards. */
export function MessageAttachments({ attachments }: MessageAttachmentsProps) {
	if (attachments.length === 0) return null

	return (
		<div className="mt-2 flex flex-wrap gap-2">
			{attachments.map((att) => {
				const safeToRender = att.scanStatus === 'clean' || att.scanStatus === 'unscanned'
				const lowerType = att.contentType.toLowerCase()

				if (safeToRender && lowerType.startsWith('video/')) {
					return (
						<div
							key={att.fileId}
							className="w-full max-w-md overflow-hidden rounded-xl border border-border/80 bg-card shadow-(--shadow-1)"
						>
							<video
								controls
								playsInline
								preload="metadata"
								src={att.downloadUrl}
								aria-label={att.filename}
								className="max-h-72 w-full bg-background object-contain"
							>
								<track kind="captions" src="data:text/vtt;charset=utf-8,WEBVTT" label={att.filename} />
							</video>
							<div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2 text-xs">
								<div className="flex min-w-0 items-center gap-2">
									<span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
										<Video className="size-3.5" aria-hidden />
									</span>
									<div className="min-w-0">
										<p className="truncate font-medium text-foreground">{att.filename}</p>
										<p className="text-[11px] text-muted-foreground tnum">{formatByteSize(att.byteSize)}</p>
									</div>
								</div>
								<a
									href={att.downloadUrl}
									download={att.filename}
									className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium text-primary transition-colors hover:bg-primary/10"
								>
									<Download className="size-3.5" aria-hidden />
									<span>{t('chat.message.attachment-download')}</span>
								</a>
							</div>
						</div>
					)
				}

				if (safeToRender && lowerType.startsWith('audio/')) {
					return (
						<div
							key={att.fileId}
							className="w-full max-w-md rounded-xl border border-border/80 bg-card p-3 text-xs shadow-(--shadow-1)"
						>
							<div className="flex items-center justify-between gap-2">
								<div className="flex min-w-0 items-center gap-2">
									<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
										<Mic className="size-4" aria-hidden />
									</span>
									<div className="min-w-0">
										<p className="truncate font-medium text-foreground">{att.filename}</p>
										<p className="text-[11px] text-muted-foreground tnum">{formatByteSize(att.byteSize)}</p>
									</div>
								</div>
								<a
									href={att.downloadUrl}
									download={att.filename}
									className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium text-primary transition-colors hover:bg-primary/10"
								>
									<Download className="size-3.5" aria-hidden />
									<span>{t('chat.message.attachment-download')}</span>
								</a>
							</div>
							{/* biome-ignore lint/a11y/useMediaCaption: user-recorded voice clips have no static WebVTT caption track */}
							<audio
								controls
								preload="metadata"
								src={att.downloadUrl}
								aria-label={att.filename}
								className="mt-2.5 h-9 w-full"
							/>
						</div>
					)
				}

				if (safeToRender && lowerType.startsWith('image/') && lowerType !== 'image/svg+xml') {
					return (
						<div
							key={att.fileId}
							className="max-w-sm overflow-hidden rounded-xl border border-border/80 bg-card shadow-(--shadow-1)"
						>
							<img
								src={att.downloadUrl}
								alt={att.filename}
								loading="lazy"
								className="max-h-64 w-full object-cover"
							/>
							<div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-1.5 text-xs">
								<div className="min-w-0">
									<p className="truncate font-medium text-foreground">{att.filename}</p>
									<p className="text-[11px] text-muted-foreground tnum">{formatByteSize(att.byteSize)}</p>
								</div>
								<a
									href={att.downloadUrl}
									download={att.filename}
									className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium text-primary transition-colors hover:bg-primary/10"
								>
									<Download className="size-3.5" aria-hidden />
									<span>{t('chat.message.attachment-download')}</span>
								</a>
							</div>
						</div>
					)
				}

				return (
					<div
						key={att.fileId}
						className="flex items-center gap-2.5 rounded-xl border border-border/80 bg-card px-3 py-2 text-xs shadow-(--shadow-1)"
					>
						<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted-foreground">
							<FileIcon className="size-4" aria-hidden />
						</span>
						<div className="min-w-0">
							<p className="max-w-48 truncate font-medium text-foreground">{att.filename}</p>
							<p className="text-[11px] text-muted-foreground tnum">{formatByteSize(att.byteSize)}</p>
						</div>
						{safeToRender ? (
							<a
								href={att.downloadUrl}
								download={att.filename}
								className="ms-1 inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-primary transition-colors hover:bg-primary/10"
							>
								<Download className="size-3.5" aria-hidden />
								<span>{t('chat.message.attachment-download')}</span>
							</a>
						) : att.scanStatus === 'pending' ? (
							<Badge tone="secondary">{t('chat.message.attachment-pending')}</Badge>
						) : (
							<Badge tone="danger">{t('chat.message.attachment-infected')}</Badge>
						)}
					</div>
				)
			})}
		</div>
	)
}

export interface MessageLinkPreviewsProps {
	readonly linkPreviews: readonly ChatLinkPreviewDto[]
}

/** Left-accented URL unfurl cards with optional thumbnail and security block banner. */
export function MessageLinkPreviews({ linkPreviews }: MessageLinkPreviewsProps) {
	if (linkPreviews.length === 0) return null

	return (
		<div className="mt-2 space-y-1.5">
			{linkPreviews.map((lp) =>
				lp.status === 'blocked' ? (
					<div
						key={lp.id}
						className="flex max-w-md items-center gap-2 rounded-lg border border-border/80 bg-surface-2 px-3 py-2 text-xs text-muted-foreground"
					>
						<ShieldAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
						<span>{t('chat.message.preview-blocked')}</span>
					</div>
				) : lp.status === 'ok' ? (
					<a
						key={lp.id}
						href={lp.canonicalUrl ?? lp.url}
						target="_blank"
						rel="noopener noreferrer"
						className="flex max-w-lg items-start justify-between gap-3 rounded-e-xl rounded-s-xs border border-border/80 border-s-2 border-s-primary/50 bg-surface-2/60 p-3 text-xs transition-colors hover:bg-accent/30"
					>
						<div className="min-w-0 flex-1">
							{lp.siteName ? (
								<p className="inline-flex items-center gap-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
									<span>{lp.siteName}</span>
									<ExternalLink className="size-2.5" aria-hidden />
								</p>
							) : null}
							<p className="mt-0.5 font-semibold text-foreground">{lp.title || lp.url}</p>
							{lp.description ? (
								<p className="mt-1 line-clamp-2 leading-relaxed text-muted-foreground">{lp.description}</p>
							) : null}
						</div>
						{lp.imageUrl ? (
							<img
								src={lp.imageUrl}
								alt=""
								className="size-14 shrink-0 rounded-lg border border-border/60 object-cover"
							/>
						) : null}
					</a>
				) : null
			)}
		</div>
	)
}

export interface MessageHuddleCardProps {
	readonly huddleId: string
	readonly active: boolean
	readonly onJoinHuddle?: ((huddleId: string) => Promise<void> | void) | undefined
	readonly onEndHuddle?: ((huddleId: string) => Promise<void> | void) | undefined
}

/** Structured huddle status card inside a channel message stream. */
export function MessageHuddleCard({ huddleId, active, onJoinHuddle, onEndHuddle }: MessageHuddleCardProps) {
	return (
		<div className="mt-2 flex max-w-sm items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-2.5 shadow-(--shadow-1)">
			<div className="flex items-center gap-2.5">
				<span
					className={cn(
						'flex size-8 shrink-0 items-center justify-center rounded-lg',
						active ? 'bg-primary/12 text-primary' : 'bg-surface-2 text-muted-foreground'
					)}
				>
					<Headphones className="size-4" aria-hidden />
				</span>
				<div className="flex items-center gap-1.5">
					{active ? <span aria-hidden className="size-2 rounded-full bg-success" /> : null}
					<span className="text-xs font-semibold text-foreground">
						{active ? t('chat.huddle.started') : t('chat.huddle.ended')}
					</span>
				</div>
			</div>
			{active ? (
				<div className="flex items-center gap-1.5">
					{onJoinHuddle ? (
						<Button size="sm" type="button" onClick={() => void onJoinHuddle(huddleId)}>
							{t('chat.huddle.join')}
						</Button>
					) : null}
					{onEndHuddle ? (
						<Button size="sm" tone="outline" type="button" onClick={() => void onEndHuddle(huddleId)}>
							{t('chat.huddle.end')}
						</Button>
					) : null}
				</div>
			) : null}
		</div>
	)
}
