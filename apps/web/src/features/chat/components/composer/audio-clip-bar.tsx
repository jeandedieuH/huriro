import { t } from '@huriro/i18n'
import {
	AlertCircle,
	Check,
	Circle,
	Mic,
	Pause,
	Play,
	RotateCcw,
	Square,
	Trash2,
	Upload,
	X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatByteSize } from '../message/message-utils'
import { ClipDeviceControls } from './clip-device-controls'
import { formatClipDuration } from './media-clip-utils'
import { useMediaClipRecorder } from './use-media-clip-recorder'

export interface AudioClipBarProps {
	readonly onAttachClip: (file: File) => Promise<void>
	readonly onFallbackUpload: (files: FileList) => Promise<void>
	readonly onClose: () => void
}

/** Sleek inline voice clip bar with pre-recording mic check, device picker, live waveform, and review. */
export function AudioClipBar({ onAttachClip, onFallbackUpload, onClose }: AudioClipBarProps) {
	const {
		phase,
		maxSeconds,
		elapsedSeconds,
		errorKey,
		uploadError,
		recordedClip,
		audioLevels,
		cameras,
		microphones,
		selectedVideoDeviceId,
		selectedAudioDeviceId,
		switchingDevice,
		fallbackInputRef,
		startRecording,
		togglePauseResume,
		stopRecording,
		retake,
		discard,
		retry,
		attach,
		handleFallbackFiles,
		selectCamera,
		selectMicrophone
	} = useMediaClipRecorder({
		kind: 'audio',
		onAttachClip,
		onFallbackUpload,
		onClose
	})

	const headerTitle =
		phase === 'review' || phase === 'uploading'
			? t('chat.clip.review-audio')
			: phase === 'recording' || phase === 'paused'
				? t('chat.clip.recording-audio')
				: t('chat.clip.ready-audio')

	const isCaptureActive = phase === 'ready' || phase === 'recording' || phase === 'paused'

	return (
		<section
			aria-label={headerTitle}
			className="mx-3 mt-2.5 overflow-hidden rounded-xl border border-border/80 bg-surface-2/80 text-xs shadow-(--shadow-1)"
		>
			<div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
				<div className="flex min-w-0 items-center gap-2">
					{phase === 'recording' ? (
						<span aria-hidden className="size-2 shrink-0 animate-pulse rounded-full bg-destructive" />
					) : (
						<Mic className="size-3.5 shrink-0 text-primary" aria-hidden />
					)}
					<span className="truncate font-semibold text-foreground">{headerTitle}</span>
					{phase === 'paused' ? (
						<span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
							{t('chat.clip.paused')}
						</span>
					) : null}
					{switchingDevice ? (
						<span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
							{t('chat.clip.switching-device')}
						</span>
					) : null}
				</div>

				<div className="flex shrink-0 items-center gap-2">
					{isCaptureActive ? (
						<span className="font-mono text-[11px] text-muted-foreground tnum">
							{formatClipDuration(elapsedSeconds)} / {formatClipDuration(maxSeconds)}
						</span>
					) : null}
					<Button
						size="icon"
						tone="ghost"
						type="button"
						disabled={phase === 'uploading'}
						className="size-6 rounded-md text-muted-foreground hover:text-foreground"
						aria-label={t('chat.clip.discard')}
						onClick={discard}
					>
						<X className="size-3.5" aria-hidden />
					</Button>
				</div>
			</div>

			<div className="space-y-2.5 p-3">
				<input
					ref={fallbackInputRef}
					type="file"
					accept="audio/*"
					aria-hidden="true"
					tabIndex={-1}
					className="hidden"
					onChange={(ev) => void handleFallbackFiles(ev.target.files)}
				/>

				{phase === 'requesting' ? (
					<div className="flex items-center gap-2 py-2 text-muted-foreground">
						<Mic className="size-4 text-primary" aria-hidden />
						<span>{t('chat.clip.requesting-audio')}</span>
					</div>
				) : null}

				{phase === 'error' ? (
					<div className="space-y-2.5">
						<div role="alert" className="flex items-start gap-2 text-destructive">
							<AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
							<p>{t(errorKey)}</p>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<Button size="sm" tone="outline" type="button" onClick={retry}>
								<RotateCcw className="size-3.5" aria-hidden />
								<span>{t('chat.clip.retry')}</span>
							</Button>
							<Button size="sm" type="button" onClick={() => fallbackInputRef.current?.click()}>
								<Upload className="size-3.5" aria-hidden />
								<span>{t('chat.clip.upload-audio-file')}</span>
							</Button>
						</div>
					</div>
				) : null}

				{isCaptureActive ? (
					<>
						<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
							<div
								aria-hidden
								className={cn(
									'flex h-10 flex-1 items-center justify-center gap-1 rounded-lg border border-border/70 bg-card px-3',
									switchingDevice && 'opacity-50'
								)}
							>
								{audioLevels.map((lvl, idx) => (
									<span
										// biome-ignore lint/suspicious/noArrayIndexKey: fixed 12-bar live audio meter
										key={idx}
										style={{ height: `${phase === 'paused' ? 22 : lvl}%` }}
										className={cn(
											'w-1.5 rounded-full transition-[height] duration-75',
											phase === 'recording' ? 'bg-destructive/80' : 'bg-primary/75'
										)}
									/>
								))}
							</div>

							<div className="flex shrink-0 items-center justify-end gap-1.5">
								<Button size="sm" tone="outline" type="button" onClick={discard}>
									<Trash2 className="size-3.5" aria-hidden />
									<span>{t('chat.clip.discard')}</span>
								</Button>
								{phase === 'ready' ? (
									<Button
										size="sm"
										tone="destructive"
										type="button"
										disabled={switchingDevice}
										onClick={startRecording}
									>
										<Circle className="size-3 fill-current" aria-hidden />
										<span>{t('chat.clip.start')}</span>
									</Button>
								) : (
									<>
										<Button size="sm" tone="outline" type="button" onClick={togglePauseResume}>
											{phase === 'paused' ? (
												<>
													<Play className="size-3.5" aria-hidden />
													<span>{t('chat.clip.resume')}</span>
												</>
											) : (
												<>
													<Pause className="size-3.5" aria-hidden />
													<span>{t('chat.clip.pause')}</span>
												</>
											)}
										</Button>
										<Button size="sm" tone="destructive" type="button" onClick={stopRecording}>
											<Square className="size-3.5 fill-current" aria-hidden />
											<span>{t('chat.clip.stop')}</span>
										</Button>
									</>
								)}
							</div>
						</div>

						<ClipDeviceControls
							showCamera={false}
							compact
							cameras={cameras}
							microphones={microphones}
							selectedVideoDeviceId={selectedVideoDeviceId}
							selectedAudioDeviceId={selectedAudioDeviceId}
							disabled={phase !== 'ready' || switchingDevice}
							onSelectCamera={selectCamera}
							onSelectMicrophone={selectMicrophone}
						/>
					</>
				) : null}

				{(phase === 'review' || phase === 'uploading') && recordedClip ? (
					<div className="space-y-2.5">
						<div className="rounded-lg border border-border/70 bg-card px-2.5 py-1.5">
							{/* biome-ignore lint/a11y/useMediaCaption: user-recorded voice clip preview */}
							<audio
								controls
								preload="metadata"
								src={recordedClip.previewUrl ?? undefined}
								aria-label={recordedClip.file.name}
								className="h-9 w-full"
							/>
						</div>

						{uploadError ? (
							<p role="alert" className="text-destructive">
								{uploadError}
							</p>
						) : null}

						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="text-[11px] text-muted-foreground tnum">
								{formatClipDuration(recordedClip.durationSeconds)} · {formatByteSize(recordedClip.file.size)}
							</span>
							<div className="flex items-center gap-1.5">
								<Button
									size="sm"
									tone="outline"
									type="button"
									disabled={phase === 'uploading'}
									onClick={discard}
								>
									<Trash2 className="size-3.5" aria-hidden />
									<span>{t('chat.clip.discard')}</span>
								</Button>
								<Button
									size="sm"
									tone="outline"
									type="button"
									disabled={phase === 'uploading'}
									onClick={retake}
								>
									<RotateCcw className="size-3.5" aria-hidden />
									<span>{t('chat.clip.retake')}</span>
								</Button>
								<Button size="sm" type="button" loading={phase === 'uploading'} onClick={() => void attach()}>
									<Check className="size-3.5" aria-hidden />
									<span>{t('chat.clip.attach')}</span>
								</Button>
							</div>
						</div>
					</div>
				) : null}
			</div>
		</section>
	)
}
