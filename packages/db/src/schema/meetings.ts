// Meetings, Huddles, GetStream BYOK, Usage Metering & Calendar Sync tables (ADR-0039).
import { sql } from 'drizzle-orm'
import {
	boolean,
	foreignKey,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core'
import { chatChannels, chatMessages } from './chat'
import { docPages } from './docs'
import { files } from './files'
import { users } from './identity'
import { tasks } from './tasks'
import { workspaces } from './tenancy'

export const meetingProviderConfigs = pgTable(
	'meeting_provider_configs',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		provider: text('provider', { enum: ['getstream'] })
			.notNull()
			.default('getstream'),
		apiKey: text('api_key').notNull(),
		apiSecretEnc: text('api_secret_enc').notNull(),
		webhookSecretEnc: text('webhook_secret_enc'),
		enabled: boolean('enabled').notNull().default(true),
		updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_meeting_provider_configs_ws_id').on(t.workspaceId, t.id),
		unique('uq_meeting_provider_configs_ws').on(t.workspaceId)
	]
)

export const meetings = pgTable(
	'meetings',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['huddle', 'instant', 'scheduled'] }).notNull(),
		tier: text('tier', { enum: ['voice', 'video'] })
			.notNull()
			.default('voice'),
		status: text('status', { enum: ['scheduled', 'active', 'ended', 'canceled'] })
			.notNull()
			.default('active'),
		mediaProvider: text('media_provider', { enum: ['getstream'] })
			.notNull()
			.default('getstream'),
		externalCallType: text('external_call_type', { enum: ['huriro_voice', 'huriro_video'] })
			.notNull()
			.default('huriro_voice'),
		externalCallCid: text('external_call_cid').notNull(),
		channelId: uuid('channel_id'),
		messageId: uuid('message_id'),
		linkedDocId: uuid('linked_doc_id'),
		linkedTaskId: uuid('linked_task_id'),
		title: text('title').notNull().default(''),
		description: text('description').notNull().default(''),
		scheduledStartAt: timestamp('scheduled_start_at', { withTimezone: true }),
		scheduledEndAt: timestamp('scheduled_end_at', { withTimezone: true }),
		timezone: text('timezone').notNull().default('UTC'),
		allowExternalGuests: boolean('allow_external_guests').notNull().default(false),
		waitingRoomEnabled: boolean('waiting_room_enabled').notNull().default(true),
		passcodeHash: text('passcode_hash'),
		publicCode: text('public_code'),
		isLocked: boolean('is_locked').notNull().default(false),
		hostUserId: uuid('host_user_id').references(() => users.id, { onDelete: 'set null' }),
		startedAt: timestamp('started_at', { withTimezone: true }),
		endedAt: timestamp('ended_at', { withTimezone: true }),
		createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_meetings_ws_id').on(t.workspaceId, t.id),
		unique('uq_meetings_ws_call_cid').on(t.workspaceId, t.externalCallCid),
		unique('uq_meetings_public_code').on(t.publicCode),
		foreignKey({
			columns: [t.workspaceId, t.channelId],
			foreignColumns: [chatChannels.workspaceId, chatChannels.id],
			name: 'fk_meetings_channel'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.messageId],
			foreignColumns: [chatMessages.workspaceId, chatMessages.id],
			name: 'fk_meetings_message'
		}).onDelete('set null'),
		foreignKey({
			columns: [t.workspaceId, t.linkedDocId],
			foreignColumns: [docPages.workspaceId, docPages.id],
			name: 'fk_meetings_doc'
		}).onDelete('set null'),
		foreignKey({
			columns: [t.workspaceId, t.linkedTaskId],
			foreignColumns: [tasks.workspaceId, tasks.id],
			name: 'fk_meetings_task'
		}).onDelete('set null')
	]
)

