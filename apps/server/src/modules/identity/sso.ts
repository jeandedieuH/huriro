/**
 * Enterprise SSO (SAML 2.0 & OIDC) module (§8.5):
 *   - Admin CRUD for workspace `sso_providers` (settings.manage)
 *   - Public domain discovery (`POST /identity/sso/discover`) via SECURITY DEFINER SQL
 *   - OIDC Authorization Code + PKCE login & callback
 *   - SAML 2.0 AuthnRequest initiation & hardened ACS XML assertion validation
 */
import {
	createHash,
	createHmac,
	createVerify,
	randomBytes,
	timingSafeEqual,
	X509Certificate
} from 'node:crypto'
import {
	PatchSsoProviderBody,
	SsoDiscoverBody,
	type SsoDiscoveryResponse,
	type SsoProviderDto,
	UpsertSsoProviderBody
} from '@huriro/contracts'
import { type Queryable, type Sql, uuid7, withSystem, withWorkspace } from '@huriro/db'
import {
	type ActorContext,
	can,
	checkFeatureEnabled,
	checkSeatLimit,
	type DeploymentMode
} from '@huriro/domain'
import { Elysia } from 'elysia'
import { Type } from 'typebox'
import { derivePurposeKey, encryptSecret } from '../../api/crypto'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { assertEntitlement, getWorkspaceEntitlements } from '../../api/entitlements'
import { HttpError } from '../../api/error'

export type WorkspaceDeriveFn = (ctx: { request: Request; store: unknown }) => Promise<{
	readonly workspaceCtx: { readonly workspaceId: string; readonly session: { readonly userId: string } }
	readonly inWorkspace: <T>(fn: (tx: Queryable, actor: ActorContext) => T | Promise<T>) => Promise<T>
}>

export interface SsoModuleOpts {
	readonly rootSecret: string
	readonly baseUrl?: string | undefined
	readonly mode?: DeploymentMode | undefined
	readonly fetcher?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/
const SAML_XXE_RE = /<!\s*(DOCTYPE|ENTITY)\b/i

function requireSettingsManage(actor: ActorContext): void {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership is required')
	}
	const decision = can(actor, 'settings.manage', { type: 'workspace' })
	if (decision.effect === 'deny') {
		throw new HttpError(403, 'insufficient_role', 'Missing permission: settings.manage')
	}
}

function assertHttpsUrl(raw: string | null | undefined, label: string): string | null {
	if (raw === undefined || raw === null) return null
	const trimmed = raw.trim()
	if (!trimmed) return null
	let parsed: URL
	try {
		parsed = new URL(trimmed)
	} catch {
		throw new HttpError(422, 'validation_failed', `${label} must be a valid HTTPS URL`)
	}
	if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
		throw new HttpError(422, 'validation_failed', `${label} must use HTTPS without embedded credentials`)
	}
	return parsed.toString().replace(/\/+$/, '')
}

function assertPemCert(raw: string | null | undefined): string | null {
	if (raw === undefined || raw === null) return null
	const trimmed = raw.trim()
	if (!trimmed) return null
	if (!trimmed.includes('-----BEGIN CERTIFICATE-----') || !trimmed.includes('-----END CERTIFICATE-----')) {
		throw new HttpError(422, 'validation_failed', 'SAML certificate must be a valid PEM X.509 certificate')
	}
	try {
		new X509Certificate(trimmed)
	} catch {
		throw new HttpError(422, 'validation_failed', 'SAML certificate could not be parsed as X.509 PEM')
	}
	return trimmed
}

function normalizeDomains(domains: readonly string[]): string[] {
	const out: string[] = []
	for (const d of domains) {
		const norm = d.trim().toLowerCase()
		if (!DOMAIN_RE.test(norm)) {
			throw new HttpError(422, 'validation_failed', `Invalid verified domain: ${d}`)
		}
		if (!out.includes(norm)) out.push(norm)
	}
	return out
}

interface SsoProviderRow {
	readonly id: string
	readonly workspaceId: string
	readonly kind: 'saml' | 'oidc'
	readonly name: string
	readonly enabled: boolean
	readonly enforced: boolean
	readonly verifiedDomains: string[]
	readonly autoJoinRoleId: string | null
	readonly taskrUrl: string | null
	readonly clientId: string | null
	readonly clientSecretEnc: string | null
	readonly discoveryUrl: string | null
	readonly samlSsoUrl: string | null
	readonly samlEntityId: string | null
	readonly samlCertPem: string | null
	readonly attributeMapping: Record<string, string>
	readonly createdAt: string
	readonly updatedAt: string
	readonly version: number
}

