import { t } from '@huriro/i18n'
import type { BoardElement } from '@huriro/whiteboard'
import { Download } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export interface BoardExportDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly elements: readonly BoardElement[]
	readonly selectedIds: readonly string[]
	readonly dark: boolean
	readonly onExport: (opts: {
		readonly format: 'png' | 'svg' | 'pdf'
		readonly scope: 'all' | 'selection' | 'frame'
		readonly frameId?: string | undefined
		readonly scale: 1 | 2 | 4
		readonly transparent: boolean
	}) => Promise<void> | void
}

export function BoardExportDialog({
	open,
	onOpenChange,
	elements,
	selectedIds,
	onExport
}: BoardExportDialogProps) {
	const frames = useMemo(() => elements.filter((el) => el.type === 'frame'), [elements])
	const [format, setFormat] = useState<'png' | 'svg' | 'pdf'>('png')
	const [scope, setScope] = useState<'all' | 'selection' | 'frame'>('all')
	const [frameId, setFrameId] = useState<string>(() => frames[0]?.id ?? '')
	const [scale, setScale] = useState<'1' | '2' | '4'>('2')
	const [transparent, setTransparent] = useState<'themed' | 'transparent'>('themed')
	const [busy, setBusy] = useState(false)

	const resolvedFrameId = frameId || frames[0]?.id

	const handleSubmit = async () => {
		setBusy(true)
		try {
			await onExport({
				format,
				scope,
				frameId: scope === 'frame' ? resolvedFrameId : undefined,
				scale: Number(scale) as 1 | 2 | 4,
				transparent: transparent === 'transparent'
			})
			onOpenChange(false)
		} finally {
			setBusy(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-sm">
				<DialogHeader>
					<DialogTitle>{t('whiteboard.export.title')}</DialogTitle>
					<DialogDescription>Export the current board, selection, or frame.</DialogDescription>
				</DialogHeader>

				<div className="space-y-3 py-1">
					<div className="space-y-1">
						<label htmlFor="export-format" className="text-xs font-medium text-muted-foreground">
							{t('whiteboard.export.format')}
						</label>
						<Select value={format} onValueChange={(v) => setFormat(v as 'png' | 'svg' | 'pdf')}>
							<SelectTrigger id="export-format">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="png">PNG</SelectItem>
								<SelectItem value="svg">SVG</SelectItem>
								<SelectItem value="pdf">{t('whiteboard.export.format-pdf')}</SelectItem>
							</SelectContent>
						</Select>
					</div>

					<div className="space-y-1">
						<label htmlFor="export-scope" className="text-xs font-medium text-muted-foreground">
							{t('whiteboard.export.scope')}
						</label>
						<Select value={scope} onValueChange={(v) => setScope(v as 'all' | 'selection' | 'frame')}>
							<SelectTrigger id="export-scope">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">{t('whiteboard.export.scope-all')}</SelectItem>
								<SelectItem value="selection" disabled={selectedIds.length === 0}>
									{t('whiteboard.export.scope-selection')}
								</SelectItem>
								<SelectItem value="frame" disabled={frames.length === 0}>
									{t('whiteboard.export.scope-frame')}
								</SelectItem>
							</SelectContent>
						</Select>
					</div>

					{scope === 'frame' && frames.length > 0 ? (
						<div className="space-y-1">
							<label htmlFor="export-frame" className="text-xs font-medium text-muted-foreground">
								{t('whiteboard.export.scope-frame')}
							</label>
							<Select value={resolvedFrameId} onValueChange={setFrameId}>
								<SelectTrigger id="export-frame">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{frames.map((f) => (
										<SelectItem key={f.id} value={f.id}>
											{f.type === 'frame' ? f.title : f.id}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					) : null}

					{format === 'png' ? (
						<div className="space-y-1">
							<label htmlFor="export-scale" className="text-xs font-medium text-muted-foreground">
								{t('whiteboard.export.scale')}
							</label>
							<Select value={scale} onValueChange={(v) => setScale(v as '1' | '2' | '4')}>
								<SelectTrigger id="export-scale">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="1">1×</SelectItem>
									<SelectItem value="2">2×</SelectItem>
									<SelectItem value="4">4×</SelectItem>
								</SelectContent>
							</Select>
						</div>
					) : null}

					<div className="space-y-1">
						<label htmlFor="export-bg" className="text-xs font-medium text-muted-foreground">
							{t('whiteboard.export.background')}
						</label>
						<Select value={transparent} onValueChange={(v) => setTransparent(v as 'themed' | 'transparent')}>
							<SelectTrigger id="export-bg">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="themed">{t('whiteboard.export.bg-themed')}</SelectItem>
								<SelectItem value="transparent">{t('whiteboard.export.bg-transparent')}</SelectItem>
							</SelectContent>
						</Select>
					</div>
				</div>

				<div className="flex justify-end gap-2 pt-2">
					<Button type="button" tone="ghost" onClick={() => onOpenChange(false)}>
						Cancel
					</Button>
					<Button type="button" disabled={busy} onClick={() => void handleSubmit()} className="gap-1.5">
						<Download className="size-4" aria-hidden />
						<span>{t('whiteboard.export.download')}</span>
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	)
}
