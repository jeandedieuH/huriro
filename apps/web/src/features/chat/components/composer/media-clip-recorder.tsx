import { AudioClipBar } from './audio-clip-bar'
import type { ClipKind } from './media-clip-utils'
import { VideoClipDialog } from './video-clip-dialog'

export interface MediaClipRecorderProps {
	readonly kind: ClipKind
	readonly onAttachClip: (file: File) => Promise<void>
	readonly onFallbackUpload: (files: FileList) => Promise<void>
	readonly onClose: () => void
}

/** Dispatches video clip capture into a dedicated studio dialog and audio capture into a sleek inline bar. */
export function MediaClipRecorder({ kind, onAttachClip, onFallbackUpload, onClose }: MediaClipRecorderProps) {
	if (kind === 'video') {
		return (
			<VideoClipDialog onAttachClip={onAttachClip} onFallbackUpload={onFallbackUpload} onClose={onClose} />
		)
	}

	return <AudioClipBar onAttachClip={onAttachClip} onFallbackUpload={onFallbackUpload} onClose={onClose} />
}
