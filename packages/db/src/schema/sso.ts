// Enterprise SSO & SCIM schema tables (§8.5) — separated from identity.ts so
// `identity` (users) and `tenancy` (workspaces, roles) stay acyclic.

import { sql } from 'drizzle-orm'
import {
	boolean,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core'
import { users } from './identity'
import { roles, workspaces } from './tenancy'

export const ssoProviders = pgTable(
	'sso_providers',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['saml', 'oidc'] }).notNull(),
		name: text('name').notNull(),
		enabled: boolean('enabled').notNull().default(true),
		enforced: boolean('enforced').notNull().default(false),
		verifiedDomains: text('verified_domains').array().notNull().default([]),
		autoJoinRoleId: uuid('auto_join_role_id'),
		issuerUrl: text('issuer_url'),
		clientId: text('client_id'),
		clientSecretEnc: text('client_secret_enc'),
		discoveryUrl: text('discovery_url'),
		samlSsoUrl: text('saml_sso_url'),
		samlEntityId: text('saml_entity_id'),
		samlCertPem: text('saml_cert_pem'),
		attributeMapping: jsonb('attribute_mapping').notNull().default({}),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_sso_providers_ws_id').on(t.workspaceId, t.id),
		unique('uq_sso_providers_ws_name').on(t.workspaceId, t.name),
		index('idx_sso_providers_ws_enabled').on(t.workspaceId, t.enabled),
		foreignKey({
			columns: [t.workspaceId, t.autoJoinRoleId],
			foreignColumns: [roles.workspaceId, roles.id],
			name: 'fk_sso_providers_auto_join_role'
		}).onDelete('set null')
	]
)

export const scimTokens = pgTable(
	'scim_tokens',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		prefix: text('prefix').notNull(),
		secretHash: text('secret_hash').notNull(),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		expiresAt: timestamp('expires_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_scim_tokens_ws_id').on(t.workspaceId, t.id),
		unique('uq_scim_tokens_ws_prefix').on(t.workspaceId, t.prefix),
		index('idx_scim_tokens_ws').on(t.workspaceId, t.createdAt)
	]
)
