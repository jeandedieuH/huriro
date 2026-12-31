/**
 * Instance-level user profile & avatar management (§8.3, §12.4).
 *
 * Users exist at the instance level across all workspaces. Profile reads and
 * writes run with `app.user_id` set so PostgreSQL's `users_visibility` RLS
 * policy enforces:
 *   - callers may only read/update their own `/me/*` profile
 *   - callers may only fetch `/users/:userId/avatar/:avatarFile` for themselves
 *     or teammates who share at least one workspace
 *
 * Uploaded avatars are validated strictly by magic bytes (PNG/JPEG/WebP/GIF —
 * SVG/HTML rejected), scanned for malware, stripped of EXIF/PNG metadata, and
 * stored under `avatars/<userId>/<uuidv7>.<ext>` with immutable cache headers.
 */

import {
	AVATAR_MAX_BYTES,
	UpdateMyProfileBody,
	type UserProfileDto,
	UserProfileDto as UserProfileSchema
} from '@huriro/contracts'
import { isUuid, type Sql, uuid7 } from '@huriro/db'
import { Elysia } from 'elysia'
import { Type } from 'typebox'
import { HttpError } from '../../api/error'
import { log } from '../../api/observability'
import type { Auth } from './auth'

/** Structural subset of `BlobStorage` so `identity` never imports `modules/files` (no-circular). */
export interface AvatarBlobStorage {
	putQuarantine(key: string, data: Uint8Array): Promise<void>
	promoteToFiles(quarantineKey: string, storageKey: string, processedBytes: Uint8Array): Promise<void>
	readFile(storageKey: string): Promise<Uint8Array>
	deleteObject(key: string): Promise<void>
}

export interface AvatarScanOutcome {
	readonly status: 'clean' | 'infected' | 'failed' | 'unscanned'
	readonly detail: string
}

export interface AvatarMediaDeps {
	readonly storage: AvatarBlobStorage
	readonly sniffContentType: (bytes: Uint8Array, filename?: string, declaredContentType?: string) => string
	readonly stripImageMetadata: (
		bytes: Uint8Array,
		contentType: string
	) => { readonly bytes: Uint8Array; readonly reencoded: boolean }
	readonly scanBufferForMalware: (
		bytes: Uint8Array,
		opts?: { readonly clamavHost?: string | undefined; readonly clamavPort?: number | undefined }
	) => Promise<AvatarScanOutcome>
	readonly isMissingBlobError: (err: unknown) => boolean
	readonly scanOpts?: { readonly clamavHost?: string | undefined; readonly clamavPort?: number | undefined }
}

export interface UserProfileModuleOpts {
	readonly sql: Sql
	readonly auth: Auth | null
	readonly media: AvatarMediaDeps
	readonly resolveSession: (
		auth: Auth,
		request: Request,
		sql?: Sql
	) => Promise<{ readonly userId: string; readonly email: string; readonly sessionId: string }>
}

const AVATAR_EXT_TO_MIME: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif'
}

const MIME_TO_AVATAR_EXT: Record<string, 'png' | 'jpg' | 'webp' | 'gif'> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp',
	'image/gif': 'gif'
}

// Strictly UUID + allowed raster extension — prevents path traversal or arbitrary blob reads.
const SAFE_AVATAR_FILE_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif)$/i

const AvatarParams = Type.Object({
	userId: Type.String(),
	avatarFile: Type.String()
})

/** Build the canonical server-relative URL for an uploaded avatar blob. */
export function buildManagedAvatarUrl(userId: string, avatarFile: string): string {
	return `/api/v1/users/${userId}/avatar/${avatarFile}`
}

/**
 * Extract the managed blob storage key when `avatarUrl` points to a Huriro-hosted
 * avatar for `userId`. Returns `null` for external OAuth URLs (Google/GitHub) or nulls.
 */
export function extractManagedAvatarStorageKey(userId: string, avatarUrl: string | null): string | null {
	if (!avatarUrl || !isUuid(userId)) return null
	const prefix = `/api/v1/users/${userId}/avatar/`
	if (!avatarUrl.startsWith(prefix)) return null
	const avatarFile = avatarUrl.slice(prefix.length)
	if (!SAFE_AVATAR_FILE_RE.test(avatarFile)) return null
	return `avatars/${userId}/${avatarFile}`
}

/** Extract safe raster MIME type from an avatar filename, or null when invalid. */
export function mimeTypeForAvatarFile(avatarFile: string): string | null {
	const match = SAFE_AVATAR_FILE_RE.exec(avatarFile)
	if (!match?.[1]) return null
	return AVATAR_EXT_TO_MIME[match[1].toLowerCase()] ?? null
}