function toProviderDto(row: SsoProviderRow): SsoProviderDto {
	return {
		id: row.id,
		workspaceId: row.workspaceId,
		kind: row.kind,
		name: row.name,
		enabled: row.enabled,
		enforced: row.enforced,
		verifiedDomains: row.verifiedDomains ?? [],
		autoJoinRoleId: row.autoJoinRoleId,
		taskrUrl: row.taskrUrl,
		clientId: row.clientId,
		hasClientSecret: row.clientSecretEnc !== null,
		discoveryUrl: row.discoveryUrl,
		samlSsoUrl: row.samlSsoUrl,
		samlEntityId: row.samlEntityId,
		hasSamlCert: row.samlCertPem !== null,
		attributeMapping: row.attributeMapping ?? {},
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		version: row.version
	}
}

async function listSsoProviders(tx: Queryable, actor: ActorContext): Promise<SsoProviderDto[]> {
	requireSettingsManage(actor)
	const rows = await tx<SsoProviderRow[]>`
		SELECT
			id, workspace_id AS "workspaceId", kind, name, enabled, enforced,
			verified_domains AS "verifiedDomains", auto_join_role_id AS "autoJoinRoleId",
			issuer_url AS "taskrUrl", client_id AS "clientId", client_secret_enc AS "clientSecretEnc",
			discovery_url AS "discoveryUrl", saml_sso_url AS "samlSsoUrl",
			saml_entity_id AS "samlEntityId", saml_cert_pem AS "samlCertPem",
			attribute_mapping AS "attributeMapping",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM sso_providers
		WHERE workspace_id = ${actor.workspaceId}
		ORDER BY created_at ASC
	`
	return rows.map(toProviderDto)
}

async function createOrUpdateSsoProvider(
	tx: Queryable,
	actor: ActorContext,
	rootSecret: string,
	body: UpsertSsoProviderBody,
	mode: DeploymentMode = 'selfhost'
): Promise<SsoProviderDto> {
	requireSettingsManage(actor)
	if (mode === 'cloud') {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		assertEntitlement(checkFeatureEnabled(ent.ssoScim, 'Enterprise SSO (SAML / OIDC)'))
	}
	const name = body.name.trim()
	const verifiedDomains = normalizeDomains(body.verifiedDomains)
	const taskrUrl = assertHttpsUrl(body.taskrUrl, 'taskrUrl')
	const discoveryUrl = assertHttpsUrl(body.discoveryUrl, 'discoveryUrl')
	const samlSsoUrl = assertHttpsUrl(body.samlSsoUrl, 'samlSsoUrl')
	const samlCertPem = assertPemCert(body.samlCertPem)

	if (body.kind === 'oidc' && !taskrUrl && !discoveryUrl) {
		throw new HttpError(422, 'validation_failed', 'OIDC provider requires taskrUrl or discoveryUrl')
	}
	if (body.kind === 'saml' && (!samlSsoUrl || !samlCertPem)) {
		throw new HttpError(422, 'validation_failed', 'SAML provider requires samlSsoUrl and samlCertPem')
	}

	const clientSecretEnc =
		body.clientSecret === undefined
			? undefined
			: body.clientSecret === null
				? null
				: encryptSecret(rootSecret, `sso-provider:${name}`, body.clientSecret)

	const [row] = await tx<SsoProviderRow[]>`
		INSERT INTO sso_providers (
			workspace_id, kind, name, enabled, enforced, verified_domains, auto_join_role_id,
			issuer_url, client_id, client_secret_enc, discovery_url,
			saml_sso_url, saml_entity_id, saml_cert_pem, attribute_mapping
		) VALUES (
			${actor.workspaceId}, ${body.kind}, ${name}, ${body.enabled ?? true}, ${body.enforced ?? false},
			${verifiedDomains}, ${body.autoJoinRoleId ?? null},
			${taskrUrl}, ${body.clientId ?? null}, ${clientSecretEnc ?? null}, ${discoveryUrl},
			${samlSsoUrl}, ${body.samlEntityId ?? null}, ${samlCertPem},
			${tx.json((body.attributeMapping ?? {}) as never)}
		)
		ON CONFLICT (workspace_id, name) DO UPDATE SET
			kind = EXCLUDED.kind,
			enabled = EXCLUDED.enabled,
			enforced = EXCLUDED.enforced,
			verified_domains = EXCLUDED.verified_domains,
			auto_join_role_id = EXCLUDED.auto_join_role_id,
			issuer_url = EXCLUDED.issuer_url,
			client_id = EXCLUDED.client_id,
			client_secret_enc = COALESCE(EXCLUDED.client_secret_enc, sso_providers.client_secret_enc),
			discovery_url = EXCLUDED.discovery_url,
			saml_sso_url = EXCLUDED.saml_sso_url,
			saml_entity_id = EXCLUDED.saml_entity_id,
			saml_cert_pem = EXCLUDED.saml_cert_pem,
			attribute_mapping = EXCLUDED.attribute_mapping,
			version = sso_providers.version + 1
		RETURNING
			id, workspace_id AS "workspaceId", kind, name, enabled, enforced,
			verified_domains AS "verifiedDomains", auto_join_role_id AS "autoJoinRoleId",
			issuer_url AS "taskrUrl", client_id AS "clientId", client_secret_enc AS "clientSecretEnc",
			discovery_url AS "discoveryUrl", saml_sso_url AS "samlSsoUrl",
			saml_entity_id AS "samlEntityId", saml_cert_pem AS "samlCertPem",
			attribute_mapping AS "attributeMapping",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	if (!row) throw new Error('Failed to upsert SSO provider')

	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (${actor.workspaceId}, ${actor.kind}, ${actor.principalId}, 'identity.sso.provider_upserted',
			'sso_provider', ${row.id}, ${tx.json({ kind: row.kind, name: row.name, enforced: row.enforced } as never)})
	`
	return toProviderDto(row)
}