export const meetingParticipants = pgTable(
	'meeting_participants',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		meetingId: uuid('meeting_id').notNull(),
		principalType: text('principal_type', { enum: ['user', 'guest', 'external_email'] }).notNull(),
		userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
		guestName: text('guest_name'),
		guestEmail: text('guest_email'),
		role: text('role', { enum: ['host', 'cohost', 'participant'] })
			.notNull()
			.default('participant'),
		rsvpStatus: text('rsvp_status', { enum: ['pending', 'accepted', 'declined', 'tentative'] })
			.notNull()
			.default('pending'),
		joinedAt: timestamp('joined_at', { withTimezone: true }),
		leftAt: timestamp('left_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_meeting_participants_ws_id').on(t.workspaceId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.meetingId],
			foreignColumns: [meetings.workspaceId, meetings.id],
			name: 'fk_meeting_participants_meeting'
		}).onDelete('cascade')
	]
)

export const meetingGuestRequests = pgTable(
	'meeting_guest_requests',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		meetingId: uuid('meeting_id').notNull(),
		displayName: text('display_name').notNull(),
		knockTokenHash: text('knock_token_hash').notNull(),
		status: text('status', { enum: ['waiting', 'admitted', 'denied', 'expired'] })
			.notNull()
			.default('waiting'),
		decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
		decidedAt: timestamp('decided_at', { withTimezone: true }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_meeting_guest_requests_ws_id').on(t.workspaceId, t.id),
		unique('uq_meeting_guest_requests_token_hash').on(t.knockTokenHash),
		foreignKey({
			columns: [t.workspaceId, t.meetingId],
			foreignColumns: [meetings.workspaceId, meetings.id],
			name: 'fk_meeting_guest_requests_meeting'
		}).onDelete('cascade')
	]
)

export const meetingChatMessages = pgTable(
	'meeting_chat_messages',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		meetingId: uuid('meeting_id').notNull(),
		senderParticipantId: uuid('sender_participant_id'),
		senderUserId: uuid('sender_user_id').references(() => users.id, { onDelete: 'set null' }),
		channelMessageId: uuid('channel_message_id'),
		senderName: text('sender_name').notNull(),
		bodyText: text('body_text').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_meeting_chat_messages_ws_id').on(t.workspaceId, t.id),
		foreignKey({
			columns: [t.workspaceId, t.meetingId],
			foreignColumns: [meetings.workspaceId, meetings.id],
			name: 'fk_meeting_chat_messages_meeting'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.senderParticipantId],
			foreignColumns: [meetingParticipants.workspaceId, meetingParticipants.id],
			name: 'fk_meeting_chat_messages_sender'
		}).onDelete('set null'),
		foreignKey({
			columns: [t.workspaceId, t.channelMessageId],
			foreignColumns: [chatMessages.workspaceId, chatMessages.id],
			name: 'fk_meeting_chat_messages_channel_msg'
		}).onDelete('set null')
	]
)

export const meetingChatMessageAttachments = pgTable(
	'meeting_chat_message_attachments',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		meetingChatMessageId: uuid('meeting_chat_message_id').notNull(),
		fileId: uuid('file_id').notNull(),
		position: integer('position').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.workspaceId, t.meetingChatMessageId, t.fileId] }),
		foreignKey({
			columns: [t.workspaceId, t.meetingChatMessageId],
			foreignColumns: [meetingChatMessages.workspaceId, meetingChatMessages.id],
			name: 'fk_meeting_chat_msg_attachments_msg'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.fileId],
			foreignColumns: [files.workspaceId, files.id],
			name: 'fk_meeting_chat_msg_attachments_file'
		}).onDelete('cascade')
	]
)

export const meetingUsageLedger = pgTable(
	'meeting_usage_ledger',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		meetingId: uuid('meeting_id').notNull(),
		providerSessionId: text('provider_session_id').notNull(),
		participantKey: text('participant_key').notNull(),
		mediaTier: text('media_tier', { enum: ['voice', 'video'] }).notNull(),
		secondsConsumed: integer('seconds_consumed').notNull(),
		minutesBilled: integer('minutes_billed').notNull(),
		source: text('source', { enum: ['webhook', 'sweep'] })
			.notNull()
			.default('webhook'),
		billingPeriodStart: timestamp('billing_period_start', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_meeting_usage_ledger_ws_id').on(t.workspaceId, t.id),
		unique('uq_meeting_usage_ledger_session_part').on(t.workspaceId, t.providerSessionId, t.participantKey),
		foreignKey({
			columns: [t.workspaceId, t.meetingId],
			foreignColumns: [meetings.workspaceId, meetings.id],
			name: 'fk_meeting_usage_ledger_meeting'
		}).onDelete('cascade')
	]
)

