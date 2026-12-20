/**
 * Custom Screen-Share Source Picker modal (desktop-app-plan.md §3.6).
 *
 * Renders inside the local shell (`#screen-picker`) so the hosted server page
 * never receives unapproved display thumbnails before the user explicitly chooses
 * a screen or window. Lightweight React + Tailwind to stay well under the
 * 120 KB gz local renderer bundle budget.
 */
import type {
	DesktopScreenPickerSelection,
	DesktopScreenPickerState,
	DesktopScreenSourceKind
} from '@huriro/contracts/desktop'
import { type KeyboardEvent, useEffect, useMemo, useState } from 'react'

export interface ScreenPickerProps {
	readonly state: DesktopScreenPickerState
	readonly onSelect: (selection: DesktopScreenPickerSelection) => Promise<void>
	readonly onCancel: () => Promise<void>
	readonly onOpenSettings: () => Promise<void>
}

export function ScreenPicker({ state, onSelect, onCancel, onOpenSettings }: ScreenPickerProps) {
	const [activeTab, setActiveTab] = useState<DesktopScreenSourceKind>('screen')
	const [selectedId, setSelectedId] = useState<string | null>(null)
	const [shareAudio, setShareAudio] = useState(state.systemAudioSupported && state.audioRequested)
	const [submitting, setSubmitting] = useState(false)

	const screens = useMemo(() => state.sources.filter((s) => s.kind === 'screen'), [state.sources])
	const windows = useMemo(() => state.sources.filter((s) => s.kind === 'window'), [state.sources])
	const visibleSources = activeTab === 'screen' ? screens : windows

	useEffect(() => {
		if (activeTab === 'screen' && screens.length === 0 && windows.length > 0) {
			setActiveTab('window')
		}
	}, [activeTab, screens.length, windows.length])

	useEffect(() => {
		if (!selectedId && visibleSources[0]) {
			setSelectedId(visibleSources[0].id)
		}
	}, [selectedId, visibleSources])

	async function handleConfirm() {
		if (!selectedId || submitting) return
		setSubmitting(true)
		try {
			await onSelect({
				sourceId: selectedId,
				shareAudio: state.systemAudioSupported && state.audioRequested && shareAudio
			})
		} finally {
			setSubmitting(false)
		}
	}

	function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
		if (event.key === 'Escape') {
			event.preventDefault()
			void onCancel()
		}
	}

	return (
		<div
			role="dialog"
			aria-label="Share your screen"
			onKeyDown={handleKeyDown}
			className="flex h-screen w-screen flex-col bg-card text-card-foreground"
		>
			<header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
				<div>
					<h1 className="text-sm font-semibold">Share your screen</h1>
					<p className="text-xs text-muted-foreground">Choose a screen or window to share in your call.</p>
				</div>
				<button
					type="button"
					onClick={() => void onCancel()}
					aria-label="Cancel screen sharing"
					className="rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
				>
					Esc
				</button>
			</header>

			{state.screenPermissionDenied ? (
				<div className="mx-5 mt-4 flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
					<span>Screen Recording permission is denied in macOS System Settings.</span>
					<button
						type="button"
						onClick={() => void onOpenSettings()}
						className="shrink-0 rounded-md border border-amber-500/40 bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-accent"
					>
						Open System Settings
					</button>
				</div>
			) : null}

			<div className="flex shrink-0 gap-1 border-b border-border px-5 pt-3">
				<button
					type="button"
					onClick={() => {
						setActiveTab('screen')
						setSelectedId(screens[0]?.id ?? null)
					}}
					className={`border-b-2 px-3 pb-2 text-xs font-medium transition-colors ${
						activeTab === 'screen'
							? 'border-primary text-foreground'
							: 'border-transparent text-muted-foreground hover:text-foreground'
					}`}
				>
					Entire Screen ({screens.length})
				</button>
				<button
					type="button"
					onClick={() => {
						setActiveTab('window')
						setSelectedId(windows[0]?.id ?? null)
					}}
					className={`border-b-2 px-3 pb-2 text-xs font-medium transition-colors ${
						activeTab === 'window'
							? 'border-primary text-foreground'
							: 'border-transparent text-muted-foreground hover:text-foreground'
					}`}
				>
					Windows ({windows.length})
				</button>
			</div>

			<div className="min-h-0 flex-1 overflow-y-auto p-5">
				{visibleSources.length === 0 ? (
					<div className="flex h-full items-center justify-center text-xs text-muted-foreground">
						No {activeTab === 'screen' ? 'screens' : 'windows'} available to share.
					</div>
				) : (
					<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
						{visibleSources.map((source) => {
							const isSelected = source.id === selectedId
							return (
								<button
									key={source.id}
									type="button"
									aria-pressed={isSelected}
									onClick={() => setSelectedId(source.id)}
									onDoubleClick={() => {
										setSelectedId(source.id)
										void onSelect({
											sourceId: source.id,
											shareAudio: state.systemAudioSupported && state.audioRequested && shareAudio
										})
									}}
									className={`group flex flex-col overflow-hidden rounded-lg border text-left transition-colors ${
										isSelected
											? 'border-primary bg-primary/5 ring-2 ring-primary/25'
											: 'border-border bg-background hover:border-ring/60'
									}`}
								>
									<div className="aspect-video w-full overflow-hidden bg-muted">
										<img
											src={source.thumbnailDataUrl}
											alt={source.name}
											className="h-full w-full object-cover"
										/>
									</div>
									<div className="flex items-center gap-2 px-2.5 py-2">
										{source.appIconDataUrl ? (
											<img src={source.appIconDataUrl} alt="" className="size-4 shrink-0 rounded-sm" />
										) : null}
										<span className="truncate text-xs font-medium text-foreground">{source.name}</span>
									</div>
								</button>
							)
						})}
					</div>
				)}
			</div>

			<footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-5 py-3.5">
				<div>
					{state.systemAudioSupported && state.audioRequested ? (
						<label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
							<input
								type="checkbox"
								checked={shareAudio}
								onChange={(event) => setShareAudio(event.target.checked)}
								className="size-3.5 accent-primary"
							/>
							<span>Share system audio</span>
						</label>
					) : (
						<span className="text-xs text-muted-foreground">
							{state.audioRequested
								? 'System audio sharing is not supported on this OS.'
								: 'Video-only screen share'}
						</span>
					)}
				</div>

				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => void onCancel()}
						className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
					>
						Cancel
					</button>
					<button
						type="button"
						disabled={!selectedId || submitting}
						onClick={() => void handleConfirm()}
						className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
					>
						Share
					</button>
				</div>
			</footer>
		</div>
	)
}
