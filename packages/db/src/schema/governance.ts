// GDPR governance & compliance tables — owned by the `governance` module (§22.2, §8.5).
import { sql } from 'drizzle-orm'
import { bigint, boolean, index, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { users } from './identity'
import { workspaces } from './tenancy'

export const workspaceExports = pgTable(
	'workspace_exports',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
		scopeType: text('scope_type', { enum: ['workspace', 'teamspace', 'mail_inbox'] })
			.notNull()
			.default('workspace'),
		scopeId: uuid('scope_id'),
		format: text('format', { enum: ['json', 'csv', 'eml'] })
			.notNull()
			.default('json'),
		status: text('status', { enum: ['pending', 'processing', 'completed', 'failed'] })
			.notNull()
			.default('pending'),
		storageKey: text('storage_key'),
		byteSize: bigint('byte_size', { mode: 'number' }).notNull().default(0),
		manifest: jsonb('manifest').notNull().default({}),
		expiresAt: timestamp('expires_at', { withTimezone: true }),
		errorDetail: text('error_detail'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [unique('uq_workspace_exports_ws_id').on(t.workspaceId, t.id)]
)

export const retentionHolds = pgTable(
	'retention_holds',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		reason: text('reason').notNull().default(''),
		scopeType: text('scope_type', {
			enum: ['workspace', 'teamspace', 'mail_inbox', 'chat_channel']
		}).notNull(),
		scopeId: uuid('scope_id'),
		active: boolean('active').notNull().default(true),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		releasedBy: uuid('released_by').references(() => users.id, { onDelete: 'set null' }),
		releasedAt: timestamp('released_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_retention_holds_ws_id').on(t.workspaceId, t.id),
		index('idx_retention_holds_ws_active').on(t.workspaceId, t.active, t.scopeType)
	]
)