async function patchSsoProvider(
	tx: Queryable,
	actor: ActorContext,
	rootSecret: string,
	providerId: string,
	patch: PatchSsoProviderBody,
	mode: DeploymentMode = 'selfhost'
): Promise<SsoProviderDto> {
	requireSettingsManage(actor)
	if (mode === 'cloud' && patch.enabled !== false) {
		const ent = await getWorkspaceEntitlements(tx, actor.workspaceId, 'cloud')
		assertEntitlement(checkFeatureEnabled(ent.ssoScim, 'Enterprise SSO (SAML / OIDC)'))
	}
	const [existing] = await tx<SsoProviderRow[]>`
		SELECT
			id, workspace_id AS "workspaceId", kind, name, enabled, enforced,
			verified_domains AS "verifiedDomains", auto_join_role_id AS "autoJoinRoleId",
			issuer_url AS "taskrUrl", client_id AS "clientId", client_secret_enc AS "clientSecretEnc",
			discovery_url AS "discoveryUrl", saml_sso_url AS "samlSsoUrl",
			saml_entity_id AS "samlEntityId", saml_cert_pem AS "samlCertPem",
			attribute_mapping AS "attributeMapping",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM sso_providers
		WHERE workspace_id = ${actor.workspaceId} AND id = ${providerId}
	`
	if (!existing) throw new HttpError(404, 'not_found', 'SSO provider not found')

	const nextName = patch.name !== undefined ? patch.name.trim() : existing.name
	const nextDomains =
		patch.verifiedDomains !== undefined ? normalizeDomains(patch.verifiedDomains) : existing.verifiedDomains
	const nextIssuer =
		patch.taskrUrl !== undefined ? assertHttpsUrl(patch.taskrUrl, 'taskrUrl') : existing.taskrUrl
	const nextDiscovery =
		patch.discoveryUrl !== undefined
			? assertHttpsUrl(patch.discoveryUrl, 'discoveryUrl')
			: existing.discoveryUrl
	const nextSamlSso =
		patch.samlSsoUrl !== undefined ? assertHttpsUrl(patch.samlSsoUrl, 'samlSsoUrl') : existing.samlSsoUrl
	const nextSamlCert =
		patch.samlCertPem !== undefined ? assertPemCert(patch.samlCertPem) : existing.samlCertPem
	const nextSecretEnc =
		patch.clientSecret === undefined
			? existing.clientSecretEnc
			: patch.clientSecret === null
				? null
				: encryptSecret(rootSecret, `sso-provider:${nextName}`, patch.clientSecret)

	const [row] = await tx<SsoProviderRow[]>`
		UPDATE sso_providers SET
			kind = ${patch.kind ?? existing.kind},
			name = ${nextName},
			enabled = ${patch.enabled ?? existing.enabled},
			enforced = ${patch.enforced ?? existing.enforced},
			verified_domains = ${nextDomains},
			auto_join_role_id = ${patch.autoJoinRoleId !== undefined ? patch.autoJoinRoleId : existing.autoJoinRoleId},
			issuer_url = ${nextIssuer},
			client_id = ${patch.clientId !== undefined ? patch.clientId : existing.clientId},
			client_secret_enc = ${nextSecretEnc},
			discovery_url = ${nextDiscovery},
			saml_sso_url = ${nextSamlSso},
			saml_entity_id = ${patch.samlEntityId !== undefined ? patch.samlEntityId : existing.samlEntityId},
			saml_cert_pem = ${nextSamlCert},
			attribute_mapping = ${tx.json((patch.attributeMapping ?? existing.attributeMapping) as never)},
			version = version + 1
		WHERE workspace_id = ${actor.workspaceId} AND id = ${providerId}
		RETURNING
			id, workspace_id AS "workspaceId", kind, name, enabled, enforced,
			verified_domains AS "verifiedDomains", auto_join_role_id AS "autoJoinRoleId",
			issuer_url AS "taskrUrl", client_id AS "clientId", client_secret_enc AS "clientSecretEnc",
			discovery_url AS "discoveryUrl", saml_sso_url AS "samlSsoUrl",
			saml_entity_id AS "samlEntityId", saml_cert_pem AS "samlCertPem",
			attribute_mapping AS "attributeMapping",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	if (!row) throw new HttpError(404, 'not_found', 'SSO provider not found')
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (${actor.workspaceId}, ${actor.kind}, ${actor.principalId}, 'identity.sso.provider_upserted',
			'sso_provider', ${row.id}, ${tx.json({ kind: row.kind, name: row.name, enforced: row.enforced } as never)})
	`
	return toProviderDto(row)
}

