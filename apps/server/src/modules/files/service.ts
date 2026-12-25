import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import type { FileDto, InitUploadBody, InitUploadResponse } from '@huriro/contracts'
import { type Queryable, uuid7 } from '@huriro/db'
import { type ActorContext, checkStorageAndFileLimit, type DeploymentMode } from '@huriro/domain'
import { assertEntitlement, getWorkspaceEntitlements } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import { fileScansTotal } from '../../api/observability'
import { FILES_EVENTS } from './events'
import { authorizeFileAction } from './policy'
import {
	getFileRowById,
	insertPendingFileRow,
	listFileRowsByIds,
	type RawFileRow,
	updateFileScanResult,
	updateFileUploadChecksum
} from './repo'
import { scanBufferForMalware, sniffContentType, stripImageMetadata } from './scanner'
import { type BlobStorage, isMissingBlobError } from './storage'

export const MAX_FILE_UPLOAD_BYTES = 26_214_400 // 25 MiB

function toPublicFileDto(row: RawFileRow): FileDto {
	return {
		id: row.id,
		workspaceId: row.workspaceId,
		uploadedBy: row.uploadedBy,
		filename: row.filename,
		contentType: row.contentType,
		declaredContentType: row.declaredContentType,
		byteSize: row.byteSize,
		checksum: row.checksum,
		scanStatus: row.scanStatus,
		scanDetail: row.scanDetail,
		reencoded: row.reencoded,
		createdAt: row.createdAt,
		scannedAt: row.scannedAt,
		promotedAt: row.promotedAt
	}
}

