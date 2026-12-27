import type { MailMessageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	ChevronDown,
	ChevronRight,
	Download,
	Info,
	Paperclip,
	Scissors,
	ShieldAlert,
	ShieldCheck
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
	formatAddress,
	formatFileSize,
	formatRelativeAge,
	getAvatarToneClass,
	getInitials
} from './mail-format-utils'
import { MailHtmlFrame, PlainTextMailBody } from './mail-html-frame'

export interface MessageCardProps {
	readonly message: MailMessageDto
	readonly defaultExpanded?: boolean | undefined
	readonly collapsible?: boolean | undefined
	readonly onSplit?: ((messageId: string) => Promise<void>) | undefined
}

const FAIL_VERDICTS = new Set(['fail', 'softfail', 'permerror', 'temperror'])

function summarizeAuth(auth: MailMessageDto['authResults']): {
	readonly status: 'pass' | 'fail' | 'neutral'
	readonly detail: string
} | null {
	if (!auth) return null
	const verdicts = [auth.spf, auth.dkim, auth.dmarc]
		.filter((v): v is string => typeof v === 'string' && v.length > 0)
		.map((v) => v.toLowerCase())
	const detail = t('mail.security.auth-results', {
		spf: auth.spf ?? '—',
		dkim: auth.dkim ?? '—',
		dmarc: auth.dmarc ?? '—'
	})
	if (verdicts.some((v) => FAIL_VERDICTS.has(v))) {
		return { status: 'fail', detail }
	}
	if (verdicts.length > 0 && verdicts.every((v) => v === 'pass')) {
		return { status: 'pass', detail }
	}
	return { status: 'neutral', detail }
}

/**
 * Redesigned email message card: sender avatar, readable recipients, compact
 * SPF/DKIM/DMARC shield + header details popover, collapsible older messages,
 * auto-sized sandboxed HTML body, and downloadable attachment chips.
 */