async function deleteSsoProvider(tx: Queryable, actor: ActorContext, providerId: string): Promise<void> {
	requireSettingsManage(actor)
	const rows = await tx`
		DELETE FROM sso_providers
		WHERE workspace_id = ${actor.workspaceId} AND id = ${providerId}
		RETURNING id, name
	`
	if (rows.length === 0) throw new HttpError(404, 'not_found', 'SSO provider not found')
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (${actor.workspaceId}, ${actor.kind}, ${actor.principalId}, 'identity.sso.provider_deleted',
			'sso_provider', ${providerId}, ${tx.json({ name: rows[0]?.['name'] ?? '' } as never)})
	`
}

// ---------- Signed SSO State & Hardened SAML XML Verification ----------

export interface SsoStatePayload {
	readonly workspaceId: string
	readonly providerId: string
	readonly nonce: string
	readonly codeVerifier: string
	readonly exp: number
}

export function signSsoState(rootSecret: string, payload: SsoStatePayload): string {
	const key = derivePurposeKey(rootSecret, 'sso-state-v1')
	const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
	const sig = createHmac('sha256', key).update(encoded, 'utf8').digest('base64url')
	return `${encoded}.${sig}`
}

export function verifySsoState(rootSecret: string, token: string): SsoStatePayload | null {
	const parts = token.split('.')
	if (parts.length !== 2 || !parts[0] || !parts[1]) return null
	const key = derivePurposeKey(rootSecret, 'sso-state-v1')
	const expected = createHmac('sha256', key).update(parts[0], 'utf8').digest()
	const provided = Buffer.from(parts[1], 'base64url')
	if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null
	try {
		const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as SsoStatePayload
		if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
			return null
		}
		return parsed
	} catch {
		return null
	}
}

export interface ParsedSamlAssertion {
	readonly email: string
	readonly displayName: string
	readonly issuer: string | null
}

/**
 * Hardened SAML 2.0 assertion parser + signature verifier using Node `node:crypto`.
 * Rejects XXE (`<!DOCTYPE`, `<!ENTITY`), checks temporal validity (`NotOnOrAfter`),
 * and verifies the assertion/response signature against `samlCertPem`.
 */
export function parseAndVerifySamlResponseXml(
	xmlText: string,
	samlCertPem: string,
	opts?: { readonly now?: Date | undefined; readonly expectedAudience?: string | undefined }
): ParsedSamlAssertion {
	if (SAML_XXE_RE.test(xmlText)) {
		throw new HttpError(400, 'validation_failed', 'SAML XML contains forbidden DOCTYPE/ENTITY declaration')
	}
	if (!/<(?:\w+:)?Response\b/i.test(xmlText) || !/<(?:\w+:)?Assertion\b/i.test(xmlText)) {
		throw new HttpError(400, 'validation_failed', 'Malformed SAML Response XML')
	}

	const notBeforeMatch = xmlText.match(/NotBefore="([^"]+)"/i)
	const notOnOrAfterMatch = xmlText.match(/NotOnOrAfter="([^"]+)"/i)
	const nowMs = (opts?.now ?? new Date()).getTime()
	if (notBeforeMatch?.[1]) {
		const nb = Date.parse(notBeforeMatch[1])
		if (Number.isFinite(nb) && nowMs + 60_000 < nb) {
			throw new HttpError(401, 'unauthorized', 'SAML assertion is not yet valid')
		}
	}
	if (notOnOrAfterMatch?.[1]) {
		const noa = Date.parse(notOnOrAfterMatch[1])
		if (Number.isFinite(noa) && nowMs - 60_000 >= noa) {
			throw new HttpError(401, 'unauthorized', 'SAML assertion has expired')
		}
	}

	if (opts?.expectedAudience) {
		const audMatch = xmlText.match(/<(?:\w+:)?Audience[^>]*>([^<]+)<\/(?:\w+:)?Audience>/i)
		if (audMatch?.[1] && audMatch[1].trim() !== opts.expectedAudience) {
			throw new HttpError(401, 'unauthorized', 'SAML audience mismatch')
		}
	}

	const sigMatch = xmlText.match(/<(?:\w+:)?SignatureValue[^>]*>([\s\S]*?)<\/(?:\w+:)?SignatureValue>/i)
	const signedInfoMatch = xmlText.match(/<(?:\w+:)?SignedInfo\b[^>]*>[\s\S]*?<\/(?:\w+:)?SignedInfo>/i)
	if (!sigMatch?.[1] || !signedInfoMatch?.[0]) {
		throw new HttpError(401, 'unauthorized', 'SAML assertion signature is missing')
	}

	const sigClean = sigMatch[1].replace(/\s+/g, '')
	const algoMatch = xmlText.match(/SignatureMethod[^>]+Algorithm="([^"]+)"/i)
	const algoUri = algoMatch?.[1] ?? 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'
	const nodeAlg = algoUri.endsWith('#rsa-sha1') ? 'RSA-SHA1' : 'RSA-SHA256'
	const verifier = createVerify(nodeAlg)
	verifier.update(signedInfoMatch[0], 'utf8')
	const cert = new X509Certificate(samlCertPem)
	const valid = verifier.verify(cert.publicKey, Buffer.from(sigClean, 'base64'))
	if (!valid) {
		throw new HttpError(401, 'unauthorized', 'SAML assertion signature verification failed')
	}

	const nameIdMatch = xmlText.match(/<(?:\w+:)?NameID[^>]*>([^<]+)<\/(?:\w+:)?NameID>/i)
	const emailAttrMatch = xmlText.match(
		/<(?:\w+:)?Attribute[^>]+Name="(?:email|mail|http:\/\/schemas\.xmlsoap\.org\/ws\/2005\/05\/identity\/claims\/emailaddress)"[^>]*>[\s\S]*?<(?:\w+:)?AttributeValue[^>]*>([^<]+)<\/(?:\w+:)?AttributeValue>/i
	)
	const rawEmail = (emailAttrMatch?.[1] ?? nameIdMatch?.[1] ?? '').trim().toLowerCase()
	if (!rawEmail || !rawEmail.includes('@')) {
		throw new HttpError(422, 'validation_failed', 'SAML assertion did not include a valid email address')
	}

	const nameAttrMatch = xmlText.match(
		/<(?:\w+:)?Attribute[^>]+Name="(?:displayName|name|http:\/\/schemas\.xmlsoap\.org\/ws\/2005\/05\/identity\/claims\/name)"[^>]*>[\s\S]*?<(?:\w+:)?AttributeValue[^>]*>([^<]+)<\/(?:\w+:)?AttributeValue>/i
	)
	const taskrMatch = xmlText.match(/<(?:\w+:)?Issuer[^>]*>([^<]+)<\/(?:\w+:)?Issuer>/i)
	return {
		email: rawEmail,
		displayName: (nameAttrMatch?.[1] ?? rawEmail.split('@')[0] ?? rawEmail).trim(),
		issuer: taskrMatch?.[1]?.trim() ?? null
	}
}

async function provisionSsoUserInWorkspace(
	tx: Queryable,
	provider: SsoProviderRow,
	identity: {
		readonly email: string
		readonly displayName: string
		readonly avatarUrl?: string | null | undefined
	},
	mode: DeploymentMode = 'selfhost'
): Promise<{ readonly userId: string; readonly email: string; readonly membershipCreated: boolean }> {
	const email = identity.email.trim().toLowerCase()
	const safeAvatarUrl =
		typeof identity.avatarUrl === 'string' && /^https:\/\/.{4,2000}$/i.test(identity.avatarUrl.trim())
			? identity.avatarUrl.trim()
			: null
	const domain = email.split('@')[1] ?? ''
	if (provider.verifiedDomains.length > 0 && !provider.verifiedDomains.includes(domain)) {
		throw new HttpError(403, 'forbidden', 'Email domain is not authorized for this SSO provider')
	}

	let [user] = await tx<{ id: string; email: string }[]>`
		SELECT id, email::text AS email FROM users WHERE lower(email) = ${email} AND deleted_at IS NULL LIMIT 1
	`
	if (!user) {
		const id = uuid7()
		;[user] = await tx<{ id: string; email: string }[]>`
			INSERT INTO users (id, email, display_name, avatar_url, email_verified)
			VALUES (${id}, ${email}, ${identity.displayName || email}, ${safeAvatarUrl}, true)
			RETURNING id, email::text AS email
		`
	} else {
		await tx`
			UPDATE users
			SET email_verified = true,
				avatar_url = COALESCE(avatar_url, ${safeAvatarUrl}),
				updated_at = now()
			WHERE id = ${user.id} AND (email_verified = false OR (avatar_url IS NULL AND ${safeAvatarUrl}::text IS NOT NULL))
		`
	}
	if (!user) throw new Error('Failed to upsert SSO user')

	let membershipCreated = false
	const [existingMember] = await tx<{ status: string }[]>`
		SELECT status FROM memberships WHERE workspace_id = ${provider.workspaceId} AND user_id = ${user.id}
	`
	if (!existingMember) {
		if (mode === 'cloud') {
			const ent = await getWorkspaceEntitlements(tx, provider.workspaceId, 'cloud')
			const [seatRow] = await tx<{ n: number }[]>`
				SELECT count(*)::int AS n FROM memberships WHERE workspace_id = ${provider.workspaceId} AND status = 'active'
			`
			assertEntitlement(checkSeatLimit(ent, seatRow?.n ?? 0, 1))
		}
		let roleId = provider.autoJoinRoleId
		if (!roleId) {
			const [memberRole] = await tx<{ id: string }[]>`
				SELECT id FROM roles WHERE workspace_id = ${provider.workspaceId} AND key = 'member' LIMIT 1
			`
			roleId = memberRole?.id ?? null
		}
		if (!roleId) throw new HttpError(500, 'internal', 'Workspace default member role missing')
		await tx`
			INSERT INTO memberships (workspace_id, user_id, role_id, status)
			VALUES (${provider.workspaceId}, ${user.id}, ${roleId}, 'active')
			ON CONFLICT (workspace_id, user_id) DO NOTHING
		`
		membershipCreated = true
	} else if (existingMember.status === 'suspended') {
		throw new HttpError(403, 'forbidden', 'Workspace membership is suspended')
	}

	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (${provider.workspaceId}, 'user', ${user.id}, 'identity.sso.login',
			'sso_provider', ${provider.id}, ${tx.json({ kind: provider.kind, email, membershipCreated } as never)})
	`

	return { userId: user.id, email: user.email, membershipCreated }
}

