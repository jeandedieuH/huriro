import { t } from '@huriro/i18n'
import {
	AlertCircle,
	Check,
	Circle,
	FlipHorizontal2,
	Mic,
	MicOff,
	Pause,
	Play,
	RotateCcw,
	Square,
	Trash2,
	Upload,
	Video
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { formatByteSize } from '../message/message-utils'
import { ClipDeviceControls } from './clip-device-controls'
import { formatClipDuration } from './media-clip-utils'
import { useMediaClipRecorder } from './use-media-clip-recorder'

export interface VideoClipDialogProps {
	readonly onAttachClip: (file: File) => Promise<void>
	readonly onFallbackUpload: (files: FileList) => Promise<void>
	readonly onClose: () => void
}

/** Studio modal for previewing cameras, switching devices, and recording a 16:9 video clip. */
export function VideoClipDialog({ onAttachClip, onFallbackUpload, onClose }: VideoClipDialogProps) {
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
		micMuted,
		mirrored,
		previewVideoRef,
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
		selectMicrophone,
		toggleMicMuted,
		toggleMirrored
	} = useMediaClipRecorder({
		kind: 'video',
		onAttachClip,
		onFallbackUpload,
		onClose
	})

	const titleText =
		phase === 'review' || phase === 'uploading'
			? t('chat.clip.review-video')
			: phase === 'recording' || phase === 'paused'
				? t('chat.clip.recording-video')
				: t('chat.clip.ready-video')

	const showSubtitle = phase === 'requesting' || phase === 'ready'
	const isCaptureActive = phase === 'ready' || phase === 'recording' || phase === 'paused'
	const mirrorLabel = mirrored ? t('chat.clip.mirror-off') : t('chat.clip.mirror-on')
	const muteLabel = micMuted ? t('chat.clip.unmute-mic') : t('chat.clip.mute-mic')

	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && phase !== 'uploading') {
					discard()
				}
			}}
		>
			<DialogContent
				className="max-h-[92vh] max-w-2xl gap-0 overflow-y-auto p-0"
				onInteractOutside={(ev) => {
					if (phase === 'recording' || phase === 'paused' || phase === 'uploading') {
						ev.preventDefault()
					}
				}}
			>
				<DialogHeader className="gap-0.5 border-b border-border/70 px-5 py-3.5 pe-12 text-start">
					<DialogTitle className="flex items-center gap-2 text-base">
						{phase === 'recording' ? (
							<span aria-hidden className="size-2.5 animate-pulse rounded-full bg-destructive" />
						) : (
							<Video className="size-4 text-primary" aria-hidden />
						)}
						<span>{titleText}</span>
					</DialogTitle>
					<DialogDescription className={cn('text-xs', !showSubtitle && 'sr-only')}>
						{t('chat.clip.ready-video-desc')}
					</DialogDescription>
				</DialogHeader>

				<input
					ref={fallbackInputRef}
					type="file"
					accept="video/*"
					aria-hidden="true"
					tabIndex={-1}
					className="hidden"
					onChange={(ev) => void handleFallbackFiles(ev.target.files)}
				/>

				<div className="px-5 pt-4 pb-3">
					<div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border/80 bg-surface-2">
						{phase === 'requesting' ? (
							<div className="flex size-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
								<Video className="size-7 text-primary" aria-hidden />
								<span>{t('chat.clip.requesting-video')}</span>
							</div>
						) : null}

						{phase === 'error' ? (
							<div
								role="alert"
								className="flex size-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-destructive"
							>
								<AlertCircle className="size-7" aria-hidden />
								<p className="max-w-md">{t(errorKey)}</p>
							</div>
						) : null}

						{isCaptureActive ? (
							<>
								<video
									ref={previewVideoRef}
									muted
									autoPlay
									playsInline
									className={cn(
										'size-full object-contain transition-opacity duration-(--motion-duration-fast)',
										mirrored && '-scale-x-100',
										switchingDevice && 'opacity-50'
									)}
								/>

								{/* Top-start capture status pill */}
								<div className="pointer-events-none absolute top-3 start-3 flex items-center gap-1.5 rounded-full border border-border/70 bg-popover/90 px-2.5 py-1 text-[11px] font-medium text-popover-foreground shadow-(--shadow-1) backdrop-blur-xs">
									{switchingDevice ? (
										<span>{t('chat.clip.switching-device')}</span>
									) : phase === 'recording' ? (
										<>
											<span aria-hidden className="size-2 animate-pulse rounded-full bg-destructive" />
											<span className="font-semibold text-destructive">{t('chat.clip.live-badge')}</span>
											<span className="font-mono text-muted-foreground tnum">
												{formatClipDuration(elapsedSeconds)} / {formatClipDuration(maxSeconds)}
											</span>
										</>
									) : phase === 'paused' ? (
										<>
											<span aria-hidden className="size-2 rounded-full bg-muted-foreground" />
											<span>{t('chat.clip.paused')}</span>
											<span className="font-mono text-muted-foreground tnum">
												{formatClipDuration(elapsedSeconds)} / {formatClipDuration(maxSeconds)}
											</span>
										</>
									) : (
										<>
											<span aria-hidden className="size-2 rounded-full bg-primary" />
											<span>{t('chat.clip.ready-badge')}</span>
										</>
									)}
								</div>

								{/* Top-end quick preview / mic toggles */}
								<div className="absolute top-3 end-3 flex items-center gap-1.5">
									<button
										type="button"
										aria-pressed={mirrored}
										aria-label={mirrorLabel}
										title={mirrorLabel}
										onClick={toggleMirrored}
										className={cn(
											'inline-flex size-8 items-center justify-center rounded-full border border-border/70 bg-popover/90 text-popover-foreground shadow-(--shadow-1) backdrop-blur-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
											mirrored && 'border-primary/40 text-primary'
										)}
									>
										<FlipHorizontal2 className="size-3.5" aria-hidden />
									</button>
									<button
										type="button"
										aria-pressed={micMuted}
										aria-label={muteLabel}
										title={muteLabel}
										onClick={toggleMicMuted}
										className={cn(
											'inline-flex size-8 items-center justify-center rounded-full border border-border/70 bg-popover/90 text-popover-foreground shadow-(--shadow-1) backdrop-blur-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
											micMuted && 'border-destructive/45 bg-destructive/15 text-destructive'
										)}
									>
										{micMuted ? (
											<MicOff className="size-3.5" aria-hidden />
										) : (
											<Mic className="size-3.5" aria-hidden />
										)}
									</button>
								</div>

								{/* Bottom-start live microphone activity pill */}
								<div className="pointer-events-none absolute bottom-3 start-3 flex items-center gap-2 rounded-full border border-border/70 bg-popover/90 px-2.5 py-1 text-[11px] text-popover-foreground shadow-(--shadow-1) backdrop-blur-xs">
									{micMuted ? (
										<>
											<MicOff className="size-3 text-destructive" aria-hidden />
											<span className="font-medium text-destructive">{t('chat.clip.mic-muted')}</span>
										</>
									) : (
										<>
											<Mic className="size-3 text-primary" aria-hidden />
											<span aria-hidden className="flex h-3.5 items-center gap-0.5">
												{audioLevels.slice(0, 6).map((lvl, idx) => (
													<span
														// biome-ignore lint/suspicious/noArrayIndexKey: fixed 6-bar compact video mic monitor
														key={idx}
														style={{ height: `${phase === 'paused' ? 24 : lvl}%` }}
														className={cn(
															'w-1 rounded-full transition-[height] duration-75',
															phase === 'recording' ? 'bg-destructive/80' : 'bg-primary/80'
														)}
													/>
												))}
											</span>
										</>
									)}
								</div>
							</>
						) : null}

						{(phase === 'review' || phase === 'uploading') && recordedClip ? (
							<video
								controls
								playsInline
								preload="metadata"
								src={recordedClip.previewUrl ?? undefined}
								aria-label={recordedClip.file.name}
								className="size-full object-contain"
							>
								<track
									kind="captions"
									src="data:text/vtt;charset=utf-8,WEBVTT"
									label={recordedClip.file.name}
								/>
							</video>
						) : null}
					</div>
				</div>

				<div className="space-y-3 border-t border-border/70 bg-surface-2/60 px-5 py-4">
					{isCaptureActive ? (
						<ClipDeviceControls
							showCamera
							cameras={cameras}
							microphones={microphones}
							selectedVideoDeviceId={selectedVideoDeviceId}
							selectedAudioDeviceId={selectedAudioDeviceId}
							disabled={phase !== 'ready' || switchingDevice}
							onSelectCamera={selectCamera}
							onSelectMicrophone={selectMicrophone}
						/>
					) : null}

					{uploadError ? (
						<p role="alert" className="text-xs text-destructive">
							{uploadError}
						</p>
					) : null}

					<div className="flex flex-wrap items-center justify-between gap-2">
						{phase === 'requesting' ? (
							<Button size="sm" tone="outline" type="button" onClick={discard}>
								<Trash2 className="size-3.5" aria-hidden />
								<span>{t('chat.clip.discard')}</span>
							</Button>
						) : null}

						{phase === 'ready' ? (
							<>
								<Button size="sm" tone="outline" type="button" onClick={discard}>
									<Trash2 className="size-3.5" aria-hidden />
									<span>{t('chat.clip.discard')}</span>
								</Button>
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
							</>
						) : null}

						{phase === 'recording' || phase === 'paused' ? (
							<>
								<Button size="sm" tone="outline" type="button" onClick={discard}>
									<Trash2 className="size-3.5" aria-hidden />
									<span>{t('chat.clip.discard')}</span>
								</Button>
								<div className="flex items-center gap-2">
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
								</div>
							</>
						) : null}

						{(phase === 'review' || phase === 'uploading') && recordedClip ? (
							<>
								<span className="text-xs text-muted-foreground tnum">
									{formatClipDuration(recordedClip.durationSeconds)} ·{' '}
									{formatByteSize(recordedClip.file.size)}
								</span>
								<div className="flex items-center gap-2">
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
									<Button
										size="sm"
										type="button"
										loading={phase === 'uploading'}
										onClick={() => void attach()}
									>
										<Check className="size-3.5" aria-hidden />
										<span>{t('chat.clip.attach')}</span>
									</Button>
								</div>
							</>
						) : null}

						{phase === 'error' ? (
							<>
								<Button size="sm" tone="outline" type="button" onClick={discard}>
									<Trash2 className="size-3.5" aria-hidden />
									<span>{t('chat.clip.discard')}</span>
								</Button>
								<div className="flex items-center gap-2">
									<Button size="sm" tone="outline" type="button" onClick={retry}>
										<RotateCcw className="size-3.5" aria-hidden />
										<span>{t('chat.clip.retry')}</span>
									</Button>
									<Button size="sm" type="button" onClick={() => fallbackInputRef.current?.click()}>
										<Upload className="size-3.5" aria-hidden />
										<span>{t('chat.clip.upload-video-file')}</span>
									</Button>
								</div>
							</>
						) : null}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	)
}
