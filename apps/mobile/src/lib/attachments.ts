import { AVATAR_ALLOWED_CONTENT_TYPES, AVATAR_MAX_BYTES } from '@huriro/contracts'
import type { HuriroMobileApiClient } from './api-client'

interface DocumentPickerAsset {
	readonly uri: string
	readonly name?: string | undefined
	readonly mimeType?: string | undefined
	readonly size?: number | undefined
}

interface DocumentPickerModule {
	readonly getDocumentAsync?: (options?: {
		readonly type?: string | readonly string[]
		readonly multiple?: boolean
		readonly copyToCacheDirectory?: boolean
	}) => Promise<{
		readonly canceled: boolean
		readonly assets?: readonly DocumentPickerAsset[] | null
	}>
}

interface FileSystemLike {
	readonly File?: new (
		uri: string
	) => {
		readonly bytes?: () => Uint8Array | Promise<Uint8Array>
	}
}

/** Read local device file bytes via expo-file-system, falling back to fetch (tests/web). */
export async function readLocalFileBytes(uri: string): Promise<Uint8Array> {
	if (/^(file|content):/i.test(uri)) {
		try {
			const modName = 'expo-file-system'
			const fs = (await import(modName)) as FileSystemLike
			if (fs.File) {
				const bytes = await Promise.resolve(new fs.File(uri).bytes?.())
				if (bytes) return bytes
			}
		} catch {
			// Fall through to fetch
		}
	}
	const res = await fetch(uri)
	return new Uint8Array(await res.arrayBuffer())
}

/**
 * Opens the native document picker and uploads the selected file via the files
 * API. Returns the uploaded file handle for attachmentFileIds staging.
 */
export async function pickAndUploadAttachment(
	api: HuriroMobileApiClient
): Promise<{ readonly fileId: string; readonly filename: string } | null> {
	const modName = 'expo-document-picker'
	const picker = (await import(modName)) as DocumentPickerModule
	if (!picker.getDocumentAsync) throw new Error('File picker is not available on this device')
	const result = await picker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true })
	if (result.canceled) return null
	const asset = result.assets?.[0]
	if (!asset) return null
	const filename = asset.name?.trim() || 'attachment'
	const contentType = asset.mimeType?.trim() || 'application/octet-stream'
	const bytes = await readLocalFileBytes(asset.uri)
	const uploaded = await api.uploadFile({
		uri: asset.uri,
		name: filename,
		contentType,
		bytes
	})
	return { fileId: uploaded.id, filename: uploaded.filename }
}

/**
 * Opens the native picker filtered to raster avatar image types, validates size,
 * and returns the local URI + raw bytes ready for `/api/v1/me/avatar`.
 */
export async function pickAvatarImage(): Promise<{
	readonly uri: string
	readonly contentType: string
	readonly bytes: Uint8Array
} | null> {
	const modName = 'expo-document-picker'
	const picker = (await import(modName)) as DocumentPickerModule
	if (!picker.getDocumentAsync) throw new Error('File picker is not available on this device')
	const result = await picker.getDocumentAsync({
		type: [...AVATAR_ALLOWED_CONTENT_TYPES],
		multiple: false,
		copyToCacheDirectory: true
	})
	if (result.canceled) return null
	const asset = result.assets?.[0]
	if (!asset) return null
	const contentType = asset.mimeType?.trim().toLowerCase() || 'image/png'
	if (!(AVATAR_ALLOWED_CONTENT_TYPES as readonly string[]).includes(contentType)) {
		throw new Error('Choose a PNG, JPEG, WebP, or GIF image.')
	}
	if (asset.size !== undefined && asset.size > AVATAR_MAX_BYTES) {
		throw new Error('Image must be 5 MB or smaller.')
	}
	const bytes = await readLocalFileBytes(asset.uri)
	if (bytes.byteLength > AVATAR_MAX_BYTES) {
		throw new Error('Image must be 5 MB or smaller.')
	}
	return { uri: asset.uri, contentType, bytes }
}