export const calendarConnections = pgTable(
	'calendar_connections',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		provider: text('provider', { enum: ['google', 'microsoft'] }).notNull(),
		accountEmail: text('account_email').notNull(),
		calendarId: text('calendar_id').notNull().default('primary'),
		credentialsEnc: text('credentials_enc').notNull(),
		syncCursor: text('sync_cursor'),
		syncStatus: text('sync_status', { enum: ['active', 'error', 'paused'] })
			.notNull()
			.default('active'),
		lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
		lastError: text('last_error'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		version: integer('version').notNull().default(1)
	},
	(t) => [
		unique('uq_calendar_connections_ws_id').on(t.workspaceId, t.id),
		unique('uq_calendar_connections_account').on(t.workspaceId, t.userId, t.provider, t.accountEmail)
	]
)

export const calendarEventMappings = pgTable(
	'calendar_event_mappings',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		meetingId: uuid('meeting_id').notNull(),
		connectionId: uuid('connection_id').notNull(),
		externalEventId: text('external_event_id').notNull(),
		externalEtag: text('external_etag'),
		lastPushedVersion: integer('last_pushed_version').notNull().default(1),
		lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_calendar_event_mappings_ws_id').on(t.workspaceId, t.id),
		unique('uq_calendar_event_mappings_ext').on(t.workspaceId, t.connectionId, t.externalEventId),
		unique('uq_calendar_event_mappings_meeting').on(t.workspaceId, t.meetingId, t.connectionId),
		foreignKey({
			columns: [t.workspaceId, t.meetingId],
			foreignColumns: [meetings.workspaceId, meetings.id],
			name: 'fk_calendar_event_mappings_meeting'
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.workspaceId, t.connectionId],
			foreignColumns: [calendarConnections.workspaceId, calendarConnections.id],
			name: 'fk_calendar_event_mappings_conn'
		}).onDelete('cascade')
	]
)

export const calendarBusyBlocks = pgTable(
	'calendar_busy_blocks',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		connectionId: uuid('connection_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		externalEventId: text('external_event_id').notNull(),
		startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
		endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
		summaryRedacted: boolean('summary_redacted').notNull().default(true),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_calendar_busy_blocks_ws_id').on(t.workspaceId, t.id),
		unique('uq_calendar_busy_blocks_ext').on(t.workspaceId, t.connectionId, t.externalEventId),
		foreignKey({
			columns: [t.workspaceId, t.connectionId],
			foreignColumns: [calendarConnections.workspaceId, calendarConnections.id],
			name: 'fk_calendar_busy_blocks_conn'
		}).onDelete('cascade')
	]
)

// System tables: pre-tenant webhook inbox & minimal public /meet/:code lookup.
export const streamWebhookEvents = pgTable('stream_webhook_events', {
	providerEventId: text('provider_event_id').primaryKey(),
	eventType: text('event_type').notNull(),
	workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
	payload: jsonb('payload').notNull(),
	receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
	processedAt: timestamp('processed_at', { withTimezone: true }),
	lastError: text('last_error')
})

export const meetingPublicCodes = pgTable(
	'meeting_public_codes',
	{
		code: text('code').primaryKey(),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		meetingId: uuid('meeting_id').notNull(),
		status: text('status', { enum: ['scheduled', 'active', 'ended', 'canceled'] })
			.notNull()
			.default('scheduled'),
		requiresPasscode: boolean('requires_passcode').notNull().default(false),
		expiresAt: timestamp('expires_at', { withTimezone: true })
	},
	(t) => [
		foreignKey({
			columns: [t.workspaceId, t.meetingId],
			foreignColumns: [meetings.workspaceId, meetings.id],
			name: 'fk_meeting_public_codes_meeting'
		}).onDelete('cascade')
	]
)
