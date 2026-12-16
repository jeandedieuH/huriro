import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { S3Client } from 'bun'

export interface BlobStorage {
	putQuarantine(key: string, data: Uint8Array): Promise<void>
	readQuarantine(key: string): Promise<Uint8Array>
	promoteToFiles(quarantineKey: string, storageKey: string, processedBytes: Uint8Array): Promise<void>
	readFile(storageKey: string): Promise<Uint8Array>
	deleteObject(key: string): Promise<void>
}

/**
 * Missing-object contract: every implementation rejects reads of absent keys
 * with an error carrying a `code` — 'ENOENT' (fs/memory, mirroring Node) or
 * 'NoSuchKey' (future S3 backend). This is the single detection point so the
 * scan pipeline can treat a definitively-absent object as terminal instead of
 * retrying it forever (unlike transient I/O errors, which must still retry).
 */
export function isMissingBlobError(err: unknown): boolean {
	const code = (err as { readonly code?: unknown } | null | undefined)?.code
	return code === 'ENOENT' || code === 'NoSuchKey'
}

/**
 * Bucket-level failure (NoSuchBucket): configuration/ops error, never a
 * missing-object condition. Bun's S3 client surfaces 404 HEAD/GET responses
 * ambiguously (exists() returns false), so callers must check this BEFORE
 * treating a 404 as a missing key.
 */
export function isBlobBucketMissingError(err: unknown): boolean {
	if (!err || typeof err !== 'object') return false
	const record = err as {
		readonly code?: unknown
		readonly name?: unknown
		readonly message?: unknown
	}
	const code = typeof record.code === 'string' ? record.code : ''
	const name = typeof record.name === 'string' ? record.name : ''
	const message = typeof record.message === 'string' ? record.message : ''
	return (
		code === 'NoSuchBucket' ||
		name === 'NoSuchBucket' ||
		/no\s*such\s*bucket/i.test(message) ||
		/specified bucket does not exist/i.test(message)
	)
}

function blobNotFoundError(kind: string, key: string): Error {
	const err = new Error(`${kind} object "${key}" not found`) as Error & { code: string }
	err.code = 'ENOENT'
	return err
}

function bucketMissingError(bucket: string, cause?: unknown): Error {
	const detail =
		cause instanceof Error && cause.message ? cause.message : 'The specified bucket does not exist'
	const err = new Error(`Blob storage bucket "${bucket}" does not exist (${detail})`) as Error & {
		code: string
		cause?: unknown
	}
	err.code = 'NoSuchBucket'
	if (cause !== undefined) err.cause = cause
	return err
}

function assertSafeKey(key: string): string {
	const cleaned = key.replace(/\\/g, '/')
	if (!cleaned || cleaned.startsWith('/') || cleaned.includes('..')) {
		throw new Error(`Unsafe blob storage key "${key}"`)
	}
	return cleaned
}

export class FilesystemBlobStorage implements BlobStorage {
	private readonly rootDir: string

	constructor(rootDir: string) {
		this.rootDir = resolve(rootDir)
	}

	private resolvePath(key: string): string {
		const safe = assertSafeKey(key)
		const full = resolve(this.rootDir, safe)
		if (!full.startsWith(this.rootDir + sep)) {
			throw new Error(`Path traversal rejected for key "${key}"`)
		}
		return full
	}

	async putQuarantine(key: string, data: Uint8Array): Promise<void> {
		const path = this.resolvePath(key)
		await mkdir(dirname(path), { recursive: true })
		await writeFile(path, data)
	}

	async readQuarantine(key: string): Promise<Uint8Array> {
		const path = this.resolvePath(key)
		return new Uint8Array(await readFile(path))
	}

	async promoteToFiles(quarantineKey: string, storageKey: string, processedBytes: Uint8Array): Promise<void> {
		const dest = this.resolvePath(storageKey)
		await mkdir(dirname(dest), { recursive: true })
		await writeFile(dest, processedBytes)
		const src = this.resolvePath(quarantineKey)
		await rm(src, { force: true }).catch(() => {})
	}

	async readFile(storageKey: string): Promise<Uint8Array> {
		const path = this.resolvePath(storageKey)
		return new Uint8Array(await readFile(path))
	}

	async deleteObject(key: string): Promise<void> {
		const path = this.resolvePath(key)
		await rm(path, { force: true })
	}
}

export class MemoryBlobStorage implements BlobStorage {
	private readonly objects = new Map<string, Uint8Array>()

	async putQuarantine(key: string, data: Uint8Array): Promise<void> {
		this.objects.set(assertSafeKey(key), new Uint8Array(data))
	}

	async readQuarantine(key: string): Promise<Uint8Array> {
		const buf = this.objects.get(assertSafeKey(key))
		if (!buf) throw blobNotFoundError('Quarantine', key)
		return new Uint8Array(buf)
	}

	async promoteToFiles(quarantineKey: string, storageKey: string, processedBytes: Uint8Array): Promise<void> {
		this.objects.set(assertSafeKey(storageKey), new Uint8Array(processedBytes))
		this.objects.delete(assertSafeKey(quarantineKey))
	}

