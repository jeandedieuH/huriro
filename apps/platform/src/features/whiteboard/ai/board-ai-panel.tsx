import { t } from '@huriro/i18n'
import { createElement, writeGhostProposal } from '@huriro/whiteboard'
import { FileText, Layers, Sparkles, Type, X } from 'lucide-react'
import { useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { TaskApiBridge } from '@/lib/api-bridge'
import { LOCAL_BOARD_ORIGIN } from '../collab/use-board-provider'

export interface BoardAiPanelProps {
	readonly open: boolean
	readonly onClose: () => void
	readonly ydoc: Y.Doc
	readonly pageId: string
	readonly pageTitle: string
	readonly api: TaskApiBridge
	readonly aiEnabled: boolean
	readonly selectedIds: readonly string[]
	readonly currentUserId: string
	readonly viewportCenter: { readonly x: number; readonly y: number }
	readonly onStopUndoCapture: () => void
	readonly onDocCreated?: ((slug: string) => void) | undefined
}

type AiTab = 'generate' | 'cluster' | 'summarize'

export function BoardAiPanel({
	open,
	onClose,
	ydoc,
	pageId,
	pageTitle,
	api,
	aiEnabled,
	selectedIds,
	currentUserId,
	viewportCenter,
	onStopUndoCapture,
	onDocCreated
}: BoardAiPanelProps) {
	const [tab, setTab] = useState<AiTab>('generate')
	const [prompt, setPrompt] = useState('')
	const [summary, setSummary] = useState('')
	const [statusMsg, setStatusMsg] = useState<string | null>(null)
	const [errorMsg, setErrorMsg] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)

	if (!open) return null

	async function handleGenerate() {
		if (!prompt.trim() || !api.aiGenerateBoardDiagram || busy) return
		setBusy(true)
		setErrorMsg(null)
		setStatusMsg(null)
		try {
			const res = await api.aiGenerateBoardDiagram({
				pageId,
				prompt: prompt.trim(),
				offsetX: Math.round(viewportCenter.x - 160),
				offsetY: Math.round(viewportCenter.y - 120)
			})
			writeGhostProposal(ydoc, res.proposal, 'huriro:ai:ghost')
			setStatusMsg(res.proposal.summary)
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : 'Failed to generate diagram')
		} finally {
			setBusy(false)
		}
	}

	async function handleCluster() {
		if (!api.aiClusterBoardStickies || busy) return
		setBusy(true)
		setErrorMsg(null)
		setStatusMsg(null)
		try {
			const res = await api.aiClusterBoardStickies({
				pageId,
				...(selectedIds.length > 0 ? { elementIds: [...selectedIds] } : {})
			})
			writeGhostProposal(ydoc, res.proposal, 'huriro:ai:ghost')
			setStatusMsg(res.proposal.summary)
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : 'Failed to cluster sticky notes')
		} finally {
			setBusy(false)
		}
	}

	async function handleSummarize() {
		if (!api.aiSummarizeBoard || busy) return
		setBusy(true)
		setErrorMsg(null)
		setStatusMsg(null)
		try {
			const res = await api.aiSummarizeBoard({
				pageId,
				...(selectedIds.length > 0 ? { elementIds: [...selectedIds] } : {})
			})
			setSummary(res.summary)
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : 'Failed to summarize board')
		} finally {
			setBusy(false)
		}
	}

	function handleInsertAsText() {
		if (!summary.trim()) return
		createElement(
			ydoc,
			{
				type: 'text',
				x: Math.round(viewportCenter.x - 200),
				y: Math.round(viewportCenter.y - 80),
				w: 420,
				h: 180,
				autoWidth: false,
				text: summary.trim(),
				createdBy: currentUserId
			},
			LOCAL_BOARD_ORIGIN
		)
		onStopUndoCapture()
		setStatusMsg('Inserted summary onto the board.')
	}

	async function handleCreateDoc() {
		if (!summary.trim() || busy) return
		setBusy(true)
		setErrorMsg(null)
		try {
			const created = await api.importDocMarkdown({
				title: `${pageTitle} — Summary`,
				markdown: summary.trim()
			})
			setStatusMsg(`Created document "${created.title}".`)
			onDocCreated?.(created.slug)
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : 'Failed to create document')
		} finally {
			setBusy(false)
		}
	}

	return (
		<aside
			aria-label={t('whiteboard.ai.title')}
			className="absolute top-16 right-3 z-30 flex w-80 max-w-[calc(100vw-24px)] flex-col gap-3 rounded-xl border border-border/80 bg-card/95 p-3 shadow-lg backdrop-blur-md"
		>
			<div className="flex items-center justify-between">
				<div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
					<Sparkles className="size-4 text-primary" aria-hidden />
					<span>{t('whiteboard.ai.title')}</span>
				</div>
				<Button
					type="button"
					size="icon"
					tone="ghost"
					aria-label="Close AI panel"
					onClick={onClose}
					className="size-7"
				>
					<X className="size-4" aria-hidden />
				</Button>
			</div>

			{!aiEnabled ? (
				<p className="rounded-lg border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
					{t('whiteboard.ai.disabled')}
				</p>
			) : (
				<>
					<div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 text-xs" role="tablist">
						<button
							type="button"
							role="tab"
							aria-selected={tab === 'generate'}
							onClick={() => setTab('generate')}
							className={`rounded-md px-2 py-1 font-medium transition-colors ${
								tab === 'generate' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
							}`}
						>
							{t('whiteboard.ai.tab-generate')}
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={tab === 'cluster'}
							onClick={() => setTab('cluster')}
							className={`rounded-md px-2 py-1 font-medium transition-colors ${
								tab === 'cluster' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
							}`}
						>
							{t('whiteboard.ai.tab-cluster')}
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={tab === 'summarize'}
							onClick={() => setTab('summarize')}
							className={`rounded-md px-2 py-1 font-medium transition-colors ${
								tab === 'summarize' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
							}`}
						>
							{t('whiteboard.ai.tab-summarize')}
						</button>
					</div>

					{tab === 'generate' ? (
						<div className="space-y-2.5">
							<label htmlFor="board-ai-prompt" className="block text-xs font-medium text-muted-foreground">
								{t('whiteboard.ai.prompt-label')}
							</label>
							<Textarea
								id="board-ai-prompt"
								rows={3}
								value={prompt}
								onChange={(e) => setPrompt(e.target.value)}
								placeholder={t('whiteboard.ai.prompt-placeholder')}
							/>
							<Button
								type="button"
								disabled={busy || !prompt.trim()}
								onClick={() => void handleGenerate()}
								className="w-full gap-1.5"
							>
								<Sparkles className="size-3.5" aria-hidden />
								<span>{t('whiteboard.ai.generate')}</span>
							</Button>
						</div>
					) : null}

					{tab === 'cluster' ? (
						<div className="space-y-2.5">
							<p className="text-xs text-muted-foreground">{t('whiteboard.ai.cluster-description')}</p>
							<Button
								type="button"
								disabled={busy}
								onClick={() => void handleCluster()}
								className="w-full gap-1.5"
							>
								<Layers className="size-3.5" aria-hidden />
								<span>{t('whiteboard.ai.cluster-run')}</span>
							</Button>
						</div>
					) : null}

					{tab === 'summarize' ? (
						<div className="space-y-2.5">
							<p className="text-xs text-muted-foreground">{t('whiteboard.ai.summarize-description')}</p>
							<Button
								type="button"
								disabled={busy}
								onClick={() => void handleSummarize()}
								className="w-full gap-1.5"
							>
								<FileText className="size-3.5" aria-hidden />
								<span>{t('whiteboard.ai.summarize-run')}</span>
							</Button>
							{summary ? (
								<div className="space-y-2 rounded-lg border border-border bg-background/80 p-2.5">
									<pre className="max-h-44 overflow-auto whitespace-pre-wrap text-xs text-foreground">
										{summary}
									</pre>
									<div className="flex gap-2">
										<Button
											type="button"
											size="sm"
											tone="secondary"
											onClick={handleInsertAsText}
											className="flex-1 gap-1"
										>
											<Type className="size-3" aria-hidden />
											<span>{t('whiteboard.ai.insert-text')}</span>
										</Button>
										<Button
											type="button"
											size="sm"
											disabled={busy}
											onClick={() => void handleCreateDoc()}
											className="flex-1 gap-1"
										>
											<FileText className="size-3" aria-hidden />
											<span>{t('whiteboard.ai.create-doc')}</span>
										</Button>
									</div>
								</div>
							) : null}
						</div>
					) : null}

					{statusMsg ? (
						<p role="status" className="text-xs text-(--success)">
							{statusMsg}
						</p>
					) : null}
					{errorMsg ? (
						<p role="alert" className="text-xs text-destructive">
							{errorMsg}
						</p>
					) : null}
				</>
			)}
		</aside>
	)
}
