import type { FileDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { FileIcon, Mic, Video, X } from 'lucide-react'
import { formatByteSize } from '../message/message-utils'

export interface StagedAttachment {
	readonly file: FileDto
	readonly previewUrl?: string | undefined
}

export interface ComposerAttachmentTrayProps {
	readonly attachments: readonly StagedAttachment[]
	readonly uploading: boolean
	readonly onRemove: (fileId: string) => void
}

/** Staged upload preview tray supporting playable audio/video clips, image thumbnails, and files. */
export function ComposerAttachmentTray({ attachments, uploading, onRemove }: ComposerAttachmentTrayProps) {
	if (attachments.length === 0 && !uploading) return null

	return (
		<div className="flex flex-wrap items-start gap-2 px-3 pt-2">
			{uploading ? (
				<div className="inline-flex items-center gap-2 rounded-xl border border-border/80 bg-surface-2/80 px-3 py-2 text-xs text-muted-foreground">
					<span aria-hidden className="size-2 animate-pulse rounded-full bg-primary" />
					<span>{t('chat.composer.uploading')}</span>
				</div>
			) : null}

			{attachments.map((item) => {
				const lowerType = item.file.contentType.toLowerCase()
				const removeLabel = t('chat.composer.remove-attachment', { name: item.file.filename })

				if (lowerType.startsWith('audio/')) {
					return (
						<div
							key={item.file.id}
							className="flex flex-col gap-1.5 rounded-xl border border-border/80 bg-surface-2/80 p-2.5 text-xs"
						>
							<div className="flex items-center justify-between gap-2">
								<div className="flex min-w-0 items-center gap-1.5">
									<span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/12 text-primary">
										<Mic className="size-3.5" aria-hidden />
									</span>
									<span className="max-w-36 truncate font-medium text-foreground">{item.file.filename}</span>
									<span className="shrink-0 text-[11px] text-muted-foreground tnum">
										{formatByteSize(item.file.byteSize)}
									</span>
								</div>
								<button
									type="button"
									aria-label={removeLabel}
									onClick={() => onRemove(item.file.id)}
									className="rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
								>
									<X className="size-3.5" aria-hidden />
								</button>
							</div>
							{item.previewUrl ? (
								// biome-ignore lint/a11y/useMediaCaption: staged audio clip preview before send
								<audio
									controls
									preload="metadata"
									src={item.previewUrl}
									aria-label={item.file.filename}
									className="h-8 w-56"
								/>
							) : null}
						</div>
					)
				}

				if (lowerType.startsWith('video/')) {
					return (
						<div
							key={item.file.id}
							className="w-56 overflow-hidden rounded-xl border border-border/80 bg-surface-2/80 text-xs"
						>
							{item.previewUrl ? (
								<video
									controls
									playsInline
									preload="metadata"
									src={item.previewUrl}
									aria-label={item.file.filename}
									className="max-h-32 w-full bg-background object-contain"
								>
									<track
										kind="captions"
										src="data:text/vtt;charset=utf-8,WEBVTT"
										label={item.file.filename}
									/>
								</video>
							) : null}
							<div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
								<div className="flex min-w-0 items-center gap-1.5">
									<Video className="size-3.5 shrink-0 text-primary" aria-hidden />
									<span className="truncate font-medium text-foreground">{item.file.filename}</span>
									<span className="shrink-0 text-[11px] text-muted-foreground tnum">
										{formatByteSize(item.file.byteSize)}
									</span>
								</div>
								<button
									type="button"
									aria-label={removeLabel}
									onClick={() => onRemove(item.file.id)}
									className="rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
								>
									<X className="size-3.5" aria-hidden />
								</button>
							</div>
						</div>
					)
				}

				if (lowerType.startsWith('image/') && lowerType !== 'image/svg+xml' && item.previewUrl) {
					return (
						<div
							key={item.file.id}
							className="flex items-center gap-2 rounded-xl border border-border/80 bg-surface-2/80 p-1.5 pe-2 text-xs"
						>
							<img
								src={item.previewUrl}
								alt={item.file.filename}
								className="size-10 shrink-0 rounded-lg object-cover"
							/>
							<div className="min-w-0">
								<p className="max-w-32 truncate font-medium text-foreground">{item.file.filename}</p>
								<p className="text-[11px] text-muted-foreground tnum">{formatByteSize(item.file.byteSize)}</p>
							</div>
							<button
								type="button"
								aria-label={removeLabel}
								onClick={() => onRemove(item.file.id)}
								className="rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
							>
								<X className="size-3.5" aria-hidden />
							</button>
						</div>
					)
				}

				return (
					<div
						key={item.file.id}
						className="flex items-center gap-2 rounded-xl border border-border/80 bg-surface-2/80 px-2.5 py-1.5 text-xs"
					>
						<FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
						<span className="max-w-40 truncate font-medium text-foreground">{item.file.filename}</span>
						<span className="text-[11px] text-muted-foreground tnum">
							{formatByteSize(item.file.byteSize)}
						</span>
						<button
							type="button"
							aria-label={removeLabel}
							onClick={() => onRemove(item.file.id)}
							className="rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
						>
							<X className="size-3.5" aria-hidden />
						</button>
					</div>
				)
			})}
		</div>
	)
}
