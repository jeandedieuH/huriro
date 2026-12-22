/**
 * Floating Quick Capture modal (desktop-app-plan.md §3.4, desktop-app-v2-plan.md §4.2).
 * Supports encrypted offline queueing (Task / Note / Draft), optional server
 * targeting, file-drop staging via opaque attachment IDs, pending-count footer,
 * and jumping straight to the active window's Command Palette (`Mod+K`).
 */
import type {
	DesktopQuickCaptureKind,
	DesktopQuickCapturePayload,
	DesktopServerProfile,
	DesktopStagedFile
} from '@huriro/contracts/desktop'
import { type DragEvent, type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'

export interface QuickCaptureProps {
	readonly onSubmit: (payload: DesktopQuickCapturePayload) => Promise<void>
	readonly onDismiss: () => Promise<void>
}

const CAPTURE_KINDS: ReadonlyArray<{ readonly id: DesktopQuickCaptureKind; readonly label: string }> = [
	{ id: 'task', label: 'Task' },
	{ id: 'note', label: 'Note' },
	{ id: 'draft', label: 'Draft' }
]

function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function QuickCapture({ onSubmit, onDismiss }: QuickCaptureProps) {
	const [title, setTitle] = useState('')
	const [body, setBody] = useState('')
	const [kind, setKind] = useState<DesktopQuickCaptureKind>('task')
	const [servers, setServers] = useState<readonly DesktopServerProfile[]>([])
	const [targetServerId, setTargetServerId] = useState<string>('')
	const [attachments, setAttachments] = useState<readonly DesktopStagedFile[]>([])
	const [pendingCount, setPendingCount] = useState(0)
	const [isDragOver, setIsDragOver] = useState(false)
	const [submitting, setSubmitting] = useState(false)
	const inputRef = useRef<HTMLInputElement>(null)

	useEffect(() => {
		const focusInput = () => {
			inputRef.current?.focus()
			inputRef.current?.select()
		}
		focusInput()
		window.addEventListener('focus', focusInput)

		const bridge = window.huriroShell
		let active = true
		let unsubQueue: (() => void) | undefined
		if (bridge) {
			void bridge.getShellState().then((shellState) => {
				if (!active) return
				setServers(shellState.servers)
				setTargetServerId((prev) => prev || shellState.activeServerId || shellState.servers[0]?.id || '')
			})
			void bridge.getCaptureQueueSummary().then((summary) => {
				if (active) setPendingCount(summary.totalPending)
			})
			unsubQueue = bridge.onCaptureQueueChanged((summary) => {
				setPendingCount(summary.totalPending)
			})
		}

		return () => {
			active = false
			unsubQueue?.()
			window.removeEventListener('focus', focusInput)
		}
	}, [])

	async function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault()
		const trimmed = title.trim()
		if (!trimmed || submitting) return
		setSubmitting(true)
		try {
			await onSubmit({
				mode: 'task',
				title: trimmed,
				kind,
				...(body.trim() ? { body: body.trim() } : {}),
				...(targetServerId ? { serverId: targetServerId } : {}),
				...(attachments.length > 0 ? { attachments: [...attachments] } : {})
			})
			setTitle('')
			setBody('')
			setAttachments([])
		} finally {
			setSubmitting(false)
		}
	}

	function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
		if (event.key === 'Escape') {
			event.preventDefault()
			void onDismiss()
			return
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault()
			setTitle('')
			setBody('')
			void onSubmit({ mode: 'command-palette' })
		}
	}

	async function handleDrop(event: DragEvent<HTMLDivElement>) {
		event.preventDefault()
		setIsDragOver(false)
		const bridge = window.huriroShell
		if (!bridge) return
		const droppedFiles = Array.from(event.dataTransfer.files)
		if (droppedFiles.length === 0) return
		const paths: string[] = []
		for (const file of droppedFiles) {
			try {
				const resolved = bridge.getPathForFile(file)
				if (resolved) paths.push(resolved)
			} catch {
				// Ignore entries without a local filesystem path.
			}
		}
		if (paths.length === 0) return
		const staged = await bridge.stageDroppedFiles({ filePaths: paths })
		if (staged.length > 0) {
			setAttachments((prev) => [...prev, ...staged].slice(0, 10))
		}
	}

	return (
		<div
			role="dialog"
			aria-label="Quick Capture"
			onKeyDown={handleKeyDown}
			onDragOver={(event) => {
				event.preventDefault()
				setIsDragOver(true)
			}}
			onDragLeave={() => setIsDragOver(false)}
			onDrop={(event) => void handleDrop(event)}
			className={`flex h-screen w-screen flex-col justify-between bg-card p-4 text-card-foreground transition-colors ${
				isDragOver ? 'ring-2 ring-inset ring-primary' : ''
			}`}
		>
			<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-1 flex-col gap-2.5">
				<div className="flex items-center justify-between gap-2 select-none [-webkit-app-region:drag]">
					<div className="flex items-center gap-1.5">
						<span className="mr-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
							Quick Capture
						</span>
						{CAPTURE_KINDS.map((option) => (
							<button
								key={option.id}
								type="button"
								onClick={() => setKind(option.id)}
								className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors [-webkit-app-region:no-drag] ${
									kind === option.id
										? 'bg-primary text-primary-foreground'
										: 'border border-border text-muted-foreground hover:bg-accent hover:text-foreground'
								}`}
							>
								{option.label}
							</button>
						))}
					</div>

					<button
						type="button"
						onClick={() => {
							setTitle('')
							setBody('')
							void onSubmit({ mode: 'command-palette' })
						}}
						className="rounded-md border border-border px-2 py-1 text-xs font-medium text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:bg-accent hover:text-foreground"
					>
						Command Palette (⌘/Ctrl+K)
					</button>
				</div>

				<input
					ref={inputRef}
					type="text"
					value={title}
					onChange={(event) => setTitle(event.target.value)}
					placeholder="Create a task in your active workspace…"
					maxLength={240}
					aria-label="Quick task title"
					className="w-full rounded-xl border border-input bg-background px-3.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
				/>

				<textarea
					value={body}
					onChange={(event) => setBody(event.target.value)}
					placeholder="Optional notes or details (encrypted locally if offline)…"
					maxLength={4000}
					rows={2}
					aria-label="Quick capture details"
					className="w-full resize-none rounded-xl border border-input bg-background px-3 py-1.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
				/>

				<div className="flex flex-wrap items-center gap-1.5">
					{servers.length > 1 ? (
						<select
							aria-label="Target server"
							value={targetServerId}
							onChange={(event) => setTargetServerId(event.target.value)}
							className="rounded-md border border-input bg-background px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
						>
							{servers.map((server) => (
								<option key={server.id} value={server.id}>
									{server.label}
								</option>
							))}
						</select>
					) : null}

					{attachments.map((file) => (
						<span
							key={file.id}
							className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-foreground"
						>
							<span className="max-w-[140px] truncate">{file.name}</span>
							<span className="text-muted-foreground">({formatBytes(file.sizeBytes)})</span>
							<button
								type="button"
								aria-label={`Remove ${file.name}`}
								onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== file.id))}
								className="ml-0.5 text-muted-foreground hover:text-foreground"
							>
								×
							</button>
						</span>
					))}
					{isDragOver ? (
						<span className="text-[11px] font-medium text-primary">Drop files to attach…</span>
					) : null}
				</div>

				<div className="mt-auto flex items-center justify-between text-xs text-muted-foreground">
					<span>
						{pendingCount > 0
							? `${pendingCount} queued offline · syncs on reconnect`
							: 'Enter to save · Drop files to attach · Esc to dismiss'}
					</span>
					<button
						type="submit"
						disabled={!title.trim() || submitting}
						className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
					>
						{kind === 'task' ? 'Add Task' : kind === 'note' ? 'Save Note' : 'Save Draft'}
					</button>
				</div>
			</form>
		</div>
	)
}