export function sanitizeDisplayFilename(raw: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: strip ASCII control characters
	const base = basename(raw).replace(/[\u0000-\u001F\u007F"\\;/<>]/g, '_')
	const trimmed = base.trim().slice(0, 200)
	return trimmed.length > 0 ? trimmed : 'attachment.bin'
}

function sha256Hex(bytes: Uint8Array): string {
	return createHash('sha256').update(bytes).digest('hex')
}

async function computeWorkspaceFileBytes(
	tx: Queryable,
	workspaceId: string,
	excludeFileId?: string
): Promise<number> {
	const [row] = excludeFileId
		? await tx<{ total: string | number }[]>`
			SELECT COALESCE(sum(byte_size), 0)::double precision AS total
			FROM files
			WHERE workspace_id = ${workspaceId} AND id <> ${excludeFileId}
		`
		: await tx<{ total: string | number }[]>`
			SELECT COALESCE(sum(byte_size), 0)::double precision AS total
			FROM files
			WHERE workspace_id = ${workspaceId}
		`
	return Number(row?.total ?? 0)
}

export async function initiateFileUpload(
	tx: Queryable,
	actor: ActorContext,
	body: InitUploadBody,
	mode: DeploymentMode = 'selfhost'
): Promise<InitUploadResponse> {
	authorizeFileAction(actor, 'file.write')
	if (body.byteSize > MAX_FILE_UPLOAD_BYTES) {
		throw new HttpError(413, 'file_too_large', 'Attachment exceeds 25 MB upload limit')
	}
	let maxBytes = MAX_FILE_UPLOAD_BYTES
	if (mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		const currentBytes = await computeWorkspaceFileBytes(tx, actor.workspaceId)
		assertEntitlement(checkStorageAndFileLimit(ent, currentBytes, body.byteSize))
		maxBytes = ent.maxFileBytes
	}

	const id = uuid7()
	const quarantineKey = `quarantine/${actor.workspaceId}/${id}`
	const storageKey = `files/${actor.workspaceId}/${id}`
	const row = await insertPendingFileRow(tx, {
		id,
		workspaceId: actor.workspaceId,
		uploadedBy: actor.userId,
		storageKey,
		quarantineKey,
		filename: sanitizeDisplayFilename(body.filename),
		declaredContentType: body.contentType,
		byteSize: body.byteSize,
		checksum: 'pending'
	})

	return {
		file: toPublicFileDto(row),
		uploadUrl: `/api/v1/files/uploads/${id}/content`,
		maxBytes
	}
}

export async function storeQuarantinedFileBytes(
	tx: Queryable,
	actor: ActorContext,
	fileId: string,
	rawBytes: Uint8Array,
	storage: BlobStorage,
	mode: DeploymentMode = 'selfhost'
): Promise<FileDto> {
	authorizeFileAction(actor, 'file.write')
	if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_FILE_UPLOAD_BYTES) {
		throw new HttpError(413, 'file_too_large', 'Upload payload must be between 1 byte and 25 MB')
	}

	const existing = await getFileRowById(tx, actor.workspaceId, fileId)
	if (!existing) throw new HttpError(404, 'not_found', 'File upload session not found')
	if (
		existing.uploadedBy &&
		existing.uploadedBy !== actor.principalId &&
		actor.roleKey !== 'admin' &&
		actor.roleKey !== 'owner'
	) {
		throw new HttpError(403, 'forbidden', 'Cannot overwrite another user upload session')
	}
	if (!existing.quarantineKey) {
		throw new HttpError(409, 'conflict', 'Upload session missing quarantine key')
	}
	if (mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		const currentBytes = await computeWorkspaceFileBytes(tx, actor.workspaceId, existing.id)
		assertEntitlement(checkStorageAndFileLimit(ent, currentBytes, rawBytes.byteLength))
	}

	await storage.putQuarantine(existing.quarantineKey, rawBytes)
	const updated = await updateFileUploadChecksum(tx, {
		workspaceId: actor.workspaceId,
		fileId: existing.id,
		byteSize: rawBytes.byteLength,
		checksum: sha256Hex(rawBytes)
	})
	if (!updated) throw new HttpError(404, 'not_found', 'File upload session not found')

	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${actor.workspaceId},
			'file',
			${updated.id},
			${FILES_EVENTS.Uploaded},
			${tx.json({ fileId: updated.id, actorId: actor.principalId } as never)}
		)
	`

	return toPublicFileDto(updated)
}

/**
 * System-side ingest for mail attachments (§14.6): mail delivers bytes that
 * must travel the same quarantine → scan → promote pipeline as interactive
 * uploads. No actor authorization — the caller is the trusted mail worker,
 * `uploadedBy` is only attribution (message sender or draft author).
 */
export async function ingestInboundAttachmentFile(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly uploadedBy: string | null
		readonly filename: string
		readonly declaredContentType: string
		readonly bytes: Uint8Array
		readonly mode?: DeploymentMode | undefined
	},
	storage: BlobStorage
): Promise<FileDto> {
	if (args.bytes.byteLength === 0 || args.bytes.byteLength > MAX_FILE_UPLOAD_BYTES) {
		throw new HttpError(413, 'file_too_large', 'Mail attachment exceeds 25 MB limit')
	}
	if (args.mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, args.workspaceId, 'cloud')
		const currentBytes = await computeWorkspaceFileBytes(tx, args.workspaceId)
		assertEntitlement(checkStorageAndFileLimit(ent, currentBytes, args.bytes.byteLength))
	}
	const id = uuid7()
	const quarantineKey = `quarantine/${args.workspaceId}/${id}`
	const storageKey = `files/${args.workspaceId}/${id}`
	await insertPendingFileRow(tx, {
		id,
		workspaceId: args.workspaceId,
		uploadedBy: args.uploadedBy,
		storageKey,
		quarantineKey,
		filename: sanitizeDisplayFilename(args.filename),
		declaredContentType: args.declaredContentType,
		byteSize: args.bytes.byteLength,
		checksum: 'pending'
	})
	await storage.putQuarantine(quarantineKey, args.bytes)
	const updated = await updateFileUploadChecksum(tx, {
		workspaceId: args.workspaceId,
		fileId: id,
		byteSize: args.bytes.byteLength,
		checksum: sha256Hex(args.bytes)
	})
	if (!updated) throw new HttpError(500, 'internal', 'Mail attachment ingest failed')
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${args.workspaceId},
			'file',
			${updated.id},
			${FILES_EVENTS.Uploaded},
			${tx.json({ fileId: updated.id, actorId: args.uploadedBy, origin: 'mail' } as never)}
		)
	`
	return toPublicFileDto(updated)
}

