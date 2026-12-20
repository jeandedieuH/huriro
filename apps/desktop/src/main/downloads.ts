/**
 * Safe session download handler with opaque ID click-to-reveal
 * (desktop-app-plan.md §3.8). Renderers never pass filesystem paths to main.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { DesktopDownloadState, DesktopDownloadStatus } from '@huriro/contracts/desktop'
import { type Session, shell } from 'electron'
import { resolveUniqueDownloadPath, sanitizeDownloadFilename } from './downloads-policy'

const MAX_TRACKED_DOWNLOADS = 50
const PROGRESS_THROTTLE_MS = 250

export interface DownloadManager {
	attachToSession(ses: Session): void
	reveal(downloadId: string): boolean
}

function mapDoneState(state: 'completed' | 'cancelled' | 'interrupted'): DesktopDownloadStatus {
	return state
}

export function createDownloadManager(deps: {
	readonly getDownloadDir: () => string
	readonly onDownloadState: (state: DesktopDownloadState) => void
	readonly onActiveDownloadChange?: (webContentsId: number, hasActiveDownload: boolean) => void
}): DownloadManager {
	const paths = new Map<string, string>()
	const activeByWebContents = new Map<number, number>()

	function bumpActive(webContentsId: number, delta: number): void {
		const prev = activeByWebContents.get(webContentsId) ?? 0
		const next = Math.max(0, prev + delta)
		if (next === 0) {
			activeByWebContents.delete(webContentsId)
		} else {
			activeByWebContents.set(webContentsId, next)
		}
		if (prev > 0 !== next > 0) {
			deps.onActiveDownloadChange?.(webContentsId, next > 0)
		}
	}

	function remember(id: string, filePath: string): void {
		if (paths.size >= MAX_TRACKED_DOWNLOADS) {
			const oldestKey = paths.keys().next().value
			if (oldestKey !== undefined) paths.delete(oldestKey)
		}
		paths.set(id, filePath)
	}

	return {
		attachToSession(ses) {
			ses.on('will-download', (_event, item, webContents) => {
				const id = randomUUID()
				const wcId = webContents && !webContents.isDestroyed() ? webContents.id : -1
				const filename = sanitizeDownloadFilename(item.getFilename())
				const savePath = resolveUniqueDownloadPath(deps.getDownloadDir(), filename, (candidate) =>
					existsSync(candidate)
				)
				item.setSavePath(savePath)
				remember(id, savePath)
				if (wcId >= 0) bumpActive(wcId, 1)

				let lastProgressSent = 0
				item.on('updated', (_updateEvent, state) => {
					const now = Date.now()
					if (now - lastProgressSent < PROGRESS_THROTTLE_MS) return
					lastProgressSent = now
					deps.onDownloadState({
						id,
						filename,
						state: state === 'interrupted' ? 'interrupted' : 'progressing',
						receivedBytes: item.getReceivedBytes(),
						totalBytes: item.getTotalBytes()
					})
				})

				item.once('done', (_doneEvent, state) => {
					if (wcId >= 0) bumpActive(wcId, -1)
					deps.onDownloadState({
						id,
						filename,
						state: mapDoneState(state),
						receivedBytes: item.getReceivedBytes(),
						totalBytes: item.getTotalBytes()
					})
				})
			})
		},
		reveal(downloadId) {
			const filePath = paths.get(downloadId)
			if (!filePath || !existsSync(filePath)) return false
			shell.showItemInFolder(filePath)
			return true
		}
	}
}