export function MessageCard({
	message,
	defaultExpanded = true,
	collapsible = false,
	onSplit
}: MessageCardProps) {
	const [expanded, setExpanded] = useState(defaultExpanded)
	const isOutbound = message.direction === 'outbound'
	const senderName = message.fromAddr.name?.trim() || message.fromAddr.email
	const timestampIso = message.sentAt ?? message.receivedAt
	const fullTimestamp = useMemo(() => new Date(timestampIso).toLocaleString(), [timestampIso])
	const relativeAge = useMemo(() => formatRelativeAge(timestampIso), [timestampIso])
	const authSummary = useMemo(() => summarizeAuth(message.authResults), [message.authResults])
	const toSummary = useMemo(
		() => message.toAddrs.map((a) => a.name?.trim() || a.email).join(', '),
		[message.toAddrs]
	)
	const ccSummary = useMemo(
		() => message.ccAddrs.map((a) => a.name?.trim() || a.email).join(', '),
		[message.ccAddrs]
	)

	const cardClasses = isOutbound
		? 'ml-6 rounded-xl border border-primary/25 bg-primary/[0.03] shadow-(--shadow-1)'
		: 'rounded-xl border border-border bg-card shadow-(--shadow-1)'

	if (!expanded) {
		return (
			<article className={cardClasses}>
				<button
					type="button"
					aria-expanded={false}
					aria-label={`${t('mail.message.expand')}: ${senderName}`}
					onClick={() => setExpanded(true)}
					className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/40"
				>
					<ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
					<Avatar className="size-7">
						<AvatarFallback className={getAvatarToneClass(message.fromAddr.email)}>
							{getInitials(message.fromAddr.name, message.fromAddr.email)}
						</AvatarFallback>
					</Avatar>
					<span className="shrink-0 text-sm font-semibold text-foreground">{senderName}</span>
					{isOutbound ? (
						<Badge tone="info" className="shrink-0 text-[10px]">
							{t('mail.message.outbound-badge')}
						</Badge>
					) : null}
					<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
						{message.snippet || message.bodyText || ''}
					</span>
					<time className="shrink-0 text-xs text-muted-foreground tabular-nums" title={fullTimestamp}>
						{relativeAge || fullTimestamp}
					</time>
				</button>
			</article>
		)
	}

	return (
		<article className={cardClasses}>
			<header className="flex flex-wrap items-start gap-3 border-b border-border/60 px-4 py-3">
				<Avatar className="mt-0.5 size-8">
					<AvatarFallback className={getAvatarToneClass(message.fromAddr.email)}>
						{getInitials(message.fromAddr.name, message.fromAddr.email)}
					</AvatarFallback>
				</Avatar>

				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-1.5">
						<span className="truncate text-sm font-semibold text-foreground">{senderName}</span>
						{message.fromAddr.name?.trim() ? (
							<span className="truncate text-xs text-muted-foreground">&lt;{message.fromAddr.email}&gt;</span>
						) : null}
						{isOutbound ? (
							<Badge tone="info" className="text-[10px]">
								{t('mail.message.outbound-badge')}
							</Badge>
						) : null}
						{authSummary ? (
							<TooltipProvider delayDuration={200}>
								<Tooltip>
									<TooltipTrigger asChild>
										<span
											className={
												authSummary.status === 'pass'
													? 'inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300'
													: authSummary.status === 'fail'
														? 'inline-flex items-center gap-1 rounded-full bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive'
														: 'inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground'
											}
										>
											{authSummary.status === 'fail' ? (
												<ShieldAlert className="size-3" aria-hidden />
											) : (
												<ShieldCheck className="size-3" aria-hidden />
											)}
											<span>
												{authSummary.status === 'pass'
													? t('mail.message.auth-verified')
													: authSummary.status === 'fail'
														? t('mail.message.auth-warning')
														: authSummary.detail}
											</span>
										</span>
									</TooltipTrigger>
									<TooltipContent side="top">{authSummary.detail}</TooltipContent>
								</Tooltip>
							</TooltipProvider>
						) : null}
					</div>

					<div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
						{toSummary ? (
							<span className="truncate">
								{t('mail.message.to')}: {toSummary}
							</span>
						) : null}
						{ccSummary ? (
							<span className="truncate">
								{t('mail.message.cc')}: {ccSummary}
							</span>
						) : null}
						<Popover>
							<PopoverTrigger asChild>
								<button
									type="button"
									aria-label={t('mail.message.details')}
									className="inline-flex items-center gap-0.5 rounded px-1 py-0 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
								>
									<Info className="size-3" aria-hidden />
									<span>{t('mail.message.details')}</span>
								</button>
							</PopoverTrigger>
							<PopoverContent className="w-80 space-y-2 p-3 text-xs" align="start">
								<dl className="grid grid-cols-[4rem_1fr] gap-x-2 gap-y-1.5">
									<dt className="text-muted-foreground">{t('mail.composer.from')}</dt>
									<dd className="break-all font-medium text-foreground">{formatAddress(message.fromAddr)}</dd>
									{message.replyToAddrs && message.replyToAddrs.length > 0 ? (
										<>
											<dt className="text-muted-foreground">{t('mail.message.reply-to')}</dt>
											<dd className="break-all text-foreground">
												{message.replyToAddrs.map(formatAddress).join(', ')}
											</dd>
										</>
									) : null}
									{message.toAddrs.length > 0 ? (
										<>
											<dt className="text-muted-foreground">{t('mail.message.to')}</dt>
											<dd className="break-all text-foreground">
												{message.toAddrs.map(formatAddress).join(', ')}
											</dd>
										</>
									) : null}
									{message.ccAddrs.length > 0 ? (
										<>
											<dt className="text-muted-foreground">{t('mail.message.cc')}</dt>
											<dd className="break-all text-foreground">
												{message.ccAddrs.map(formatAddress).join(', ')}
											</dd>
										</>
									) : null}
									<dt className="text-muted-foreground">Date</dt>
									<dd className="text-foreground">{fullTimestamp}</dd>
									{authSummary ? (
										<>
											<dt className="text-muted-foreground">Security</dt>
											<dd className="text-foreground">{authSummary.detail}</dd>
										</>
									) : null}
								</dl>
							</PopoverContent>
						</Popover>
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-1.5">
					<time className="text-xs text-muted-foreground tabular-nums" title={fullTimestamp}>
						{fullTimestamp}
					</time>
					{onSplit ? (
						<Button
							size="sm"
							tone="ghost"
							type="button"
							aria-label={`${t('mail.split.action')}: ${message.fromAddr.email}`}
							onClick={() => void onSplit(message.id)}
							className="h-7 px-1.5 text-xs"
						>
							<Scissors className="size-3.5" aria-hidden />
							<span className="sr-only">{t('mail.split.action')}</span>
						</Button>
					) : null}
					{collapsible ? (
						<Button
							size="sm"
							tone="ghost"
							type="button"
							aria-expanded={true}
							aria-label={`${t('mail.message.collapse')}: ${senderName}`}
							onClick={() => setExpanded(false)}
							className="h-7 px-1.5 text-xs"
						>
							<ChevronDown className="size-3.5" aria-hidden />
						</Button>
					) : null}
				</div>
			</header>

			<div className="px-4 py-4">
				{message.bodyHtml ? (
					<MailHtmlFrame html={message.bodyHtml} senderLabel={senderName} />
				) : message.bodyText || message.snippet ? (
					<PlainTextMailBody text={message.bodyText ?? message.snippet} />
				) : (
					<p className="text-sm italic text-muted-foreground">{t('mail.message.no-content')}</p>
				)}
			</div>

			{message.attachments.length > 0 ? (
				<footer className="flex flex-wrap gap-2 border-t border-border/60 bg-muted/20 px-4 py-3">
					{message.attachments.map((att) => {
						const canDownload = Boolean(att.fileId) && (!att.scanStatus || att.scanStatus === 'clean')
						const downloadUrl = att.fileId ? `/api/v1/files/${encodeURIComponent(att.fileId)}/download` : ''
						if (canDownload) {
							return (
								<a
									key={`${att.fileId}-${att.name}-${att.byteSize}`}
									href={downloadUrl}
									download={att.name}
									aria-label={t('mail.message.download-attachment', { name: att.name })}
									className="group inline-flex max-w-xs items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs transition-colors hover:border-primary/40 hover:bg-accent/50"
								>
									<Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
									<span className="truncate font-medium text-foreground">{att.name}</span>
									<span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
										{formatFileSize(att.byteSize)}
									</span>
									<Download
										className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
										aria-hidden
									/>
								</a>
							)
						}
						return (
							<span
								key={`${att.name}-${att.byteSize}`}
								className="inline-flex max-w-xs items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground"
							>
								<Paperclip className="size-3.5 shrink-0" aria-hidden />
								<span className="truncate">{att.name}</span>
								<span className="shrink-0 text-[11px] tabular-nums">{formatFileSize(att.byteSize)}</span>
								{att.scanStatus && att.scanStatus !== 'clean' ? (
									<Badge tone={att.scanStatus === 'pending' ? 'warning' : 'danger'}>{att.scanStatus}</Badge>
								) : null}
							</span>
						)
					})}
				</footer>
			) : null}
		</article>
	)
}
