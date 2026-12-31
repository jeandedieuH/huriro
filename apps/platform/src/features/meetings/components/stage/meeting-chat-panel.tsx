import type { ChatAttachmentDto, FileDto, MeetingChatMessageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Download, FileIcon, Link2, Paperclip, Send, ShieldAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

interface StagedMeetingAttachment {
	readonly file: FileDto
	readonly previewUrl?: string | undefined
}

export interface MeetingChatPanelProps {
	readonly messages: readonly MeetingChatMessageDto[]
	readonly isLinkedToConversation?: boolean | undefined
	readonly onSendChat: (bodyText: string, attachmentFileIds?: readonly string[]) => Promise<void> | void
	readonly onUploadFile?: ((file: File) => Promise<FileDto>) | undefined
}

function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatTime(iso: string): string {
	const parsed = Date.parse(iso)
	if (!Number.isFinite(parsed)) return ''
	return new Date(parsed).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function createImagePreviewUrl(file: File): string | undefined {
	const lower = file.type.toLowerCase()
	if (!lower.startsWith('image/') || lower === 'image/svg+xml') return undefined
	if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return undefined
	return URL.createObjectURL(file)
}

function revokePreviewUrls(items: readonly StagedMeetingAttachment[]) {
	if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return
	for (const item of items) {
		if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
	}
}

function MeetingMessageAttachments({ attachments }: { readonly attachments: readonly ChatAttachmentDto[] }) {
	if (attachments.length === 0) return null
	return (
		<div className="mt-1.5 space-y-1.5">
			{attachments.map((att) => {
				const safeToRender = att.scanStatus === 'clean' || att.scanStatus === 'unscanned'
				const lowerType = att.contentType.toLowerCase()

				if (!safeToRender) {
					return (
						<div
							key={att.fileId}
							className="flex items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] text-destructive"
						>
							<ShieldAlert className="size-3.5 shrink-0" aria-hidden />
							<span className="truncate">{att.filename}</span>
						</div>
					)
				}

				if (lowerType.startsWith('image/') && lowerType !== 'image/svg+xml') {
					return (
						<div
							key={att.fileId}
							className="overflow-hidden rounded-lg border border-border/70 bg-background"
						>
							<img
								src={att.downloadUrl}
								alt={att.filename}
								loading="lazy"
								className="max-h-40 w-full object-contain bg-muted/20"
							/>
							<div className="flex items-center justify-between gap-2 px-2 py-1 text-[11px]">
								<span className="truncate font-medium text-foreground">{att.filename}</span>
								<a
									href={att.downloadUrl}
									download={att.filename}
									aria-label={att.filename}
									className="inline-flex shrink-0 items-center gap-1 text-primary hover:underline"
								>
									<Download className="size-3" aria-hidden />
								</a>
							</div>
						</div>
					)
				}

				if (lowerType.startsWith('audio/')) {
					return (
						<div key={att.fileId} className="rounded-lg border border-border/70 bg-background p-1.5">
							<p className="mb-1 truncate text-[11px] font-medium text-foreground">{att.filename}</p>
							{/* biome-ignore lint/a11y/useMediaCaption: uploaded audio attachment in meeting chat */}
							<audio controls preload="metadata" src={att.downloadUrl} className="h-7 w-full" />
						</div>
					)
				}

				return (
					<a
						key={att.fileId}
						href={att.downloadUrl}
						download={att.filename}
						className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background px-2 py-1.5 text-[11px] transition-colors hover:bg-accent"
					>
						<span className="flex min-w-0 items-center gap-1.5">
							<FileIcon className="size-3.5 shrink-0 text-primary" aria-hidden />
							<span className="truncate font-medium text-foreground">{att.filename}</span>
						</span>
						<span className="flex shrink-0 items-center gap-1 text-muted-foreground">
							<span>{formatSize(att.byteSize)}</span>
							<Download className="size-3" aria-hidden />
						</span>
					</a>
				)
			})}
		</div>
	)
}

/** In-meeting chat drawer with file attachments, drag-and-drop upload, and thread sync indicator. */
export function MeetingChatPanel({
	messages,
	isLinkedToConversation,
	onSendChat,
	onUploadFile
}: MeetingChatPanelProps) {
	const [draft, setDraft] = useState('')
	const [staged, setStaged] = useState<StagedMeetingAttachment[]>([])
	const [uploading, setUploading] = useState(false)
	const [sending, setSending] = useState(false)
	const [isDragging, setIsDragging] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const fileInputRef = useRef<HTMLInputElement | null>(null)
	const scrollBottomRef = useRef<HTMLDivElement | null>(null)
	const stagedRef = useRef<StagedMeetingAttachment[]>(staged)
	stagedRef.current = staged

	useEffect(() => {
		return () => revokePreviewUrls(stagedRef.current)
	}, [])

	// Auto-scroll to latest message whenever the message count increases.
	const messageCount = messages.length
	useEffect(() => {
		if (messageCount === 0) return
		scrollBottomRef.current?.scrollIntoView?.({ block: 'end' })
	}, [messageCount])

	async function handleFiles(files: FileList | readonly File[]) {
		if (!onUploadFile) return
		const list = Array.from(files).slice(0, Math.max(0, 10 - stagedRef.current.length))
		if (list.length === 0) return
		setUploading(true)
		setError(null)
		try {
			const uploaded: StagedMeetingAttachment[] = []
			for (const file of list) {
				const dto = await onUploadFile(file)
				uploaded.push({ file: dto, previewUrl: createImagePreviewUrl(file) })
			}
			setStaged((prev) => [...prev, ...uploaded])
		} catch {
			setError(t('meetings.chat.upload-failed'))
		} finally {
			setUploading(false)
		}
	}

	function removeStaged(fileId: string) {
		setStaged((prev) => {
			const target = prev.find((item) => item.file.id === fileId)
			if (target) revokePreviewUrls([target])
			return prev.filter((item) => item.file.id !== fileId)
		})
	}

	async function submitChat(ev: React.FormEvent) {
		ev.preventDefault()
		const text = draft.trim()
		const attachmentIds = staged.map((item) => item.file.id)
		if ((text.length === 0 && attachmentIds.length === 0) || sending || uploading) return
		setSending(true)
		setError(null)
		try {
			await onSendChat(text, attachmentIds.length > 0 ? attachmentIds : undefined)
			// Preserve any text typed while the send was in flight.
			setDraft((current) => (current.trim() === text ? '' : current))
			revokePreviewUrls(stagedRef.current)
			setStaged([])
		} catch {
			setError(t('meetings.device.action-failed'))
		} finally {
			setSending(false)
		}
	}

	const canSubmit = (draft.trim().length > 0 || staged.length > 0) && !sending && !uploading

	return (
		<section
			aria-label={t('meetings.chat.title')}
			onDragOver={(ev) => {
				if (!onUploadFile) return
				ev.preventDefault()
				setIsDragging(true)
			}}
			onDragLeave={() => setIsDragging(false)}
			onDrop={(ev) => {
				if (!onUploadFile) return
				ev.preventDefault()
				setIsDragging(false)
				if (ev.dataTransfer?.files?.length) void handleFiles(ev.dataTransfer.files)
			}}
			className={cn(
				'flex h-full min-h-64 flex-1 flex-col rounded-xl border bg-card p-3 transition-colors',
				isDragging ? 'border-primary ring-2 ring-primary/30' : 'border-border'
			)}
		>
			<div className="mb-2 flex items-center justify-between gap-2 border-b border-border/70 pb-2">
				<span className="text-xs font-semibold text-foreground">{t('meetings.chat.title')}</span>
				{isLinkedToConversation ? (
					<Badge tone="secondary" className="gap-1 text-[10px]">
						<Link2 className="size-3" aria-hidden />
						{t('meetings.chat.synced-badge')}
					</Badge>
				) : null}
			</div>

			<div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5 text-xs">
				{messages.length === 0 ? (
					<p className="py-4 text-center text-muted-foreground">
						{isLinkedToConversation ? t('meetings.chat.empty-synced') : t('meetings.chat.empty')}
					</p>
				) : (
					messages.map((msg) => (
						<div key={msg.id} className="rounded-lg bg-muted/40 px-2.5 py-2">
							<div className="flex items-baseline justify-between gap-2">
								<span className="truncate font-semibold text-foreground">{msg.senderName}</span>
								{msg.createdAt ? (
									<span className="shrink-0 text-[10px] text-muted-foreground">
										{formatTime(msg.createdAt)}
									</span>
								) : null}
							</div>
							{msg.bodyText ? (
								<p className="mt-0.5 whitespace-pre-wrap break-words text-foreground/90">{msg.bodyText}</p>
							) : null}
							{msg.attachments && msg.attachments.length > 0 ? (
								<MeetingMessageAttachments attachments={msg.attachments} />
							) : null}
						</div>
					))
				)}
				<div ref={scrollBottomRef} />
			</div>

			{error ? (
				<p role="status" className="mt-1.5 text-destructive text-[11px]">
					{error}
				</p>
			) : null}

			{uploading || staged.length > 0 ? (
				<div className="mt-2 flex flex-wrap gap-1.5 border-t border-border/60 pt-2">
					{uploading ? (
						<span className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-2 py-1 text-[11px] text-muted-foreground">
							<span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
							{t('meetings.chat.uploading')}
						</span>
					) : null}
					{staged.map((item) => (
						<div
							key={item.file.id}
							className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-muted/60 px-2 py-1 text-[11px]"
						>
							{item.previewUrl ? (
								<img
									src={item.previewUrl}
									alt={item.file.filename}
									className="size-5 shrink-0 rounded object-cover"
								/>
							) : (
								<FileIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
							)}
							<span className="max-w-32 truncate font-medium text-foreground">{item.file.filename}</span>
							<button
								type="button"
								aria-label={t('meetings.chat.remove-attachment', { name: item.file.filename })}
								onClick={() => removeStaged(item.file.id)}
								className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-destructive"
							>
								<X className="size-3" aria-hidden />
							</button>
						</div>
					))}
				</div>
			) : null}

			<form onSubmit={(e) => void submitChat(e)} className="mt-2 flex items-center gap-1.5">
				{onUploadFile ? (
					<>
						<input
							ref={fileInputRef}
							type="file"
							multiple
							className="hidden"
							aria-label={t('meetings.chat.attach')}
							onChange={(ev) => {
								if (ev.target.files?.length) void handleFiles(ev.target.files)
								ev.target.value = ''
							}}
						/>
						<Button
							type="button"
							size="icon"
							tone="outline"
							disabled={uploading || staged.length >= 10}
							aria-label={t('meetings.chat.attach')}
							onClick={() => fileInputRef.current?.click()}
						>
							<Paperclip className="size-3.5" aria-hidden />
						</Button>
					</>
				) : null}
				<Input
					value={draft}
					onChange={(e) => setDraft(e.target.value)}
					placeholder={t('meetings.chat.placeholder')}
					aria-label={t('meetings.chat.title')}
				/>
				<Button
					type="submit"
					size="icon"
					disabled={!canSubmit}
					loading={sending}
					aria-label={t('meetings.chat.send')}
				>
					<Send className="size-3.5" aria-hidden />
				</Button>
			</form>
		</section>
	)
}
