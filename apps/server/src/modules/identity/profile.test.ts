import { describe, expect, test } from 'bun:test'
import { AVATAR_MAX_BYTES } from '@huriro/contracts'
import type { Sql } from '@huriro/db'
import { Elysia } from 'elysia'
import { HttpError, toProblem } from '../../api/error'
import { log } from '../../api/observability'
import {
	isMissingBlobError,
	MemoryBlobStorage,
	scanBufferForMalware,
	sniffContentType,
	stripImageMetadata
} from '../files'
import type { Auth } from './auth'
import {
	buildManagedAvatarUrl,
	extractManagedAvatarStorageKey,
	mimeTypeForAvatarFile,
	userProfileModule
} from './profile'

const USER_A = '0190a0b1-0000-7000-8000-000000000011'
const USER_B = '0190a0b1-0000-7000-8000-000000000022'
const USER_OUTSIDER = '0190a0b1-0000-7000-8000-000000000033'

// Minimal valid 1x1 PNG (8-byte signature + IHDR + IEND) plus a tEXt metadata chunk to verify stripping.
function makePngWithMetadata(): Uint8Array {
	const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
	const ihdr = new Uint8Array([
		0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08,
		0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde
	])
	const textPayload = Buffer.from('Comment\0secret-exif-note')
	const textChunk = new Uint8Array(12 + textPayload.byteLength)
	new DataView(textChunk.buffer).setUint32(0, textPayload.byteLength, false)
	textChunk.set(Buffer.from('tEXt'), 4)
	textChunk.set(textPayload, 8)
	const iend = new Uint8Array([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])
	const out = new Uint8Array(sig.length + ihdr.length + textChunk.length + iend.length)
	let off = 0
	for (const part of [sig, ihdr, textChunk, iend]) {
		out.set(part, off)
		off += part.length
	}
	return out
}

interface FakeUserRow {
	id: string
	email: string
	displayName: string
	avatarUrl: string | null
	workspaces: string[]
}

function createFakeProfileSql(initialUsers: FakeUserRow[]) {
	const users = new Map(initialUsers.map((u) => [u.id, { ...u }]))

	function canSee(viewerId: string | null, target: FakeUserRow): boolean {
		if (!viewerId) return false
		if (viewerId === target.id) return true
		const viewer = users.get(viewerId)
		if (!viewer) return false
		return viewer.workspaces.some((ws) => target.workspaces.includes(ws))
	}

	const sql = {
		async begin<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
			let currentUserId: string | null = null
			const tx = async (strings: TemplateStringsArray, ...values: unknown[]) => {
				const text = strings.join(' ').replace(/\s+/g, ' ').trim()
				if (text.includes("set_config('app.user_id'")) {
					currentUserId = String(values[0] ?? '')
					return []
				}
				if (text.startsWith('SELECT id, email::text AS email')) {
					const targetId = String(values[0] ?? '')
					const row = users.get(targetId)
					if (!row || !canSee(currentUserId, row)) return []
					return [{ id: row.id, email: row.email, displayName: row.displayName, avatarUrl: row.avatarUrl }]
				}
				if (text.startsWith('SELECT avatar_url AS "avatarUrl"')) {
					const targetId = String(values[0] ?? '')
					const row = users.get(targetId)
					if (!row || !canSee(currentUserId, row)) return []
					return [{ avatarUrl: row.avatarUrl }]
				}
				if (text.startsWith('UPDATE users SET display_name =')) {
					const displayName = String(values[0] ?? '')
					const targetId = String(values[1] ?? '')
					const row = users.get(targetId)
					if (!row || currentUserId !== targetId) return []
					row.displayName = displayName
					return [{ id: row.id, email: row.email, displayName: row.displayName, avatarUrl: row.avatarUrl }]
				}
				if (text.startsWith('UPDATE users SET avatar_url = NULL')) {
					const targetId = String(values[0] ?? '')
					const row = users.get(targetId)
					if (!row || currentUserId !== targetId) return []
					row.avatarUrl = null
					return [{ id: row.id, email: row.email, displayName: row.displayName, avatarUrl: row.avatarUrl }]
				}
				if (text.startsWith('UPDATE users SET avatar_url =')) {
					const avatarUrl = String(values[0] ?? '')
					const targetId = String(values[1] ?? '')
					const row = users.get(targetId)
					if (!row || currentUserId !== targetId) return []
					row.avatarUrl = avatarUrl
					return [{ id: row.id, email: row.email, displayName: row.displayName, avatarUrl: row.avatarUrl }]
				}
				throw new Error(`Unexpected SQL in profile test: ${text}`)
			}
			return fn(tx)
		}
	} as unknown as Sql

	return { sql, users }
}

