import type { ExcalidrawImportPayload, ImportDryRunPreviewDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { applyBoardOps, mermaidToBoardOps } from '@huriro/whiteboard'
import { FileUp, Upload } from 'lucide-react'
import { type ChangeEvent, useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { TaskApiBridge } from '@/lib/api-bridge'
import { LOCAL_BOARD_ORIGIN } from '../collab/use-board-provider'

export interface BoardImportDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
	readonly ydoc: Y.Doc
	readonly api: TaskApiBridge
	readonly importEnabled: boolean
	readonly currentUserId: string
	readonly viewportCenter: { readonly x: number; readonly y: number }
	readonly onStopUndoCapture: () => void
	readonly onInsertedIds?: ((ids: readonly string[]) => void) | undefined
	readonly onBoardImported?: ((boardPageId: string) => void) | undefined
}

type ImportTab = 'mermaid' | 'excalidraw' | 'miro'

export function BoardImportDialog({
	open,
	onOpenChange,
	ydoc,
	api,
	importEnabled,
	currentUserId,
	viewportCenter,
	onStopUndoCapture,
	onInsertedIds,
	onBoardImported
}: BoardImportDialogProps) {
	const [tab, setTab] = useState<ImportTab>('mermaid')
	const [mermaidSource, setMermaidSource] = useState('')
	const [excalidrawPayload, setExcalidrawPayload] = useState<ExcalidrawImportPayload | null>(null)
	const [excalidrawFilename, setExcalidrawFilename] = useState('')
	const [miroBoardId, setMiroBoardId] = useState('')
	const [miroToken, setMiroToken] = useState('')
	const [preview, setPreview] = useState<ImportDryRunPreviewDto | null>(null)
	const [errorMsg, setErrorMsg] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)

	function handleInsertMermaid() {
		if (!mermaidSource.trim()) return
		const res = mermaidToBoardOps(mermaidSource, {
			offsetX: Math.round(viewportCenter.x - 180),
			offsetY: Math.round(viewportCenter.y - 120),
			createdBy: currentUserId
		})
		if (res.ops.length === 0) {
			setErrorMsg('No valid Mermaid nodes or edges found.')
			return
		}
		applyBoardOps(ydoc, res.ops, LOCAL_BOARD_ORIGIN)
		onStopUndoCapture()
		onInsertedIds?.(res.createdIds)
		onOpenChange(false)
	}

	async function handleExcalidrawFile(ev: ChangeEvent<HTMLInputElement>) {
		const file = ev.target.files?.[0]
		if (!file) return
		setErrorMsg(null)
		setPreview(null)
		try {
			const text = await file.text()
			const parsed = JSON.parse(text) as ExcalidrawImportPayload
			setExcalidrawPayload({
				...parsed,
				title: parsed.title ?? file.name.replace(/\.(excalidrawlib|excalidraw)$/i, '')
			})
			setExcalidrawFilename(file.name)
		} catch {
			setErrorMsg('Invalid Excalidraw JSON file.')
		}
	}

	async function handleDryRun() {
		setBusy(true)
		setErrorMsg(null)
		try {
			if (tab === 'excalidraw') {
				if (!excalidrawPayload) return
				const res = await api.importDryRun({ source: 'excalidraw', excalidraw: excalidrawPayload })
				setPreview(res)
			} else if (tab === 'miro') {
				const res = await api.importDryRun({
					source: 'miro',
					miroBoardId: miroBoardId.trim(),
					miroToken: miroToken.trim()
				})
				setPreview(res)
			}
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : 'Dry-run failed')
		} finally {
			setBusy(false)
		}
	}

	async function handleExecute() {
		setBusy(true)
		setErrorMsg(null)
		try {
			const job = await api.importExecute(
				preview
					? { jobId: preview.jobId, source: preview.source }
					: tab === 'excalidraw' && excalidrawPayload
						? { source: 'excalidraw', excalidraw: excalidrawPayload }
						: { source: 'miro', miroBoardId: miroBoardId.trim(), miroToken: miroToken.trim() }
			)
			setMiroToken('')
			setPreview(null)
			const boardPageId =
				typeof job.report['boardPageId'] === 'string' ? job.report['boardPageId'] : undefined
			if (boardPageId) onBoardImported?.(boardPageId)
			onOpenChange(false)
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : 'Import execution failed')
		} finally {
			setBusy(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>{t('whiteboard.import.title')}</DialogTitle>
					<DialogDescription>
						Paste Mermaid syntax onto this board or import an Excalidraw / Miro board.
					</DialogDescription>
				</DialogHeader>

				<div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 text-xs" role="tablist">
					<button
						type="button"
						role="tab"
						aria-selected={tab === 'mermaid'}
						onClick={() => {
							setTab('mermaid')
							setPreview(null)
							setErrorMsg(null)
						}}
						className={`rounded-md px-2 py-1.5 font-medium ${
							tab === 'mermaid' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
						}`}
					>
						{t('whiteboard.import.tab-mermaid')}
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={tab === 'excalidraw'}
						onClick={() => {
							setTab('excalidraw')
							setPreview(null)
							setErrorMsg(null)
						}}
						className={`rounded-md px-2 py-1.5 font-medium ${
							tab === 'excalidraw' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
						}`}
					>
						{t('whiteboard.import.tab-excalidraw')}
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={tab === 'miro'}
						onClick={() => {
							setTab('miro')
							setPreview(null)
							setErrorMsg(null)
						}}
						className={`rounded-md px-2 py-1.5 font-medium ${
							tab === 'miro' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
						}`}
					>
						{t('whiteboard.import.tab-miro')}
					</button>
				</div>

				{tab === 'mermaid' ? (
					<div className="space-y-3">
						<label htmlFor="import-mermaid" className="block text-xs font-medium text-muted-foreground">
							{t('whiteboard.import.mermaid-label')}
						</label>
						<Textarea
							id="import-mermaid"
							rows={6}
							value={mermaidSource}
							onChange={(e) => setMermaidSource(e.target.value)}
							placeholder={t('whiteboard.import.mermaid-placeholder')}
							className="font-mono text-xs"
						/>
						<div className="flex justify-end gap-2">
							<Button type="button" tone="ghost" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button
								type="button"
								disabled={!mermaidSource.trim()}
								onClick={handleInsertMermaid}
								className="gap-1.5"
							>
								<Upload className="size-4" aria-hidden />
								<span>{t('whiteboard.import.mermaid-insert')}</span>
							</Button>
						</div>
					</div>
				) : !importEnabled ? (
					<p className="rounded-lg border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
						{t('whiteboard.import.disabled')}
					</p>
				) : (
					<div className="space-y-3">
						{tab === 'excalidraw' ? (
							<div className="space-y-1.5">
								<label htmlFor="excalidraw-file" className="block text-xs font-medium text-muted-foreground">
									{t('whiteboard.import.excalidraw-label')}
								</label>
								<label
									htmlFor="excalidraw-file"
									className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-4 text-xs text-muted-foreground hover:bg-muted/40"
								>
									<FileUp className="size-4 shrink-0" aria-hidden />
									<span>{excalidrawFilename || 'Choose .excalidraw or .excalidrawlib file'}</span>
									<input
										id="excalidraw-file"
										type="file"
										accept=".excalidraw,.excalidrawlib,.json"
										onChange={(e) => void handleExcalidrawFile(e)}
										className="sr-only"
									/>
								</label>
							</div>
						) : (
							<div className="space-y-2.5">
								<div className="space-y-1">
									<label htmlFor="miro-board-id" className="block text-xs font-medium text-muted-foreground">
										{t('whiteboard.import.miro-board-id')}
									</label>
									<Input
										id="miro-board-id"
										value={miroBoardId}
										onChange={(e) => setMiroBoardId(e.target.value)}
										placeholder="uXjVN..."
									/>
								</div>
								<div className="space-y-1">
									<label htmlFor="miro-token" className="block text-xs font-medium text-muted-foreground">
										{t('whiteboard.import.miro-token')}
									</label>
									<Input
										id="miro-token"
										type="password"
										autoComplete="off"
										value={miroToken}
										onChange={(e) => setMiroToken(e.target.value)}
									/>
									<p className="text-[11px] text-muted-foreground">
										{t('whiteboard.import.miro-token-hint')}
									</p>
								</div>
							</div>
						)}

						{preview ? (
							<div className="space-y-1 rounded-lg border border-border bg-muted/40 p-2.5 text-xs">
								<p className="font-medium text-foreground">{preview.projectName}</p>
								<p className="text-muted-foreground">
									Elements: {preview.counts.elements ?? 0} · Images: {preview.counts.images ?? 0} · Skipped
									existing: {preview.counts.skippedExisting}
								</p>
								{preview.unmappedFields.length > 0 ? (
									<p className="text-(--warning)">
										Unsupported items mapped as placeholders: {preview.unmappedFields.join(', ')}
									</p>
								) : null}
							</div>
						) : null}

						{errorMsg ? (
							<p role="alert" className="text-xs text-destructive">
								{errorMsg}
							</p>
						) : null}

						<div className="flex justify-end gap-2">
							<Button type="button" tone="ghost" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button
								type="button"
								tone="secondary"
								disabled={
									busy ||
									(tab === 'excalidraw' ? !excalidrawPayload : !miroBoardId.trim() || !miroToken.trim())
								}
								onClick={() => void handleDryRun()}
							>
								{t('whiteboard.import.preview')}
							</Button>
							<Button
								type="button"
								disabled={
									busy ||
									(tab === 'excalidraw' ? !excalidrawPayload : !miroBoardId.trim() || !miroToken.trim())
								}
								onClick={() => void handleExecute()}
							>
								{t('whiteboard.import.run')}
							</Button>
						</div>
					</div>
				)}
			</DialogContent>
		</Dialog>
	)
}
