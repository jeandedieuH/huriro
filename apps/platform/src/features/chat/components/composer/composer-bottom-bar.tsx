import type { WorkspaceEmojiDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	ALargeSmall,
	AtSign,
	BarChart3,
	Mic,
	Paperclip,
	SendHorizontal,
	Smile,
	SquareSlash,
	Video
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { QUICK_UNICODE_EMOJIS } from '../composer-autocomplete'
import { SchedulePopover } from '../schedule-popover'
import type { ClipKind } from './media-clip-utils'

export interface ComposerBottomBarProps {
	readonly disabled?: boolean | undefined
	readonly uploading: boolean
	readonly sending: boolean
	readonly hasContent: boolean
	readonly showFormatting: boolean
	readonly activeClipKind: ClipKind | null
	readonly emojiOpen: boolean
	readonly onEmojiOpenChange: (open: boolean) => void
	readonly workspaceEmojis: readonly WorkspaceEmojiDto[]
	readonly canUpload: boolean
	readonly onTriggerFilePicker: () => void
	readonly onToggleFormatting: () => void
	readonly onInsertEmoji: (text: string) => void
	readonly onInsertTrigger: (sigil: '@' | '/') => void
	readonly onToggleClipRecorder: (kind: ClipKind) => void
	readonly onOpenPollDialog?: (() => void) | undefined
	readonly onSchedule?: ((scheduledForIso: string) => Promise<void>) | undefined
	readonly onSend: () => void
}

const TOOL_BTN_CLASS = 'size-8 rounded-lg text-muted-foreground hover:text-foreground'

/** Icon-first composer bottom action bar with clip launchers and split Send + Schedule control. */
export function ComposerBottomBar({
	disabled,
	uploading,
	sending,
	hasContent,
	showFormatting,
	activeClipKind,
	emojiOpen,
	onEmojiOpenChange,
	workspaceEmojis,
	canUpload,
	onTriggerFilePicker,
	onToggleFormatting,
	onInsertEmoji,
	onInsertTrigger,
	onToggleClipRecorder,
	onOpenPollDialog,
	onSchedule,
	onSend
}: ComposerBottomBarProps) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2 pt-1">
			<div className="flex flex-wrap items-center gap-0.5">
				{canUpload ? (
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								size="icon"
								tone="ghost"
								type="button"
								className={TOOL_BTN_CLASS}
								disabled={disabled || uploading}
								aria-label={t('chat.composer.attach')}
								onClick={onTriggerFilePicker}
							>
								<Paperclip className="size-4" aria-hidden />
							</Button>
						</TooltipTrigger>
						<TooltipContent>{t('chat.composer.attach')}</TooltipContent>
					</Tooltip>
				) : null}

				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={cn(TOOL_BTN_CLASS, showFormatting && 'bg-accent text-foreground')}
							disabled={disabled}
							aria-pressed={showFormatting}
							aria-label={t('chat.composer.toggle-formatting')}
							onClick={onToggleFormatting}
						>
							<ALargeSmall className="size-4" aria-hidden />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{t('chat.composer.toggle-formatting')}</TooltipContent>
				</Tooltip>

				<span aria-hidden className="mx-0.5 h-4 w-px bg-border/80" />

				<Popover open={emojiOpen} onOpenChange={onEmojiOpenChange}>
					<PopoverTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={TOOL_BTN_CLASS}
							disabled={disabled}
							aria-label={t('chat.composer.emoji')}
							title={t('chat.composer.emoji')}
						>
							<Smile className="size-4" aria-hidden />
						</Button>
					</PopoverTrigger>
					<PopoverContent align="start" className="w-64 space-y-2 p-2">
						<div className="flex flex-wrap gap-1">
							{QUICK_UNICODE_EMOJIS.map((em) => (
								<button
									key={em.shortcode}
									type="button"
									aria-label={`:${em.shortcode}:`}
									onClick={() => {
										onInsertEmoji(`${em.glyph} `)
										onEmojiOpenChange(false)
									}}
									className="rounded-md p-1.5 text-sm hover:bg-accent"
								>
									{em.glyph}
								</button>
							))}
						</div>
						{workspaceEmojis.length > 0 ? (
							<div className="flex flex-wrap gap-1 border-t border-border pt-2">
								{workspaceEmojis.map((em) => (
									<button
										key={em.id}
										type="button"
										title={`:${em.shortcode}:`}
										onClick={() => {
											onInsertEmoji(`:${em.shortcode}: `)
											onEmojiOpenChange(false)
										}}
										className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-xs hover:bg-accent"
									>
										<img
											src={`/api/v1/files/${encodeURIComponent(em.fileId)}/download`}
											alt={`:${em.shortcode}:`}
											className="size-3.5 object-contain"
										/>
										<span>:{em.shortcode}:</span>
									</button>
								))}
							</div>
						) : null}
					</PopoverContent>
				</Popover>

				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={TOOL_BTN_CLASS}
							disabled={disabled}
							aria-label={t('chat.composer.mention')}
							onClick={() => onInsertTrigger('@')}
						>
							<AtSign className="size-4" aria-hidden />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{t('chat.composer.mention')}</TooltipContent>
				</Tooltip>

				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={TOOL_BTN_CLASS}
							disabled={disabled}
							aria-label={t('chat.composer.slash-commands')}
							onClick={() => onInsertTrigger('/')}
						>
							<SquareSlash className="size-4" aria-hidden />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{t('chat.composer.slash-commands')}</TooltipContent>
				</Tooltip>

				{canUpload || onOpenPollDialog ? <span aria-hidden className="mx-0.5 h-4 w-px bg-border/80" /> : null}

				{canUpload ? (
					<>
						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									size="icon"
									tone="ghost"
									type="button"
									className={cn(
										TOOL_BTN_CLASS,
										activeClipKind === 'video' && 'bg-primary/12 text-primary hover:text-primary'
									)}
									disabled={disabled || uploading}
									aria-pressed={activeClipKind === 'video'}
									aria-label={t('chat.composer.record-video')}
									onClick={() => onToggleClipRecorder('video')}
								>
									<Video className="size-4" aria-hidden />
								</Button>
							</TooltipTrigger>
							<TooltipContent>{t('chat.composer.record-video')}</TooltipContent>
						</Tooltip>

						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									size="icon"
									tone="ghost"
									type="button"
									className={cn(
										TOOL_BTN_CLASS,
										activeClipKind === 'audio' && 'bg-primary/12 text-primary hover:text-primary'
									)}
									disabled={disabled || uploading}
									aria-pressed={activeClipKind === 'audio'}
									aria-label={t('chat.composer.record-audio')}
									onClick={() => onToggleClipRecorder('audio')}
								>
									<Mic className="size-4" aria-hidden />
								</Button>
							</TooltipTrigger>
							<TooltipContent>{t('chat.composer.record-audio')}</TooltipContent>
						</Tooltip>
					</>
				) : null}

				{onOpenPollDialog ? (
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								size="icon"
								tone="ghost"
								type="button"
								className={TOOL_BTN_CLASS}
								disabled={disabled}
								aria-label={t('chat.composer.poll')}
								onClick={onOpenPollDialog}
							>
								<BarChart3 className="size-4" aria-hidden />
							</Button>
						</TooltipTrigger>
						<TooltipContent>{t('chat.composer.poll')}</TooltipContent>
					</Tooltip>
				) : null}
			</div>

			<div className="flex items-center gap-2.5">
				<span className="hidden text-[11px] text-ink-tertiary lg:inline">
					{t('chat.composer.shortcut-hint')}
				</span>

				{onSchedule ? (
					<div className="inline-flex items-center overflow-hidden rounded-lg shadow-(--shadow-1)">
						<Button
							size="sm"
							type="button"
							loading={sending}
							disabled={disabled || uploading || !hasContent}
							onClick={onSend}
							aria-label={t('chat.composer.send')}
							className="h-8 rounded-none px-3"
						>
							<SendHorizontal className="size-3.5" aria-hidden />
							<span>{t('chat.composer.send')}</span>
						</Button>
						<span aria-hidden className="h-5 w-px bg-primary-foreground/25" />
						<SchedulePopover
							splitTrigger
							disabled={disabled || uploading || !hasContent}
							onSchedule={onSchedule}
						/>
					</div>
				) : (
					<Button
						size="sm"
						type="button"
						loading={sending}
						disabled={disabled || uploading || !hasContent}
						onClick={onSend}
						aria-label={t('chat.composer.send')}
						className="h-8 rounded-lg px-3"
					>
						<SendHorizontal className="size-3.5" aria-hidden />
						<span>{t('chat.composer.send')}</span>
					</Button>
				)}
			</div>
		</div>
	)
}
