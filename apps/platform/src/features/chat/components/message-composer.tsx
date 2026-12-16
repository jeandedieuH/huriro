import type {
	ChatChannelDto,
	ChatMessageDto,
	FileDto,
	UserGroupDto,
	WorkspaceEmojiDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { registerChatComposerInserter } from './ai/chat-composer-insertion'
import { ComposerAttachmentTray, type StagedAttachment } from './composer/composer-attachment-tray'
import { ComposerBottomBar } from './composer/composer-bottom-bar'
import { ComposerFormattingBar } from './composer/composer-formatting-bar'
import { MediaClipRecorder } from './composer/media-clip-recorder'
import type { ClipKind } from './composer/media-clip-utils'
import {
	type AutocompleteMemberEntry,
	type AutocompleteSuggestion,
	buildAutocompleteSuggestions,
	ComposerAutocomplete,
	detectAutocompleteTrigger
} from './composer-autocomplete'

export interface MessageComposerProps {
	readonly placeholder: string
	readonly channelKey?: string | undefined
	readonly initialDraftText?: string | undefined
	readonly quotingMessage?: ChatMessageDto | null | undefined
	readonly onCancelQuote?: (() => void) | undefined
	readonly channels?: readonly ChatChannelDto[] | undefined
	readonly members?: readonly AutocompleteMemberEntry[] | undefined
	readonly userGroups?: readonly UserGroupDto[] | undefined
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[] | undefined
	readonly onSend: (bodyText: string, attachmentFileIds: string[]) => Promise<void>
	readonly onSchedule?:
		| ((scheduledForIso: string, bodyText: string, attachmentFileIds: string[]) => Promise<void>)
		| undefined
	readonly onDraftChange?: ((text: string) => Promise<void> | void) | undefined
	readonly onOpenPollDialog?: (() => void) | undefined
	readonly onUploadFile?: ((file: File) => Promise<FileDto>) | undefined
	readonly onTyping?: (() => void) | undefined
	readonly disabled?: boolean | undefined
}

function createPreviewUrl(file: File): string | undefined {
	const lower = file.type.toLowerCase()
	const isPreviewable =
		lower.startsWith('audio/') ||
		lower.startsWith('video/') ||
		(lower.startsWith('image/') && lower !== 'image/svg+xml')
	if (!isPreviewable) return undefined
	if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return undefined
	return URL.createObjectURL(file)
}

function revokeAttachmentUrls(items: readonly StagedAttachment[]) {
	if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return
	for (const item of items) {
		if (item.previewUrl) {
			URL.revokeObjectURL(item.previewUrl)
		}
	}
}

function mergeProposalIntoComposerText(existingText: string, proposalText: string): string {
	const proposal = proposalText.trim()
	if (!proposal) return existingText
	const existing = existingText.trim()
	if (!existing) return proposal
	if (existingText.includes(proposal)) return existingText
	return `${existingText.replace(/\s+$/u, '')}\n\n${proposal}`
}

function resolveBodyText(trimmed: string, attachments: readonly StagedAttachment[]): string {
	if (trimmed) return trimmed
	const first = attachments[0]
	if (attachments.length === 1 && first) {
		const lower = first.file.contentType.toLowerCase()
		if (lower.startsWith('audio/')) return t('chat.composer.sent-audio-clip')
		if (lower.startsWith('video/')) return t('chat.composer.sent-video-clip')
	}
	return attachments.map((item) => item.file.filename).join(', ')
}

export function MessageComposer({
	placeholder,
	channelKey,
	initialDraftText,
	quotingMessage,
	onCancelQuote,
	channels = [],
	members = [],
	userGroups = [],
	workspaceEmojis = [],
	onSend,
	onSchedule,
	onDraftChange,
	onOpenPollDialog,
	onUploadFile,
	onTyping,
	disabled
}: MessageComposerProps) {
	const [text, setText] = useState(initialDraftText ?? '')
	const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([])
	const [uploading, setUploading] = useState(false)
	const [sending, setSending] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [draftSavedHint, setDraftSavedHint] = useState(false)
	const [emojiOpen, setEmojiOpen] = useState(false)
	const [showFormatting, setShowFormatting] = useState(true)
	const [activeClipKind, setActiveClipKind] = useState<ClipKind | null>(null)
	const [isDragging, setIsDragging] = useState(false)
	const [caretPos, setCaretPos] = useState(0)
	const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0)
	const [dismissedTriggerKey, setDismissedTriggerKey] = useState<string | null>(null)

	const textareaRef = useRef<HTMLTextAreaElement | null>(null)
	const fileInputRef = useRef<HTMLInputElement | null>(null)
	const lastTypingAt = useRef(0)
	const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const prevChannelKeyRef = useRef<string | undefined>(channelKey)
	const hasDraftEditsRef = useRef(false)
	const onDraftChangeRef = useRef(onDraftChange)
	const stagedRef = useRef<StagedAttachment[]>(stagedAttachments)
	onDraftChangeRef.current = onDraftChange
	stagedRef.current = stagedAttachments

	// Sync textarea text and clear transient media state when switching channels or threads.
	useEffect(() => {
		if (prevChannelKeyRef.current !== channelKey) {
			prevChannelKeyRef.current = channelKey
			hasDraftEditsRef.current = false
			revokeAttachmentUrls(stagedRef.current)
			setText(initialDraftText ?? '')
			setStagedAttachments([])
			setActiveClipKind(null)
			setDraftSavedHint(false)
		}
	}, [channelKey, initialDraftText])

	// Hydrate a late-arriving initial draft only until the user edits, clears, or sends this composer.
	// Otherwise a stale non-empty draft prop can repaint the textarea immediately after a successful send.
	useEffect(() => {
		if (initialDraftText && text.length === 0 && !hasDraftEditsRef.current) {
			setText(initialDraftText)
		}
	}, [initialDraftText, text.length])

	// Auto-grow textarea between compact 2-line base and 12rem ceiling.
	// biome-ignore lint/correctness/useExhaustiveDependencies: text changes drive scrollHeight re-measurement
	useEffect(() => {
		const el = textareaRef.current
		if (!el) return
		el.style.height = 'auto'
		if (el.scrollHeight > 0) {
			el.style.height = `${Math.min(el.scrollHeight, 192)}px`
		}
	}, [text])

	const textRef = useRef(text)
	useEffect(() => {
		textRef.current = text
	}, [text])

	const scheduleDraftSave = useCallback((nextText: string) => {
		if (!onDraftChangeRef.current) return
		if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
		setDraftSavedHint(false)
		draftTimerRef.current = setTimeout(() => {
			void Promise.resolve(onDraftChangeRef.current?.(nextText)).then(() => {
				if (nextText.trim().length > 0) {
					setDraftSavedHint(true)
				}
			})
		}, 500)
	}, [])

	// Scoped AI handoff is append-only and composer-local; it can never trigger send.
	useEffect(() => {
		if (!channelKey) return
		return registerChatComposerInserter(channelKey, (proposalText) => {
			const nextText = mergeProposalIntoComposerText(textRef.current, proposalText)
			hasDraftEditsRef.current = true
			setText(nextText)
			setCaretPos(nextText.length)
			scheduleDraftSave(nextText)
			textareaRef.current?.focus()
		})
	}, [channelKey, scheduleDraftSave])

	useEffect(() => {
		return () => {
			if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
			revokeAttachmentUrls(stagedRef.current)
		}
	}, [])

	const trigger = useMemo(() => detectAutocompleteTrigger(text, caretPos), [text, caretPos])
	const triggerKey = trigger ? `${trigger.kind}:${trigger.startIndex}:${trigger.query}` : null
	const suggestions = useMemo(() => {
		if (!trigger || dismissedTriggerKey === triggerKey) return []
		return buildAutocompleteSuggestions({
			trigger,
			channels,
			members,
			userGroups,
			workspaceEmojis
		})
	}, [channels, dismissedTriggerKey, members, trigger, triggerKey, userGroups, workspaceEmojis])

	function updateText(nextText: string, nextCaret?: number) {
		hasDraftEditsRef.current = true
		setText(nextText)
		setDismissedTriggerKey(null)
		setActiveSuggestionIdx(0)
		if (nextCaret !== undefined) {
			setCaretPos(nextCaret)
			requestAnimationFrame(() => {
				textareaRef.current?.setSelectionRange(nextCaret, nextCaret)
			})
		}
		scheduleDraftSave(nextText)
	}

	function applyWrapFormat(before: string, after = before) {
		const el = textareaRef.current
		const start = el?.selectionStart ?? text.length
		const end = el?.selectionEnd ?? text.length
		const selected = text.slice(start, end)
		const nextText = `${text.slice(0, start)}${before}${selected}${after}${text.slice(end)}`
		const nextCaret = selected
			? start + before.length + selected.length + after.length
			: start + before.length
		updateText(nextText, nextCaret)
		el?.focus()
	}

	function applyLinePrefix(prefix: string) {
		const el = textareaRef.current
		const start = el?.selectionStart ?? text.length
		const end = el?.selectionEnd ?? text.length
		const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1
		const selected = text.slice(lineStart, end)
		const prefixed = selected
			.split('\n')
			.map((line) => (line.startsWith(prefix) ? line : `${prefix}${line}`))
			.join('\n')
		const nextText = `${text.slice(0, lineStart)}${prefixed}${text.slice(end)}`
		updateText(nextText, lineStart + prefixed.length)
		el?.focus()
	}

	function insertAtCaret(token: string) {
		const pos = textareaRef.current?.selectionStart ?? text.length
		updateText(`${text.slice(0, pos)}${token}${text.slice(pos)}`, pos + token.length)
		textareaRef.current?.focus()
	}

	function handleInsertTrigger(sigil: '@' | '/') {
		const pos = textareaRef.current?.selectionStart ?? text.length
		const before = text.slice(0, pos)
		const needsLeadingSpace =
			sigil === '@' ? Boolean(before && !/\s$/.test(before)) : Boolean(before && !before.endsWith('\n'))
		const prefix = needsLeadingSpace ? (sigil === '@' ? ' ' : '\n') : ''
		const insertion = `${prefix}${sigil}`
		updateText(`${before}${insertion}${text.slice(pos)}`, pos + insertion.length)
		textareaRef.current?.focus()
	}

	function handleSelectSuggestion(item: AutocompleteSuggestion) {
		if (!trigger) return
		const nextText = `${text.slice(0, trigger.startIndex)}${item.insertText}${text.slice(caretPos)}`
		const nextCaret = trigger.startIndex + item.insertText.length
		updateText(nextText, nextCaret)
		textareaRef.current?.focus()
	}

	async function submit() {
		const trimmed = text.trim()
		if (!trimmed && stagedAttachments.length === 0) return
		if (sending || disabled) return
		setSending(true)
		setError(null)
		if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
		try {
			await onSend(
				resolveBodyText(trimmed, stagedAttachments),
				stagedAttachments.map((item) => item.file.id)
			)
			revokeAttachmentUrls(stagedAttachments)
			hasDraftEditsRef.current = true
			setText('')
			setStagedAttachments([])
			setActiveClipKind(null)
			setDraftSavedHint(false)
			if (onDraftChangeRef.current) void onDraftChangeRef.current('')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to send message')
		} finally {
			setSending(false)
		}
	}

	async function handleSchedule(scheduledForIso: string) {
		if (!onSchedule || sending || disabled) return
		const trimmed = text.trim()
		if (!trimmed && stagedAttachments.length === 0) return
		setSending(true)
		setError(null)
		if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
		try {
			await onSchedule(
				scheduledForIso,
				resolveBodyText(trimmed, stagedAttachments),
				stagedAttachments.map((item) => item.file.id)
			)
			revokeAttachmentUrls(stagedAttachments)
			hasDraftEditsRef.current = true
			setText('')
			setStagedAttachments([])
			setActiveClipKind(null)
			setDraftSavedHint(false)
			if (onDraftChangeRef.current) void onDraftChangeRef.current('')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to schedule message')
		} finally {
			setSending(false)
		}
	}

	async function handleFileSelect(files: FileList | null) {
		if (!files || !onUploadFile || files.length === 0) return
		setUploading(true)
		setError(null)
		try {
			const staged: StagedAttachment[] = []
			for (const file of Array.from(files)) {
				const dto = await onUploadFile(file)
				staged.push({ file: dto, previewUrl: createPreviewUrl(file) })
			}
			setStagedAttachments((prev) => [...prev, ...staged])
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Attachment upload failed')
		} finally {
			setUploading(false)
			if (fileInputRef.current) fileInputRef.current.value = ''
		}
	}

	async function handleAttachRecordedClip(file: File) {
		if (!onUploadFile) return
		setUploading(true)
		setError(null)
		try {
			const dto = await onUploadFile(file)
			setStagedAttachments((prev) => [...prev, { file: dto, previewUrl: createPreviewUrl(file) }])
		} finally {
			setUploading(false)
		}
	}

	function handleRemoveAttachment(fileId: string) {
		setStagedAttachments((prev) => {
			const target = prev.find((item) => item.file.id === fileId)
			if (target) revokeAttachmentUrls([target])
			return prev.filter((item) => item.file.id !== fileId)
		})
	}

	const hasContent = Boolean(text.trim() || stagedAttachments.length > 0)

	return (
		<TooltipProvider delayDuration={250}>
			<section
				aria-label={placeholder}
				onDragOver={(ev) => {
					if (!onUploadFile || disabled) return
					ev.preventDefault()
					setIsDragging(true)
				}}
				onDragLeave={(ev) => {
					if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
						setIsDragging(false)
					}
				}}
				onDrop={(ev) => {
					setIsDragging(false)
					if (!onUploadFile || disabled || !ev.dataTransfer.files.length) return
					ev.preventDefault()
					void handleFileSelect(ev.dataTransfer.files)
				}}
				className={cn(
					'relative rounded-2xl border border-border/90 bg-card shadow-(--shadow-1) transition-[border-color,box-shadow] duration-(--motion-duration-fast)',
					'focus-within:border-primary/45 focus-within:ring-2 focus-within:ring-primary/15',
					isDragging && 'border-primary ring-2 ring-primary/25'
				)}
			>
				<ComposerAutocomplete
					suggestions={suggestions}
					activeIndex={activeSuggestionIdx}
					onSelect={handleSelectSuggestion}
					onHoverIndex={setActiveSuggestionIdx}
				/>

				{isDragging ? (
					<div className="pointer-events-none absolute inset-0 z-(--z-raised) flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/8 text-xs font-medium text-primary backdrop-blur-xs">
						{t('chat.composer.drop-hint')}
					</div>
				) : null}

				{onUploadFile ? (
					<input
						ref={fileInputRef}
						type="file"
						multiple
						aria-hidden="true"
						tabIndex={-1}
						className="hidden"
						onChange={(ev) => void handleFileSelect(ev.target.files)}
					/>
				) : null}

				{showFormatting ? (
					<ComposerFormattingBar
						disabled={disabled}
						draftSavedHint={draftSavedHint}
						onWrapFormat={applyWrapFormat}
						onLinePrefix={applyLinePrefix}
					/>
				) : null}

				{quotingMessage ? (
					<div className="mx-3 mt-2.5 flex items-center justify-between gap-2 rounded-e-lg rounded-s-xs border-s-2 border-primary bg-surface-2/90 px-3 py-1.5 text-xs">
						<div className="min-w-0 flex-1">
							<p className="font-medium text-foreground">
								{t('chat.composer.quoting', {
									name: quotingMessage.authorDisplayName ?? quotingMessage.authorId.slice(0, 8)
								})}
							</p>
							<p className="truncate text-muted-foreground">{quotingMessage.bodyText}</p>
						</div>
						{onCancelQuote ? (
							<Button
								size="icon"
								tone="ghost"
								type="button"
								className="size-6 shrink-0"
								aria-label={t('chat.composer.cancel-quote')}
								onClick={onCancelQuote}
							>
								<X className="size-3.5" aria-hidden />
							</Button>
						) : null}
					</div>
				) : null}

				{activeClipKind ? (
					<MediaClipRecorder
						kind={activeClipKind}
						onAttachClip={handleAttachRecordedClip}
						onFallbackUpload={handleFileSelect}
						onClose={() => setActiveClipKind(null)}
					/>
				) : null}

				<ComposerAttachmentTray
					attachments={stagedAttachments}
					uploading={uploading}
					onRemove={handleRemoveAttachment}
				/>

				<div className="px-3 pt-2.5 pb-1">
					<textarea
						ref={textareaRef}
						value={text}
						disabled={disabled}
						onChange={(ev) => {
							setCaretPos(ev.target.selectionStart ?? ev.target.value.length)
							updateText(ev.target.value)
							const now = Date.now()
							if (onTyping && now - lastTypingAt.current > 3_000) {
								lastTypingAt.current = now
								onTyping()
							}
						}}
						onClick={(ev) => setCaretPos(ev.currentTarget.selectionStart ?? text.length)}
						onKeyUp={(ev) => setCaretPos(ev.currentTarget.selectionStart ?? text.length)}
						onPaste={(ev) => {
							if (!onUploadFile) return
							const files = ev.clipboardData.files
							if (files && files.length > 0) {
								void handleFileSelect(files)
							}
						}}
						onKeyDown={(ev) => {
							if (suggestions.length > 0) {
								if (ev.key === 'ArrowDown') {
									ev.preventDefault()
									setActiveSuggestionIdx((idx) => (idx + 1) % suggestions.length)
									return
								}
								if (ev.key === 'ArrowUp') {
									ev.preventDefault()
									setActiveSuggestionIdx((idx) => (idx - 1 + suggestions.length) % suggestions.length)
									return
								}
								if (ev.key === 'Enter' || ev.key === 'Tab') {
									const picked = suggestions[activeSuggestionIdx]
									if (picked) {
										ev.preventDefault()
										handleSelectSuggestion(picked)
										return
									}
								}
								if (ev.key === 'Escape') {
									ev.preventDefault()
									setDismissedTriggerKey(triggerKey)
									return
								}
							}

							if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey) {
								if (ev.key.toLowerCase() === 'b') {
									ev.preventDefault()
									applyWrapFormat('**')
									return
								}
								if (ev.key.toLowerCase() === 'i') {
									ev.preventDefault()
									applyWrapFormat('*')
									return
								}
								if (ev.key.toLowerCase() === 'e') {
									ev.preventDefault()
									applyWrapFormat('`')
									return
								}
							}

							if (ev.key === 'Enter' && !ev.shiftKey) {
								ev.preventDefault()
								void submit()
							}
						}}
						placeholder={placeholder}
						aria-label={placeholder}
						rows={2}
						className={cn(
							'flex min-h-11 max-h-48 w-full resize-none border-0 bg-transparent p-0 text-base leading-[1.55] text-foreground',
							'placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50'
						)}
					/>
				</div>

				{error ? (
					<p role="alert" className="px-3 pb-1 text-xs text-destructive">
						{error}
					</p>
				) : null}

				<ComposerBottomBar
					disabled={disabled}
					uploading={uploading}
					sending={sending}
					hasContent={hasContent}
					showFormatting={showFormatting}
					activeClipKind={activeClipKind}
					emojiOpen={emojiOpen}
					onEmojiOpenChange={setEmojiOpen}
					workspaceEmojis={workspaceEmojis}
					canUpload={Boolean(onUploadFile)}
					onTriggerFilePicker={() => fileInputRef.current?.click()}
					onToggleFormatting={() => setShowFormatting((prev) => !prev)}
					onInsertEmoji={insertAtCaret}
					onInsertTrigger={handleInsertTrigger}
					onToggleClipRecorder={(kind) => setActiveClipKind((prev) => (prev === kind ? null : kind))}
					onOpenPollDialog={onOpenPollDialog}
					onSchedule={onSchedule ? handleSchedule : undefined}
					onSend={() => void submit()}
				/>
			</section>
		</TooltipProvider>
	)
}