export async function scanAndPromoteQuarantinedFile(
	tx: Queryable,
	workspaceId: string,
	fileId: string,
	storage: BlobStorage,
	scanOpts?: { readonly clamavHost?: string | undefined; readonly clamavPort?: number | undefined }
): Promise<FileDto> {
	const existing = await getFileRowById(tx, workspaceId, fileId)
	if (!existing) throw new HttpError(404, 'not_found', 'File not found')
	if (existing.scanStatus !== 'pending') {
		return toPublicFileDto(existing)
	}
	if (!existing.quarantineKey) {
		throw new HttpError(409, 'conflict', 'Quarantine object missing')
	}

	let rawBytes: Uint8Array
	try {
		rawBytes = await storage.readQuarantine(existing.quarantineKey)
	} catch (err) {
		if (!isMissingBlobError(err)) throw err
		// Terminal failure, not a retryable one: the quarantine bytes are
		// definitively gone (blob volume lost or wiped, restore without the
		// volume, bytes written by another instance). Retrying can never
		// succeed, so the file fails closed — scan_status='failed' blocks
		// downloads exactly like a scan failure — and the caller's outbox
		// event is allowed to publish instead of poisoning the drain loop.
		fileScansTotal.labels('failed').inc()
		const missing = await updateFileScanResult(tx, {
			workspaceId,
			fileId: existing.id,
			contentType: existing.contentType,
			byteSize: existing.byteSize,
			checksum: existing.checksum,
			scanStatus: 'failed',
			scanDetail: 'quarantine_object_missing',
			reencoded: false,
			promoted: false
		})
		await tx`
			INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
			VALUES (
				${workspaceId},
				'system',
				${existing.uploadedBy},
				'file.quarantine.missing',
				'file',
				${existing.id},
				${tx.json({ detail: 'quarantine_object_missing' } as never)}
			)
		`
		return toPublicFileDto(missing ?? existing)
	}
	const sniffedType = sniffContentType(rawBytes, existing.filename, existing.declaredContentType ?? undefined)
	const scan = await scanBufferForMalware(rawBytes, scanOpts)

	fileScansTotal.labels(scan.status).inc()

	if (scan.status === 'infected' || scan.status === 'failed') {
		if (scan.status === 'infected') {
			await storage.deleteObject(existing.quarantineKey).catch(() => {})
		}
		const blocked = await updateFileScanResult(tx, {
			workspaceId,
			fileId: existing.id,
			contentType: sniffedType,
			byteSize: rawBytes.byteLength,
			checksum: sha256Hex(rawBytes),
			scanStatus: scan.status,
			scanDetail: scan.detail,
			reencoded: false,
			promoted: false
		})
		await tx`
			INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
			VALUES (
				${workspaceId},
				'system',
				${existing.uploadedBy},
				'file.quarantine.rejected',
				'file',
				${existing.id},
				${tx.json({ status: scan.status, detail: scan.detail, sniffedType } as never)}
			)
		`
		return toPublicFileDto(blocked ?? existing)
	}

	const stripped = stripImageMetadata(rawBytes, sniffedType)
	await storage.promoteToFiles(existing.quarantineKey, existing.storageKey, stripped.bytes)
	const promoted = await updateFileScanResult(tx, {
		workspaceId,
		fileId: existing.id,
		contentType: sniffedType,
		byteSize: stripped.bytes.byteLength,
		checksum: sha256Hex(stripped.bytes),
		scanStatus: scan.status,
		scanDetail: scan.detail,
		reencoded: stripped.reencoded,
		promoted: true
	})

	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${workspaceId},
			'file',
			${existing.id},
			${FILES_EVENTS.Promoted},
			${tx.json({ fileId: existing.id, scanStatus: scan.status, contentType: sniffedType } as never)}
		)
	`

	return toPublicFileDto(promoted ?? existing)
}

export async function finalizeFileUpload(
	tx: Queryable,
	actor: ActorContext,
	fileId: string,
	storage: BlobStorage,
	scanOpts?: { readonly clamavHost?: string | undefined; readonly clamavPort?: number | undefined }
): Promise<FileDto> {
	authorizeFileAction(actor, 'file.write')
	return scanAndPromoteQuarantinedFile(tx, actor.workspaceId, fileId, storage, scanOpts)
}

export async function getFileMetadata(tx: Queryable, actor: ActorContext, fileId: string): Promise<FileDto> {
	authorizeFileAction(actor, 'file.read')
	const row = await getFileRowById(tx, actor.workspaceId, fileId)
	if (!row) throw new HttpError(404, 'not_found', 'File not found')
	return toPublicFileDto(row)
}

export async function loadFileForDownload(
	tx: Queryable,
	actor: ActorContext,
	fileId: string,
	storage: BlobStorage
): Promise<{ readonly file: FileDto; readonly bytes: Uint8Array }> {
	authorizeFileAction(actor, 'file.read')
	const row = await getFileRowById(tx, actor.workspaceId, fileId)
	if (!row) throw new HttpError(404, 'not_found', 'File not found')

	if (row.scanStatus === 'pending') {
		throw new HttpError(409, 'file_pending_scan', 'Attachment is still scanning in quarantine')
	}
	if (row.scanStatus === 'infected' || row.scanStatus === 'failed') {
		throw new HttpError(403, 'file_infected', 'Attachment blocked by malware quarantine')
	}

	const bytes = await storage.readFile(row.storageKey)
	return { file: toPublicFileDto(row), bytes }
}

/**
 * Narrow cross-module seam for serving clean files referenced by active public
 * docs or authenticated rich exports. Callers are responsible for verifying
 * access (e.g. active public share reference or authenticated doc.read).
 */
export async function loadCleanFileForPublicAsset(
	tx: Queryable,
	workspaceId: string,
	fileId: string,
	storage: BlobStorage
): Promise<{ readonly file: FileDto; readonly bytes: Uint8Array }> {
	const row = await getFileRowById(tx, workspaceId, fileId)
	if (!row) throw new HttpError(404, 'not_found', 'File not found')
	if (row.scanStatus === 'pending') {
		throw new HttpError(409, 'file_pending_scan', 'Attachment is still scanning in quarantine')
	}
	if (row.scanStatus !== 'clean') {
		throw new HttpError(403, 'file_infected', 'Attachment is not available for download')
	}
	const bytes = await storage.readFile(row.storageKey)
	return { file: toPublicFileDto(row), bytes }
}

export async function getFilesByIdsForAttachment(
	tx: Queryable,
	workspaceId: string,
	fileIds: readonly string[]
): Promise<FileDto[]> {
	return listFileRowsByIds(tx, workspaceId, fileIds)
}

export async function processFileQuarantineOutboxEvent(
	tx: Queryable,
	event: {
		readonly id: string
		readonly workspaceId: string | null
		readonly eventType: string
		readonly payload: Record<string, unknown>
	},
	storage: BlobStorage,
	scanOpts?: { readonly clamavHost?: string | undefined; readonly clamavPort?: number | undefined }
): Promise<boolean> {
	if (!event.workspaceId || event.eventType !== FILES_EVENTS.Uploaded) return false
	const claimed = await tx<{ eventId: string }[]>`
		INSERT INTO processed_events (consumer, event_id)
		VALUES ('files-quarantine', ${event.id})
		ON CONFLICT (consumer, event_id) DO NOTHING
		RETURNING event_id AS "eventId"
	`
	if (claimed.length === 0) return false
	const fileId = typeof event.payload['fileId'] === 'string' ? event.payload['fileId'] : null
	if (!fileId) return false
	try {
		await scanAndPromoteQuarantinedFile(tx, event.workspaceId, fileId, storage, scanOpts)
	} catch (err) {
		// Terminal, not retryable: the file row was deleted after the upload
		// event committed (the row and the event are written in one tx, so the
		// row always exists when the event first becomes visible — its absence
		// can only be a later hard delete). Nothing can ever scan it.
		if (err instanceof HttpError && err.status === 404) return true
		throw err
	}
	return true
}
