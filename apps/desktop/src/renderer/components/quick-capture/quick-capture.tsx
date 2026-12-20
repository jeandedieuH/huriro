/**
 * Floating Quick Capture modal (desktop-app-plan.md §3.4).
 * Supports quick task creation and jumping straight to the active window's
 * Command Palette (`Mod+K`). Dismisses on Esc or blur.
 */
import type { DesktopQuickCapturePayload } from '@huriro/contracts/desktop'
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'

export interface QuickCaptureProps {
	readonly onSubmit: (payload: DesktopQuickCapturePayload) => Promise<void>
	readonly onDismiss: () => Promise<void>
}

export function QuickCapture({ onSubmit, onDismiss }: QuickCaptureProps) {
	const [title, setTitle] = useState('')
	const [submitting, setSubmitting] = useState(false)
	const inputRef = useRef<HTMLInputElement>(null)

	useEffect(() => {
		const focusInput = () => {
			inputRef.current?.focus()
			inputRef.current?.select()
		}
		focusInput()
		window.addEventListener('focus', focusInput)
		return () => window.removeEventListener('focus', focusInput)
	}, [])

	async function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault()
		const trimmed = title.trim()
		if (!trimmed || submitting) return
		setSubmitting(true)
		try {
			await onSubmit({ mode: 'task', title: trimmed })
			setTitle('')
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
			void onSubmit({ mode: 'command-palette' })
		}
	}

	return (
		<div
			role="dialog"
			aria-label="Quick Capture"
			onKeyDown={handleKeyDown}
			className="flex h-screen w-screen flex-col justify-between bg-card p-4 text-card-foreground"
		>
			<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-3">
				<div className="flex items-center justify-between gap-2">
					<span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
						Quick Capture
					</span>
					<button
						type="button"
						onClick={() => {
							setTitle('')
							void onSubmit({ mode: 'command-palette' })
						}}
						className="rounded-md border border-border px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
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
					className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
				/>

				<div className="flex items-center justify-between text-xs text-muted-foreground">
					<span>Press Enter to create task · Esc to dismiss</span>
					<button
						type="submit"
						disabled={!title.trim() || submitting}
						className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
					>
						Add Task
					</button>
				</div>
			</form>
		</div>
	)
}
