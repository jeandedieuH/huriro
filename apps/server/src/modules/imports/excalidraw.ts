import type { ExcalidrawImportPayload } from '@huriro/contracts'
import { type ExcalidrawConvertResult, excalidrawToBoard } from '@huriro/whiteboard'

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const MAX_IMPORT_IMAGE_BYTES = 10 * 1024 * 1024

export interface DecodedExcalidrawImage {
	readonly localElementId: string
	readonly filename: string
	readonly contentType: string
	readonly bytes: Uint8Array
}

export function decodeExcalidrawDataUrl(
	dataUrl: string,
	fallbackMime = 'image/png'
): { readonly contentType: string; readonly bytes: Uint8Array } | null {
	const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim())
	if (!match || !match[1] || !match[2]) return null
	const contentType = match[1].toLowerCase().trim() || fallbackMime.toLowerCase()
	if (!ALLOWED_IMAGE_MIMES.has(contentType)) return null
	const bytes = new Uint8Array(Buffer.from(match[2].replace(/\s+/g, ''), 'base64'))
	if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMPORT_IMAGE_BYTES) return null
	return { contentType, bytes }
}

export function normalizeExcalidrawImport(
	payload: ExcalidrawImportPayload,
	opts: { readonly createdBy?: string | undefined } = {}
): ExcalidrawConvertResult & { readonly decodedImages: DecodedExcalidrawImage[] } {
	const result = excalidrawToBoard(payload, opts)
	const decodedImages: DecodedExcalidrawImage[] = []
	for (const img of result.embeddedImages) {
		const decoded = decodeExcalidrawDataUrl(img.dataUrl, img.mimeType)
		if (!decoded) {
			result.unsupported.push(`image (${img.mimeType})`)
			continue
		}
		const ext = decoded.contentType.split('/')[1] ?? 'png'
		decodedImages.push({
			localElementId: img.localElementId,
			filename: `excalidraw-${img.remoteFileId.slice(0, 12)}.${ext}`,
			contentType: decoded.contentType,
			bytes: decoded.bytes
		})
	}
	return { ...result, decodedImages }
}
