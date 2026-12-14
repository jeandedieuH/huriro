// Cloud platform admin RBAC, invite, & step-up tables — owned by the `admin` module (ADR-0041).
// System tables revoked from huriro_app; accessed strictly via admin_* SECURITY DEFINER functions.
import { sql } from 'drizzle-orm'
import { pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { users } from './identity'

export const platformAdmins = pgTable('platform_admins', {
	userId: uuid('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	role: text('role', { enum: ['super_admin', 'billing_ops', 'support', 'auditor'] }).notNull(),
	grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'set null' }),
	grantedReason: text('granted_reason').notNull().default(''),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
	revokedAt: timestamp('revoked_at', { withTimezone: true }),
	revokedBy: uuid('revoked_by').references(() => users.id, { onDelete: 'set null' })
})

export const platformAdminStepUps = pgTable(
	'platform_admin_step_ups',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		sessionId: text('session_id').notNull(),
		verifiedAt: timestamp('verified_at', { withTimezone: true }).notNull().defaultNow(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.sessionId] })]
)

export const platformAdminInvites = pgTable('platform_admin_invites', {
	id: uuid('id').primaryKey().default(sql`uuidv7()`),
	email: text('email').notNull(),
	role: text('role', { enum: ['super_admin', 'billing_ops', 'support', 'auditor'] }).notNull(),
	tokenHash: text('token_hash').notNull().unique(),
	invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
	reason: text('reason').notNull().default(''),
	expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
	acceptedAt: timestamp('accepted_at', { withTimezone: true }),
	acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
	revokedAt: timestamp('revoked_at', { withTimezone: true }),
	revokedBy: uuid('revoked_by').references(() => users.id, { onDelete: 'set null' }),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})