const ProviderIdParam = Type.Object({ id: Type.String({ format: 'uuid' }) })
const SsoFlowParams = Type.Object({
	workspaceId: Type.String({ format: 'uuid' }),
	providerId: Type.String({ format: 'uuid' })
})

export function ssoAdminModule(
	deriveWorkspace: WorkspaceDeriveFn,
	rootSecret: string,
	mode: DeploymentMode = 'selfhost'
) {
	return new Elysia({ name: 'huriro.identity.sso.admin' })
		.derive(deriveWorkspace)
		.get('/identity/sso/providers', ({ inWorkspace }) =>
			inWorkspace(async (tx, actor) => ({ data: await listSsoProviders(tx, actor) }))
		)
		.post('/identity/sso/providers', { body: UpsertSsoProviderBody }, async ({ inWorkspace, body, set }) => {
			const created = await inWorkspace((tx, actor) =>
				createOrUpdateSsoProvider(tx, actor, rootSecret, body, mode)
			)
			set.status = 201
			return created
		})
		.patch(
			'/identity/sso/providers/:id',
			{ params: ProviderIdParam, body: PatchSsoProviderBody },
			({ inWorkspace, params, body }) =>
				inWorkspace((tx, actor) => patchSsoProvider(tx, actor, rootSecret, params.id, body, mode))
		)
		.delete('/identity/sso/providers/:id', { params: ProviderIdParam }, async ({ inWorkspace, params }) => {
			await inWorkspace((tx, actor) => deleteSsoProvider(tx, actor, params.id))
			return { deleted: true, id: params.id }
		})
}