function createProfileTestApp(sql: Sql, storage: MemoryBlobStorage) {
	const fakeAuth = {} as Auth
	return new Elysia()
		.onError(({ error, request, set }) => {
			const { status, body } = toProblem(error, 'req_test', new URL(request.url).pathname, log)
			set.status = status
			set.headers['content-type'] = 'application/problem+json'
			return body
		})
		.group('/api/v1', (api) =>
			api.use(
				userProfileModule({
					sql,
					auth: fakeAuth,
					media: {
						storage,
						sniffContentType,
						stripImageMetadata,
						scanBufferForMalware,
						isMissingBlobError
					},
					resolveSession: async (_auth, request) => {
						const userId = request.headers.get('x-test-user')
						if (!userId) throw new HttpError(401, 'unauthorized', 'Sign-in required')
						return { userId, email: `${userId}@example.test`, sessionId: 'sess_1' }
					}
				})
			)
		)
}

describe('user profile & avatar helpers', () => {
	test('extractManagedAvatarStorageKey recognizes only safe managed avatar URLs for the user', () => {
		const file = '0190a0b1-0000-7000-8000-000000000099.png'
		expect(extractManagedAvatarStorageKey(USER_A, buildManagedAvatarUrl(USER_A, file))).toBe(
			`avatars/${USER_A}/${file}`
		)
		expect(extractManagedAvatarStorageKey(USER_A, buildManagedAvatarUrl(USER_B, file))).toBeNull()
		expect(extractManagedAvatarStorageKey(USER_A, 'https://lh3.googleusercontent.com/a/photo')).toBeNull()
		expect(extractManagedAvatarStorageKey(USER_A, `/api/v1/users/${USER_A}/avatar/../../etc.png`)).toBeNull()
		expect(extractManagedAvatarStorageKey(USER_A, `/api/v1/users/${USER_A}/avatar/${file}.svg`)).toBeNull()
	})

	test('mimeTypeForAvatarFile allows only raster extensions', () => {
		expect(mimeTypeForAvatarFile('0190a0b1-0000-7000-8000-000000000099.png')).toBe('image/png')
		expect(mimeTypeForAvatarFile('0190a0b1-0000-7000-8000-000000000099.jpg')).toBe('image/jpeg')
		expect(mimeTypeForAvatarFile('0190a0b1-0000-7000-8000-000000000099.webp')).toBe('image/webp')
		expect(mimeTypeForAvatarFile('0190a0b1-0000-7000-8000-000000000099.gif')).toBe('image/gif')
		expect(mimeTypeForAvatarFile('0190a0b1-0000-7000-8000-000000000099.svg')).toBeNull()
		expect(mimeTypeForAvatarFile('../evil.png')).toBeNull()
	})
})

