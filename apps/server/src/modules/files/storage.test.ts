import { describe, expect, it } from 'bun:test'
import { isMissingBlobError, S3BlobStorage, type S3FileHandle, type S3ObjectStoreClient } from './storage'

function createMockS3Client(): S3ObjectStoreClient {
	const store = new Map<string, Uint8Array>()
	return {
		file(key: string): S3FileHandle {
			return {
				async exists() {
					return store.has(key)
				},
				async arrayBuffer() {
					const bytes = store.get(key)
					if (!bytes) {
						const err = new Error('NoSuchKey') as Error & { code: string }
						err.code = 'NoSuchKey'
						throw err
					}
					return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
				},
				async write(data: Uint8Array) {
					store.set(key, new Uint8Array(data))
					return data.byteLength
				},
				async delete() {
					store.delete(key)
				}
			}
		}
	}
}

describe('S3BlobStorage', () => {
	it('puts quarantine, promotes to files, reads, and deletes objects', async () => {
		const storage = new S3BlobStorage({
			endpoint: 'https://s3.example.com',
			bucket: 'huriro',
			accessKeyId: 'key',
			secretAccessKey: 'secret',
			region: 'auto',
			client: createMockS3Client()
		})

		const payload = new TextEncoder().encode('hello huriro')
		await storage.putQuarantine('quarantine/w1/f1', payload)
		expect(await storage.readQuarantine('quarantine/w1/f1')).toEqual(payload)

		await storage.promoteToFiles('quarantine/w1/f1', 'files/w1/f1', payload)
		expect(await storage.readFile('files/w1/f1')).toEqual(payload)
		await expect(storage.readQuarantine('quarantine/w1/f1')).rejects.toThrow()

		await storage.deleteObject('files/w1/f1')
		try {
			await storage.readFile('files/w1/f1')
			throw new Error('expected missing file error')
		} catch (err) {
			expect(isMissingBlobError(err)).toBe(true)
		}
	})

	it('rejects path traversal keys', async () => {
		const storage = new S3BlobStorage({
			endpoint: 'https://s3.example.com',
			bucket: 'huriro',
			accessKeyId: 'key',
			secretAccessKey: 'secret',
			client: createMockS3Client()
		})

		await expect(storage.putQuarantine('../escape', new Uint8Array([1]))).rejects.toThrow(
			'Unsafe blob storage key'
		)
		await expect(storage.readFile('/abs/path')).rejects.toThrow('Unsafe blob storage key')
	})
})
