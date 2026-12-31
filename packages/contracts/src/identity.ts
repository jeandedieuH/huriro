/**
 * Enterprise SSO (SAML 2.0 / OIDC) & SCIM 2.0 wire contracts (§8.5).
 * Provider client secrets and SCIM bearer secrets are write-only; responses
 * expose `hasClientSecret` and `prefix` respectively.
 */
import { type Static, Type } from 'typebox'

export const SsoProviderKind = Type.Union([Type.Literal('saml'), Type.Literal('oidc')])
export type SsoProviderKind = Static<typeof SsoProviderKind>

export const SsoProviderDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	kind: SsoProviderKind,
	name: Type.String(),
	enabled: Type.Boolean(),
	enforced: Type.Boolean(),
	verifiedDomains: Type.Array(Type.String()),
	autoJoinRoleId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	taskrUrl: Type.Union([Type.String(), Type.Null()]),
	clientId: Type.Union([Type.String(), Type.Null()]),
	hasClientSecret: Type.Boolean(),
	discoveryUrl: Type.Union([Type.String(), Type.Null()]),
	samlSsoUrl: Type.Union([Type.String(), Type.Null()]),
	samlEntityId: Type.Union([Type.String(), Type.Null()]),
	hasSamlCert: Type.Boolean(),
	attributeMapping: Type.Record(Type.String(), Type.String()),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type SsoProviderDto = Static<typeof SsoProviderDto>

export const UpsertSsoProviderBody = Type.Object({
	kind: SsoProviderKind,
	name: Type.String({ minLength: 1, maxLength: 160 }),
	enabled: Type.Optional(Type.Boolean()),
	enforced: Type.Optional(Type.Boolean()),
	verifiedDomains: Type.Array(Type.String({ minLength: 3, maxLength: 253 }), { maxItems: 50 }),
	autoJoinRoleId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	taskrUrl: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
	clientId: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
	clientSecret: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 2000 }), Type.Null()])),
	discoveryUrl: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
	samlSsoUrl: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
	samlEntityId: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
	samlCertPem: Type.Optional(Type.Union([Type.String({ maxLength: 16_000 }), Type.Null()])),
	attributeMapping: Type.Optional(Type.Record(Type.String(), Type.String()))
})
export type UpsertSsoProviderBody = Static<typeof UpsertSsoProviderBody>

export const PatchSsoProviderBody = Type.Partial(UpsertSsoProviderBody)
export type PatchSsoProviderBody = Static<typeof PatchSsoProviderBody>

export const SsoDiscoverBody = Type.Object({
	email: Type.String({ minLength: 3, maxLength: 320 })
})
export type SsoDiscoverBody = Static<typeof SsoDiscoverBody>

export const SsoDiscoveryResponse = Type.Object({
	ssoAvailable: Type.Boolean(),
	enforced: Type.Boolean(),
	providerId: Type.Optional(Type.String({ format: 'uuid' })),
	kind: Type.Optional(SsoProviderKind),
	name: Type.Optional(Type.String()),
	workspaceSlug: Type.Optional(Type.String()),
	loginUrl: Type.Optional(Type.String())
})
export type SsoDiscoveryResponse = Static<typeof SsoDiscoveryResponse>

export const ScimTokenDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	prefix: Type.String(),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	lastUsedAt: Type.Union([Type.String(), Type.Null()]),
	expiresAt: Type.Union([Type.String(), Type.Null()]),
	revokedAt: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String()
})
export type ScimTokenDto = Static<typeof ScimTokenDto>

export const CreateScimTokenBody = Type.Object({
	name: Type.String({ minLength: 1, maxLength: 160 }),
	expiresInDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 3650 }))
})
export type CreateScimTokenBody = Static<typeof CreateScimTokenBody>

export const CreateScimTokenResponse = Type.Object({
	token: ScimTokenDto,
	secret: Type.String()
})
export type CreateScimTokenResponse = Static<typeof CreateScimTokenResponse>

/** Maximum accepted size for a user profile avatar upload (5 MB). */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024

/** Raster image MIME types accepted for user profile avatars (SVG intentionally excluded). */
export const AVATAR_ALLOWED_CONTENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export type AvatarAllowedContentType = (typeof AVATAR_ALLOWED_CONTENT_TYPES)[number]

/** Instance-level profile shape for the authenticated user (`/api/v1/me/profile`). */
export const UserProfileDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	email: Type.String(),
	displayName: Type.String(),
	avatarUrl: Type.Union([Type.String(), Type.Null()])
})
export type UserProfileDto = Static<typeof UserProfileDto>

export const UpdateMyProfileBody = Type.Object({
	displayName: Type.Optional(Type.String({ minLength: 1, maxLength: 120 }))
})
export type UpdateMyProfileBody = Static<typeof UpdateMyProfileBody>