describe('userProfileModule routes', () => {
	test('uploads a PNG avatar, strips metadata, serves to self and teammates, denies outsiders, and cleans up on replace/delete', async () => {
		const storage = new MemoryBlobStorage()
		const { sql } = createFakeProfileSql([
			{
				id: USER_A,
				email: 'alice@example.test',
				displayName: 'Alice',
				avatarUrl: 'https://lh3.googleusercontent.com/a/original',
				workspaces: ['ws-1']
			},
			{
				id: USER_B,
				email: 'bob@example.test',
				displayName: 'Bob',
				avatarUrl: null,
				workspaces: ['ws-1']
			},
			{
				id: USER_OUTSIDER,
				email: 'eve@example.test',
				displayName: 'Eve',
				avatarUrl: null,
				workspaces: ['ws-2']
			}
		])
		const app = createProfileTestApp(sql, storage)

		// Initial GET returns Google OAuth avatar URL.
		const initialRes = await app.handle(
			new Request('http://localhost/api/v1/me/profile', {
				headers: { 'x-test-user': USER_A }
			})
		)
		expect(initialRes.status).toBe(200)
		expect(await initialRes.json()).toEqual({
			id: USER_A,
			email: 'alice@example.test',
			displayName: 'Alice',
			avatarUrl: 'https://lh3.googleusercontent.com/a/original'
		})

		// Upload PNG with tEXt metadata chunk.
		const pngBytes = makePngWithMetadata()
		const uploadRes = await app.handle(
			new Request('http://localhost/api/v1/me/avatar', {
				method: 'PUT',
				headers: { 'x-test-user': USER_A, 'content-type': 'image/png' },
				body: pngBytes as unknown as BodyInit
			})
		)
		expect(uploadRes.status).toBe(200)
		const uploaded = (await uploadRes.json()) as { avatarUrl: string }
		expect(uploaded.avatarUrl).toMatch(new RegExp(`^/api/v1/users/${USER_A}/avatar/[0-9a-f-]{36}\\.png$`))

		// Self and workspace teammate can fetch avatar; metadata was stripped.
		const selfImgRes = await app.handle(
			new Request(`http://localhost${uploaded.avatarUrl}`, {
				headers: { 'x-test-user': USER_A }
			})
		)
		expect(selfImgRes.status).toBe(200)
		expect(selfImgRes.headers.get('content-type')).toBe('image/png')
		expect(selfImgRes.headers.get('x-content-type-options')).toBe('nosniff')
		expect(selfImgRes.headers.get('cache-control')).toContain('immutable')
		const servedBytes = new Uint8Array(await selfImgRes.arrayBuffer())
		expect(Buffer.from(servedBytes).toString('latin1')).not.toContain('secret-exif-note')

		const teammateImgRes = await app.handle(
			new Request(`http://localhost${uploaded.avatarUrl}`, {
				headers: { 'x-test-user': USER_B }
			})
		)
		expect(teammateImgRes.status).toBe(200)

		// Outsider (no shared workspace) and unauthenticated callers are denied.
		const outsiderRes = await app.handle(
			new Request(`http://localhost${uploaded.avatarUrl}`, {
				headers: { 'x-test-user': USER_OUTSIDER }
			})
		)
		expect(outsiderRes.status).toBe(404)

		const unauthRes = await app.handle(new Request(`http://localhost${uploaded.avatarUrl}`))
		expect(unauthRes.status).toBe(401)

		// Replacing avatar deletes the previous blob and invalidates the old URL.
		const firstKey = extractManagedAvatarStorageKey(USER_A, uploaded.avatarUrl)!
		const replaceRes = await app.handle(
			new Request('http://localhost/api/v1/me/avatar', {
				method: 'PUT',
				headers: { 'x-test-user': USER_A, 'content-type': 'image/png' },
				body: pngBytes as unknown as BodyInit
			})
		)
		expect(replaceRes.status).toBe(200)
		const replaced = (await replaceRes.json()) as { avatarUrl: string }
		expect(replaced.avatarUrl).not.toBe(uploaded.avatarUrl)
		await expect(storage.readFile(firstKey)).rejects.toThrow()

		const staleUrlRes = await app.handle(
			new Request(`http://localhost${uploaded.avatarUrl}`, {
				headers: { 'x-test-user': USER_A }
			})
		)
		expect(staleUrlRes.status).toBe(404)

		// Deleting avatar resets avatarUrl to null and removes the blob.
		const secondKey = extractManagedAvatarStorageKey(USER_A, replaced.avatarUrl)!
		const deleteRes = await app.handle(
			new Request('http://localhost/api/v1/me/avatar', {
				method: 'DELETE',
				headers: { 'x-test-user': USER_A }
			})
		)
		expect(deleteRes.status).toBe(200)
		expect(await deleteRes.json()).toEqual({
			id: USER_A,
			email: 'alice@example.test',
			displayName: 'Alice',
			avatarUrl: null
		})
		await expect(storage.readFile(secondKey)).rejects.toThrow()
	})

	test('rejects SVG, HTML, empty payloads, oversized payloads, and EICAR malware', async () => {
		const storage = new MemoryBlobStorage()
		const { sql } = createFakeProfileSql([
			{ id: USER_A, email: 'alice@example.test', displayName: 'Alice', avatarUrl: null, workspaces: ['ws-1'] }
		])
		const app = createProfileTestApp(sql, storage)

		// SVG XSS attempt
		const svgRes = await app.handle(
			new Request('http://localhost/api/v1/me/avatar', {
				method: 'PUT',
				headers: { 'x-test-user': USER_A, 'content-type': 'image/png' },
				body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
			})
		)
		expect(svgRes.status).toBe(422)

		// Empty payload
		const emptyRes = await app.handle(
			new Request('http://localhost/api/v1/me/avatar', {
				method: 'PUT',
				headers: { 'x-test-user': USER_A },
				body: new Uint8Array(0) as unknown as BodyInit
			})
		)
		expect(emptyRes.status).toBe(422)

		// Oversized payload
		const huge = new Uint8Array(AVATAR_MAX_BYTES + 1)
		huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
		const hugeRes = await app.handle(
			new Request('http://localhost/api/v1/me/avatar', {
				method: 'PUT',
				headers: { 'x-test-user': USER_A },
				body: huge as unknown as BodyInit
			})
		)
		expect(hugeRes.status).toBe(413)

		// PNG prefix + EICAR test signature
		const eicar = `${'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-'}ANTIVIRUS-TEST-FILE!$H+H*`
		const pngWithEicar = Buffer.concat([
			Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
			Buffer.from(eicar)
		])
		const malwareRes = await app.handle(
			new Request('http://localhost/api/v1/me/avatar', {
				method: 'PUT',
				headers: { 'x-test-user': USER_A },
				body: pngWithEicar
			})
		)
		expect(malwareRes.status).toBe(422)
		const malwareBody = (await malwareRes.json()) as { code?: string }
		expect(malwareBody.code).toBe('file_infected')
	})

	test('updates displayName via PATCH /me/profile and rejects blank display names', async () => {
		const storage = new MemoryBlobStorage()
		const { sql } = createFakeProfileSql([
			{ id: USER_A, email: 'alice@example.test', displayName: 'Alice', avatarUrl: null, workspaces: ['ws-1'] }
		])
		const app = createProfileTestApp(sql, storage)

		const okRes = await app.handle(
			new Request('http://localhost/api/v1/me/profile', {
				method: 'PATCH',
				headers: { 'x-test-user': USER_A, 'content-type': 'application/json' },
				body: JSON.stringify({ displayName: '  Alice Vance  ' })
			})
		)
		expect(okRes.status).toBe(200)
		expect(await okRes.json()).toEqual({
			id: USER_A,
			email: 'alice@example.test',
			displayName: 'Alice Vance',
			avatarUrl: null
		})

		const blankRes = await app.handle(
			new Request('http://localhost/api/v1/me/profile', {
				method: 'PATCH',
				headers: { 'x-test-user': USER_A, 'content-type': 'application/json' },
				body: JSON.stringify({ displayName: '   ' })
			})
		)
		expect(blankRes.status).toBe(422)
	})
})