export function ssoPublicModule(sql: Sql, opts: SsoModuleOpts) {
	return new Elysia({ name: 'huriro.identity.sso.public' })
		.post(
			'/identity/sso/discover',
			{ body: SsoDiscoverBody },
			async ({ body, request }): Promise<SsoDiscoveryResponse> => {
				const email = body.email.trim().toLowerCase()
				const atIdx = email.lastIndexOf('@')
				const domain = atIdx >= 0 ? email.slice(atIdx + 1) : ''
				if (!DOMAIN_RE.test(domain)) {
					return { ssoAvailable: false, enforced: false }
				}
				const rows = await withSystem(
					sql,
					(tx) =>
						tx<
							{
								workspaceId: string
								workspaceSlug: string
								providerId: string
								kind: 'saml' | 'oidc'
								name: string
								enforced: boolean
							}[]
						>`
					SELECT
						workspace_id AS "workspaceId",
						workspace_slug::text AS "workspaceSlug",
						provider_id AS "providerId",
						kind,
						name,
						enforced
					FROM discover_sso_provider_by_domain(${domain})
				`
				)
				const match = rows[0]
				if (!match) return { ssoAvailable: false, enforced: false }
				const origin = (opts.baseUrl ?? new URL(request.url).origin).replace(/\/+$/, '')
				return {
					ssoAvailable: true,
					enforced: match.enforced,
					providerId: match.providerId,
					kind: match.kind,
					name: match.name,
					workspaceSlug: match.workspaceSlug,
					loginUrl: `${origin}/api/v1/identity/sso/${match.workspaceId}/${match.providerId}/login`
				}
			}
		)
		.get(
			'/identity/sso/:workspaceId/:providerId/login',
			{ params: SsoFlowParams },
			async ({ params, request }) => {
				const provider = await withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
					const [row] = await tx<SsoProviderRow[]>`
					SELECT
						id, workspace_id AS "workspaceId", kind, name, enabled, enforced,
						verified_domains AS "verifiedDomains", auto_join_role_id AS "autoJoinRoleId",
						issuer_url AS "taskrUrl", client_id AS "clientId", client_secret_enc AS "clientSecretEnc",
						discovery_url AS "discoveryUrl", saml_sso_url AS "samlSsoUrl",
						saml_entity_id AS "samlEntityId", saml_cert_pem AS "samlCertPem",
						attribute_mapping AS "attributeMapping",
						created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
					FROM sso_providers
					WHERE workspace_id = ${params.workspaceId} AND id = ${params.providerId} AND enabled = true
				`
					return row ?? null
				})
				if (!provider) throw new HttpError(404, 'not_found', 'SSO provider not found or disabled')

				const codeVerifier = randomBytes(32).toString('base64url')
				const codeChallenge = createHash('sha256').update(codeVerifier, 'utf8').digest('base64url')
				const state = signSsoState(opts.rootSecret, {
					workspaceId: params.workspaceId,
					providerId: params.providerId,
					nonce: randomBytes(16).toString('base64url'),
					codeVerifier,
					exp: Math.floor(Date.now() / 1000) + 600
				})
				const origin = (opts.baseUrl ?? new URL(request.url).origin).replace(/\/+$/, '')

				if (provider.kind === 'oidc') {
					const authEndpoint = `${(provider.taskrUrl ?? provider.discoveryUrl ?? '').replace(/\/+$/, '')}/authorize`
					const redirectUri = `${origin}/api/v1/identity/sso/${params.workspaceId}/${params.providerId}/callback`
					const url = new URL(authEndpoint)
					url.searchParams.set('response_type', 'code')
					url.searchParams.set('client_id', provider.clientId ?? '')
					url.searchParams.set('redirect_uri', redirectUri)
					url.searchParams.set('scope', 'openid profile email')
					url.searchParams.set('state', state)
					url.searchParams.set('code_challenge', codeChallenge)
					url.searchParams.set('code_challenge_method', 'S256')
					return Response.redirect(url.toString(), 302)
				}

				const acsUrl = `${origin}/api/v1/identity/sso/${params.workspaceId}/${params.providerId}/acs`
				const samlUrl = new URL(provider.samlSsoUrl ?? '')
				samlUrl.searchParams.set('RelayState', state)
				samlUrl.searchParams.set('ACS', acsUrl)
				return Response.redirect(samlUrl.toString(), 302)
			}
		)
		.get(
			'/identity/sso/:workspaceId/:providerId/callback',
			{ params: SsoFlowParams },
			async ({ params, request }) => {
				const url = new URL(request.url)
				const stateToken = url.searchParams.get('state') ?? ''
				const code = url.searchParams.get('code') ?? ''
				const state = verifySsoState(opts.rootSecret, stateToken)
				if (
					!state ||
					state.workspaceId !== params.workspaceId ||
					state.providerId !== params.providerId ||
					!code
				) {
					throw new HttpError(401, 'unauthorized', 'Invalid or expired SSO state')
				}

				const provider = await withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
					const [row] = await tx<SsoProviderRow[]>`
					SELECT
						id, workspace_id AS "workspaceId", kind, name, enabled, enforced,
						verified_domains AS "verifiedDomains", auto_join_role_id AS "autoJoinRoleId",
						issuer_url AS "taskrUrl", client_id AS "clientId", client_secret_enc AS "clientSecretEnc",
						discovery_url AS "discoveryUrl", saml_sso_url AS "samlSsoUrl",
						saml_entity_id AS "samlEntityId", saml_cert_pem AS "samlCertPem",
						attribute_mapping AS "attributeMapping",
						created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
					FROM sso_providers
					WHERE workspace_id = ${params.workspaceId} AND id = ${params.providerId} AND enabled = true AND kind = 'oidc'
				`
					return row ?? null
				})
				if (!provider) throw new HttpError(404, 'not_found', 'OIDC provider not found')

				const origin = (opts.baseUrl ?? url.origin).replace(/\/+$/, '')
				const redirectUri = `${origin}/api/v1/identity/sso/${params.workspaceId}/${params.providerId}/callback`
				const userInfoUrl = `${(provider.taskrUrl ?? provider.discoveryUrl ?? '').replace(/\/+$/, '')}/userinfo`
				const res = await safeEgressFetch(userInfoUrl, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ code, redirect_uri: redirectUri, code_verifier: state.codeVerifier }),
					fetcher: opts.fetcher,
					resolver: opts.resolver
				})
				if (res.status !== 200) {
					throw new HttpError(502, 'unauthorized', 'OIDC identity provider exchange failed')
				}
				const profile = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
					email?: string
					name?: string
					picture?: string
				}
				if (!profile.email) {
					throw new HttpError(422, 'validation_failed', 'OIDC response missing email claim')
				}
				const result = await withWorkspace(sql, { workspaceId: params.workspaceId }, (tx) =>
					provisionSsoUserInWorkspace(
						tx,
						provider,
						{
							email: profile.email ?? '',
							displayName: profile.name ?? profile.email ?? '',
							avatarUrl: profile.picture ?? null
						},
						opts.mode ?? 'selfhost'
					)
				)
				return { authenticated: true, kind: 'oidc', ...result }
			}
		)
		.post(
			'/identity/sso/:workspaceId/:providerId/acs',
			{
				params: SsoFlowParams,
				body: Type.Object({
					SAMLResponse: Type.String({ minLength: 1 }),
					RelayState: Type.Optional(Type.String())
				})
			},
			async ({ params, body, request }) => {
				const provider = await withWorkspace(sql, { workspaceId: params.workspaceId }, async (tx) => {
					const [row] = await tx<SsoProviderRow[]>`
						SELECT
							id, workspace_id AS "workspaceId", kind, name, enabled, enforced,
							verified_domains AS "verifiedDomains", auto_join_role_id AS "autoJoinRoleId",
							issuer_url AS "taskrUrl", client_id AS "clientId", client_secret_enc AS "clientSecretEnc",
							discovery_url AS "discoveryUrl", saml_sso_url AS "samlSsoUrl",
							saml_entity_id AS "samlEntityId", saml_cert_pem AS "samlCertPem",
							attribute_mapping AS "attributeMapping",
							created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
						FROM sso_providers
						WHERE workspace_id = ${params.workspaceId} AND id = ${params.providerId} AND enabled = true AND kind = 'saml'
					`
					return row ?? null
				})
				if (!provider || !provider.samlCertPem) {
					throw new HttpError(404, 'not_found', 'SAML provider not found or missing certificate')
				}
				const xmlBytes = Buffer.from(body.SAMLResponse, 'base64')
				if (xmlBytes.byteLength > 262_144) {
					throw new HttpError(413, 'validation_failed', 'SAML response exceeds 256 KB limit')
				}
				const xmlText = xmlBytes.toString('utf8')
				const origin = (opts.baseUrl ?? new URL(request.url).origin).replace(/\/+$/, '')
				const assertion = parseAndVerifySamlResponseXml(xmlText, provider.samlCertPem, {
					expectedAudience: provider.samlEntityId ?? origin
				})
				const result = await withWorkspace(sql, { workspaceId: params.workspaceId }, (tx) =>
					provisionSsoUserInWorkspace(
						tx,
						provider,
						{
							email: assertion.email,
							displayName: assertion.displayName
						},
						opts.mode ?? 'selfhost'
					)
				)
				return { authenticated: true, kind: 'saml', ...result }
			}
		)
}
