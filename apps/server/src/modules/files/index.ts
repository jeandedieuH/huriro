import type { Sql } from '@huriro/db'
import type { DeploymentMode } from '@huriro/domain'
import { Elysia } from 'elysia'
import type { Auth } from '../identity'
import { workspaceDerive } from '../tenancy'
import { parseByteRange } from './range'
import { scanBufferForMalware, sniffContentType, stripImageMetadata } from './scanner'
import { FileIdParam, InitUploadBody } from './schema'
import {
	finalizeFileUpload,
	getFileMetadata,
	getFilesByIdsForAttachment,
	ingestInboundAttachmentFile,
	initiateFileUpload,
	loadCleanFileForPublicAsset,
	loadFileForDownload,
	processFileQuarantineOutboxEvent,
	sanitizeDisplayFilename,
	storeQuarantinedFileBytes
} from './service'
import {
	type BlobStorage,
	FilesystemBlobStorage,
	isMissingBlobError,
	MemoryBlobStorage,
	S3BlobStorage
} from './storage'

export {
	type BlobStorage,
	FilesystemBlobStorage,
	getFilesByIdsForAttachment,
	ingestInboundAttachmentFile,
	isMissingBlobError,
	loadCleanFileForPublicAsset,
	MemoryBlobStorage,
	processFileQuarantineOutboxEvent,
	S3BlobStorage,
	sanitizeDisplayFilename,
	scanBufferForMalware,
	sniffContentType,
	stripImageMetadata
}

/** Safe non-active media types that may stream inline when `?inline=1` is requested (§12.6). */
function isSafeInlineMediaType(contentType: string): boolean {
	const lower = contentType.toLowerCase()
	if (lower.startsWith('audio/') || lower.startsWith('video/')) return true
	return lower.startsWith('image/') && lower !== 'image/svg+xml'
}

export function filesModule(
	sql: Sql,
	auth: Auth | null,
	storage: BlobStorage = new MemoryBlobStorage(),
	scanOpts?: { readonly clamavHost?: string | undefined; readonly clamavPort?: number | undefined },
	mode: DeploymentMode = 'selfhost'
) {
	// Download/media GET routes live in a dedicated sub-plugin that allows `?workspaceId=<uuid>`
	// because native browser <audio>, <video>, <img>, and <a download> requests cannot set custom
	// headers. Session auth, membership/RBAC, suspension, and Postgres RLS still run identically.
	const downloadRoutes = new Elysia({ name: 'huriro.files.download' })
		.derive(workspaceDerive(sql, auth, { allowQueryWorkspaceId: true }))
		.get('/files/:id/download', { params: FileIdParam }, async ({ params, request, inWorkspace }) => {
			const { file, bytes } = await inWorkspace((tx, actor) =>
				loadFileForDownload(tx, actor, params.id, storage)
			)
			const safeName = sanitizeDisplayFilename(file.filename)
			const requestInline = new URL(request.url).searchParams.get('inline') === '1'
			const disposition = requestInline && isSafeInlineMediaType(file.contentType) ? 'inline' : 'attachment'
			const baseHeaders = {
				'content-type': file.contentType,
				'content-disposition': `${disposition}; filename="${safeName}"`,
				'content-security-policy': 'sandbox',
				'x-content-type-options': 'nosniff',
				'accept-ranges': 'bytes',
				'cache-control': 'private, max-age=3600'
			}
			const range = parseByteRange(request.headers.get('range'), bytes.byteLength)
			if (range.kind === 'unsatisfiable') {
				return new Response(null, {
					status: 416,
					headers: {
						...baseHeaders,
						'content-range': `bytes */${bytes.byteLength}`
					}
				})
			}
			if (range.kind === 'partial') {
				const slice = bytes.subarray(range.start, range.end + 1)
				return new Response(slice as unknown as BodyInit, {
					status: 206,
					headers: {
						...baseHeaders,
						'content-length': String(slice.byteLength),
						'content-range': `bytes ${range.start}-${range.end}/${bytes.byteLength}`
					}
				})
			}
			return new Response(bytes as unknown as BodyInit, {
				status: 200,
				headers: {
					...baseHeaders,
					'content-length': String(bytes.byteLength)
				}
			})
		})

	return new Elysia({ name: 'huriro.files' })
		.use(downloadRoutes)
		.derive(workspaceDerive(sql, auth))
		.post('/files/uploads', { body: InitUploadBody }, async ({ body, inWorkspace, set }) => {
			const res = await inWorkspace((tx, actor) => initiateFileUpload(tx, actor, body, mode))
			set.status = 201
			return res
		})
		.put(
			'/files/uploads/:id/content',
			{ params: FileIdParam, parse: 'arrayBuffer' },
			async ({ params, body, request, inWorkspace }) => {
				const bytes =
					body instanceof ArrayBuffer
						? new Uint8Array(body)
						: body instanceof Uint8Array
							? body
							: new Uint8Array(await request.arrayBuffer())
				return inWorkspace((tx, actor) =>
					storeQuarantinedFileBytes(tx, actor, params.id, bytes, storage, mode)
				)
			}
		)
		.post('/files/:id/finalize', { params: FileIdParam }, ({ params, inWorkspace }) =>
			inWorkspace((tx, actor) => finalizeFileUpload(tx, actor, params.id, storage, scanOpts))
		)
		.get('/files/:id', { params: FileIdParam }, ({ params, inWorkspace }) =>
			inWorkspace((tx, actor) => getFileMetadata(tx, actor, params.id))
		)
}
