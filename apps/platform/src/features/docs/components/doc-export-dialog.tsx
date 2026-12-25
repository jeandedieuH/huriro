import { t } from '@huriro/i18n'
import { Download } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export type DocExportChoice = 'markdown' | 'html' | 'pdf' | 'docx' | 'zip'

export interface DocExportDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly onExport: (opts: {
		readonly format: DocExportChoice
		readonly includeChildren: boolean
		readonly includeAssets: boolean
	}) => Promise<void>
}

export function DocExportDialog({ open, onOpenChange, onExport }: DocExportDialogProps) {
	const [format, setFormat] = useState<DocExportChoice>('markdown')
	const [includeChildren, setIncludeChildren] = useState(true)
	const [includeAssets, setIncludeAssets] = useState(true)
	const [busy, setBusy] = useState(false)

	async function handleSubmit(ev: FormEvent) {
		ev.preventDefault()
		if (busy) return
		setBusy(true)
		try {
			await onExport({ format, includeChildren, includeAssets })
			onOpenChange(false)
		} finally {
			setBusy(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-sm">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Download className="size-4" aria-hidden />
						<span>{t('docs.export.dialog-title')}</span>
					</DialogTitle>
				</DialogHeader>

				<form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-4">
					<div className="space-y-1.5">
						<label htmlFor="doc-export-format" className="text-xs font-medium">
							{t('docs.export.format')}
						</label>
						<Select value={format} onValueChange={(v) => setFormat(v as DocExportChoice)}>
							<SelectTrigger id="doc-export-format">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="markdown">{t('docs.export.markdown')}</SelectItem>
								<SelectItem value="html">{t('docs.export.html')}</SelectItem>
								<SelectItem value="pdf">{t('docs.export.pdf-html')}</SelectItem>
								<SelectItem value="docx">{t('docs.export.docx')}</SelectItem>
								<SelectItem value="zip">{t('docs.export.zip')}</SelectItem>
							</SelectContent>
						</Select>
					</div>

					{format === 'zip' ? (
						<div className="space-y-2.5 rounded-lg border border-border/70 bg-muted/20 p-3">
							<div className="flex items-center gap-2">
								<Checkbox
									id="doc-export-children"
									checked={includeChildren}
									onCheckedChange={(v) => setIncludeChildren(Boolean(v))}
								/>
								<label htmlFor="doc-export-children" className="text-xs">
									{t('docs.export.include-children')}
								</label>
							</div>
							<div className="flex items-center gap-2">
								<Checkbox
									id="doc-export-assets"
									checked={includeAssets}
									onCheckedChange={(v) => setIncludeAssets(Boolean(v))}
								/>
								<label htmlFor="doc-export-assets" className="text-xs">
									{t('docs.export.include-assets')}
								</label>
							</div>
						</div>
					) : null}

					<DialogFooter>
						<Button type="button" tone="ghost" size="sm" onClick={() => onOpenChange(false)}>
							{t('common.close')}
						</Button>
						<Button type="submit" size="sm" disabled={busy} className="gap-1.5">
							<Download className="size-3.5" aria-hidden />
							<span>{t('docs.export.download')}</span>
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}
