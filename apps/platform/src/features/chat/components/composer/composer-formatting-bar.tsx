import { t } from '@huriro/i18n'
import { Bold, Code, FileCode2, Italic, List, Quote, Strikethrough } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export interface ComposerFormattingBarProps {
	readonly disabled?: boolean | undefined
	readonly draftSavedHint: boolean
	readonly onWrapFormat: (before: string, after?: string) => void
	readonly onLinePrefix: (prefix: string) => void
}

const FORMAT_BTN_CLASS = 'size-7 rounded-md text-muted-foreground hover:text-foreground'

/** Collapsible markdown formatting strip at the top of the channel composer card. */
export function ComposerFormattingBar({
	disabled,
	draftSavedHint,
	onWrapFormat,
	onLinePrefix
}: ComposerFormattingBarProps) {
	return (
		<div className="flex flex-wrap items-center gap-0.5 rounded-t-2xl border-b border-border/70 bg-surface-2/60 px-2.5 py-1.5">
			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						className={FORMAT_BTN_CLASS}
						disabled={disabled}
						aria-label={t('chat.composer.bold')}
						onClick={() => onWrapFormat('**')}
					>
						<Bold className="size-3.5" aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent>{t('chat.composer.bold')} (Ctrl+B)</TooltipContent>
			</Tooltip>

			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						className={FORMAT_BTN_CLASS}
						disabled={disabled}
						aria-label={t('chat.composer.italic')}
						onClick={() => onWrapFormat('*')}
					>
						<Italic className="size-3.5" aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent>{t('chat.composer.italic')} (Ctrl+I)</TooltipContent>
			</Tooltip>

			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						className={FORMAT_BTN_CLASS}
						disabled={disabled}
						aria-label={t('chat.composer.strike')}
						onClick={() => onWrapFormat('~~')}
					>
						<Strikethrough className="size-3.5" aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent>{t('chat.composer.strike')}</TooltipContent>
			</Tooltip>

			<span aria-hidden className="mx-1 h-4 w-px bg-border/80" />

			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						className={FORMAT_BTN_CLASS}
						disabled={disabled}
						aria-label={t('chat.composer.code')}
						onClick={() => onWrapFormat('`')}
					>
						<Code className="size-3.5" aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent>{t('chat.composer.code')} (Ctrl+E)</TooltipContent>
			</Tooltip>

			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						className={FORMAT_BTN_CLASS}
						disabled={disabled}
						aria-label={t('chat.composer.code-block')}
						onClick={() => onWrapFormat('\n```\n', '\n```')}
					>
						<FileCode2 className="size-3.5" aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent>{t('chat.composer.code-block')}</TooltipContent>
			</Tooltip>

			<span aria-hidden className="mx-1 h-4 w-px bg-border/80" />

			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						className={FORMAT_BTN_CLASS}
						disabled={disabled}
						aria-label={t('chat.composer.quote-block')}
						onClick={() => onLinePrefix('> ')}
					>
						<Quote className="size-3.5" aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent>{t('chat.composer.quote-block')}</TooltipContent>
			</Tooltip>

			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						className={FORMAT_BTN_CLASS}
						disabled={disabled}
						aria-label={t('chat.composer.bullet-list')}
						onClick={() => onLinePrefix('- ')}
					>
						<List className="size-3.5" aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent>{t('chat.composer.bullet-list')}</TooltipContent>
			</Tooltip>

			{draftSavedHint ? (
				<span className="ms-auto rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
					{t('chat.composer.draft-saved')}
				</span>
			) : null}
		</div>
	)
}
