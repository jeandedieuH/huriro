// AI gateway tables — owned by the `ai` module (§11.3, §5.4). Provider config
// is per-workspace (BYO key, envelope-encrypted); ai_runs is the append-only
// metering ledger; chunk_embeddings backs semantic search v1 with a
// dimension-less `halfvec` column + per-model partial HNSW indexes (§11.1).
import { sql } from 'drizzle-orm'
import {
	bigint,
	boolean,
	customType,
	foreignKey,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core'
import { users } from './identity'
import { workspaces } from './tenancy'

/** pgvector halfvec — dimension-less; the typed cast lives in the index. */
const halfvec = customType<{ data: string; driverData: string }>({
	dataType() {
		return 'halfvec'
	}
})

/** Instance-level model registry — no tenant scope by design. */
export const embeddingModels = pgTable('embedding_models', {
	id: text('id').primaryKey(),
	provider: text('provider').notNull(),
	dimensions: integer('dimensions').notNull(),
	isActive: boolean('is_active').notNull().default(false),
	updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

/** Cloud chat model catalog — three fixed tier slots (ADR-0043). */
export const aiCloudChatModels = pgTable('ai_cloud_chat_models', {
	tier: text('tier', { enum: ['fast', 'balanced', 'deep'] }).primaryKey(),
	gatewayModelId: text('gateway_model_id').notNull(),
	label: text('label').notNull(),
	description: text('description').notNull().default(''),
	estimatedUsdMicrosPer1kChars: integer('estimated_usd_micros_per_1k_chars').notNull(),
	isActive: boolean('is_active').notNull().default(true),
	updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const aiEmbeddingSwitches = pgTable('ai_embedding_switches', {
	id: uuid('id').primaryKey().default(sql`uuidv7()`),
	fromModelId: text('from_model_id').notNull(),
	toModelId: text('to_model_id')
		.notNull()
		.references(() => embeddingModels.id),
	status: text('status', { enum: ['running', 'superseded', 'complete'] })
		.notNull()
		.default('running'),
	createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	supersededAt: timestamp('superseded_at', { withTimezone: true }),
	completedAt: timestamp('completed_at', { withTimezone: true })
})

export const aiEmbeddingBackfillItems = pgTable(
	'ai_embedding_backfill_items',
	{
		switchId: uuid('switch_id')
			.notNull()
			.references(() => aiEmbeddingSwitches.id, { onDelete: 'cascade' }),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		fromModelId: text('from_model_id').notNull(),
		toModelId: text('to_model_id').notNull(),
		status: text('status', {
			enum: ['pending', 'in_progress', 'complete', 'failed', 'cancelled']
		})
			.notNull()
			.default('pending'),
		attempts: integer('attempts').notNull().default(0),
		lastError: text('last_error'),
		nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.switchId, t.workspaceId] })]
)

export const aiWorkspaceEmbeddingState = pgTable('ai_workspace_embedding_state', {
	workspaceId: uuid('workspace_id')
		.primaryKey()
		.references(() => workspaces.id, { onDelete: 'cascade' }),
	searchModelId: text('search_model_id')
		.notNull()
		.references(() => embeddingModels.id),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const aiProviders = pgTable(
	'ai_providers',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		id: uuid('id').notNull().default(sql`uuidv7()`),
		kind: text('kind', {
			enum: ['openrouter', 'gemini', 'claude', 'openai', 'ollama', 'openai_compatible']
		}).notNull(),
		name: text('name').notNull(),
		baseUrl: text('base_url').notNull(),
		apiKeyEnc: text('api_key_enc'),
		chatModel: text('chat_model'),
		embeddingModel: text('embedding_model').references(() => embeddingModels.id),
		isDefault: boolean('is_default').notNull().default(true),
		isDefaultChat: boolean('is_default_chat').notNull().default(false),
		isDefaultEmbedding: boolean('is_default_embedding').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_ai_providers_ws_id').on(t.workspaceId, t.id),
		unique('uq_ai_providers_ws_name').on(t.workspaceId, t.name)
	]
)

export const aiRuns = pgTable(
	'ai_runs',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		id: uuid('id').notNull().default(sql`uuidv7()`),
		runType: text('run_type', { enum: ['chat', 'embedding', 'summary'] }).notNull(),
		providerId: uuid('provider_id'),
		model: text('model'),
		userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
		tokensIn: integer('tokens_in'),
		tokensOut: integer('tokens_out'),
		latencyMs: integer('latency_ms'),
		outcome: text('outcome', { enum: ['ok', 'error', 'cached'] }).notNull(),
		cacheKey: text('cache_key'),
		promptHash: text('prompt_hash'),
		promptTrace: jsonb('prompt_trace'),
		errorCode: text('error_code'),
		creditsCharged: bigint('credits_charged', { mode: 'number' }),
		providerCostUsdMicros: bigint('provider_cost_usd_micros', { mode: 'number' }),
		gatewayGenerationId: text('gateway_generation_id'),
		modelTier: text('model_tier'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_ai_runs_ws_id').on(t.workspaceId, t.id),
		index('idx_ai_runs_ws_created').on(t.workspaceId, t.createdAt),
		index('idx_ai_runs_cache').on(t.workspaceId, t.cacheKey)
	]
)

export const aiCreditLedger = pgTable(
	'ai_credit_ledger',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
		aiRunId: uuid('ai_run_id'),
		entryType: text('entry_type', {
			enum: ['reserve', 'settle', 'refund', 'grant_monthly', 'grant_topup', 'adjustment']
		}).notNull(),
		creditsDelta: bigint('credits_delta', { mode: 'number' }).notNull(),
		providerCostUsdMicros: bigint('provider_cost_usd_micros', { mode: 'number' }),
		costMultiplier: numeric('cost_multiplier', { precision: 6, scale: 3 }),
		gatewayGenerationId: text('gateway_generation_id'),
		model: text('model'),
		tokensIn: integer('tokens_in'),
		tokensOut: integer('tokens_out'),
		cachedTokens: integer('cached_tokens'),
		metadata: jsonb('metadata').notNull().default({}),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [unique('uq_ai_credit_ledger_ws_id').on(t.workspaceId, t.id)]
)

export const aiMemberCreditCaps = pgTable(
	'ai_member_credit_caps',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		monthlyCreditCap: bigint('monthly_credit_cap', { mode: 'number' }).notNull(),
		updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_ai_member_credit_caps_ws_id').on(t.workspaceId, t.id),
		unique('uq_ai_member_credit_caps_ws_user').on(t.workspaceId, t.userId)
	]
)

export const aiCache = pgTable('ai_cache', {
	workspaceId: uuid('workspace_id')
		.notNull()
		.references(() => workspaces.id, { onDelete: 'cascade' }),
	cacheKey: text('cache_key').notNull(),
	model: text('model').notNull(),
	response: jsonb('response').notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
})

export const chunkEmbeddings = pgTable(
	'chunk_embeddings',
	{
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		id: uuid('id').notNull().default(sql`uuidv7()`),
		entityType: text('entity_type').notNull(),
		entityId: uuid('entity_id').notNull(),
		chunkIx: integer('chunk_ix').notNull(),
		contentHash: text('content_hash').notNull(),
		modelId: text('model_id')
			.notNull()
			.references(() => embeddingModels.id),
		embedding: halfvec('embedding').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_chunk_embeddings_ws_id').on(t.workspaceId, t.id),
		unique('uq_chunk_embeddings_entity_chunk_model').on(
			t.workspaceId,
			t.entityType,
			t.entityId,
			t.chunkIx,
			t.modelId
		),
		index('idx_chunk_ws').on(t.workspaceId, t.modelId)
	]
)

export const aiAssistantThreads = pgTable(
	'ai_assistant_threads',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		title: text('title').notNull().default('New conversation'),
		contextType: text('context_type'),
		contextId: uuid('context_id'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_ai_assistant_threads_ws_id').on(t.workspaceId, t.id),
		index('idx_ai_assistant_threads_user').on(t.workspaceId, t.userId, t.updatedAt)
	]
)

export const aiAssistantMessages = pgTable(
	'ai_assistant_messages',
	{
		id: uuid('id').primaryKey().default(sql`uuidv7()`),
		workspaceId: uuid('workspace_id')
			.notNull()
			.references(() => workspaces.id, { onDelete: 'cascade' }),
		threadId: uuid('thread_id').notNull(),
		role: text('role', { enum: ['user', 'assistant'] }).notNull(),
		content: text('content').notNull(),
		citations: jsonb('citations').notNull().default([]),
		toolCalls: jsonb('tool_calls').notNull().default([]),
		model: text('model'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('uq_ai_assistant_messages_ws_id').on(t.workspaceId, t.id),
		index('idx_ai_assistant_messages_thread').on(t.workspaceId, t.threadId, t.createdAt),
		foreignKey({
			columns: [t.workspaceId, t.threadId],
			foreignColumns: [aiAssistantThreads.workspaceId, aiAssistantThreads.id],
			name: 'fk_ai_assistant_messages_thread'
		}).onDelete('cascade')
	]
)
