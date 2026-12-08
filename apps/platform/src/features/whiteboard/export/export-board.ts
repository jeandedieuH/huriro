import {
	type BoardToPdfHtmlOptions,
	type BoardToSvgOptions,
	boardToPdfHtml,
	boardToSvg
} from '@huriro/whiteboard'
import type * as Y from 'yjs'
import type { BoardRenderer, PngExportOptions } from '../renderer/renderer'

function sanitizeFilename(name: string): string {
	const cleaned = name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9-_]+/g, '-')
		.replace(/^-+|-+$/g, '')
	return cleaned || 'whiteboard'
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
	if (typeof document === 'undefined') return
	const url = URL.createObjectURL(blob)
	const link = document.createElement('a')
	link.href = url
	link.download = filename
	document.body.appendChild(link)
	link.click()
	link.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportBoardSvgDownload(ydoc: Y.Doc, title: string, opts: BoardToSvgOptions): string {
	const svg = boardToSvg(ydoc, opts)
	const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
	triggerBlobDownload(blob, `${sanitizeFilename(title)}.svg`)
	return svg
}

export async function exportBoardPngDownload(
	renderer: BoardRenderer | null,
	title: string,
	opts: PngExportOptions
): Promise<boolean> {
	if (!renderer) return false
	const blob = await renderer.exportPng(opts)
	if (!blob) return false
	triggerBlobDownload(blob, `${sanitizeFilename(title)}.png`)
	return true
}

export function exportBoardPdfHtmlPrint(
	ydoc: Y.Doc,
	opts: BoardToPdfHtmlOptions,
	serverHtml?: string
): string {
	const html = serverHtml ?? boardToPdfHtml(ydoc, { ...opts, autoPrint: true })
	if (typeof window !== 'undefined') {
		const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
		const url = URL.createObjectURL(blob)
		const win = window.open(url, '_blank', 'noopener,noreferrer')
		if (!win) {
			triggerBlobDownload(blob, `${sanitizeFilename(opts.title)}.html`)
		} else {
			setTimeout(() => URL.revokeObjectURL(url), 10_000)
		}
	}
	return html
}