	async readFile(storageKey: string): Promise<Uint8Array> {
		const buf = this.objects.get(assertSafeKey(storageKey))
		if (!buf) throw blobNotFoundError('File', storageKey)
		return new Uint8Array(buf)
	}

	async deleteObject(key: string): Promise<void> {
		this.objects.delete(assertSafeKey(key))
	}
}

export interface S3FileHandle {
	exists(): Promise<boolean>
	arrayBuffer(): Promise<ArrayBuffer>
	write(data: Uint8Array): Promise<number>
	delete(): Promise<void>
}

export interface S3ObjectStoreClient {
	file(key: string): S3FileHandle
	/** Optional bucket listing probe (Bun's S3Client exposes `list`). */
	list?(options?: { readonly maxKeys?: number; readonly prefix?: string }): Promise<unknown>
}

export interface S3BlobStorageOptions {
	readonly endpoint: string
	readonly bucket: string
	readonly accessKeyId: string
	readonly secretAccessKey: string
	readonly region?: string | undefined
	readonly client?: S3ObjectStoreClient | undefined
}

function isS3MissingError(err: unknown): boolean {
	if (!err || typeof err !== 'object') return false
	if (isBlobBucketMissingError(err)) return false
	const record = err as { readonly code?: unknown; readonly name?: unknown; readonly status?: unknown }
	return (
		record.code === 'NoSuchKey' ||
		record.code === 'NotFound' ||
		record.code === 'ERR_S3_MISSING_KEY' ||
		record.name === 'NoSuchKey' ||
		record.status === 404
	)
}

function s3NotFoundError(kind: string, key: string): Error {
	const err = new Error(`${kind} object "${key}" not found`) as Error & { code: string }
	err.code = 'NoSuchKey'
	return err
}

export class S3BlobStorage implements BlobStorage {
	private readonly client: S3ObjectStoreClient
	private readonly bucket: string

	constructor(opts: S3BlobStorageOptions) {
		this.bucket = opts.bucket
		this.client =
			opts.client ??
			(new S3Client({
				endpoint: opts.endpoint,
				bucket: opts.bucket,
				accessKeyId: opts.accessKeyId,
				secretAccessKey: opts.secretAccessKey,
				...(opts.region ? { region: opts.region } : {})
			}) as unknown as S3ObjectStoreClient)
	}

	/**
	 * Verify the configured bucket exists and is reachable. Throws a
	 * `NoSuchBucket`-coded error when the bucket is missing so startup/doctor
	 * fail fast instead of letting consumers dead-letter 17 hours later.
	 */
	async checkBucket(): Promise<void> {
		try {
			if (this.client.list) {
				await this.client.list({ maxKeys: 1 })
				return
			}
			try {
				await this.client.file('.huriro-bucket-probe').arrayBuffer()
			} catch (err) {
				if (isBlobBucketMissingError(err)) throw err
				// A missing key means the bucket answered and exists.
				if (isMissingBlobError(err) || isS3MissingError(err)) return
				throw err
			}
		} catch (err) {
			if (isBlobBucketMissingError(err)) {
				throw bucketMissingError(this.bucket, err)
			}
			throw err
		}
	}

	async putQuarantine(key: string, data: Uint8Array): Promise<void> {
		try {
			await this.client.file(assertSafeKey(key)).write(data)
		} catch (err) {
			if (isBlobBucketMissingError(err)) throw bucketMissingError(this.bucket, err)
			throw err
		}
	}

	async readQuarantine(key: string): Promise<Uint8Array> {
		return this.readKey('Quarantine', key)
	}

	async promoteToFiles(quarantineKey: string, storageKey: string, processedBytes: Uint8Array): Promise<void> {
		try {
			await this.client.file(assertSafeKey(storageKey)).write(processedBytes)
		} catch (err) {
			if (isBlobBucketMissingError(err)) throw bucketMissingError(this.bucket, err)
			throw err
		}
		await this.deleteObject(quarantineKey).catch(() => {})
	}

	async readFile(storageKey: string): Promise<Uint8Array> {
		return this.readKey('File', storageKey)
	}

	async deleteObject(key: string): Promise<void> {
		try {
			await this.client.file(assertSafeKey(key)).delete()
		} catch (err) {
			if (isBlobBucketMissingError(err)) throw bucketMissingError(this.bucket, err)
			if (isS3MissingError(err)) return
			throw err
		}
	}

	private async readKey(kind: string, key: string): Promise<Uint8Array> {
		const safe = assertSafeKey(key)
		const file = this.client.file(safe)
		// Call arrayBuffer() directly instead of exists() first: Bun's exists()
		// maps every 404 (including NoSuchBucket) to false, while arrayBuffer()
		// preserves the real S3 error code (NoSuchKey vs NoSuchBucket).
		try {
			return new Uint8Array(await file.arrayBuffer())
		} catch (err) {
			if (isMissingBlobError(err)) throw err
			if (isBlobBucketMissingError(err)) throw bucketMissingError(this.bucket, err)
			if (isS3MissingError(err)) throw s3NotFoundError(kind, key)
			throw err
		}
	}
}
