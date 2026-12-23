import { t } from '@huriro/i18n'
import { AlertTriangle, Check, Copy, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from '@/components/ui/dialog'
import type { ExternalUrlInspection } from './mail-format-utils'

export interface ExternalLinkDialogProps {
	readonly inspection: ExternalUrlInspection | null
	readonly onClose: () => void
}

/**
 * Click-through interstitial before opening any external email link. Surfaces
 * the true destination hostname and warns on punycode/IDN, IP hosts, or mismatched text.
 */
export function ExternalLinkDialog({ inspection, onClose }: ExternalLinkDialogProps) {
	const [copied, setCopied] = useState(false)

	const handleCopy = async () => {
		if (!inspection) return
		try {
			await navigator.clipboard.writeText(inspection.href)
			setCopied(true)
			window.setTimeout(() => setCopied(false), 1800)
		} catch {
			// Ignore clipboard failures in restricted browser contexts.
		}
	}

	const handleOpen = () => {
		if (!inspection) return
		window.open(inspection.href, '_blank', 'noopener,noreferrer')
		onClose()
	}

	return (
		<Dialog
			open={inspection !== null}
			onOpenChange={(open) => {
				if (!open) onClose()
			}}
		>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						{inspection?.hasWarning ? (
							<AlertTriangle className="size-4 text-(--warning)" aria-hidden />
						) : (
							<ExternalLink className="size-4 text-muted-foreground" aria-hidden />
						)}
						<span>{t('mail.link-warning.title')}</span>
					</DialogTitle>
					<DialogDescription>{t('mail.link-warning.desc')}</DialogDescription>
				</DialogHeader>

				{inspection ? (
					<div className="space-y-3 text-xs">
						<div className="rounded-lg border border-border bg-muted/40 p-3">
							<p className="font-semibold text-foreground">{inspection.hostname}</p>
							<p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">{inspection.href}</p>
						</div>

						{inspection.isPunycode ? (
							<div className="flex items-start gap-2 rounded-lg border border-(--warning)/40 bg-(--warning)/10 px-3 py-2 text-foreground">
								<AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-(--warning)" aria-hidden />
								<span>{t('mail.link-warning.punycode')}</span>
							</div>
						) : null}

						{inspection.isIpHost ? (
							<div className="flex items-start gap-2 rounded-lg border border-(--warning)/40 bg-(--warning)/10 px-3 py-2 text-foreground">
								<AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-(--warning)" aria-hidden />
								<span>{t('mail.link-warning.ip-host')}</span>
							</div>
						) : null}

						{inspection.mismatchDisplayedHost ? (
							<div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-foreground">
								<AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />
								<span>
									{t('mail.link-warning.mismatch', {
										displayed: inspection.mismatchDisplayedHost,
										actual: inspection.hostname
									})}
								</span>
							</div>
						) : null}
					</div>
				) : null}

				<DialogFooter className="gap-2 sm:justify-between">
					<Button size="sm" tone="outline" type="button" onClick={() => void handleCopy()}>
						{copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
						<span>{copied ? t('mail.link-warning.copied') : t('mail.link-warning.copy')}</span>
					</Button>
					<div className="flex items-center gap-2">
						<Button size="sm" tone="outline" type="button" onClick={onClose}>
							{t('mail.settings.cancel-edit')}
						</Button>
						<Button size="sm" type="button" onClick={handleOpen}>
							<ExternalLink className="size-3.5" aria-hidden />
							<span>{t('mail.link-warning.open')}</span>
						</Button>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