function toUint8Array(body: unknown, request: Request): Promise<Uint8Array> {
	if (body instanceof Uint8Array) return Promise.resolve(body)
	if (body instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(body))
	return request.arrayBuffer().then((buf) => new Uint8Array(buf))
}

export function userProfileModule(opts: UserProfileModuleOpts) {
	const { sql, auth, media, resolveSession } = opts

	async function requireAuthedUser(request: Request) {
		if (!auth) throw new HttpError(501, 'not_implemented', 'Auth not configured')
		return resolveSession(auth, request, sql)
	}

	return new Elysia({ name: 'huriro.identity.profile' })
		.get('/me/profile', { response: UserProfileSchema }, async ({ request }): Promise<UserProfileDto> => {
			const session = await requireAuthedUser(request)
			const row = await sql.begin(async (tx) => {
				await tx`SELECT set_config('app.user_id', ${session.userId}, true)`
				const [user] = await tx<UserProfileDto[]>`
					SELECT
						id,
						email::text AS email,
						display_name AS "displayName",
						avatar_url AS "avatarUrl"
					FROM users
					WHERE id = ${session.userId} AND deleted_at IS NULL
					LIMIT 1
				`
				return user ?? null
			})
			if (!row) throw new HttpError(404, 'not_found', 'User profile not found')
			return row
		})
		.patch(
			'/me/profile',
			{ body: UpdateMyProfileBody, response: UserProfileSchema },
			async ({ body, request }): Promise<UserProfileDto> => {
				const session = await requireAuthedUser(request)
				const nextDisplayName = body.displayName !== undefined ? body.displayName.trim() : undefined
				if (nextDisplayName !== undefined && nextDisplayName.length === 0) {
					throw new HttpError(422, 'validation_failed', 'Display name cannot be blank')
				}
				const row = await sql.begin(async (tx) => {
					await tx`SELECT set_config('app.user_id', ${session.userId}, true)`
					if (nextDisplayName !== undefined) {
						const [updated] = await tx<UserProfileDto[]>`
							UPDATE users
							SET display_name = ${nextDisplayName}, updated_at = now()
							WHERE id = ${session.userId} AND deleted_at IS NULL
							RETURNING
								id,
								email::text AS email,
								display_name AS "displayName",
								avatar_url AS "avatarUrl"
						`
						return updated ?? null
					}
					const [existing] = await tx<UserProfileDto[]>`
						SELECT
							id,
							email::text AS email,
							display_name AS "displayName",
							avatar_url AS "avatarUrl"
						FROM users
						WHERE id = ${session.userId} AND deleted_at IS NULL
						LIMIT 1
					`
					return existing ?? null
				})
				if (!row) throw new HttpError(404, 'not_found', 'User profile not found')
				return row
			}
		)
		.put(
			'/me/avatar',
			{ parse: 'arrayBuffer', response: UserProfileSchema },
			async ({ body, request }): Promise<UserProfileDto> => {
				const session = await requireAuthedUser(request)
				const rawBytes = await toUint8Array(body, request)
				if (rawBytes.byteLength === 0) {
					throw new HttpError(422, 'validation_failed', 'Avatar image cannot be empty')
				}
				if (rawBytes.byteLength > AVATAR_MAX_BYTES) {
					throw new HttpError(
						413,
						'file_too_large',
						`Avatar image exceeds the ${Math.round(AVATAR_MAX_BYTES / (1024 * 1024))} MB limit`
					)
				}

				const sniffedType = media.sniffContentType(rawBytes)
				const ext = MIME_TO_AVATAR_EXT[sniffedType]
				if (!ext) {
					throw new HttpError(
						422,
						'validation_failed',
						'Unsupported avatar format. Upload a PNG, JPEG, WebP, or GIF image.'
					)
				}

				const scan = await media.scanBufferForMalware(rawBytes, media.scanOpts)
				if (scan.status === 'infected') {
					throw new HttpError(422, 'file_infected', 'Uploaded image failed malware scan')
				}
				if (scan.status === 'failed') {
					log.warn({ userId: session.userId, detail: scan.detail }, 'avatar malware scan failed')
					throw new HttpError(503, 'internal', 'Unable to scan uploaded image right now')
				}

				const { bytes: cleanBytes } = media.stripImageMetadata(rawBytes, sniffedType)
				const avatarFile = `${uuid7()}.${ext}`
				const quarantineKey = `quarantine/avatars/${session.userId}/${avatarFile}`
				const storageKey = `avatars/${session.userId}/${avatarFile}`
				const nextAvatarUrl = buildManagedAvatarUrl(session.userId, avatarFile)

				await media.storage.putQuarantine(quarantineKey, cleanBytes)
				await media.storage.promoteToFiles(quarantineKey, storageKey, cleanBytes)

				let previousAvatarUrl: string | null = null
				let updated: UserProfileDto | null = null
				try {
					const result = await sql.begin(async (tx) => {
						await tx`SELECT set_config('app.user_id', ${session.userId}, true)`
						const [before] = await tx<{ avatarUrl: string | null }[]>`
							SELECT avatar_url AS "avatarUrl"
							FROM users
							WHERE id = ${session.userId} AND deleted_at IS NULL
							LIMIT 1
						`
						if (!before) return null
						const [after] = await tx<UserProfileDto[]>`
							UPDATE users
							SET avatar_url = ${nextAvatarUrl}, updated_at = now()
							WHERE id = ${session.userId} AND deleted_at IS NULL
							RETURNING
								id,
								email::text AS email,
								display_name AS "displayName",
								avatar_url AS "avatarUrl"
						`
						return after ? { previousAvatarUrl: before.avatarUrl, updated: after } : null
					})
					if (!result) {
						await media.storage.deleteObject(storageKey).catch(() => {})
						throw new HttpError(404, 'not_found', 'User profile not found')
					}
					previousAvatarUrl = result.previousAvatarUrl
					updated = result.updated
				} catch (err) {
					await media.storage.deleteObject(storageKey).catch(() => {})
					throw err
				}

				// Best-effort cleanup of the previous managed avatar blob once DB points at the new one.
				const previousKey = extractManagedAvatarStorageKey(session.userId, previousAvatarUrl)
				if (previousKey && previousKey !== storageKey) {
					await media.storage.deleteObject(previousKey).catch(() => {})
				}

				return updated
			}
		)
		.delete('/me/avatar', { response: UserProfileSchema }, async ({ request }): Promise<UserProfileDto> => {
			const session = await requireAuthedUser(request)
			const result = await sql.begin(async (tx) => {
				await tx`SELECT set_config('app.user_id', ${session.userId}, true)`
				const [before] = await tx<{ avatarUrl: string | null }[]>`
					SELECT avatar_url AS "avatarUrl"
					FROM users
					WHERE id = ${session.userId} AND deleted_at IS NULL
					LIMIT 1
				`
				if (!before) return null
				const [after] = await tx<UserProfileDto[]>`
					UPDATE users
					SET avatar_url = NULL, updated_at = now()
					WHERE id = ${session.userId} AND deleted_at IS NULL
					RETURNING
						id,
						email::text AS email,
						display_name AS "displayName",
						avatar_url AS "avatarUrl"
				`
				return after ? { previousAvatarUrl: before.avatarUrl, updated: after } : null
			})
			if (!result) throw new HttpError(404, 'not_found', 'User profile not found')

			const previousKey = extractManagedAvatarStorageKey(session.userId, result.previousAvatarUrl)
			if (previousKey) {
				await media.storage.deleteObject(previousKey).catch(() => {})
			}
			return result.updated
		})
		.get('/users/:userId/avatar/:avatarFile', { params: AvatarParams }, async ({ params, request }) => {
			const session = await requireAuthedUser(request)
			if (!isUuid(params.userId)) {
				throw new HttpError(404, 'not_found', 'Avatar not found')
			}
			const contentType = mimeTypeForAvatarFile(params.avatarFile)
			if (!contentType) {
				throw new HttpError(404, 'not_found', 'Avatar not found')
			}

			const expectedUrl = buildManagedAvatarUrl(params.userId, params.avatarFile)
			// RLS `users_visibility` allows self or teammates sharing a workspace;
			// matching `avatar_url` prevents reading stale/deleted or guessed files.
			const allowed = await sql.begin(async (tx) => {
				await tx`SELECT set_config('app.user_id', ${session.userId}, true)`
				const [row] = await tx<{ avatarUrl: string | null }[]>`
					SELECT avatar_url AS "avatarUrl"
					FROM users
					WHERE id = ${params.userId} AND deleted_at IS NULL
					LIMIT 1
				`
				return row?.avatarUrl === expectedUrl
			})
			if (!allowed) {
				throw new HttpError(404, 'not_found', 'Avatar not found')
			}

			const storageKey = `avatars/${params.userId}/${params.avatarFile}`
			let bytes: Uint8Array
			try {
				bytes = await media.storage.readFile(storageKey)
			} catch (err) {
				if (media.isMissingBlobError(err)) {
					throw new HttpError(404, 'not_found', 'Avatar not found')
				}
				throw err
			}

			return new Response(bytes as unknown as BodyInit, {
				status: 200,
				headers: {
					'content-type': contentType,
					'content-disposition': 'inline',
					'content-security-policy': "default-src 'none'; sandbox",
					'x-content-type-options': 'nosniff',
					'cache-control': 'private, max-age=31536000, immutable'
				}
			})
		})
}
