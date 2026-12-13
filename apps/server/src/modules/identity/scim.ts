/**
 * SCIM 2.0 (RFC 7644) provisioning & token management (§8.5):
 *   - Admin SCIM token lifecycle (`GET/POST/DELETE /identity/scim/tokens`, revoke-only)
 *   - Token-authenticated `/scim/v2/:workspaceId/*` endpoints verified strictly
 *     inside `withWorkspace(sql, { workspaceId })` with constant-time hash checks
 *     and brute-force throttling.
 *   - Provision/suspend workspace `memberships` and sync IdP groups into `user_groups`.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { CreateScimTokenBody, type CreateScimTokenResponse, type ScimTokenDto } from '@huriro/contracts'
import { type Queryable, type Sql, uuid7, withWorkspace } from '@huriro/db'
import {
	type ActorContext,
	can,
	checkFeatureEnabled,
	checkSeatLimit,
	type DeploymentMode
} from '@huriro/domain'
import { Elysia } from 'elysia'
import { Type } from 'typebox'
import { assertEntitlement, getWorkspaceEntitlements } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import type { WorkspaceDeriveFn } from './sso'

const SCIM_KEY_RE = /^scim_([A-Za-z0-9_-]{8})_([A-Za-z0-9_-]{43})$/
const SCIM_CONTENT_TYPE = 'application/scim+json; charset=utf-8'

const scimFailures = new Map<string, { count: number; resetAt: number }>()
const SCIM_THROTTLE_MAX = 10
const SCIM_THROTTLE_WINDOW_MS = 60_000

export function generateScimToken(): { full: string; prefix: string; secretHash: string } {
	const prefix = randomBytes(6).toString('base64url').slice(0, 8)
	const secret = randomBytes(32).toString('base64url')
	const full = `scim_${prefix}_${secret}`
	return { full, prefix, secretHash: hashScimToken(full) }
}

export function hashScimToken(full: string): string {
	return createHash('sha256').update(full, 'utf8').digest('hex')
}

export function verifyScimTokenHash(full: string, storedHash: string): boolean {
	const a = Buffer.from(hashScimToken(full), 'utf8')
	const b = Buffer.from(storedHash, 'utf8')
	return a.length === b.length && timingSafeEqual(a, b)
}

export function parseScimBearer(request: Request): { prefix: string; full: string } | null {
	const auth = request.headers.get('authorization') ?? ''
	if (!auth.toLowerCase().startsWith('bearer ')) return null
	const token = auth.slice(7).trim()
	const m = SCIM_KEY_RE.exec(token)
	if (!m?.[1]) return null
	return { prefix: m[1], full: token }
}

function isScimThrottled(key: string, now = Date.now()): boolean {
	const entry = scimFailures.get(key)
	if (!entry || now >= entry.resetAt) return false
	return entry.count >= SCIM_THROTTLE_MAX
}

function recordScimFailure(key: string, now = Date.now()): void {
	const entry = scimFailures.get(key)
	if (!entry || now >= entry.resetAt) {
		scimFailures.set(key, { count: 1, resetAt: now + SCIM_THROTTLE_WINDOW_MS })
	} else {
		entry.count++
	}
}

export function clearScimThrottle(key: string): void {
	scimFailures.delete(key)
}

function requireSettingsManage(actor: ActorContext): void {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership is required')
	}
	const decision = can(actor, 'settings.manage', { type: 'workspace' })
	if (decision.effect === 'deny') {
		throw new HttpError(403, 'insufficient_role', 'Missing permission: settings.manage')
	}
}

interface ScimTokenRow {
	readonly id: string
	readonly workspaceId: string
	readonly name: string
	readonly prefix: string
	readonly secretHash: string
	readonly createdBy: string | null
	readonly lastUsedAt: string | null
	readonly expiresAt: string | null
	readonly revokedAt: string | null
	readonly createdAt: string
}

function toScimTokenDto(row: ScimTokenRow): ScimTokenDto {
	return {
		id: row.id,
		workspaceId: row.workspaceId,
		name: row.name,
		prefix: row.prefix,
		createdBy: row.createdBy,
		lastUsedAt: row.lastUsedAt,
		expiresAt: row.expiresAt,
		revokedAt: row.revokedAt,
		createdAt: row.createdAt
	}
}

function scimResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			'content-type': SCIM_CONTENT_TYPE,
			'cache-control': 'no-store'
		}
	})
}

function scimError(status: number, detail: string, scimType?: string): Response {
	return scimResponse(
		{
			schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
			status: String(status),
			...(scimType ? { scimType } : {}),
			detail
		},
		status
	)
}

function normalizeGroupHandle(name: string, fallbackId: string): string {
	const cleaned = name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 64)
	if (cleaned.length >= 2 && /^[a-z0-9]/.test(cleaned)) return cleaned
	return `scim-${fallbackId.slice(0, 8)}`
}

async function verifyWorkspaceScimToken(
	tx: Queryable,
	workspaceId: string,
	request: Request
): Promise<ScimTokenRow | Response> {
	const parsed = parseScimBearer(request)
	if (!parsed) return scimError(401, 'Missing or malformed SCIM bearer token')
	const throttleKey = `${workspaceId}:${parsed.prefix}`
	if (isScimThrottled(throttleKey)) {
		return scimError(429, 'Too many invalid SCIM authentication attempts')
	}

	const [row] = await tx<ScimTokenRow[]>`
		SELECT
			id, workspace_id AS "workspaceId", name, prefix, secret_hash AS "secretHash",
			created_by AS "createdBy", last_used_at::text AS "lastUsedAt",
			expires_at::text AS "expiresAt", revoked_at::text AS "revokedAt",
			created_at::text AS "createdAt"
		FROM scim_tokens
		WHERE workspace_id = ${workspaceId} AND prefix = ${parsed.prefix}
		LIMIT 1
	`
	if (!row || row.revokedAt !== null || (row.expiresAt && Date.parse(row.expiresAt) <= Date.now())) {
		recordScimFailure(throttleKey)
		return scimError(401, 'Invalid, expired, or revoked SCIM token')
	}
	if (!verifyScimTokenHash(parsed.full, row.secretHash)) {
		recordScimFailure(throttleKey)
		return scimError(401, 'Invalid SCIM bearer token')
	}
	clearScimThrottle(throttleKey)
	await tx`
		UPDATE scim_tokens SET last_used_at = now()
		WHERE workspace_id = ${workspaceId} AND id = ${row.id}
	`
	return row
}

function toScimUserResource(row: {
	userId: string
	email: string
	displayName: string
	status: string
	joinedAt: string
}) {
	return {
		schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
		id: row.userId,
		userName: row.email,
		displayName: row.displayName,
		active: row.status === 'active',
		emails: [{ value: row.email, primary: true, type: 'work' }],
		meta: {
			resourceType: 'User',
			created: row.joinedAt
		}
	}
}

function toScimGroupResource(row: {
	id: string
	handle: string
	name: string
	createdAt: string
	members: { value: string; display: string }[]
}) {
	return {
		schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'],
		id: row.id,
		displayName: row.name,
		externalId: row.handle,
		members: row.members,
		meta: {
			resourceType: 'Group',
			created: row.createdAt
		}
	}
}

const TokenIdParam = Type.Object({ id: Type.String({ format: 'uuid' }) })
const ScimWorkspaceParam = Type.Object({ workspaceId: Type.String({ format: 'uuid' }) })
const ScimResourceParam = Type.Object({
	workspaceId: Type.String({ format: 'uuid' }),
	id: Type.String({ format: 'uuid' })
})

export function scimAdminModule(deriveWorkspace: WorkspaceDeriveFn, mode: DeploymentMode = 'selfhost') {
	return new Elysia({ name: 'huriro.identity.scim.admin' })
		.derive(deriveWorkspace)
		.get('/identity/scim/tokens', ({ inWorkspace }) =>
			inWorkspace(async (tx, actor) => {
				requireSettingsManage(actor)
				const rows = await tx<ScimTokenRow[]>`
					SELECT
						id, workspace_id AS "workspaceId", name, prefix, secret_hash AS "secretHash",
						created_by AS "createdBy", last_used_at::text AS "lastUsedAt",
						expires_at::text AS "expiresAt", revoked_at::text AS "revokedAt",
						created_at::text AS "createdAt"
					FROM scim_tokens
					WHERE workspace_id = ${actor.workspaceId}
					ORDER BY created_at DESC
				`
				return { data: rows.map(toScimTokenDto) }
			})
		)
		.post('/identity/scim/tokens', { body: CreateScimTokenBody }, async ({ inWorkspace, body, set }) => {
			const res: CreateScimTokenResponse = await inWorkspace(async (tx, actor) => {
				requireSettingsManage(actor)
				if (mode === 'cloud') {
					const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
					assertEntitlement(checkFeatureEnabled(ent.ssoScim, 'SCIM 2.0 Provisioning'))
				}
				const minted = generateScimToken()
				const expiresAt = body.expiresInDays
					? new Date(Date.now() + body.expiresInDays * 86_400_000).toISOString()
					: null
				const [row] = await tx<ScimTokenRow[]>`
					INSERT INTO scim_tokens (workspace_id, name, prefix, secret_hash, created_by, expires_at)
					VALUES (
						${actor.workspaceId}, ${body.name.trim()}, ${minted.prefix},
						${minted.secretHash}, ${actor.userId}, ${expiresAt}::timestamptz
					)
					RETURNING
						id, workspace_id AS "workspaceId", name, prefix, secret_hash AS "secretHash",
						created_by AS "createdBy", last_used_at::text AS "lastUsedAt",
						expires_at::text AS "expiresAt", revoked_at::text AS "revokedAt",
						created_at::text AS "createdAt"
				`
				if (!row) throw new Error('Failed to create SCIM token')
				await tx`
					INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
					VALUES (${actor.workspaceId}, ${actor.kind}, ${actor.principalId}, 'scim.token.created',
						'scim_token', ${row.id}, ${tx.json({ name: row.name, prefix: row.prefix } as never)})
				`
				return { token: toScimTokenDto(row), secret: minted.full }
			})
			set.status = 201
			return res
		})
		.delete('/identity/scim/tokens/:id', { params: TokenIdParam }, ({ inWorkspace, params }) =>
			inWorkspace(async (tx, actor) => {
				requireSettingsManage(actor)
				const [row] = await tx<ScimTokenRow[]>`
					UPDATE scim_tokens SET revoked_at = COALESCE(revoked_at, now())
					WHERE workspace_id = ${actor.workspaceId} AND id = ${params.id}
					RETURNING
						id, workspace_id AS "workspaceId", name, prefix, secret_hash AS "secretHash",
						created_by AS "createdBy", last_used_at::text AS "lastUsedAt",
						expires_at::text AS "expiresAt", revoked_at::text AS "revokedAt",
						created_at::text AS "createdAt"
				`
				if (!row) throw new HttpError(404, 'not_found', 'SCIM token not found')
				await tx`
					INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
					VALUES (${actor.workspaceId}, ${actor.kind}, ${actor.principalId}, 'scim.token.revoked',
						'scim_token', ${row.id}, ${tx.json({ prefix: row.prefix } as never)})
				`
				return { data: toScimTokenDto(row) }
			})
		)
}

export function scimProvisioningModule(sql: Sql, mode: DeploymentMode = 'selfhost') {
	return new Elysia({ name: 'huriro.identity.scim.v2' })
		.get('/scim/v2/:workspaceId/ServiceProviderConfig', { params: ScimWorkspaceParam }, ({ params }) =>
			withWorkspace(sql, { workspaceId: params.workspaceId }, async () =>
				scimResponse({
					schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
					patch: { supported: true },
					bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
					filter: { supported: true, maxResults: 200 },
					changePassword: { supported: false },
					sort: { supported: false },
					etag: { supported: false },
					authenticationSchemes: [
						{
							type: 'oauthbearertoken',
							name: 'OAuth Bearer Token',
							description: 'Workspace-scoped SCIM 2.0 bearer token (scim_...)',
							primary: true
						}
					]
				})
			)
		)
		.get('/scim/v2/:workspaceId/Users', { params: ScimWorkspaceParam }, async ({ params, request }) =>
			withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
				const auth = await verifyWorkspaceScimToken(tx, params.workspaceId, request)
				if (auth instanceof Response) return auth

				const url = new URL(request.url)
				const filter = url.searchParams.get('filter') ?? ''
				const emailFilterMatch = filter.match(/userName\s+eq\s+"([^"]+)"/i)
				const filterEmail = emailFilterMatch?.[1]?.trim().toLowerCase() ?? null
				const startIndex = Math.max(1, Number.parseInt(url.searchParams.get('startIndex') ?? '1', 10) || 1)
				const count = Math.min(
					200,
					Math.max(1, Number.parseInt(url.searchParams.get('count') ?? '100', 10) || 100)
				)

				const rows = await tx<
					{
						userId: string
						email: string
						displayName: string
						status: string
						joinedAt: string
					}[]
				>`
					SELECT
						m.user_id AS "userId",
						u.email::text AS email,
						u.display_name AS "displayName",
						m.status,
						m.joined_at::text AS "joinedAt"
					FROM memberships m
					JOIN users u ON u.id = m.user_id
					WHERE m.workspace_id = ${params.workspaceId}
						AND u.deleted_at IS NULL
						${filterEmail ? tx`AND lower(u.email) = ${filterEmail}` : tx``}
					ORDER BY m.joined_at ASC
					LIMIT ${count} OFFSET ${startIndex - 1}
				`
				return scimResponse({
					schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
					totalResults: rows.length,
					startIndex,
					itemsPerPage: rows.length,
					Resources: rows.map(toScimUserResource)
				})
			})
		)
		.post('/scim/v2/:workspaceId/Users', { params: ScimWorkspaceParam }, async ({ params, request, body }) =>
			withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
				const auth = await verifyWorkspaceScimToken(tx, params.workspaceId, request)
				if (auth instanceof Response) return auth

				const payload = (body ?? {}) as {
					userName?: string
					displayName?: string
					active?: boolean
					name?: { formatted?: string; givenName?: string; familyName?: string }
					emails?: { value?: string; primary?: boolean }[]
				}
				const email = (
					payload.userName ??
					payload.emails?.find((e) => e.primary)?.value ??
					payload.emails?.[0]?.value ??
					''
				)
					.trim()
					.toLowerCase()
				if (!email?.includes('@')) {
					return scimError(
						400,
						'SCIM User requires a valid email in userName or emails[0].value',
						'invalidValue'
					)
				}
				const displayName =
					payload.displayName?.trim() ||
					payload.name?.formatted?.trim() ||
					[payload.name?.givenName, payload.name?.familyName].filter(Boolean).join(' ').trim() ||
					email

				let [user] = await tx<{ id: string; email: string; displayName: string }[]>`
					SELECT id, email::text AS email, display_name AS "displayName"
					FROM users WHERE lower(email) = ${email} AND deleted_at IS NULL LIMIT 1
				`
				if (!user) {
					const userId = uuid7()
					;[user] = await tx<{ id: string; email: string; displayName: string }[]>`
						INSERT INTO users (id, email, display_name, email_verified)
						VALUES (${userId}, ${email}, ${displayName}, true)
						RETURNING id, email::text AS email, display_name AS "displayName"
					`
				} else {
					;[user] = await tx<{ id: string; email: string; displayName: string }[]>`
						UPDATE users SET display_name = ${displayName}, updated_at = now()
						WHERE id = ${user.id}
						RETURNING id, email::text AS email, display_name AS "displayName"
					`
				}
				if (!user) return scimError(500, 'Failed to provision user')

				const targetStatus = payload.active === false ? 'suspended' : 'active'
				if (mode === 'cloud' && targetStatus === 'active') {
					const [existingMem] = await tx<{ status: string }[]>`
						SELECT status FROM memberships WHERE workspace_id = ${params.workspaceId} AND user_id = ${user.id}
					`
					if (!existingMem || existingMem.status !== 'active') {
						const ent = await getWorkspaceEntitlements(tx, params.workspaceId, 'cloud')
						const [seatRow] = await tx<{ n: number }[]>`
							SELECT count(*)::int AS n FROM memberships WHERE workspace_id = ${params.workspaceId} AND status = 'active'
						`
						const seatCheck = checkSeatLimit(ent, seatRow?.n ?? 0, 1)
						if (!seatCheck.allowed) {
							return scimError(403, seatCheck.reason)
						}
					}
				}
				const [memberRole] = await tx<{ id: string }[]>`
					SELECT id FROM roles WHERE workspace_id = ${params.workspaceId} AND key = 'member' LIMIT 1
				`
				if (!memberRole) return scimError(500, 'Workspace member role missing')

				const [membership] = await tx<{ status: string; joinedAt: string }[]>`
					INSERT INTO memberships (workspace_id, user_id, role_id, status)
					VALUES (${params.workspaceId}, ${user.id}, ${memberRole.id}, ${targetStatus})
					ON CONFLICT (workspace_id, user_id) DO UPDATE SET status = EXCLUDED.status
					RETURNING status, joined_at::text AS "joinedAt"
				`

				await tx`
					INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
					VALUES (${params.workspaceId}, 'system', ${auth.createdBy}, 'scim.user.provisioned',
						'user', ${user.id}, ${tx.json({ email, status: targetStatus, tokenId: auth.id } as never)})
				`
				return scimResponse(
					toScimUserResource({
						userId: user.id,
						email: user.email,
						displayName: user.displayName,
						status: membership?.status ?? targetStatus,
						joinedAt: membership?.joinedAt ?? new Date().toISOString()
					}),
					201
				)
			})
		)
		.get('/scim/v2/:workspaceId/Users/:id', { params: ScimResourceParam }, async ({ params, request }) =>
			withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
				const auth = await verifyWorkspaceScimToken(tx, params.workspaceId, request)
				if (auth instanceof Response) return auth

				const [row] = await tx<
					{
						userId: string
						email: string
						displayName: string
						status: string
						joinedAt: string
					}[]
				>`
					SELECT m.user_id AS "userId", u.email::text AS email, u.display_name AS "displayName",
						m.status, m.joined_at::text AS "joinedAt"
					FROM memberships m JOIN users u ON u.id = m.user_id
					WHERE m.workspace_id = ${params.workspaceId} AND m.user_id = ${params.id}
				`
				if (!row) return scimError(404, 'SCIM user not found')
				return scimResponse(toScimUserResource(row))
			})
		)
		.patch(
			'/scim/v2/:workspaceId/Users/:id',
			{ params: ScimResourceParam },
			async ({ params, request, body }) => updateScimUser(sql, params.workspaceId, params.id, request, body)
		)
		.put(
			'/scim/v2/:workspaceId/Users/:id',
			{ params: ScimResourceParam },
			async ({ params, request, body }) => updateScimUser(sql, params.workspaceId, params.id, request, body)
		)
		.delete('/scim/v2/:workspaceId/Users/:id', { params: ScimResourceParam }, async ({ params, request }) =>
			withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
				const auth = await verifyWorkspaceScimToken(tx, params.workspaceId, request)
				if (auth instanceof Response) return auth

				const rows = await tx`
					UPDATE memberships SET status = 'suspended'
					WHERE workspace_id = ${params.workspaceId} AND user_id = ${params.id}
					RETURNING user_id
				`
				if (rows.length === 0) return scimError(404, 'SCIM user not found')
				await tx`
					INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
					VALUES (${params.workspaceId}, 'system', ${auth.createdBy}, 'scim.user.suspended',
						'user', ${params.id}, ${tx.json({ tokenId: auth.id } as never)})
				`
				return new Response(null, { status: 204 })
			})
		)
		.get('/scim/v2/:workspaceId/Groups', { params: ScimWorkspaceParam }, async ({ params, request }) =>
			withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
				const auth = await verifyWorkspaceScimToken(tx, params.workspaceId, request)
				if (auth instanceof Response) return auth

				const groups = await tx<{ id: string; handle: string; name: string; createdAt: string }[]>`
					SELECT id, handle, name, created_at::text AS "createdAt"
					FROM user_groups WHERE workspace_id = ${params.workspaceId}
					ORDER BY name ASC
				`
				const members = await tx<{ groupId: string; userId: string; displayName: string }[]>`
					SELECT ugm.group_id AS "groupId", ugm.user_id AS "userId", u.display_name AS "displayName"
					FROM user_group_members ugm
					JOIN users u ON u.id = ugm.user_id
					WHERE ugm.workspace_id = ${params.workspaceId}
				`
				const byGroup = new Map<string, { value: string; display: string }[]>()
				for (const m of members) {
					const arr = byGroup.get(m.groupId) ?? []
					arr.push({ value: m.userId, display: m.displayName })
					byGroup.set(m.groupId, arr)
				}
				return scimResponse({
					schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
					totalResults: groups.length,
					startIndex: 1,
					itemsPerPage: groups.length,
					Resources: groups.map((g) => toScimGroupResource({ ...g, members: byGroup.get(g.id) ?? [] }))
				})
			})
		)
		.post('/scim/v2/:workspaceId/Groups', { params: ScimWorkspaceParam }, async ({ params, request, body }) =>
			withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
				const auth = await verifyWorkspaceScimToken(tx, params.workspaceId, request)
				if (auth instanceof Response) return auth

				const payload = (body ?? {}) as {
					displayName?: string
					members?: { value?: string }[]
				}
				const name = payload.displayName?.trim()
				if (!name) return scimError(400, 'SCIM Group requires displayName', 'invalidValue')

				const id = uuid7()
				const handle = normalizeGroupHandle(name, id)
				const [group] = await tx<{ id: string; handle: string; name: string; createdAt: string }[]>`
					INSERT INTO user_groups (id, workspace_id, handle, name, created_by)
					VALUES (${id}, ${params.workspaceId}, ${handle}, ${name}, ${auth.createdBy})
					ON CONFLICT (workspace_id, handle) DO UPDATE SET name = EXCLUDED.name
					RETURNING id, handle, name, created_at::text AS "createdAt"
				`
				if (!group) return scimError(500, 'Failed to create group')

				const memberIds = (payload.members ?? [])
					.map((m) => m.value)
					.filter((v): v is string => typeof v === 'string' && v.length > 0)
				for (const uid of memberIds) {
					await tx`
						INSERT INTO user_group_members (workspace_id, group_id, user_id)
						SELECT ${params.workspaceId}, ${group.id}, m.user_id
						FROM memberships m
						WHERE m.workspace_id = ${params.workspaceId} AND m.user_id = ${uid}
						ON CONFLICT DO NOTHING
					`
				}
				const members = await tx<{ value: string; display: string }[]>`
					SELECT ugm.user_id AS value, u.display_name AS display
					FROM user_group_members ugm JOIN users u ON u.id = ugm.user_id
					WHERE ugm.workspace_id = ${params.workspaceId} AND ugm.group_id = ${group.id}
				`
				await tx`
					INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
					VALUES (${params.workspaceId}, 'system', ${auth.createdBy}, 'scim.group.synced',
						'user_group', ${group.id}, ${tx.json({ name: group.name, memberCount: members.length, tokenId: auth.id } as never)})
				`
				return scimResponse(toScimGroupResource({ ...group, members }), 201)
			})
		)
		.patch(
			'/scim/v2/:workspaceId/Groups/:id',
			{ params: ScimResourceParam },
			async ({ params, request, body }) =>
				withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
					const auth = await verifyWorkspaceScimToken(tx, params.workspaceId, request)
					if (auth instanceof Response) return auth

					const [group] = await tx<{ id: string; handle: string; name: string; createdAt: string }[]>`
					SELECT id, handle, name, created_at::text AS "createdAt"
					FROM user_groups WHERE workspace_id = ${params.workspaceId} AND id = ${params.id}
				`
					if (!group) return scimError(404, 'SCIM group not found')

					const payload = (body ?? {}) as {
						displayName?: string
						members?: { value?: string }[]
						Operations?: { op?: string; path?: string; value?: unknown }[]
					}
					let nextName = payload.displayName?.trim() || group.name
					if (Array.isArray(payload.members)) {
						await tx`DELETE FROM user_group_members WHERE workspace_id = ${params.workspaceId} AND group_id = ${group.id}`
						for (const m of payload.members) {
							if (!m.value) continue
							await tx`
							INSERT INTO user_group_members (workspace_id, group_id, user_id)
							SELECT ${params.workspaceId}, ${group.id}, ms.user_id
							FROM memberships ms
							WHERE ms.workspace_id = ${params.workspaceId} AND ms.user_id = ${m.value}
							ON CONFLICT DO NOTHING
						`
						}
					}
					for (const op of payload.Operations ?? []) {
						const action = (op.op ?? '').toLowerCase()
						const path = (op.path ?? '').toLowerCase()
						if (path === 'displayname' && typeof op.value === 'string') {
							nextName = op.value.trim() || nextName
						} else if (path === 'members' && Array.isArray(op.value)) {
							if (action === 'replace') {
								await tx`DELETE FROM user_group_members WHERE workspace_id = ${params.workspaceId} AND group_id = ${group.id}`
							}
							for (const item of op.value as { value?: string }[]) {
								if (!item.value) continue
								if (action === 'remove') {
									await tx`
									DELETE FROM user_group_members
									WHERE workspace_id = ${params.workspaceId} AND group_id = ${group.id} AND user_id = ${item.value}
								`
								} else {
									await tx`
									INSERT INTO user_group_members (workspace_id, group_id, user_id)
									SELECT ${params.workspaceId}, ${group.id}, ms.user_id
									FROM memberships ms
									WHERE ms.workspace_id = ${params.workspaceId} AND ms.user_id = ${item.value}
									ON CONFLICT DO NOTHING
								`
								}
							}
						}
					}
					await tx`
					UPDATE user_groups SET name = ${nextName}, version = version + 1
					WHERE workspace_id = ${params.workspaceId} AND id = ${group.id}
				`
					const members = await tx<{ value: string; display: string }[]>`
					SELECT ugm.user_id AS value, u.display_name AS display
					FROM user_group_members ugm JOIN users u ON u.id = ugm.user_id
					WHERE ugm.workspace_id = ${params.workspaceId} AND ugm.group_id = ${group.id}
				`
					return scimResponse(toScimGroupResource({ ...group, name: nextName, members }))
				})
		)
		.delete('/scim/v2/:workspaceId/Groups/:id', { params: ScimResourceParam }, async ({ params, request }) =>
			withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
				const auth = await verifyWorkspaceScimToken(tx, params.workspaceId, request)
				if (auth instanceof Response) return auth

				const rows = await tx`
					DELETE FROM user_groups
					WHERE workspace_id = ${params.workspaceId} AND id = ${params.id}
					RETURNING id
				`
				if (rows.length === 0) return scimError(404, 'SCIM group not found')
				return new Response(null, { status: 204 })
			})
		)
}

async function updateScimUser(
	sql: Sql,
	workspaceId: string,
	userId: string,
	request: Request,
	body: unknown
): Promise<Response> {
	return withWorkspace(sql, { workspaceId }, async (tx) => {
		const auth = await verifyWorkspaceScimToken(tx, workspaceId, request)
		if (auth instanceof Response) return auth

		const [existing] = await tx<
			{
				userId: string
				email: string
				displayName: string
				status: string
				joinedAt: string
			}[]
		>`
			SELECT m.user_id AS "userId", u.email::text AS email, u.display_name AS "displayName",
				m.status, m.joined_at::text AS "joinedAt"
			FROM memberships m JOIN users u ON u.id = m.user_id
			WHERE m.workspace_id = ${workspaceId} AND m.user_id = ${userId}
		`
		if (!existing) return scimError(404, 'SCIM user not found')

		const payload = (body ?? {}) as {
			displayName?: string
			active?: boolean
			Operations?: { op?: string; path?: string; value?: unknown }[]
		}
		let nextDisplayName = payload.displayName?.trim() || existing.displayName
		let nextStatus: 'active' | 'suspended' =
			payload.active === undefined
				? (existing.status as 'active' | 'suspended')
				: payload.active
					? 'active'
					: 'suspended'

		for (const op of payload.Operations ?? []) {
			const path = (op.path ?? '').toLowerCase()
			if (path === 'active' && typeof op.value === 'boolean') {
				nextStatus = op.value ? 'active' : 'suspended'
			} else if (path === 'displayname' && typeof op.value === 'string') {
				nextDisplayName = op.value.trim() || nextDisplayName
			} else if (!path && op.value && typeof op.value === 'object') {
				const val = op.value as { active?: unknown; displayName?: unknown }
				if (typeof val.active === 'boolean') nextStatus = val.active ? 'active' : 'suspended'
				if (typeof val.displayName === 'string') nextDisplayName = val.displayName.trim() || nextDisplayName
			}
		}

		if (nextDisplayName !== existing.displayName) {
			await tx`UPDATE users SET display_name = ${nextDisplayName}, updated_at = now() WHERE id = ${userId}`
		}
		if (nextStatus !== existing.status) {
			await tx`
				UPDATE memberships SET status = ${nextStatus}
				WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
			`
		}
		await tx`
			INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
			VALUES (${workspaceId}, 'system', ${auth.createdBy},
				${nextStatus === 'suspended' ? 'scim.user.suspended' : 'scim.user.updated'},
				'user', ${userId}, ${tx.json({ status: nextStatus, tokenId: auth.id } as never)})
		`
		return scimResponse(
			toScimUserResource({
				userId,
				email: existing.email,
				displayName: nextDisplayName,
				status: nextStatus,
				joinedAt: existing.joinedAt
			})
		)
	})
}
